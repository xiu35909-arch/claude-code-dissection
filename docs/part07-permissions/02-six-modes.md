# 7.2 六种权限模式：一张总表读懂全局

> **本篇定位**：在 7.1 建立「为什么需要权限」之后，本节用**对比表 + 决策图**把六种模式一次性放到同一坐标系里，避免碎片化记忆。本节事实以 2026-12 官方文档 `permission-modes` / `permissions` 为准。

---

## 学习目标

完成本节学习后，你应该能够：

1. **默写或复述** 六种模式的名称及其**一句话定位**（信任级别 + 典型场景）。  
2. **对照表格** 说明：在每种模式下，**只读**、**编辑**、**Shell 命令** 三类动作默认是「自动 / 询问 / 拒绝」中的哪一种倾向。  
3. **解释** `bypassPermissions` 为何必须绑定**隔离容器**，而不能当作日常开发快捷键。  
4. **选择** 在代码阅读、重度重构、CI 流水线中分别更适合的模式组合。  
5. **理解** Auto 模式与其他模式的本质差异：**策略由后台分类器评估**，而非仅靠静态规则，且当前默认分类器模型为 Sonnet 5（可配置）。  
6. **预判** `dontAsk` 下「会询问的一律拒绝」对脚本稳定性的影响，以及 `dontAsk` 不在 Shift+Tab 循环里的事实。

---

## 生活类比：机场安检等级

| 模式 | 类比 |
|-----|------|
| **Plan** | 先做行程规划：只许问询与查看，改行程单（文件编辑）要你批准后才落地 |
| **Default** | 经济舱：随身行李要过机，托运要贴条（只读省事，动刀要确认） |
| **acceptEdits** | 常旅客：改文件与常见行李整理可走快速通道，其他托运仍要贴条（编辑 + 常见文件系统命令免批，其余 Bash 仍确认） |
| **Auto** | 智能闸机：先 AI 看你的包像不像危险品，再决定要不要开箱 |
| **dontAsk** | 货运清单：只收「单子上的货」，多一件都不要（CI） |
| **bypassPermissions** | 消防演练专用通道：仅限封闭场地，出了场地就是事故 |

---

## 核心总表：六种模式对比

| 模式（配置值） | 只读类操作 | 编辑类操作 | Shell / 外部命令 | 典型场景 | 主要风险若误用 |
|-----|-----------|-----------|-----------------|---------|---------------|
| **`default`**（Manual，别名 `manual`） | 工作目录内读取自动；启动子代理等无需批准 | **需确认**（受保护路径与一般文件都需确认） | 内置**只读命令集**自动（`ls`/`cat`/`grep`/`find`/只读 `git` 等），其余确认 | 敏感任务、陌生代码 | 反复弹窗（可用窄 allow 规则缓解，见 7.10） |
| **`acceptEdits`** | 同左 | 工作目录与 `additionalDirectories` 内**免批** | **常见文件系统命令**（`mkdir`/`touch`/`rm`/`rmdir`/`mv`/`cp`/`sed`）在工作目录内免批；其余 Bash 仍确认 | 边看边改你正在审阅的代码 | 错误编辑扩散快 |
| **`plan`** | 读取自动 | **批准计划前文件工具编辑被阻断** | 由 auto 分类器审核批准（`useAutoModeDuringPlan` 默认开），**可能改文件** | 改代码前先探索 | 误以为是「纯只读」 |
| **`auto`** | 工作目录内读取、只读命令、**工作目录内编辑**自动（受保护路径除外） | 同左（工作目录内自动） | 其余交给后台分类器；默认阻断 `curl \| bash` 等危险模式 | 长任务、减少提示疲劳；**v2.1.283+ 交互会话默认起始模式** | 分类误判 |
| **`dontAsk`** | 工作目录内读取与**预批准**（`permissions.allow` / PreToolUse hook）自动 | 仅预批准集合内自动 | 仅预批准集合内自动；**本应询问的一律拒绝** | 锁定的 CI、脚本 | 配置过宽=流水线变攻击面 |
| **`bypassPermissions`** | 几乎全部（含受保护路径写入） | 几乎全部 | 几乎全部；**deny 规则仍生效**，显式 ask 规则与关键路径 `rm`/`rmdir` 仍会提示 | **仅隔离容器 / VM** | 在主机上使用=灾难 |

> **注意**：`deny` 规则在**所有模式**（包括 `bypassPermissions`）都生效；`allow` 规则在 `bypassPermissions` 下无效；显式 ask 规则、`AskUserQuestion`、关键路径 `rm`/`rmdir` 等在任何模式都不会被自动批准（部分可在 bypass 下关闭危险 `rm` 提示）。`bypassPermissions` 跳过的是**交互提示**（包括对 `.git`、`.claude` 等受保护路径的写入），不是安全边界。
>
> 上表描述的是**产品语义层面的倾向**；具体某一工具调用仍要经过规则层（deny → ask → allow）与工具特定检查（详见 7.6 的教学归纳）。

---

## Mermaid：六种模式的信任光谱

