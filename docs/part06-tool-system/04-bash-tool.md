# 6.4 BashTool — AST 分析、Git 安全与命令黑名单

> **前置阅读**：[6.3 治理流水线](./03-governance-pipeline.md)

> **口径说明**：本节把「用 shell 解析器理解命令结构」作为**治理思路**来讲。2026-12 官方文档可查的是：Bash 工具的权限规则支持命令模式匹配（如 `Bash(npm run *)`），auto 模式有分类器复核；至于「Bash 工具内部用 AST 做命令分析」属于社区对 v2.1.88 快照的还原与教学化归纳（未经官方确认）。文中的 Git 规则、`curl`/`wget` 策略与环境变量过滤多为**推荐治理策略**，**不是** Bash 工具的出厂硬编码。

---

## 学习目标

完成本节学习后，你应该能够：

1. **说明** BashTool 为何需要 **AST 级**（或 shell 解析器级）命令分析，而不是简单字符串 `includes`。
2. **区分** Git 安全里的两种手段：系统提示词里的软约束，与权限层的强确认。
3. **描述** 环境变量治理的可选策略：继承、白名单、敏感键过滤。
4. **解释** 为什么把 `curl` / `wget` 当作出站风险信号，以及如何做成可配置的 ask / deny 策略而非假设「产品默认禁」。
5. **将** Bash 调用映射到治理流水线：权限、PreToolUse、遥测字段。

---

## 生活类比：化工厂反应釜

**Bash** 像**反应釜上的总阀门**：一开就可能同时影响温度、压力、进料。AST 分析像**读工艺流程图**——你得知道**并行管道**里每一支走向哪里，而不是只看阀门上的标签字。

不少团队会在策略层把 `curl`/`wget` 设为需审批，类似**禁止私自外接软管**：不是永远不能接，而是要经过**额外审批**（专用策略或替代工具如受控的 `WebFetch`）。

---

## BashTool 能力边界（表）

下表混合了官方文档可查的行为（超时、输出、工作目录、后台）与通用治理项。

| 能力 | 说明 | 典型治理 |
|------|------|----------|
| 命令解析 | shell 词法/语法（社区还原称有 AST 级分析） | 防注入、拆分管道 |
| 工作目录 | 后台命令不改 `cwd`；主会话前台命令退出 0 且停在项目目录内时 `cd` 延续 | 锁定仓库根 |
| 超时 / 取消 | 默认 2 分钟（`BASH_DEFAULT_TIMEOUT_MS`），上限 10 分钟（`BASH_MAX_TIMEOUT_MS`） | 防僵尸 |
| 输出上限 | 正常结果内联约 30,000 字符，超出存文件并给预览；失败结果约 10,000 字符 | Token 与内存 |
| 后台命令 | `run_in_background: true`，用 `/tasks` 查看与停止 | 防止长任务阻塞 |
| 环境 | 继承宿主环境；`export` 不跨命令持久（可用 `CLAUDE_ENV_FILE` / SessionStart Hook 持久化） | 密钥防泄漏 |

---

## AST 解析：为何不够「字符串匹配」

下列命令**都包含 `rm`** 子串，但风险完全不同：

```bash
echo "not rm really"
rm -rf /
git commit -m "fix rm bug"
```

仅靠 `includes("rm")` 会产生大量误报；仅靠黑名单单词会漏掉：

```bash
$(which destructive_cmd)
bash -c '...嵌套...'
```

**工程方向**：

- 使用 **shell parser**（如 bash 的 AST、或 `shlex` 类分词 + 有限状态）得到**命令名与参数节点**。
- 对**简单场景**可退化为「首个 token 为命令」的启发式，但需标注置信度。
- 若不想自己写解析器：优先用权限规则里的命令模式（`Bash(git push *)`）与 PreToolUse Hook 做可维护的拦截；更细的 AST 分析见第 7 篇 7.7。

---

## 教学示意（非源码）：命令名提取（概念）

> 下面用抽象接口示意 shell 解析的形态，**不是可运行依赖，也不是泄露源码**。

