# 7.6 七步评估管道

> **本篇定位**：把分散的规则串成一条有序的判定链。**规则顺序 `deny → ask → allow`、首次匹配生效** 是本节的核心（与 2026-12 官方文档一致）。需要先说明口径：**「七步管道」是本书对权限判定过程的教学归纳**，不是 Anthropic 官方文档中的命名流程，也不是源码里按 1–7 编号的函数；官方文档只给出固定决策顺序（规则 → 只读/工作目录内操作 → 分类器 → 交互）。本节把官方顺序与社区对 v2.1.88 快照的观察合成为七步，方便记忆与排查，并在文中标出每一步对应的官方机制（来源见篇首 `index.md`）。
>
> 与相邻章节的分工：[6.10 Fail-closed](../part06-tool-system/10-fail-closed.md) 讲工具元数据层面的默认拒绝；本节讲**策略引擎**如何判定。Bash 工具细节见 [6.4 Bash 工具](../part06-tool-system/04-bash-tool.md)，Hooks 决策见 [16.2 PreToolUse](../part16-hooks-skills-plugins/02-pre-tool-use.md)。

---

## 学习目标

完成本节学习后，你应该能够：

1. **按顺序复述** 七步（教学归纳），并说明每一步对应的官方机制与输入/输出。  
2. **解释** 为何规则顺序是 `deny → ask → allow`、首次匹配生效，且「更具体」或「写在文件前面」都不改变顺序。  
3. **澄清**「沙箱例外」不是官方概念：真正相关的机制是 sandbox auto-allow、unsandboxed retry 与分类器审核（7.8）。  
4. **指向** Bash 与 Edit 的专项检查（第 3 步）：shell 子命令、重定向/tee 目标、路径与受保护路径（7.7 详解）。  
5. **区分** 第 5 步「模式驱动的用户交互」与第 6 步「分类器审查/内容特定 ask」。  
6. **列举** 第 7 步涉及的护栏：受保护路径、关键路径 `rm`、网络路径、跨会话消息防护，并说出它们在 `bypassPermissions` 下哪些仍生效。  
7. **说明** PreToolUse hook 与规则层的优先级：hook 可在规则前阻断（exit 2），但 deny/ask 规则不受 hook `"allow"` 影响。

---

## 生活类比：海关七道岗

| 步骤 | 类比 |
|-----|------|
| 0 PreToolUse hook | **登机前的航司预检**：可以先拦下，也可以在规则前加一道自己的审查 |
| 1 工具级 deny | **绝对禁运清单**：毒品一律扣，无「领导批条」 |
| 2 工具级 ask | **特许通道也要开箱**：命中即转人工，不会自动放行 |
| 3 工具特定检查 | **品类专检**：肉类检疫、电子产品辐射 |
| 4 工具实现拒绝 | **仪器故障/读数异常**：宁可滞留 |
| 5 用户交互（模式） | **你本人到场签字**：不同模式决定哪些要签、哪些免签 |
| 6 分类器/内容审查 | **执勤人员判断行李是否与申报一致**：看不清就不放行 |
| 7 安全护栏 | **国门生物安全**：土壤、种子、受保护区域一律特殊处置 |

---

## 七步管道总表（教学归纳 × 官方机制对照）

