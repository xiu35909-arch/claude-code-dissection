# 10.2 六类 Agent 角色全图（官方内置 vs 协作模式）

> **系列**：拆解 Claude Code · 第 10 篇

> **口径说明**：本节把三类东西放在同一张图里：① **官方内置子代理**（`Explore`、`Plan`、`general-purpose`，以及 `claude`、`statusline-setup`、`claude-code-guide`、`web-fetch` 等助手）；② **用户自定义子代理**（`.claude/agents/<name>.md`）；③ **作者提炼的协作模式**（Coordinator / Worker / Verification，是教学角色，不是官方 `subagent_type`）。表中逐行标注依据；官方口径以 https://code.claude.com/docs/en/sub-agents （2026-12）为准。

---

## 学习目标

1. **说出**官方内置子代理的名称及其**主要职责**。
2. **对照表格**说明每个角色在**文件系统**、**Bash**、**再派生子代理**上的能力边界，并区分官方事实与教学设定。
3. **解释**为何 **Explore / Plan** 属于只读工具集，以及 **Verification** 为何要与写代码路径隔离。
4. **选择**正确类型：内置名（大小写敏感）或 `.claude/agents/` 自定义名，避免「用 Plan 去改代码」这类错配。

---

## 生活类比：剧组分工

一部电影需要：采景员（**Explore**，只看不拆景）、编剧统筹（**Plan**，写分镜不动摄影机）、执行导演（**Coordinator**，调度协调）、场工搬运搭景（**Worker**）、独立质检员（**Verification**，专找穿帮）、以及什么都能干一点的**通用演员**（**general-purpose**）。没人会要求采景员当场改搭建——那是**职责越界**。

---

## 六角色一览图

```mermaid
mindmap
  root((Claude Code<br/>子代理与协作角色<br/>教学分类))
    官方内置 general-purpose
    官方内置 Explore 只读
    官方内置 Plan 只读
    教学角色 Verification 自定义
    教学角色 Worker 自定义或 general-purpose
    主会话模式 Coordinator 非子代理
```

```mermaid
flowchart LR
  subgraph readOnly [只读双雄 官方内置]
    E[Explore]
    P[Plan]
  end
  subgraph mutate [可改可执行]
    G[general-purpose 官方内置]
    W[Worker 教学角色]
    C[Coordinator 主会话模式]
  end
  subgraph verify [验证专精 教学角色]
    V[Verification]
  end
  readOnly -->|调研结论| C
  mutate -->|实现| V
  V -->|PASS/FAIL/PARTIAL| C
```

```mermaid
flowchart TB
  U[用户目标] --> M[主 Agent 选型]
  M -->|宽搜代码库| E2["Explore（内置）"]
  M -->|方案/风险/阶段| P2["Plan（内置）"]
  M -->|综合实现| G2["general-purpose（内置）"]
  M -->|被明确派工| W2["Worker（自定义或 general-purpose）"]
  M -->|自身进入调度模式| C2["Coordinator（非子代理）"]
  M -->|Try to break it| V2["Verification（自定义 verifier）"]
```

---

## 总表：角色 × 能力 × 限制

| 角色 | 标识（`subagent_type` 或模式） | 依据 | 核心职责 | 文件创建/修改/移动 | Bash | 能否再派生子代理 |
|------|------------------------------|------|----------|-------------------|------|------------------|
| 通用 Agent | `general-purpose` | 官方内置 | 研究、实现、执行多步任务 | 可（继承子代理可用工具） | 较宽 | 默认可以（最多三层，见 10.9；本书建议扁平） |
| Explore 探索 | `Explore` | 官方内置 | 快速定位文件、符号、调用链 | **不可**（工具集不含 `Edit`/`Write`/`NotebookEdit`） | **可用**（含 Bash 与 MCP 工具；应约定只读命令） | 默认可以（建议在自定义代理中省略 `Agent`） |
| Plan 规划 | `Plan` | 官方内置 | 设计方案、阶段划分、风险清单 | **不可**（同 Explore） | **可用**（同 Explore） | 默认可以（建议同上） |
| Verification 验证 | 无常驻内置；建议在 `.claude/agents/verifier.md` 自定义（假设名 `verifier`） | 教学角色 | Build/Test/Lint、对抗探测、判决 | 按自定义 `tools` 设定（建议只读 + 执行） | 测试、curl、自动化脚本等 | 建议禁止（`tools` 中省略 `Agent`） |
| Coordinator 协调器 | **不是** `subagent_type`；主会话的调度模式。据社区对 v2.1.88 快照的还原，内部曾见 Coordinator 模式（未经官方确认） | 教学角色 / 主会话模式 | 拆分阶段、并行/串行派工、汇总 | 可调度他人改；自身亦可直接改 | 调度为主 | 它是父会话本身，不存在「子会话里再当 Coordinator」 |
| Worker 工人 | 用 `general-purpose`，或自定义 `.claude/agents/worker.md` | 教学角色 | **被指派**的具体活：搜/改/跑 | 按派工范围（由 `tools` 与 prompt 约束） | 任务相关命令 | 建议禁止（prompt 约定；可在 `tools` 省略 `Agent`） |

