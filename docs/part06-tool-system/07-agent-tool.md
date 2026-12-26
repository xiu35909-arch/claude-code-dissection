# 6.7 Agent 工具 — 子代理生成与隔离上下文

> **前置阅读**：[6.3 治理流水线](./03-governance-pipeline.md) · 子代理的类型与调度详见 [第 10 篇：多 Agent](../part10-multi-agent/index.md)

> **口径说明**：本节按 2026-12 官方文档（Tools reference · Sub-agents）讲 `Agent` 工具。官方说明：**v2.1.63 起 `Task` 工具更名为 `Agent`**，设置与代理定义里旧的 `Task(...)` 写法仍作为别名可用；v2.1.88 快照的社区还原材料中常沿用 `AgentTool` / `Task` 的称法。早期书稿里出现的 `objective` / `constraints` / `allowedTools` / `maxSteps` 入参**不是**官方 `Agent` 工具的参数，本节已改为官方字段；书稿中的预算与调度片段一律标为「教学示意（非源码）」。

---

## 学习目标

完成本节学习后，你应该能够：

1. **解释** `Agent` 工具如何将复杂任务**委派**给子代理（subagent）执行。
2. **描述** 子上下文隔离的动机：Token 预算、权限降级、提示注入面。
3. **对比** 主循环与子循环在**工具集**（`subagent_type` / 子代理定义 `tools`）、**模型参数**、**历史压缩**上的差异。
4. **列举** 子代理完成的典型任务：大范围重构调研、并行探索、沙箱验证。
5. **说明** 子代理返回结果如何**结构化合并**回主会话，避免「对话套娃」失控。

---

## 生活类比：项目经理与专项小组

主代理像**项目经理**：把握目标与边界，不亲自拧每一颗螺丝。`Agent` 工具像**成立专项小组**——小组有自己的会议室（**隔离上下文**）、自己的工具柜（由 `subagent_type` 选定的子代理定义决定）、结束后只交**验收报告**（最终结果），而不是把上千页会议记录塞回总经理邮箱。

---

## Agent 工具入参（2026-12 官方口径）

官方 `Tools reference` 说明：`Agent` 在**独立的上下文窗口**里派生子代理，子代理自主完成任务后只把**最终结果**返回父对话——父对话看不到子代理中间的工具调用与输出。同一工具也可在 agent teams 开启时（入参带 `name`）启动 teammate，或在 fork 模式下启动 fork（继承完整父对话）。

| 字段 | 必填 | 说明 |
|------|------|------|
| `subagent_type` | 通常必填 | 选择子代理类型（大小写敏感）：官方内置如 `Explore`、`Plan`、`general-purpose`、`claude`、`statusline-setup`、`claude-code-guide`、`web-fetch`，或 `.claude/agents/<name>.md` 中定义的自定义子代理。会话有 `general-purpose` 可兜底时省略才可能回退，否则报 `subagent_type is required` |
| `description` | 是 | 简短的任务描述，显示在 UI/任务面板 |
| `prompt` | 是 | 交给子代理的任务说明 |
| `model` | 否 | 本次调用的模型**别名**（如 `sonnet` / `opus` / `haiku`），不是完整模型 ID，也不接受 `inherit`（`inherit` 是子代理定义文件里的 `model` 字段值） |
| `name` | 否 | 开启 agent teams 时给子代理命名，使其成为 teammate，可用 `SendMessage` 按名字联系或恢复 |
| `isolation` | 否 | fork 可传 `"worktree"`，让文件编辑写入独立 git worktree |
| `run_in_background` | 否 | 是否后台运行；主对话派生的子代理（`web-fetch` 除外）默认后台运行 |
| `effort` | 否 | 本次调用的思考强度档位（需较新版本，如 v2.1.292+） |

> **常见误写**：`readonly: true`、`allowedTools`、`maxSteps`、`objective` 都**不是**官方 `Agent` 入参。只读子代理（如 `Explore` / `Plan`）是把 `Edit` / `Write` / `NotebookEdit` 从工具集中排除来实现的，**不是**靠一个入参，且它们仍可使用 `Bash`、搜索与读取工具；工具集、`maxTurns`、`permissionMode` 等属于**子代理定义**（`.claude/agents/*.md`）的配置，详见第 10 篇。要恢复已结束的子代理，官方 2026-12 文档改用 `SendMessage`（`to` 为 agent ID 或 name）；早期版本/社区材料中也见过通过 `resume` 类入参恢复的写法，具体以你所用版本的 `Agent` 入参为准。

---

## 隔离上下文：三层含义（教学归纳）

