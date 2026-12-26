# 4.4 消息准备与历史：对话的「行李箱」怎么打包

> **本节学习目标**
>
> - 能画出 **顶层 `system` 参数** 与 **`messages[]` 数组** 中 `user` / `assistant` 的相对位置与典型内容。
> - 理解 **为何要压缩**：窗口上限、成本、延迟三者的三角约束。
> - 记住教学中常用的 **约 80% 自动压缩阈值** 与 **连续 3 次压缩失败熔断** 的工程意图。

---

## 消息数组：不是聊天记录那么简单

Anthropic **Messages API** 把一次「多轮对话」建模为 **有序消息列表**。请先记住一条 API 约束：**`system` 是请求的顶层参数，不是 `messages[]` 里的一种 role**；`messages[]` 只接受 `user` 与 `assistant`，塞入 `role: "system"` 会被 API 以 400 拒绝。

在 QueryEngine 里，这份消息列表既是：

- **输入**：每轮 API 请求的 payload；  
- **输出载体**：模型返回的 `assistant` 消息会被 **追加** 回去；  
- **工具闭环**：`tool_use` 与 `tool_result` 必须 **成对、同序** 出现在历史中。

```mermaid
flowchart LR
  SYS["system（顶层参数，不在 messages[] 内）"]
  subgraph msgs["messages[] 消息数组"]
    U1["user 用户"]
    A1["assistant 模型"]
    U2["user 内含 tool_result 块"]
    A2["assistant 模型"]
  end
  U1 --> A1 --> U2 --> A2
  SYS -.->|"每轮请求作为顶层参数传入"| msgs
```

### 顶层参数与两种角色的分工

| 位置 | 典型内容 | 可否包含 `tool_use` / `tool_result`？ |
|------|----------|----------------------------------------|
| **顶层 `system` 参数** | 行为规范、工具说明摘要、项目 `CLAUDE.md` 注入 | 否 |
| `user` 消息 | 人类输入、**或** 工具结果包装块 | `tool_result` 以 content 块形式出现在 user 消息内（通常放在 `content` 最前面）；不能有 `tool_use` |
| `assistant` 消息 | 自然语言 + **`tool_use` 块** | 可含 `tool_use`，不能有 `tool_result` |

> `system` 参数可以是字符串，也可以是 text 块数组——后者便于给不同段落加 `cache_control` 缓存断点。

**生活类比**：

- **system** 像 **员工手册**：所有人进场前读一遍。  
- **user** 像 **顾客点单 + 仓库回货单**（工具结果是「后台告诉前台」的事实）。  
- **assistant** 像 **店长口头回复 + 手写采购条**（`tool_use`）。

---

## `content` 块：一条消息内部的「乐高」

单条消息常见结构（教学简化）：

```typescript
type Message = {
  role: "user" | "assistant"; // 注意：messages[] 中没有 system 角色
  content: ContentBlock[] | string; // 复杂场景多为块数组
};

// system 在请求顶层单独传：string 或 text 块数组（可拼 cache_control）
type SystemParam =
  | string
  | Array<{ type: "text"; text: string; cache_control?: { type: "ephemeral" } }>;

type ContentBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | {
      type: "tool_result";
      tool_use_id: string;
      content: string | ContentBlock[];
      is_error?: boolean;
    }
  // thinking 等扩展见 4.10
  ;
```

```mermaid
flowchart TB
  M["一条 assistant 消息"]
  M --> T["text 块 给用户看的解释"]
  M --> TU["tool_use 块 1"]
  M --> TU2["tool_use 块 2"]
```

### 为何用块数组而不是纯字符串？

| 方案 | 优点 | 缺点 |
|------|------|------|
| 纯字符串 | 人类可读 | 工具调用难结构化、难校验 |
| 块数组 | API 原生、可混合文本与工具 | 客户端需维护拼接顺序 |

---

## 历史追加规则：工具轮的特殊形状

当模型在一轮里发出工具调用，后续 **必须** 出现携带 `tool_result` 的 `user` 消息（或 SDK 约定的等价结构），且 `tool_use_id` **对齐**；同一轮所有 `tool_result` 块通常放在该 user 消息 `content` 的开头。

```mermaid
sequenceDiagram
  participant API as Messages API
  participant Hist as messages[]

  Note over Hist: 已有历史
  API-->>Hist: assistant 含 tool_use id=T1
  Hist->>API: user 含 tool_result for T1
  API-->>Hist: assistant 继续推理
```

**错误示例（教学）**：漏掉 `tool_result` 或顺序颠倒 → API **400** 或模型 **胡编**（以为工具已执行）。

---

## 压缩（Compaction）：行李箱满了怎么办？

### 触发条件（教学口径）

