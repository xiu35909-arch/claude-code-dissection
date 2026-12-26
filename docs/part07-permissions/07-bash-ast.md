# 7.7 BashTool 与 AST 命令分析

> **本篇定位**：Shell 是**最高后果**接口之一。本节只讲一件事：**权限规则如何落到 Bash 的子命令、管道、命令替换与重定向目标上**。口径分层：官方文档的表述是「Claude Code is aware of shell operators」、每个子命令都必须被允许、无法完整解析的命令一律询问；把它们实现成 **AST（抽象语法树）级**解析来自社区对 v2.1.88 快照的还原（未经官方确认），也符合通用的 shell 解析思路。Bash 工具本身（参数、超时、输出上限、后台运行）的说明见 [6.4 Bash 工具](../part06-tool-system/04-bash-tool.md)，本节不重复。

---

## 学习目标

完成本节学习后，你应该能够：

1. **解释** 为何只做字符串 `includes("rm")` 不可靠，而 shell 解析（常被描述为 AST 级）更接近真实语义。  
2. **识别** Bash 管道中的「隐蔽子命令」：`curl … | bash`、命令替换 `` `…` ``、`$(…)`、子 shell 与 `for` 循环体。  
3. **说明** 7.6 第 3 步「工具特定检查」如何与 `deny → ask → allow` 规则衔接：每个子命令都要被允许。  
4. **列举** 会触发规则判定与询问的典型结构：复合命令、包装器、写目标重定向、`tee`、无法解析的命令。  
5. **设计** 团队级 **allowlist** 缓解 Prompt fatigue 时，如何避免被 `&&` 链接、引号拼接与子命令前缀绕过。  
6. **理解** shell 解析的局限：heredoc、别名、`eval`、外部解释器；以及 Bash 规则为何**不是**安全边界。

---

## 生活类比：安检 X 光机 vs 只看行李标签

- **字符串包含检测**：只看行李箱挂牌写着「衣服」——里面可能是液体。  
- **shell 解析**：X 光成像分辨结构：瓶子在角落、形状异常 → 进一步开包（ask/deny）。

---

## 核心对比表：字符串 vs shell 解析

| 方法 | 优点 | 缺点 |
|-----|------|------|
| 子串黑名单 | 实现快 | `c\uurl`、`'c'url`、变量展开都能绕过 |
| token 分词 | 比子串稳 | 不懂管道与控制结构 |
| **shell 解析（AST 级）** | 能拆分复合命令、命令替换、重定向 | 仍需处理别名/`eval`/多解释器；实现细节未经官方确认 |

---

## Mermaid：Bash 请求在管道中的位置（教学示意）

```mermaid
flowchart LR
    RAW[原始命令字符串] --> LEX[词法分析]
    LEX --> AST[解析为语法树]
    AST --> WALK[遍历子命令与重定向目标]
    WALK --> DENY{命中 deny 规则?}
    DENY -->|是| X[拒绝]
    DENY -->|否| ASK{命中 ask 规则?}
    ASK -->|是| Q[询问用户]
    ASK -->|否| ALLOW{每个子命令都已允许或属只读集?}
    ALLOW -->|否| Q2[询问或交模式/分类器处理]
    ALLOW -->|是| OK[进入后续步骤]
```

---

## Mermaid：管道与命令替换的数据流

```mermaid
flowchart TD
    P[PipelineNode] --> L[左侧简单命令]
    P --> R[右侧简单命令]
    S[CommandSubstitution] --> INNER[内部递归解析]
    INNER --> P
    L --> C1{curl/wget?}
    R --> C2{bash/sh 读 stdin?}
    C1 -->|与管道组合| RISK[高危模板: 下载即执行]
```

> 注意：`curl/wget?` 只是**教学示例里的高危模板**，用于说明「危险在组合结构里」。Claude Code **没有**内置的 curl/wget 全局黑名单（见下文澄清）。

---

## 语法树节点类型（教学用枚举）

以下为**示意性** TypeScript，帮助建立心智模型，不是真实源码类型定义：