| 步骤 | 名称（教学） | 要点 | 对应的官方机制（2026-12） |
|:---:|-----|------|------|
| 0 | **PreToolUse hook** | 在权限提示前运行；可拒绝、强制询问或放行 | hook exit 2 在规则求值前阻断，可压过 allow；hook 的 `"allow"` 不能绕过 deny/ask 规则 |
| 1 | **工具级 deny 规则** | **硬拒**，命中即停；任何作用域、任何模式（含 `bypassPermissions`）都生效 | `permissions.deny`；裸工具名 deny（如 `Bash`）会把工具从上下文移除 |
| 2 | **工具级 ask 规则** | 强制询问；命中即停。`dontAsk` 下改为拒绝 | `permissions.ask`；自动模式下 ask 规则仍走提示 |
| 3 | **工具特定检查** | **Bash**：子命令/重定向/tee；**Edit/Read**：路径、受保护路径、符号链接 | shell operator aware、每个子命令须允许；重定向目标比对 Edit/Read 规则；仅 `Read(path)`/`Edit(path)` 规则生效 |
| 4 | **工具实现拒绝** | 参数不合法、路径无法解析、实现层拒绝 | 符号链接无法解析时拒绝读写；`Remove-Item` 系统路径在任何模式直接拒绝；PowerShell 无法完全检查时提示 |
| 5 | **用户交互要求（模式）** | 当前模式决定询问、自动批准还是阻断 | Default/acceptEdits/plan/auto/dontAsk/bypassPermissions 的语义（7.2–7.5） |
| 6 | **分类器/内容特定审查** | 灰色地带交分类器（含服务端复核）；无结论即拒绝 | auto 模式固定决策顺序第 3 步；plan 模式的 `useAutoModeDuringPlan`；会话中声明的边界也由分类器读取 |
| 7 | **安全护栏** | 受保护路径、关键路径 `rm`、网络路径、跨会话消息 | 受保护路径按模式处理；关键路径删除无 allow/hook 可批准；网络路径读取在 `dontAsk` 拒绝；跨会话防护在 bypass 下仍生效 |

> **口径说明**：原书曾把第 2 步写作「沙箱例外」——即所谓「ask 规则可声明在沙箱 profile 下试跑」。**官方文档没有这一概念**，请以 7.8 的四个真实机制为准：sandbox auto-allow、unsandboxed retry、每条命令的 host 白名单复核、以及 strict sandbox mode。

---

## Mermaid：七步管道（自上而下，教学归纳）

```mermaid
flowchart TD
    IN[工具调用请求] --> S0{0 PreToolUse hook}
    S0 -->|exit 2 阻断| D0[拒绝 可压过 allow]
    S0 -->|未阻断 / 返回 allow| S1{1 工具级 deny}
    S1 -->|命中| D1[拒绝 任何模式都生效]
    S1 -->|未命中| S2{2 工具级 ask}
    S2 -->|命中| A1[询问用户 dontAsk 下拒绝]
    S2 -->|未命中| S3[3 工具特定检查]
    S3 -->|Bash 子命令/重定向 或 Edit/Read 路径不通过| A3[拒绝或询问]
    S3 -->|通过| S4{4 工具实现拒绝?}
    S4 -->|是| D3[拒绝]
    S4 -->|否| S5[5 按模式决定用户交互]
    S5 -->|模式要求确认| U[用户确认]
    S5 -->|模式自动放行| S6[6 分类器 / 内容特定审查]
    U -->|允许| S6
    U -->|拒绝| D5[拒绝]
    S6 -->|分类器阻断 或 无结论| D6[拒绝]
    S6 -->|需要确认的内容规则| A6[询问]
    S6 -->|通过| S7[7 安全护栏]
    S7 -->|受保护路径 / 关键路径 rm / 网络路径| D7[按模式: 拒绝 / 询问 / 分类器]
    S7 -->|未触发| OK[允许执行]
```

> 与官方顺序的对应：官方对 auto 模式的固定决策顺序是「1 规则即时匹配（含若干例外）→ 2 只读动作与工作目录内编辑自动批准 → 3 其余交分类器」。本图把其中「规则」展开为 deny/ask/allow 三次扫描，把「工具自身校验」补在第 3–4 步，属于教学展开。

---

## Mermaid：规则顺序 deny → ask → allow（首次匹配）

```mermaid
flowchart LR
    R[规则集合: 各设置文件 + 命令行参数合并] --> D[deny 规则扫描]
    D -->|首命中| OUT1[输出: deny]
    D -->|未命中| A[ask 规则扫描]
    A -->|首命中| OUT2[输出: ask]
    A -->|未命中| L[allow 规则扫描]
    L -->|首命中| OUT3[输出: allow 继续走工具特定检查]
    L -->|未命中| DEF[交由模式 / 分类器 / 默认询问]
```

要点（官方原文口径）：