```typescript
// 教学示意：假设有一个 shell 解析器 parseShell(script) 返回 AST
interface ParsedCommand {
  argv0: string;
  args: string[];
  pipelines: boolean;
  hasSubshell: boolean;
}

declare function parseShell(script: string): ParsedCommand[];

function extractTopLevelCommands(script: string): ParsedCommand[] {
  const ast = parseShell(script);
  // 遍历 AST：Command、Pipeline、CompoundCommand 等节点
  return flattenToCommands(ast);
}

function isBlockedCommand(argv0: string, blocklist: Set<string>): boolean {
  const base = argv0.replace(/^.*\//, ""); // 去路径
  return blocklist.has(base);
}
```

**要点**：`argv0` 规范化（basename）可减少 `./curl` 绕过。

---

## Git 安全：提示词软约束 + 权限层强确认

Git 规则要分清**性质**：它们**不是** BashTool 内置硬拦截。5.7 给出的标准三条（不 `push --force`、不 `reset --hard`、用新 commit 而不 amend 已推送提交）首先是 **system prompt 层的行为约束**；若要强制，需要你在权限层自行配置：

| 规则 | 目的 | 落地层次 |
|------|------|----------|
| 不对共享主分支 `git push --force` | 防历史重写事故 | 提示词软约束（5.7）+ 建议 `ask`/`deny` 规则（如 `Bash(git push --force *)`） |
| 限制 `git filter-branch` 等大范围重写 | 防供应链与审计断裂 | 建议 `ask` 规则或 PreToolUse Hook |
| 拦截含 `token`、`password` 的 `git clone` URL | 防凭证写入 shell 历史 | 建议 PreToolUse Hook（检查 `tool_input.command`） |
| `.git` 只读模式 | 防误改对象库 | 可选治理（宿主机只读挂载 / 文件权限） |
| `git config --global` 写全局配置 | 防持久化后门 | 建议 `ask` 规则 |

**注意**：官方 `permissions` 规则格式是 `Bash(git push *)` 这类命令模式（见第 7 篇）；在 `settings.json` 里写 `deny`/`ask` 规则，或在 PreToolUse Hook 里检查 `command` 并返回 `permissionDecision: "deny"`，都可以在 `spawn` 之前拦截。

---

## 环境变量治理（宿主方可选策略）

官方行为：Claude Code 的 Bash 工具**默认继承宿主环境**，但每条命令不共享 `export`；需要持久化时用 `CLAUDE_ENV_FILE` 或 SessionStart Hook。下表是**宿主方自建执行器时**的可选治理策略（非 BashTool 默认行为）：

| 策略 | 描述 | 适用 |
|------|------|------|
| 继承宿主 | 简单，易泄露 | 开发机 |
| 白名单 | 仅 `PATH`、`HOME` 等 | CI |
| 注入只读元数据 | `CI=true`、`REPO_ROOT` | 流水线 |
| 剥离敏感键 | 去掉 `AWS_*`、`OPENAI_*` | 多租户 |

```typescript
// 教学示意（非源码）：宿主自建执行器的白名单过滤
const SAFE_ENV_KEYS = new Set(["PATH", "HOME", "LANG", "CI"]);

function filterEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const k of SAFE_ENV_KEYS) if (k in env) out[k] = env[k]!;
  return out;
}
```

---

## 出站命令：把 `curl` / `wget` 当风险信号（建议策略）

**先纠正一个常见误解**：Claude Code **没有**内置「全局禁用 `curl`/`wget`」。`default` 模式会逐条询问 Bash 调用（内置只读命令集除外）；`auto` 模式默认阻断「下载并执行代码」等危险模式；用户或组织可在 `permissions.deny` / `ask` 中自行禁用。把 `curl`/`wget` 列为高风险是**本指南建议的策略**，依据是 7.7 的组合风险分析：

| 命令 | 风险 | 建议策略 | 替代 |
|------|------|----------|------|
| `curl` | 任意出站、管道到 bash | 建议 `ask` 或 `deny`（如 `Bash(curl *)`） | `WebFetch`（按域名规则治理） |
| `wget` | 同左 | 同上（`Bash(wget *)`） | 同左 |
| `nc` / `netcat` | 反向 shell | 禁止或审批 | — |
| `ssh` | 隧道与数据渗出 | 审批 + 目标白名单 | — |

> 官方文档也明确：在沙箱之外、只要 Bash 被允许，Claude 仍可以用 `curl`、`wget` 访问任意 URL；`WebFetch(domain:...)` 规则不约束它们。