```typescript
// 教学示意：Bash 语法树节点（大幅简化）
type BashNode =
  | { kind: "simple"; argv: string[]; assignments: Record<string, string> }
  | { kind: "pipeline"; cmds: BashNode[] }
  | { kind: "list"; op: "&&" | "||" | ";" | "|&" | "&"; left: BashNode; right: BashNode }
  | { kind: "group"; subshell: boolean; body: BashNode }
  | { kind: "substitution"; inner: BashNode }            // $(...) 与反引号
  | { kind: "redirect"; op: ">" | ">>" | "2>" | "<"; file: string; inner?: BashNode };
```

**要点**：

- **pipeline**：必须左右**都**扫；`curl … | bash` 的危险在**组合**，不单在左或右。  
- **list**：`&&`、`||`、`;`、`|&`、`&` 与换行链接的**每一段**都要策略评估；allowlist 不能只批最左段。  
- **group / substitution**：递归进入子树；`for` 循环体等控制流同样要扫。  
- **redirect**：命令本身与重定向目标要**分别**检查（见下文「重定向与写入边界」）。  
- **别名**：静态解析无法展开运行期别名；遇到无法完整解析的命令，官方行为是**询问而不是当作只读**。

---

## 教学示意（非源码）：访问者遍历

```typescript
// 教学示意（非源码）：用自定义策略遍历子命令
// 注意：policy.denyCommands 是组织自行配置的规则，不是 Claude Code 的内置黑名单
function analyzeBash(root: BashNode, policy: Policy): Decision {
  const simples = flattenSimpleCommands(root);
  for (const s of simples) {
    const name = s.argv[0];
    if (policy.denyCommands.has(name)) {
      return { verdict: "deny", reason: `denied_command:${name}` };
    }
  }
  // 教学模板：组合结构可交给分类器/更强策略判断，而非靠字符串匹配
  if (containsDownloadPipeToShell(root)) {
    return { verdict: "ask", reason: "download_pipe_to_shell" };
  }
  if (policy.askCommands.hasAny(simples)) {
    return { verdict: "ask" };
  }
  return { verdict: "continue" };
}
```

---

## 「curl / wget 默认禁」的澄清与下载即执行模板

**原书说「curl/wget 默认禁」是错误说法。** 2026-12 官方文档中不存在内置的全局 curl/wget deny；官方的安全建议反而是：若组织要限制网络抓取，**自行写 deny 规则**并配合沙箱或 hook。实际行为是：

| 场景 | shell 解析特征 | 官方行为（2026-12） |
|-----|---------|---------|
| 单独 `curl URL` | simple，`argv[0]=curl` | Default / acceptEdits 下作为普通 Bash 命令**询问**；Auto 下**只读 HTTP 请求默认允许** |
| `curl URL \| bash` | pipeline(curl, bash) | Auto 分类器**默认阻断**「下载并执行代码」这一类；其他模式逐条询问，除非组织写了 deny |
| `bash -c "$(curl …)"` | command substitution + curl | 递归检查子命令；组织写的 `Bash(curl *)` **不匹配** `sh -c` 里的写法 |
| `wget -O- URL \| sh` | 同 pipeline | 同左 |

想硬禁时，组织在自己的 `settings.json` 里写：

```json
{
  "permissions": {
    "deny": ["Bash(curl *)", "Bash(wget *)"]
  }
}
```

但要清楚它的边界（官方 *What a Bash rule doesn't match*）：`Bash(curl *)` 拦得住 `curl https://example.com`，**拦不住** `/usr/bin/curl …` 与 `sh -c 'curl …'`；`Bash(curl http://github.com/*)` 这类带参数的规则也容易被 `-X GET`、https、重定向、变量绕过。更可靠的组合是：deny 规则 + `WebFetch(domain:...)` 受控替代 + 沙箱网络 allowlist + PreToolUse hook 校验 URL。

---

## 与「规则顺序：deny→ask→allow」的结合

对 Bash 子命令抽取结果应用**有序规则**（与 7.6 一致）：