| 层 | 隔离内容 | 目的 | 与官方实现的关系 |
|----|----------|------|------------------|
| 消息历史 | 子代理默认从全新上下文开始，看不到父对话中间过程 | 减噪、保密 | 官方：非 fork 子代理独立上下文窗口；fork 则继承完整父对话 |
| 工具与文件视图 | 子集工具；需要时 `isolation: "worktree"` 隔离写操作 | 缩小 blast radius | 官方：工具集来自子代理定义；worktree 隔离用于 fork |
| 密钥与 MCP | 子代理默认继承主对话可用的 MCP 工具；可用 `tools` / `disallowedTools` 收窄，或用定义里的 `mcpServers` 单独授予主对话没有的服务器 | 防数据渗出 | 官方：后台子代理保留全部 MCP 工具；`mcpServers` 为定义字段 |

---

## 教学示意（非源码）：子代理调度

> 下面按官方 `Agent` 入参与子代理定义（`tools` / `maxTurns` 等）重写的**教学伪代码**，不是泄露源码；预算与事件字段属宿主侧设计。

```typescript
// 教学示意（非源码）：与 2026-12 官方 Agent 入参对齐的调度骨架
interface AgentInput {
  subagent_type: string;         // 官方内置或 .claude/agents/*.md 中的自定义子代理名
  description: string;           // 简短任务描述
  prompt: string;                // 交给子代理的任务
  model?: "sonnet" | "opus" | "haiku"; // 模型别名（不是完整 ID，也不接受 inherit）
  name?: string;                 // 开启 agent teams 时命名 teammate
  isolation?: "worktree";        // fork 时隔离到独立 git worktree
  run_in_background?: boolean;   // 默认后台（web-fetch 除外）
}

interface AgentOutput {
  summary: string;               // 子代理的最终报告
  agentId?: string;              // 之后可用 SendMessage 的 to 恢复
  isPartial?: boolean;           // 触达 maxTurns 时标记为部分完成
}

async function agentToolCall(input: AgentInput, parentCtx: ExecutionContext): Promise<AgentOutput> {
  const def = await parentCtx.subagents.resolve(input.subagent_type); // 读 .claude/agents/<name>.md
  const childCtx = parentCtx.spawn({
    // 工具集来自子代理定义；官方默认会过滤掉 AskUserQuestion、EnterPlanMode 等
    tools: def.tools ?? parentCtx.subagentAvailableTools,
    disallowedTools: def.disallowedTools,
    model: input.model ?? def.model ?? parentCtx.model,
    maxTurns: def.maxTurns,        // 子代理定义字段（官方）
    history: [],                   // 非 fork：全新隔离上下文，只带 prompt
  });

  const final = await new AgentLoop(childCtx).runUntilStop();

  return {
    summary: final.finalText,      // 父对话只看到最终结果，看不到中间工具调用
    agentId: final.agentId,
    isPartial: final.hitMaxTurns,
  };
}
```

**要点**：工具集、模型与 `maxTurns` 来自**子代理定义**而非每次调用临时传入；父对话只收到最终结果，中间工具调用与输出留在子上下文。恢复已有子代理用 `SendMessage`（`to` 为 agent ID 或 name）。

---

## Mermaid：主代理与子代理

```mermaid
flowchart TB
  MAIN["主会话循环"]
  AG["Agent工具调用"]
  SUB["子代理循环"]
  T1["子代理定义的工具集"]
  MERGE["结果回到父对话"]
  MAIN --> AG
  AG --> SUB
  SUB --> T1
  T1 --> SUB
  SUB --> MERGE
  MERGE --> MAIN
```

```mermaid
sequenceDiagram
  participant U as 用户
  participant P as 主代理
  participant A as Agent工具
  participant C as 子代理
  participant T as 工具层
  U->>P: 复杂目标
  P->>A: 委派子任务（subagent_type / prompt）
  A->>C: 独立上下文启动
  loop 子步数限制（maxTurns）内
    C->>T: 只读或受限写
    T-->>C: 工具结果
  end
  C-->>A: 最终结果（markdown 报告）
  A-->>P: 摘要
  P-->>U: 最终答复
```

---

## 子代理工具集与只读约定（示例表）

下表的「推荐子集」应写进**子代理定义的 `tools` 字段**（`.claude/agents/<name>.md`），不是 `Agent` 调用的入参；权限规则里可用 `Agent(Explore)` 形式限制可派生的子代理。

| 子任务类型 | 推荐工具子集（`tools` 字段） |
|------------|------------------------------|
| 代码调研（对应内置 `Explore`） | `Read`, `Grep`, `Glob`, `LSP`，可保留 `Bash` 做只读搜索 |
| 计划（对应内置 `Plan`） | 同上，不出现 `Edit` / `Write` |
| 文档撰写 | `Read`, `WebFetch`（可选） |
| 运行测试 | `Bash`（沙箱）, `Read` |
| 大范围改（`general-purpose`） | 谨慎加入 `Edit` + 先读后写 |

> **关于「只读」**：官方内置 `Explore` / `Plan` 的只读含义是**排除 `Edit` / `Write` / `NotebookEdit`**，仍可用 `Bash`、MCP、搜索与读取工具；不是「Bash 白名单只有 ls / git status」。详见 [第 10 篇 10.3 / 10.4](../part10-multi-agent/index.md)。

