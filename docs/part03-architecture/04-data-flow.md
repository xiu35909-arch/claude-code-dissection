# 3.4 数据流全景：从一句话到工具执行再回环

## 学习目标

完成本节后，你将能够：

1. 画出 **用户输入 → 系统提示词 → API → 流式响应 → tool 执行 → 结果回注 → 下一回合** 的闭环
2. 解释「流式」为何同时服务 **体验**（逐字显示）与 **协议**（提前解析 tool 片段）
3. 区分 **模型侧消息** 与 **本地侧状态**（会话、权限、压缩上下文）
4. 将数据流与 `tools/`、`services/`、`coordinator/` 的职责对齐

---

## 3.4.1 生活类比：急诊分诊台

你把症状告诉分诊护士（**用户输入**），护士整理成病历摘要（**系统提示词 + 上下文**），医生思考并开检查单（**模型 + tool_use**），检验科出结果（**工具执行**），医生再根据结果决定下一步（**下一回合**）。**这不是线性流水线**，而是 **带反馈的循环**。

---

## 3.4.2 主循环数据流（总图）

```mermaid
flowchart LR
  IN["用户输入"] --> CTX["上下文装配"]
  CTX --> SYS["系统提示词合并"]
  SYS --> API["模型 API 请求"]
  API --> STREAM["流式响应"]
  STREAM --> PARSE["增量解析"]
  PARSE --> DEC{"需要工具?"}
  DEC -->|是| EXEC["工具执行管线"]
  EXEC --> FEED["结果反馈消息"]
  FEED --> CTX
  DEC -->|否| OUT["回复用户 / 结束本回合"]
  OUT --> IN
```

> **对应关系**：上图是教学归纳的通用闭环；「消息准备 → 调 API → 收集 tool_use → 执行 → 终止判定」的细化版本见第 4 篇 [4.2 八步循环流程图](../part04-queryengine/02-eight-steps.md)（同样标注为教学归纳，不是源码里编号 1–8 的步骤）。两处的阶段划分可以互相对照，不必当成两套流程。

---

## 3.4.3 序列图：完整回合（教学版）

下列序列图刻意 **略去** 具体类名，突出 **数据如何流动**：

```mermaid
sequenceDiagram
  participant U as User
  participant UI as TerminalUI
  participant OR as Orchestrator
  participant CTX as ContextBuilder
  participant API as ModelAPI
  participant STR as StreamParser
  participant TL as ToolLayer
  participant FS as Workspace

  U->>UI: 自然语言指令
  UI->>OR: 提交消息
  OR->>CTX: 收集会话/仓库/权限策略
  CTX->>OR: messages + system
  OR->>API: 发起补全/消息请求
  API-->>STR: SSE 或分块流
  STR-->>UI: token 增量渲染
  STR->>OR: tool_calls 完成事件
  OR->>TL: 校验权限 + 派发工具
  TL->>FS: 读/写/执行
  FS-->>TL: stdout / diff / 结果
  TL-->>OR: tool_result 消息
  OR->>CTX: 注入结果
  OR->>API: 下一回合请求
```

---

## 3.4.4 系统提示词与上下文：「模型看到的宇宙」

| 组成部分 | 典型内容 | 本地来源（概念） |
|----------|----------|------------------|
| **系统提示词** | 行为约束、工具说明格式、安全策略摘要 | 模板 + 动态拼接（作为独立的 `system` 参数，不在 `messages[]` 里） |
| **对话历史** | user/assistant/tool 消息序列 | 会话存储 |
| **仓库元数据** | 路径、Git 状态摘要、项目结构提示 | 启动预取 + 工具 |
| **压缩/摘要** | 过长历史的摘要块 | 客户端压缩（调用模型生成结构化摘要后写回 messages，见第 8 篇） |

```mermaid
graph TB
  subgraph build["上下文构建"]
    H["历史消息"]
    P["项目与 Git 摘要"]
    R["权限与模式提示"]
    T["工具 schema 摘要"]
  end

  M["合并为 model input"]

  H --> M
  P --> M
  R --> M
  T --> M
```

**关键直觉**：模型 **不直接看到你的硬盘**；它看到的是 **你允许进入提示词的文本与结构化 tool 结果**。这就是安全与隐私的 **第一道闸门**（后续还有权限与确认）。

---

## 3.4.5 流式响应：为什么不是「等整包 JSON」？

1. **体验**：终端 UI 可以 **逐 token 渲染**，降低体感延迟。
2. **协议**：在 Anthropic Messages 流式响应中，工具的入参以 `input_json_delta` 分片到达，解析器需 **增量状态机** 拼接后再校验。
3. **中断**：用户可取消或限流，流式更易协作 **取消令牌**。

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Streaming: 首字节到达
  Streaming --> Streaming: delta
  Streaming --> ToolReady: tool 片段闭合
  ToolReady --> Idle: 执行完毕
  Streaming --> Done: 无工具
  Done --> [*]