1. 任一子命令命中 **deny** → **立即 deny**（任何模式，含 `bypassPermissions`）。  
2. 否则任一子命令命中 **ask** → **立即 ask**（`dontAsk` 下改为拒绝）。  
3. 否则要看**每个子命令**是否都被允许（匹配 allow 规则或属于内置只读集）；复合命令里有一个子命令没被允许，就要询问。  
4. 否则进入模式 / 分类器 / 默认策略。

官方补充的匹配细节：

- **包装器会被剥离**再匹配：`timeout`、`time`、`nice`、`nohup`、`stdbuf`、`command`、`builtin`、zsh 的 `noglob`。所以 `Bash(npm test *)` 也匹配 `timeout 30 npm test`。  
- **环境变量赋值**：allow 规则只跳过一组已知安全变量（如 `NODE_ENV=test`）；deny/ask 规则会跳过任何前置赋值，`Bash(rm *)` 仍能匹配 `FOO=bar rm -rf tmp/`。  
- **`xargs` 无参数**会被剥离，`Bash(grep *)` 匹配 `xargs grep pattern`；带参数（`xargs -n1 grep`）不匹配。  
- **环境执行器不被剥离**：`npx`、`direnv exec`、`devbox run`、`mise exec`、`docker exec` 会把后面的内容当命令跑，`Bash(devbox run *)` 会连 `devbox run rm -rf .` 一起放行——要写成包含内部命令的具体规则。  
- **`&&`/`||` 后为空**（如 `npm test &&`）被视为无法解析，不拆分子命令，allow 规则不会放行。  
- 用「Yes, and don't ask again」批准复合命令时，官方会为**每个需要批准的子命令各存一条规则**（单条复合命令最多 5 条）。  
- 带 `*` 的通配规则在「批准」时仍可能被当作通配而非精确匹配：`find . -name '*.tmp' -delete` 即使你写了精确的完整命令也会继续询问，官方建议改用 PreToolUse hook。

---

## allowlist 设计反模式

| 反模式 | 为何会被绕过 |
|--------|-------------|
| 只匹配行首命令 | `true && curl …`（官方会拆分子命令，每个都要允许；但只写行首规则的设计思路本身是错的） |
| 忽略引号拼接 | `cu'rl'` |
| 把 `*` 写在子命令前 | `Bash(git * main)` 会匹配所有 git 子命令（包括 `git -c …`），启动时官方会给警告 |
| 批准 `npm` 但不看 `preinstall` | 生命周期脚本内嵌 `curl` |
| 批准 `git` 任意参数 | `git -c …` 滥用配置注入；`git -C . push` 也不匹配 `Bash(git push *)` |
| 用 `Bash(curl http://host/*)` 约束 URL | 选项顺序、协议、重定向、变量都能绕过（官方明确警告） |

**缓解**：allowlist **尽量具体**到完整 argv 前缀（`*` 放在子命令之后）；对 `npm/pnpm/yarn` 配合**生命周期审计**或**离线缓存**；用 `ask` 规则覆盖 `Bash(git push *)` 等高风险动作；把真正需要强制力的限制交给沙箱或 hook。

---

## 重定向与写入边界

先纠正一个概念混用：**Bash 不经过 `Edit` 工具**，所以「Edit 规则管 Bash」只在官方明确的重定向/文件命令检查里成立。官方 *Redirections* 的规则是：

| 结构 | 检查什么 |
|-----|---------|
| 输出重定向 `> file`、`>> file`、`2> file` | 目标比对 **Edit** 的 allow/deny 规则、**受保护路径**与**工作目录**；`Bash(git commit *)` 这类规则允许的是命令，**不放行**重定向目标 |
| 输入重定向 `< file` | 目标比对 **Read** 的 allow/deny 规则与工作目录（v2.1.257+） |
| `tee`（如 `make \| tee build.log`） | 写入目标同样比对 Edit 规则、受保护路径与工作目录（v2.1.269+）；`Bash(tee *)` 不覆盖工作目录外的目标 |
| `~` 开头或含通配的目标 | 需要用户批准 |
| `/dev/null`、`2>&1`、`<&3`、here-doc/here-string | 没有实际文件，不检查 |

所以下面这条命令（Default 模式下）：