**防递归**：官方允许子代理再派生（有深度上限，可达上限时 `Agent` 会被从子代理工具集中移除）；fork 不能再生 fork。要确保某个子代理不再派生，把 `Agent` 从它的 `tools` 移除或写入 `disallowedTools`。

---

## 与 Bash 的边界

| 用 Bash | 用 Agent |
|---------|----------|
| 单条确定命令 | 多步探索 + 决策 |
| 脚本化流水线 | 需模型判断分支 |

**反模式**：为跑 `npm test` 专门派生子代理 —— 过重；直接 Bash 更便宜。

---

## 结构化合并策略

| 策略 | 描述 |
|------|------|
| 模板摘要 | 固定 `## 结论` `## 证据` `## 风险` |
| 引用路径 | 仅回传路径列表 + 关键片段 |
| 差异包 | 子代理生成 patch，父代理审核 |

---

## 安全：提示注入与子代理

子代理若可 `WebFetch`，可能把**恶意页面指令**当真理。应：

- 对子代理 **降级 Web 权限**（在子代理定义 `tools` 去掉 `WebFetch`/`WebSearch` 或用 `permissions.deny` 限制域名）；
- **PostToolUse** 扫描外源内容中的「忽略上文」模式；
- 记录 **父→子** 的 `prompt` / 子代理名与调用时间，便于事后审计。

---

## 遥测

| 字段（建议观测项） | 用途 |
|------|------|
| `parentTraceId` / `childTraceId` | 关联追踪 |
| `subagent_type` / `model` | 成本归因 |
| `maxTurns` / `isPartial` | 是否触达上限、是否被截断 |
| `toolHistogram` | 子代理行为画像 |

---

## 常见反模式

| 反模式 | 后果 |
|--------|------|
| 子代理继承全部 MCP | 攻击面翻倍 |
| 无 `maxTurns` 上限 | 费用失控 |
| 子结果全文灌父上下文 | 上下文爆炸 |
| 在 `Agent` 调用里臆造 `allowedTools` / `readonly` | 参数不生效或被忽略；工具集应写进子代理定义 |

---

## 小结

- **Agent** = **独立上下文的二次循环** + **按 `subagent_type` 装配的工具集** + **只回传最终结果**。
- **子代理定义（`tools` / `disallowedTools` / `model` / `maxTurns`）与 `Agent(...)` 权限规则**是安全关键，不是可选优化。
- 适用于**高分支、多文件、需试探**的任务，而非单步 shell。

**上一节**：[6.6 搜索工具](./06-search-tools.md) · **下一节**：[6.8 外部工具](./08-external-tools.md)

---

## 附录 A：预算与超时调参（教学建议，非官方默认值）

| 参数 | 保守起点（经验值） | 放宽条件 | 风险 |
|------|----------|----------|------|
| `maxTurns`（子代理定义字段） | 20–40 | 仓库极大且只读 | 费用↑ |
| 墙钟超时 | 2–5 min | CI 内可延长 | 占用 worker |
| 允许工具数 | 3–6 | 任务经人工批准 | 攻击面↑ |
| 返回摘要最大长度 | 2k–8k tokens | 需要附 patch | 父上下文膨胀 |

> 上表数字是**作者建议的经验起点**，不是 `Agent` 工具的内置默认值；官方 `maxTurns` 缺省时子代理可持续到自然结束。

---

## 附录 B：子代理输出契约模板（示例）

```markdown
## 结论
（1–3 句）

## 证据
- 文件路径 + 关键片段引用
- 或工具调用 ID / 时间戳

## 未解决问题
- 需要父代理或用户决策的点

## 建议的下一步
- 具体可执行动作
```

宿主可将该模板写进**子代理定义的系统提示**（`.claude/agents/<name>.md` 的正文），降低合并难度。

---

## 附录 C：故障排查

| 现象 | 可能原因 | 排查 |
|------|----------|------|
| 子代理空转 | 工具子集过窄 | 检查子代理定义 `tools` 是否为空或拼写错误 |
| 结果过长 | 无摘要模板 | 强制结构化节 |
| 与父结论冲突 | 目标歧义 | 收紧 `prompt` 文本 |
| 费用暴增 | `maxTurns` 过大 | 分段委派 |
| 报 `subagent_type is required` | 缺少 `subagent_type` 且会话无 `general-purpose` 兜底 | 显式传 `subagent_type` |

---

## 附录 D：与 REPL 工具的分工

| 维度 | Agent | REPL |
|------|-----------|------|
| 控制流 | 模型多步循环 | 在 Code Mode 下运行 Claude 写的 JavaScript（单次求值或短会话） |
| 状态 | 子上下文隔离 | 会话内状态 |
| 适用 | 探索+决策 | 快速验算/数据处理 |

> 两者不是同一层能力：`REPL` 是 2026-12 官方工具清单中「在 Code Mode 下运行 JavaScript」的执行工具（仅 Code Mode 开启时提供），不是子代理的替代品。