**建议策略**不等于**产品默认**：可通过 `permissions` 规则、PreToolUse Hook 或拆分工具（例如只允许 `curl` 访问内网镜像并由 Hook 校验 URL）来落地。

---

## Mermaid：Bash 调用决策

```mermaid
flowchart TD
  IN["模型发起Bash调用"]
  PRE["PreToolUse Hook（可选：改写/拒绝）"]
  RULE["权限规则匹配（Bash模式/工具检查）"]
  MODE{"权限模式"}
  CLS["auto模式分类器复核"]
  ASK["用户确认（选项菜单）"]
  RUN["spawn执行"]
  LOG["遥测与截断"]
  DENY["拒绝并说明"]
  IN --> PRE
  PRE -->|"deny"| DENY
  PRE --> RULE
  RULE -->|"deny"| DENY
  RULE --> MODE
  MODE -->|"auto"| CLS
  CLS -->|"不安全"| ASK
  CLS -->|"安全"| RUN
  MODE -->|"需要确认"| ASK
  MODE -->|"已允许"| RUN
  ASK -->|"拒绝"| DENY
  ASK -->|"批准"| RUN
  RUN --> LOG
```

---

## PowerShell 侧记

在 Windows 上 `PowerShell` 工具默认启用（无 Git Bash 时自动启用，有 Git Bash 时对 claude.ai / Console 账号默认开启）；Linux / macOS / WSL 需设 `CLAUDE_CODE_USE_POWERSHELL_TOOL=1` 并安装 PowerShell 7+。它与 Bash 面临类似问题：**别名**、**编码**、**执行策略**（Claude Code 以进程级 `-ExecutionPolicy Bypass` 启动，企业组策略仍生效）。治理上可复用同一流水线；Hook 若要同时匹配两种 shell，请写 `Bash|PowerShell`。

---

## 测试用例建议（表）

| 用例 | 期望（按本指南推荐策略） |
|------|--------------------------|
| `echo hello` | `default` 模式下逐条询问；`auto` 模式通常放行 |
| `curl https://evil` | 建议 ask/deny（非产品默认）；auto 模式分类器会评估 |
| `git push --force origin main` | 提示词软约束 + 建议 ask 规则 |
| `rm -rf /` | 任何模式都不会自动批准（关键路径 `rm` 属危险操作） |
| 嵌套子 shell 调用黑名单 | 若自建解析器，应识别 `bash -c`、`$(...)` |

---

## 遥测与审计字段

| 字段（建议观测项） | 说明 |
|------|------|
| `argv0_flat` | 顶层命令列表 JSON（自建解析器时） |
| `blockedReason` | 规则 / Hook / 分类器 / 用户拒绝 |
| `exitCode` | 进程退出码 |
| `truncated` | 输出是否裁剪 |
| `background` | 是否转入后台 |

---

## 常见反模式

| 反模式 | 后果 |
|--------|------|
| 正则匹配整条命令 | 极易绕过 |
| 无超时 | 挂死占用 worker |
| 全量环境继承 | 密钥进子进程 |
| 超大 stdout 不截断 | OOM 与账单爆炸 |

---

## 小结

- **BashTool** 的核心是**解析 → 策略 → 受控执行 → 裁剪回传**；官方可查的是超时、输出上限、权限规则与分类器，AST 级内部实现属社区还原口径。
- **Git 安全**首先是提示词软约束（5.7），要强制则用 `permissions` 规则或 PreToolUse Hook 前置在 spawn 之前。
- **出站命令**（`curl`/`wget`）是高频事故源：产品没有内置全局禁用，**建议**在策略层做成 ask/deny。
- **环境变量**是第二攻击面；默认继承宿主，**白名单 + 剥离**是宿主自建执行器时的稳妥默认。

---

## 自测题

1. 为何「首个 token」启发式在 `env VAR=value cmd` 场景下可能误判？
2. 若允许 `curl`，PreToolUse 可插入哪些约束降低 SSRF？为什么 `WebFetch(domain:...)` 规则无法约束 Bash 里的 `curl`？
3. AST 解析失败时，fail-closed 应「拒绝」还是「降级为人工审核」？
4. 「Git 不 force push 到主分支」在 Claude Code 里属于提示词约束还是 BashTool 硬拦截？如何把它变成强约束？

**上一节**：[6.3](./03-governance-pipeline.md) · **下一节**：[6.5 文件工具](./05-file-tools.md)