> **注意**：上表是**教学抽象**。官方内置子代理的完整清单与工具集以 2026-12 官方文档为准；内置的 `Explore` / `Plan` 也可被同名的用户/项目子代理覆盖（例如定义 `Explore` 并设 `model: haiku` 以降低成本）。

### 附：其余官方内置助手

| 官方内置助手 | 模型（2026-12） | 何时使用 |
|--------------|------------------|----------|
| `claude` | 无固定模型，按子代理模型顺序解析 | 任务不匹配更专门的代理时的兜底；也是后台会话的默认代理 |
| `statusline-setup` | Sonnet | 运行 `/statusline` 配置状态栏时 |
| `claude-code-guide` | Haiku（不可用时跟随会话模型） | 询问 Claude Code 功能问题时 |
| `web-fetch` | Haiku（不可用时跟随发起会话的模型） | 在启用该子代理的会话中读取网页时 |

---

## 各角色详解（简明版）

### 1. 通用 Agent（`general-purpose`）

- **定位**：官方内置的「全能型」子代理，适合**中等复杂度**、需要「边探索边动手」的任务。
- **适用**：单路径功能开发、重构局部模块、联调脚本。
- **风险**：若任务含糊，容易与主 Agent **重复劳动**；应配合 10.6 的**明确派工**。

**调用示意（2026-12 官方 `Agent` 入参口径）**：

```json
{
  "tool": "Agent",
  "subagent_type": "general-purpose",
  "description": "实现订单取消 API",
  "prompt": "在 services/order/cancel.go 第 40-95 行附近实现…（须含验收标准）"
}
```

> `Task` 是旧称（[6.7](../part06-tool-system/07-agent-tool.md) 注明 v2.1.63 起由 `Task` 更名为 `Agent`）；旧稿中的 `generalPurpose` 不是官方枚举值，官方写法是 `general-purpose`。

---

### 2. Explore 探索（`Explore` · 只读工具集）

- **定位**：**代码库 GPS**，不负责落地修改。
- **工具集边界**：官方说明 Explore **含 `Bash` 与 MCP 工具，排除 `Edit`、`Write`、`NotebookEdit`**。因此它不能创建/修改文件，但**不是**「Bash 只允许 `ls` / `git status`」——官方没有这种两命令白名单；只读命令应通过任务说明或自定义代理的 prompt 约定。
- **典型产出**：受影响文件列表、相关符号、目录结构、Git 状态摘要。
- 调用 Explore 时 Claude 会指定彻底程度：quick / medium / very thorough。

---

### 3. Plan 规划（`Plan` · 只读工具集）

- **定位**：**调研与方案**，强调「**想清楚再动手**」。
- **工具集边界**：与 Explore 同类：含 `Bash` 与 MCP 工具，排除 `Edit`、`Write`、`NotebookEdit`；不会改文件，但 Bash 可用，靠纪律约束只做只读操作。
- **典型产出**：分阶段计划、风险、回滚策略、测试清单。
- 官方 Plan 主要用于 plan mode 中设计实现方案，也支持通过 `subagent_type: "Plan"` 显式调用。

---

### 4. Verification 验证（教学角色，自定义 `verifier`）