- 规则按 **deny、然后 ask、然后 allow** 的顺序评估，**首次匹配决定结果**，**规则具体程度不改变顺序**。`Bash(aws *)` 这样的宽 deny 会压过 `Bash(aws s3 ls)` 这样的窄 allow；allow 不能从 deny 中挖例外；ask 命中时即使更具体的 allow 也匹配，仍然询问。  
- 规则在**所有设置作用域合并后**统一评估：任何作用域（含 user、managed）的 deny 都压过其他作用域的 allow。  
- 评估顺序与「规则写在文件第几行」无关。  

---

## 各步详解（精简版）

### 第 0 步：PreToolUse hook（官方机制）

- **位置**：官方说明 PreToolUse hook 在权限提示**之前**运行，可以拒绝工具调用、强制提示，或跳过提示让调用继续。  
- **优先级**：deny/ask 规则无论 hook 返回什么都照常评估——命中 deny 就阻断，命中 ask 仍会询问（即使 hook 返回 `"allow"`）。反过来，**以 exit code 2 退出的阻塞型 hook 会在权限规则求值前停止调用**，所以即使有 allow 规则也会被拦下。  
- **与 dontAsk**：dontAsk 下，PreToolUse hook 批准且未被 deny/ask 覆盖的调用仍会执行；但关键路径 `rm`/`rmdir`、网络路径读取、connector 首次传输、MCP 事件订阅是 hook 也批不了的例外。  
- 详见 [16.2 PreToolUse](../part16-hooks-skills-plugins/02-pre-tool-use.md) 与官方 *Extend permissions with hooks*。

### 第 1 步：工具级 deny（硬拒）

- **目的**：把「永不希望发生」的动作挡在最前。  
- **特性**：**deny 规则在所有模式都生效，包括 `bypassPermissions`**——这是本节最容易被记错的一点。命中后**不能**被 allow、`"Yes, and don't ask again"` 或 hook 的 `"allow"` 覆盖。  
- **示例（均由组织/用户自行编写，不是内置黑名单）**：`Bash(curl *)`、`Bash(rm *)`、`Read(./.env)`、`Read(./secrets/**)`、`Edit(./.git/**)`。  
- **注意**：裸工具名 deny（如 `"Bash"`）会把该工具从 Claude 的上下文中移除；作用域规则（如 `Bash(rm *)`）保留工具、只拦匹配的调用。Bash 规则只匹配字面写法，不是安全边界（`/usr/bin/curl`、`sh -c 'curl …'` 不匹配）。

### 第 2 步：工具级 ask（强制询问）

- **目的**：对「需要知道一下」的动作统一打标。  
- **与 deny 区别**：ask 是「可谈」，deny 是「免谈」。命中 ask 即**短路到用户确认**，不会继续自动放行。  
- **官方补充**：`dontAsk` 下命中 ask 的调用直接被拒；在 `auto` 模式下，按内容匹配的 ask 规则（如 `Bash(git push *)`）仍会退回到权限提示，而不是交分类器。  
- **关于「沙箱例外」**：这是原书的虚构术语，官方无对应；真实机制见 7.8「沙箱与权限的交互」。

### 第 3 步：工具特定检查

- **Bash**：官方文档的表述是「Claude Code is aware of shell operators」——`&&`、`||`、`;`、`|`、`|&`、`&` 与换行会拆分复合命令，**每个子命令都必须被允许**（匹配 allow 规则或属于内置只读集）才能免提示；deny/ask 规则在**任一**子命令命中时生效，包括子 shell、命令替换与 `for` 循环体内的命令。无法完整解析的命令、超过 10,000 字符的命令一律询问。  
- **重定向与 tee**：输出重定向 `>`/`>>`/`2>` 的目标比对 **Edit** 的 allow/deny 规则、受保护路径与工作目录；输入 `<` 比对 **Read** 规则；`tee` 目标同样检查；以 `~` 开头或含通配的目标需要批准；`/dev/null`、`2>&1`、here-doc 不检查。  
- **Edit/Read**：路径用 gitignore 语法匹配（`//` 绝对、`~/` 家目录、`/` 相对设置来源、`./` 相对当前目录）；`Write(path)`、`Grep(path)`、`Glob(path)` 规则不生效，应写 `Edit(path)` / `Read(path)`；经符号链接解析到范围外或受保护路径的写入不会自动批准。  
- **关于 AST**：社区对 v2.1.88 快照的还原常把 Bash 分析描述为 AST 级（未经官方确认）；官方文档只承诺「shell operator aware」与「无法解析则询问」。细节与示例见 [7.7](./07-bash-ast.md) 与 [6.4 Bash 工具](../part06-tool-system/04-bash-tool.md)。