```mermaid
flowchart LR
    P[plan<br/>编辑被阻断] --> D[default<br/>逐次确认]
    D --> E[acceptEdits<br/>编辑+常见FS命令免批]
    E --> A[auto<br/>分类器审核]
    A --> B[bypassPermissions<br/>仅隔离容器]
    N[dontAsk<br/>CI：未预批准即拒] -.->|正交的 CI 场景| D
```

---

## Mermaid：用户请求如何先「选模式」再「过管道」

```mermaid
flowchart TD
    S[会话开始/切换模式] --> M{当前模式}
    M -->|default / acceptEdits| R[规则层 deny→ask→allow]
    M -->|plan| PL[文件编辑阻断；shell 可经分类器批准]
    M -->|auto| AC[规则层 → 只读/工作目录内编辑自动 → 分类器]
    M -->|dontAsk| DA[预批准集合内执行；会询问的一律拒绝]
    M -->|bypassPermissions| BP[跳过交互提示；deny 与显式 ask 仍生效]
    R --> OUT[允许 / 询问 / 拒绝]
```

---

## 真实配置片段：模式在 CLI / 设置中的写法

以下为**真实的 JSON 写法**（键名与取值大小写均以 2026-12 官方文档为准）：

```json
{
  "permissions": {
    "defaultMode": "acceptEdits",
    "allow": ["Bash(npm test)", "Bash(pnpm lint)"],
    "ask": ["Bash(git push *)"],
    "deny": ["Read(./.env)", "Bash(curl *)"]
  }
}
```

要点：

- **`permissions.defaultMode`** 的合法取值：`default`（CLI 里 `manual` 是别名）、`acceptEdits`、`plan`、`auto`、`dontAsk`、`bypassPermissions`。**不存在** `permission_mode` / `preapproved_commands` / `accept_edits` 之类的键名或 snake_case 写法。
- 写在项目 `.claude/settings.json` 或 `.claude/settings.local.json` 里的 `"auto"` 与 `"bypassPermissions"` **不生效**；需用户级 `~/.claude/settings.json`、托管设置或 `--permission-mode` 启动参数。
- **预批准列表**就是 `permissions.allow`（例如 `Bash(npm test)`）；dontAsk 下它解决「哪些调用仍允许自动跑」。
- **规则**解决「具体到子命令/路径」的细粒度：先看 `deny`，再看 `ask`，最后 `allow`，首次匹配即停；具体程度不改变顺序（7.6、7.10）。

---

## 切换与查看：入口都在哪

| 入口 | 怎么用 |
|-----|-------|
| CLI `Shift+Tab` | 循环切换：从 `auto` 起按一次切到 `default`，之后 `default` → `acceptEdits` → `plan`（可用时）。状态栏显示 `⏸ manual mode on`、`⏵⏵ accept edits on` 等 |
| 启动参数 | `claude --permission-mode plan`（也适用于 `-p` 非交互运行） |
| `/plan` | 单条提示或进入 Plan 模式（在 `/plan` 打开侧栏的会话里行为不同） |
| VS Code / Desktop | 点输入框下方的模式指示器 / 模式选择器 |
| `/permissions` | 查看并管理 allow / ask / deny 规则及其来源设置文件 |
| `/sandbox` | 开启 Bash 沙箱（默认关闭，见 7.8） |
| `/status` | 查看当前模式、`Auto mode server` 等状态 |

注意：`dontAsk` **不在** Shift+Tab 循环里，只能用 `--permission-mode dontAsk` 或设置项；`bypassPermissions` 只有在启动时用 `--permission-mode bypassPermissions`、`--dangerously-skip-permissions`、`--allow-dangerously-skip-permissions` 或用户/托管设置启用后才会出现在循环中，且**不能**从普通会话中途进入。`plan` 在启用侧栏的会话里会被跳过。

---

## 模式与「命令黑名单」的叠加关系

**先纠正一个常见误解：Claude Code 没有内置的全局 `curl` / `wget` 默认禁用**。官方文档中：

- `default` 会对 Bash 逐条询问，但内置一组只读命令（`ls`、`cat`、`echo`、`pwd`、`head`、`tail`、`grep`、`find`、`wc`、`which`、`diff`、`stat`、`du`、`cd`、只读形式的 `git`）在工作目录内自动通过；
- `auto` 默认阻断的是「下载并执行代码」（如 `curl | bash`）等危险类别，**只读 HTTP 请求默认允许**；
- `dontAsk` 在未命中 `allow` 时拒绝；
- 想真正禁用，要由组织自己写规则，例如 `permissions.deny: ["Bash(curl *)", "Bash(wget *)"]`，并优先改用 `WebFetch(domain:...)` 作为受控的网络替代。