- **定位**：**Try to break it** 的独立裁判。
- **核心**：**严禁**只看代码；**必须**跑可执行检查（Build/Test/Lint）；前端项目可用浏览器自动化，后端可用 **curl**；**adversarial probes**——按项目类型选用，见 10.7。
- **输出**：**PASS / FAIL / PARTIAL**；与写代码 Agent **利益隔离**（10.7）。
- **落地**：官方没有 `verification` 这个内建 `subagent_type`。在 `.claude/agents/verifier.md` 定义自定义子代理（`tools: Read, Grep, Bash`，不含写工具），或另起一次独立的 `general-purpose` 调用；配置示例见 10.7。

---

### 5. Coordinator 协调器（教学角色 / 主会话模式）

- **定位**：主 Agent 进入 **项目经理** 模式：拆阶段、派并行/串行 Worker。
- **典型模式**：Phase 1 三只 Worker 并行搜索 → Phase 3 按文件相交关系决定并行或**串行**（10.5）。
- **不是子代理**：不存在 `subagent_type: "coordinator"`；Coordinator 是**主会话**的调度角色（v2.1.88 社区还原中的 `COORDINATOR_MODE` 说法未经官方确认）。

---

### 6. Worker 工人（教学角色）

- **定位**：**被派出的执行者**，不是经理；通常用 `general-purpose` 或自定义 `.claude/agents/worker.md` 承担。
- **角色提示词**：不要向用户/父级**反复提问**；**直接工具干活**；**不要再派生子代理**（10.6、10.9）。
- **输入**：必须是**可执行**说明：路径、行号、期望行为、完成定义。

---

## 自定义子代理：`.claude/agents/<name>.md`

官方推荐把反复使用的角色沉淀成**自定义子代理**：Markdown 文件 + YAML frontmatter，正文即子代理的系统提示。项目级放在 `.claude/agents/`，用户级放在 `~/.claude/agents/`（也可用 `--agents` JSON 或插件提供）。

```markdown
---
name: verifier
description: 独立验证实现结果，运行测试与对抗性探测并给出 PASS/FAIL/PARTIAL 判决
tools: Read, Grep, Bash
model: sonnet
---

你是独立验证者。Try to break it：禁止只读代码就下结论；
所有判决必须附可复现命令与输出摘要。不要修改被验证的代码。
```

常用 frontmatter 字段（2026-12 官方）：`name`、`description`（必填）、`tools`、`disallowedTools`、`model`（`sonnet` / `opus` / `haiku` / `fable` / 完整模型 ID / `inherit`）、`permissionMode`、`maxTurns`、`skills`、`mcpServers`、`hooks`、`memory`、`effort`、`background`、`omitClaudeMd`、`isolation`（`worktree`）等。

使用方式：

- 自然语言点名：「用 verifier 子代理检查这份改动」；或 `@agent-verifier` 提及。
- `claude --agent verifier` 让整个会话以该子代理的系统提示与工具限制运行。
- `tools` 只列 `Read, Grep, Bash` 即可得到只读+执行的验证角色；`tools` 中省略 `Agent` 即禁止它再派生。
- `/agents` 在当前版本只打印提醒（让 Claude 创建或直接编辑 `.claude/agents/`）；v2.1.197 及更早版本才有交互式向导。
- 续跑已结束的子代理：官方 2026-12 用 `SendMessage`（`to` 为 agent ID 或 name）；旧资料中的 `resume` 入参以你所用版本为准。
- 后台运行：主会话派生的子代理（`web-fetch` 除外）默认在后台运行；`/tasks` 查看与管理。

> 官方文档：https://code.claude.com/docs/en/sub-agents ；agent teams 见 https://code.claude.com/docs/en/agent-teams

---

## 角色选择决策表

| 用户/主 Agent 的意图 | 首选 | 次选 |
|----------------------|------|------|
| 「这仓库里谁调用了 X？」 | `Explore` | `general-purpose` |
| 「给我三期迭代方案和风险」 | `Plan` | 主 Agent 自规划（小任务） |
| 「实现并自测」 | `general-purpose` 或自定义 `worker` + 末尾独立 `verifier` | `general-purpose` 单次完成 |
| 「专门挑刺、跑 CI 等价物」 | 自定义 `verifier` 子代理 | 外部 CI |
| 「大型改造分阶段推进」 | 主 Agent 进入 Coordinator 调度模式 | 主 Agent 强自制 |

---

## 调用示意：只读由子代理工具集决定，而非 schema 字段