### 第 4 步：工具实现拒绝

- **真实的实现层拒绝（节选）**：符号链接无法解析时 Read/Edit/Write 拒绝操作；`Edit`/`Write` 的目标本身是符号链接时拒绝写入并引导改到目标；PowerShell 的 `Remove-Item` 指向系统路径或通配时在任何模式直接拒绝；`cmd` 的 `rd`/`del` 等系统路径删除同样拒绝。  
- **PowerShell 无法完全检查时**：出现「could not fully check your permission rules」时**任何模式都不会自动批准**（包括 `bypassPermissions`），需要用户确认。  
- 这一步保证「即使规则文件写错」，实现层仍有最后一道校验。

### 第 5 步：用户交互要求（模式驱动）

- **Default（Manual）**：编辑与多数 Bash 命令询问；只读集与工作目录内读取免批。  
- **acceptEdits**：文件编辑与常见文件系统命令（`mkdir`/`touch`/`rm`/`rmdir`/`mv`/`cp`/`sed`）在工作目录内免批；其余 Bash 询问。  
- **Plan**：文件工具编辑在批准计划前被阻断；shell 命令在可用时交 auto 分类器审核，否则询问。  
- **Auto**：只读与工作目录内编辑自动通过（受保护路径除外），其余交分类器。  
- **dontAsk**：把本应询问的调用改为拒绝。  
- **bypassPermissions**：跳过交互提示（包括受保护路径写入），但仍受第 1 步 deny、显式 ask 与关键路径删除约束。

### 第 6 步：分类器 / 内容特定审查

- **auto 模式**：未命中规则的其余动作交分类器；会话中声明的边界（如「先别 push」）也会被分类器当作阻断信号；服务端复核拿不到结论时直接拒绝（7.4）。  
- **plan 模式**：`useAutoModeDuringPlan` 默认开启且 auto 可用时，shell 命令交分类器审核。  
- **内容特定 ask（教学归纳）**：例如 `Bash(git push *)` 这类按内容匹配的 ask 规则会在自动模式中强制回到提示；组织设置为 `ask` 的 connector 工具、标记 `requiresUserInteraction` 的 MCP 工具也不会被自动批准。  
- 原书举例的「文件内容里出现 `AWS_SECRET_ACCESS_KEY=` 自动触发询问」**不是官方列出的机制**；更接近的官方能力是 `Read` deny 规则、`PreToolUse` hook、以及 PostToolUse hook 的 `classifierContext` 注解。

### 第 7 步：安全护栏

- **受保护路径**（`.git`、`.claude`、`.vscode`、`.husky`、`.bashrc`/`.zshrc`、`.npmrc`、`.mcp.json` 等）：按模式处理——`default`/`acceptEdits` 询问；`plan` 交分类器或询问；`auto` 交分类器；`dontAsk` 拒绝；**`bypassPermissions` 允许**。`permissions.allow` 规则不能预批准受保护路径写入。  
- **关键路径 `rm`/`rmdir`**（文件系统根、顶层目录、家目录、工作目录及其父目录等）：没有任何 allow 规则或 PreToolUse hook 的 `"allow"` 能批准；`default`/`acceptEdits` 询问；`auto` 在终端询问（带 2 分钟倒计时）或交分类器；`dontAsk` 拒绝；**`bypassPermissions` 在终端仍会询问**（除非设置了 `CLAUDE_CODE_EVEN_MORE_DANGEROUSLY_SKIP_PERMISSIONS=1`）。  
- **网络路径读取**（UNC、`/net` 自动挂载）：allow 规则与 hook 的 `"allow"` 都不跳过提示；`dontAsk` 拒绝；`bypassPermissions` 可放行；开启 `permissions.blockReadsOutsideWorkingDirectories` 时，工作目录外的只读 Bash 命令在包括 bypass 在内的所有模式都会提示，且 bypass 下的 unsandboxed retry 也会提示。  
- **跨会话消息防护**：`isolatePeerMachines` 提示与入站消息审批在 `bypassPermissions` 下仍然生效。  
- **目录外硬阻断**：`permissions.blockWritesOutsideWorkingDirectories`（v2.1.314+）在**所有模式（含 bypassPermissions）**下拒绝 `Write`/`Edit`/`NotebookEdit` 写入工作目录之外，但**不限制 shell 命令、MCP 工具或 hooks**。