```

---

## 3.4.6 工具执行管线：从 `tool_use` 到真实副作用

```mermaid
flowchart TB
  TC["tool_use（工具名 + 入参 JSON）"] --> PRE["PreToolUse hooks（可修改入参 / allow·deny·ask）"]
  PRE --> VAL["参数校验 / 工具级检查（含 Bash 命令分析）"]
  VAL --> PERM["权限判定：deny / ask / allow 规则 + 自动分类器"]
  PERM -->|deny| DENY["拒绝 + 说明回注模型"]
  PERM -->|ask| ASK["用户确认（选项菜单）"]
  PERM -->|allow| RUN
  ASK -->|允许| RUN["执行器（必要时叠加沙箱）"]
  ASK -->|拒绝| DENY
  RUN --> POST["PostToolUse hooks"]
  POST --> LOG["日志 / 遥测"]
  POST --> RES["tool_result（含 is_error）"]
  RES --> HIST["写回消息历史"]
```

> **两条边界**：权限判定的内部展开（规则匹配 → 工具检查 → 分类器 → 用户确认）见第 7 篇 [7.6 七步权限评估管道](../part07-permissions/06-evaluation-pipeline.md)（教学归纳；模式见 [7.2 六种权限模式](../part07-permissions/02-six-modes.md)）；前置/后置 hooks 的扩展语义见第 16 篇 [Hooks / Skills / Plugins](../part16-hooks-skills-plugins/index.md)。

**类比**：`tool_use` 是 **法院传票**；权限系统是 **法警**；执行器是 **执行官**——没有法警与执行官，传票不会自动变成现实动作。

---

## 3.4.7 与 Bridge / MCP / SDK 的差异点（数据流视角）

| 通道 | 用户输入从哪来 | 工具结果展示在哪 |
|------|----------------|------------------|
| **CLI TUI** | 终端组件事件 | Ink 组件树 |
| **CLI `-p`** | 命令行参数 / 管道 stdin | stdout（文本或 stream-json） |
| **Bridge** | IDE 消息 | IDE UI + 可能回显终端 |
| **MCP** | 客户端 JSON-RPC | 由客户端决定 |
| **Agent SDK** | 宿主调用参数（经子进程 + stream-json 传给 CLI） | 由宿主程序记录 |

**共同点**：**尽量共享** `Orchestrator → API → ToolLayer` 主轴，避免重复实现。

```mermaid
graph LR
  subgraph channels["输入通道"]
    A["CLI"]
    B["Bridge"]
    C["MCP"]
    D["SDK"]
  end

  subgraph spine["共享脊柱"]
    X["Orchestrator"]
    Y["ModelAPI"]
    Z["ToolLayer"]
  end

  A --> X
  B --> X
  C --> X
  D --> X
  X --> Y
  Y --> Z
```

---

## 3.4.8 错误与重试：数据流里的「暗河」

生产级 Agent 循环不仅有「成功路径」，还包括：

- **API 429 / 5xx**：退避重试、切换路由（视实现）
- **工具失败**：将 **stderr / 异常** 封装为 `tool_result`，让模型自我纠错
- **用户拒绝权限**：将拒绝原因反馈给模型，请求替代方案

**教学伪代码（非源码）**：

```typescript
// 教学用：工具结果无论成功失败，都应结构化回注
async function runTool(call: ToolCall): Promise<ToolResult> {
  try {
    const out = await executor.dispatch(call);
    return { ok: true, content: out };
  } catch (err) {
    return { ok: false, error: serializeError(err) };
  }
}
```

---

## 3.4.9 与压缩 / 记忆的关系（点到为止）

当历史过长时，**上下文压缩**或 **记忆提取**会在 **CTX** 阶段改写进入模型的内容：

```mermaid
flowchart LR
  RAW["原始长历史"] --> CMP["压缩服务"]
  CMP --> SHRT["短历史 + 摘要"]
  SHRT --> API["模型请求"]
```

详见第 8 篇 [上下文管理](../part08-context-management/index.md) 与第 9 篇 [记忆系统](../part09-memory-system/index.md)；本篇只需记住：**数据流在进 API 前可能被「减肥」**。

---

## 本节小结

- Agent 的本质是 **带工具反馈的循环**，不是 HTTP 一次请求。
- **流式**同时服务 UI 与解析；**工具层**是副作用边界。
- 多入口只替换 **输入输出适配层**，不应替换 **脊柱数据流**。

**上一节**：[03-directory-structure.md](./03-directory-structure.md) · **下一节**：[`05-tech-stack.md`](./05-tech-stack.md)