```json
{
  "tool": "Agent",
  "subagent_type": "Explore",
  "description": "定位 payment 引用",
  "prompt": "只读搜索：列出所有引用 payment.Service 的 Go 文件路径；只运行 git status、ls、rg 等只读命令…"
}
```

```json
{
  "tool": "Agent",
  "subagent_type": "Plan",
  "description": "规划缓存迁移",
  "prompt": "阅读目录结构与接口定义，输出三阶段迁移计划；不得修改任何文件…"
}
```

> 旧稿的 `readonly: true` **不是**官方 `Agent` 入参；只读来自 `Explore` / `Plan` 的工具集（不含 `Edit` / `Write` / `NotebookEdit`），或来自自定义子代理的 `tools` frontmatter。`Bash` 仍可用，因此任务说明里要写明只跑只读命令。

---

## 错误配型示例（反模式）

| 反模式 | 为何糟糕 | 应改为 |
|--------|----------|--------|
| Plan 里写「顺便改掉这个 Bug」 | 违反只读职责（Plan 也没有写工具） | Worker / general-purpose + 明确行号 |
| Explore 里要求「重构 utils」 | Explore 不能改文件 | 先 Explore 列点，再派 Worker |
| Verification 与 Worker 同上下文合并 | 利益不隔离 | 分两次 Agent 调用，Verification 独立 |
| Worker 收到「基于发现修」 | 指令模糊（10.6） | 父 Agent 先合并 Explore 输出 |
| 调用写 `subagent_type: "explore"`（小写） | 官方枚举大小写敏感 | 写 `Explore` |

---

## 与 Agent 工具的关系（复习）

```mermaid
sequenceDiagram
  participant P as 父 Agent
  participant A as Agent 工具
  participant S as 子代理系统提示
  P->>A: subagent_type + prompt
  A->>S: 注入子代理定义的约束
  S-->>P: 最终结果（蒸馏摘要）
```

**子代理独立上下文**：每个 `Agent` 调用启动一个新的子代理实例（fork 除外），父会话只保留结果摘要；需要续跑时用 `SendMessage` 恢复原实例（官方 2026-12）。

---

## 安全与合规视角

| 维度 | Explore/Plan | Worker / general-purpose |
|------|--------------|--------------------------|
| 误删文件风险 | 低（工具集不含写文件工具；但 Bash 仍能写文件，需约定） | 需代码审查与测试 |
| 秘密泄露 | 仍可能打印环境变量 | 同左；Verification 日志需脱敏 |
| 供应链 | 只读降低篡改 | 修改依赖需额外门禁 |

---

## 小结

- **六类角色**覆盖 **搜、想、干、验、调度、通用** 全链路；其中只有 **`general-purpose`、`Explore`、`Plan`** 是官方内置子代理（另有若干内置助手），**Coordinator / Worker / Verification 是教学角色**。
- **Explore + Plan** = 只读工具集（不含写文件工具），**Bash 仍可用**，靠约定只做只读命令。
- **Verification** = 外部化质检，**PASS/FAIL/PARTIAL**；落地为自定义 `verifier` 子代理。
- **Worker** = 派工执行体，配合**反偷懒**与**扁平派工**使用。

---

## 自测

1. 官方内置子代理有哪些？为何 Coordinator 不能写成 `subagent_type`？  
2. Explore 与 Explore 的「只读」在工具层如何实现？Bash 是否被禁用？  
3. Verification 与「写代码子代理」为何要**利益隔离**？

<details>
<summary>参考答案</summary>

1. 核心三个：`Explore`、`Plan`、`general-purpose`；另有 `claude`、`statusline-setup`、`claude-code-guide`、`web-fetch`。Coordinator 是主会话的调度模式（教学角色），不是子代理类型；v2.1.88 社区还原中的 Coordinator 模式未经官方确认。  
2. 工具集排除 `Edit` / `Write` / `NotebookEdit`，但保留 `Bash` 与 MCP 工具；所以不是「Bash 禁用」或「Bash 白名单只有 ls / git status」，而是靠 prompt 约定只跑无副作用命令。  
3. 实现者有确认偏误，容易「看自己代码顺眼」；独立会话 + 独立系统提示 + 命令输出为证据，才能让 PASS 可辩护。

</details>

---

*上一节：[10.1 蜂群作战](./index.md) · 下一节：[10.3 Explore](./03-explore-agent.md)*