---

## 教学示意（非源码）：管道编排器

```typescript
// 教学示意（非源码）：七步是教学归纳，不是官方函数或源码结构
type StepResult = "continue" | "deny" | "ask" | "allow";

async function permissionPipeline(req: ToolRequest): Promise<FinalDecision> {
  if (hookBlocked(req)) {
    return finalize("deny", { layer: "pretooluse_hook", reason: "exit_2" });
  }
  if (matchFirst(req, rules.deny)) {
    return finalize("deny", { step: 1, reason: "tool_deny" }); // 任何模式都生效
  }
  if (matchFirst(req, rules.ask)) {
    // 命中即短路：dontAsk 下改为 deny
    return finalize(mode === "dontAsk" ? "deny" : "ask", { step: 2 });
  }
  if (!toolSpecificChecks(req)) {
    // 例如 Bash 复合命令里有未允许的子命令、重定向目标命中 deny
    return finalize("ask", { step: 3, reason: "bash_or_path" });
  }
  if (toolRuntimeReject(req)) {
    return finalize("deny", { step: 4 });
  }
  const allowedByRule = matchFirst(req, rules.allow);
  if (modeRequiresUserPrompt(req, allowedByRule)) {
    return finalize("ask", { step: 5 });
  }
  if (classifierBlocks(req)) {
    return finalize("deny", { step: 6, reason: "classifier_or_no_verdict" });
  }
  if (safetyGuardrails(req)) {
    return finalize(guardrailOutcome(req, mode), { step: 7 });
  }
  return finalize("allow", { step: 7 });
}
```

> 与官方顺序的差异请记住：真实实现中「只读/工作目录内编辑自动批准」位于规则匹配之后、分类器之前；本函数把它并入第 5 步的 `modeRequiresUserPrompt`，只是为了在一张教学模型里讲清七步。

---

## 与六种模式的「交汇点」

模式主要影响 **第 5 步** 以及 **第 6 步**（Auto/Plan 下的分类器）。三个容易记错的事实：

1. **deny 规则永不因模式消失**：`default`、`acceptEdits`、`plan`、`auto`、`dontAsk` 与 **`bypassPermissions`** 下都生效。  
2. **bypassPermissions 跳过的是交互提示**（含受保护路径写入与 allow/ask 的自动批准逻辑），但并不跳过第 1 步 deny、显式 ask 规则、关键路径 `rm`/`rmdir`（终端会提示）、`AskUserQuestion`、PowerShell 无法完全检查的命令、跨会话防护，以及开启 `blockReadsOutsideWorkingDirectories` 后的目录外读取。  
3. **dontAsk 把「询问」变成「拒绝」**：第 2、5、6 步中任何会走向提示的分支，在 dontAsk 下都改为拒绝。

---

## 写入限制在管道中的位置

| 约束 | 典型步骤 | 说明 |
|-----|---------|------|
| 工作目录外写入 | 第 3 步路径检查 | **默认是「请求批准」而非禁止**；`Edit(*)`/`Write(*)` allow 只限工作目录；裸 `Edit`/`Read` 可预批准目录外；`blockWritesOutsideWorkingDirectories` 开启时第 3 步硬拒（任何模式） |
| 受保护路径写入 | 第 7 步护栏 | 按模式：default/acceptEdits 询问、auto 分类器、dontAsk 拒绝、bypass 允许；allow 规则不能预批准 |
| Bash 重定向 / `tee` 目标 | 第 3 步路径检查 | 输出目标比对 Edit 规则、受保护路径与工作目录；输入目标比对 Read 规则；目录外目标默认请求批准 |
| shell 写入边界 | 沙箱层（7.8） | 权限层通过后，若开启沙箱，默认只能写起始目录与临时目录 |