| 信号 | 含义 |
|------|------|
| 估算上下文 token 达到 **自动压缩阈值**（官方按模型/配置而定，常见约 **80%**；快照还原常引 167K/200K≈83.5%） | 主动压缩，留出安全余量给下一轮输出 |
| 用户显式触发 | `/compact`（可带焦点，如 `/compact focus on the auth bug fix`） |
| 调整阈值 | `/autocompact <tokens>`，例如 `/autocompact 500k` |
| 硬失败前 | 作为 **避免请求被拒** 的最后一道整理 |

```mermaid
flowchart TB
  EST["估算当前 messages token"]
  CMP{"占用率 >= 阈值(约80%) ?"}
  KEEP["原样返回 messages"]
  RUN["运行压缩策略 摘要旧轮次"]
  OK["写回较短历史"]
  FAIL["失败计数 +1"]
  CB{"连续失败 >= 3 ?"}
  STOP["熔断 终止或降级"]
  TRIM["降级裁剪后返回"]

  EST --> CMP
  CMP -->|否| KEEP
  CMP -->|是| RUN
  RUN -->|成功| OK
  RUN -->|失败| FAIL --> CB
  CB -->|是| STOP
  CB -->|否| TRIM
```

### 连续 3 次失败熔断：为什么需要？

> **口径**：连续 3 次是教学口径的熔断阈值，属于工程假设，未见公开源码常量证据。

- **避免死循环**：压缩本身也调用模型 → 可能再失败 → 再压缩……  
- **保护用户钱包**：无意义的重复摘要请求会 **烧钱**。  
- **可观测性**：熔断后应 **明确退出原因**（见 [4.9](./09-termination.md)）。

**生活类比**：行李箱拉链卡住了，你不会无限 **用力硬拉三次以上**——第三次还失败就该 **换箱子策略**（清空、托运、分装），而不是和拉链搏斗一整天。

---

## 压缩策略家族（概念表）

| 策略 | 做法 | 代价 |
|------|------|------|
| 滑动窗口 | 丢掉最早若干轮 | 丢事实，可能忘需求 |
| 摘要替换 | 用短摘要替代大块 `user/assistant` | 摘要可能丢细节 |
| 结构化保留 | 保留「当前任务描述 + 最近 N 轮」 | 实现复杂 |
| 工具轨迹裁剪 | 删冗长 `tool_result`，保留结论 | 调试信息变少 |

据社区还原，实现往往组合多种策略，并受 **Feature Flag** 控制（未经官方确认）。

---

## `prepareMessages` 伪代码

```typescript
// 教学伪代码：AUTO_COMPACT_RATIO 为近似值，实际阈值随模型/配置变化
const AUTO_COMPACT_RATIO = 0.8;

type Prepared = {
  messages: Message[];        // 只含 user / assistant
  system: SystemParam;        // 顶层 system 参数，不进入 messages[]
};

async function prepareMessagesWithCompaction(
  state: State,
  ctx: QueryContext,
): Promise<Prepared> {
  let messages = clone(state.messages);
  const system = buildSystemPrompt(ctx); // 可拼接 CLAUDE.md、工具摘要等

  const usageRatio = await estimateContextUsageRatio(messages, state.model);
  if (usageRatio < AUTO_COMPACT_RATIO) {
    return { messages, system };
  }

  try {
    messages = await runCompaction(messages, ctx);
    state.compactionFailures = 0;
  } catch (e) {
    state.compactionFailures += 1;
    if (state.compactionFailures >= 3) {
      state.compactionCircuitOpen = true;
      throw new CompactionCircuitOpenError();
    }
    // 可能：降级为滑动窗口
    messages = fallbackTrim(messages);
  }

  return { messages, system };
}
```

---

## 与 QueryEngine 八步的衔接

对应 [4.2](./02-eight-steps.md) 的 **步骤 1**：

| 步骤 1 子任务 | 说明 |
|---------------|------|
| 归一化角色 | 修正畸形历史（崩溃恢复），确认没有 system 混入 `messages[]` |
| 准备顶层 system | `CLAUDE.md`、工具列表摘要等，可带 `cache_control` |
| 压缩判断 | 约 80% 自动压缩阈值（随模型/配置） |
| 失败熔断 | 连续 3 次（教学口径） |

---

## 小结

- **`messages[]`** 是 QueryEngine 的 **主数据结构**：角色有序、`content` 分块、工具成对；`system` 在请求顶层单独传。  
- **压缩** 是 **步骤 1** 的核心压力阀：约 **80%** 阈值触发、**三次失败** 熔断是典型工程护栏。  
- 下一篇进入 **步骤 2～3** 的动脉：[4.5 API 调用与流式响应](./05-api-streaming.md)。