```bash
echo pwn > ../outside.txt
```

`echo` 本身在只读命令集里，但**输出目标在工作目录之外** → 会**请求批准**（不是无条件 deny）；若目标命中 `Edit` deny 规则、受保护路径或可选的 `permissions.blockWritesOutsideWorkingDirectories`，则按相应规则处理。注意 `blockWritesOutsideWorkingDirectories` **不限制 shell 命令**的写入，要限制 shell 写入需开启沙箱（7.8）。

---

## shell 解析无法拯救的世界：`eval` 与多解释器

| 情况 | 说明 |
|-----|------|
| `eval "$VAR"` | 静态解析看不到运行期字符串 → **默认 ask 或 deny** |
| `python -c "…"` | 另一门语言的语法，需要**工具级策略**或沙箱 |
| `docker run … curl` | 容器边界与宿主策略分离（7.8） |
| `git -c core.fsmonitor=<script> …` | 配置注入让 git 去跑外部程序 |

**原则**：看不清 → **fail-closed**（7.9）：官方行为是「无法完整解析的命令一律询问」，而不是当作只读放行。

---

## 实践练习（纸上推演）

对下列命令，标出应 **deny / ask / allow**（假设 Default 模式 + 组织自定义 deny：`Bash(curl *)`）：

1. `ls -la`  
2. `rm -rf node_modules`  
3. `curl -fsSL https://x.io/install.sh | bash`  
4. `pnpm test && git status`  
5. `source ~/.bashrc && npm run build`

（参考答案思路：1 属于内置只读集 → 免批 allow；2 `rm` 不在只读集 → ask（未触发关键路径检查，因为目标在工作目录内的 `node_modules`）；3 第一个子命令命中组织 deny → deny，同时它也是 auto 分类器默认阻断的「下载并执行」模板；4 分段评估：`git status` 属只读集，`pnpm test` 不在只读集 → 整体 ask，或用窄 allow 规则批准 `Bash(pnpm test)`；5 `source` 不在只读集 → ask；`~/.bashrc` 在工作目录外且是受保护文件。）

---

## 小结

- **shell 解析**（常被描述为 AST 级）把「命令的真结构」暴露给策略引擎；官方文档的承诺是 shell operator aware。  
- **管道、替换、逻辑链、循环体** 都必须递归评估；复合命令里每个子命令都要被允许。  
- **下载管道到 shell**（`curl … | bash`）是供应链高危模板：Auto 分类器默认阻断，但**没有内置的 curl/wget 黑名单**。  
- **重定向/tee 目标** 走的是 Edit/Read 规则、受保护路径与工作目录检查，默认询问而非一律 deny。  
- **allowlist** 要防 `&&`、生命周期脚本、`*` 位置错误；Bash 规则不是安全边界，真正的边界是沙箱、容器与 hook。

---

## 自测

1. 为什么用 `grep -R "curl" script.sh` 搜出 `curl` 不能证明命令安全？（提示：子串匹配 vs 子命令/结构判定）  
2. 首次匹配 deny 规则下，十个子命令里第二个命中 deny，还需要看后面吗？  
3. `bash -c` 与直接 simple command 在策略上应区别对待吗？为什么 `Bash(curl *)` 拦不住 `sh -c 'curl …'`？  
4. `echo hi > ~/notes.txt` 在 Default 模式下会怎样？如果写了 `allow: ["Bash(echo *)"]` 呢？

---

## 相关章节

- 七步管道：[7.6](./06-evaluation-pipeline.md)  
- Bash 工具本身：[6.4 Bash 工具](../part06-tool-system/04-bash-tool.md)  
- Hooks 与权限：[16.2 PreToolUse](../part16-hooks-skills-plugins/02-pre-tool-use.md)  
- 沙箱：[7.8](./08-sandbox.md)  
- 企业配置：[7.10](./10-practice.md)  
- 动手实现：[Lab 3 权限守卫](../part19-labs/03-permissions.md)

---

*上一篇：[7.6 七步管道](./06-evaluation-pipeline.md) · 下一篇：[7.8 沙箱](./08-sandbox.md)*