---

## 「命令黑名单」在管道中的位置

| 约束 | 典型步骤 | 说明 |
|-----|---------|------|
| 组织自定义 deny，如 `Bash(curl *)` | 第 1 步 deny | 任何模式（含 bypass）生效；但只匹配字面写法，`/usr/bin/curl`、`sh -c 'curl …'` 可绕开，不是安全边界 |
| auto 分类器默认阻断「下载并执行代码」 | 第 6 步分类器 | 按**类别**判断（如 `curl \| bash`），不是内置的 curl/wget 命令黑名单；只读 HTTP 默认允许 |
| Bash 子命令 / 复合命令 | 第 3 步（并回到第 1/2 步） | 每个子命令都要被允许；任一子命令命中 deny/ask 即生效 |
| 没有内置的 curl/wget 全局禁用 | — | Default/acceptEdits 下作为普通 Bash 命令逐条询问；想硬禁须自行写 deny 规则 |

---

## 小结 Checklist

- [ ] 第 0 层：PreToolUse hook 可在规则前阻断（exit 2 压过 allow），但不能绕过 deny/ask  
- [ ] 第 1 步：deny 最先，硬拒无覆盖，任何模式（含 bypass）都生效  
- [ ] 第 2 步：ask 其次，命中即短路；dontAsk 下拒绝  
- [ ] 第 3 步：Bash 子命令/重定向/tee 与 Edit/Read 路径专项检查  
- [ ] 第 4 步：实现层可拒（符号链接、PowerShell 系统路径、无法完全检查）  
- [ ] 第 5 步：模式驱动用户交互与自动批准  
- [ ] 第 6 步：分类器/服务端复核，无结论即拒绝  
- [ ] 第 7 步：受保护路径、关键路径 rm、网络路径、跨会话护栏——按模式处理，bypass 并非全部放行  

---

## 自测

1. 若 deny 与 allow 同时「匹配」，最终以谁为准？「首次匹配」是按笔记顺序、规则具体程度，还是按 deny → ask → allow 的类别顺序？  
2. 第 6 步与第 5 步的触发条件有何本质不同？（提示：一个由模式决定是否要用户签字，另一个由模型/服务端判断灰色地带）  
3. 预置一条 allow 规则 `Bash(npm test *)`，再注册一个对 `npm test` 执行 exit 2 的 PreToolUse hook，结果如何？如果 hook 返回 `"allow"`、同时又有一条 `deny: ["Bash(npm *)"]` 呢？  
4. 为什么说「安全护栏放在最后一步」不等于「bypass 下护栏都跳过」？请各举一个在 bypass 下仍生效的例子。

---

## 与相邻章节映射

| 步骤 / 主题 | 深入阅读 |
|:---:|---------|
| 0 Hooks 决策 | [16.2 PreToolUse](../part16-hooks-skills-plugins/02-pre-tool-use.md) |
| 3 Bash / 重定向 | [7.7](./07-bash-ast.md)、[6.4 Bash 工具](../part06-tool-system/04-bash-tool.md) |
| 3–4 工具元数据 fail-closed | [6.10 Fail-closed](../part06-tool-system/10-fail-closed.md) |
| 5 模式语义 | [7.2](./02-six-modes.md)、[7.3](./03-basic-modes.md)、[7.4](./04-auto-mode.md)、[7.5](./05-advanced-modes.md) |
| 6 分类器 | [7.4](./04-auto-mode.md) |
| 7 沙箱与护栏 | [7.8](./08-sandbox.md)、[7.9](./09-fail-closed.md) |
| 规则维护与真实 JSON | [7.10](./10-practice.md) |
| 动手实现 | [Lab 3 权限守卫](../part19-labs/03-permissions.md) |
| 权限模型在系统中的位置 | [4.12 协作全景图](../part04-queryengine/12-ecosystem.md) |

---

*上一篇：[7.5 高级模式](./05-advanced-modes.md) · 下一篇：[7.7 Bash AST](./07-bash-ast.md)*