| 组合 | 预期行为（2026-12 语义） |
|-----|---------------------|
| `default` + `curl` | 不在内置只读集 → **询问** |
| `acceptEdits` + `curl` | 非文件系统命令 → **询问** |
| `auto` + `curl` | 只读 HTTP 默认允许；`curl \| bash` 类默认阻断 |
| `dontAsk` + `curl` | 未在 `allow` → **拒绝** |
| 组织 `deny` 规则 `Bash(curl *)` | 任何模式（含 `bypassPermissions`）命中即拒；但 Bash 规则不是安全边界（`/usr/bin/curl`、`sh -c 'curl …'` 不匹配），需配合沙箱网络白名单或 PreToolUse hook |
| `bypassPermissions` + 任何 `deny` 规则 | **deny 仍生效**；不应依赖 bypass 绕过组织策略 |
| `plan` + 任意写操作 | 文件工具编辑被阻断；shell 命令可能经分类器批准而写文件 |

---

## 与 Auto 模式的一行预告

**Auto** 会启动后台分类器（2026-12 默认模型为 **Sonnet 5**，可用 `CLAUDE_CODE_AUTO_MODE_MODEL` 覆盖）：

- 匹配 `allow` / `ask` / `deny` 规则 → **即时决策**（受保护路径写入等例外）；  
- **只读操作与工作目录内编辑** → 自动通过（服务端复核开启时，文件编辑与只读 shell 会等待复核）；  
- 其余动作 → **分类器评估**，安全则放行，危险则阻断；服务端复核拿不到结论时**拒绝**（详见 7.4）。

---

## 小结对照卡（建议收藏）

| 我想…… | 优先考虑 |
|--------|---------|
| 只聊天分析、先别动代码 | Plan |
| 逐次确认、敏感任务 | Default（Manual） |
| 大批量改文件、少被打断 | acceptEdits |
| 长任务、想少弹窗又不敢全开 | Auto（配合窄规则细化） |
| CI 里稳定跑固定脚本 | dontAsk + 窄 `permissions.allow` |
| 仅在 Docker/K8s 隔离里调试极端问题 | bypassPermissions（仍要最小化时长） |

---

## 深入阅读索引

| 主题 | 章节 |
|-----|------|
| Default / acceptEdits / Plan 细节 | [7.3](./03-basic-modes.md) |
| Auto 分类器 | [7.4](./04-auto-mode.md) |
| dontAsk / bypassPermissions | [7.5](./05-advanced-modes.md) |
| 七步管道（教学归纳） | [7.6](./06-evaluation-pipeline.md) |

---

## 自测题

1. 为什么说 **acceptEdits** 是「编辑加速」而不是「安全加速」？它还会自动批准哪些 Bash 命令？  
2. **Plan** 模式下，为什么说它并不是「纯只读」？什么情况下它仍可能改动磁盘（提示：`useAutoModeDuringPlan`）？  
3. 若 CI 使用 **dontAsk**，但 `allow` 里写了 `Bash(bash -c *)`，可能引入什么问题？

---

## 附录：英文标识与中文称呼对照

| 中文叙述常用 | 英文/配置中常见写法 |
|-------------|-------------------|
| 默认模式 / 手动模式 | `default`（别名 `manual`，界面标签 Manual） |
| 接受编辑 | `acceptEdits` |
| 计划模式 | `plan` |
| 自动 | `auto` |
| 勿询问 | `dontAsk` |
| 绕过权限 | `bypassPermissions` |

---

## 常见反模式（团队规范可照抄禁止）

| 反模式 | 为何危险 | 替代做法 |
|--------|---------|---------|
| 长期 `bypassPermissions` 在本机 | 跳过几乎全部提示，等于放弃产品安全层 | 短生命周期容器 + 最小时长 |
| CI `dontAsk` + 过宽 `allow` | 流水线可被打成远程执行器 | 前缀锁定 + 哈希钉扎脚本 |
| 新人默认 `acceptEdits` | 误改扩散（常见 FS 命令也免批） | 先 Plan/Default 熟悉仓库 |
| 把 Auto 当「永不询问」 | 分类器会错，连续阻断会暂停 auto 并恢复弹窗 | 关键目录用 `deny` 规则兜底 |

---

## 模式切换的检查清单

在切换模式前自问：

1. **下一小时我会不会跑网络命令或装依赖？** → 谨慎从 Plan 切到 Default。  
2. **是否会改 50+ 文件？** → 考虑 acceptEdits，但先提交或开分支。  
3. **是否在共享 runner 上？** → 优先 dontAsk + 窄规则，而不是 Auto。  
4. **是否在客户 VPC 内？** → 禁止 bypass，除非安全团队书面批准 + 隔离证明；管理员可用 `permissions.disableBypassPermissionsMode: "disable"` 封死。

---

## 相关章节

- 权限配置与规则语法：[官方 Configure permissions](https://code.claude.com/docs/en/permissions)  
- 工具治理：[6.4 Bash 工具](../part06-tool-system/04-bash-tool.md)  
- Hooks 与权限：[16.2 PreToolUse](../part16-hooks-skills-plugins/02-pre-tool-use.md)

---

*上一篇：[7.1 为什么需要权限](./index.md) · 下一篇：[7.3 Default/acceptEdits/Plan](./03-basic-modes.md)*
