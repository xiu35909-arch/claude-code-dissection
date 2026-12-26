# 4.5 API 调用与流式响应：逐词「泵血」到终端

> **本节学习目标**
>
> - 理解 **Messages API** 在 QueryEngine 中的调用形状（`stream: true`）。  
> - 能把 **SSE 事件** 映射到 **`yield StreamEvent`**，并分清事件顺序与用量字段。  
> - 区分 **网络字节流**、**SDK 事件**、**UI 增量** 三层。

---

## 非流式 vs 流式：餐厅上菜两种模式

| 模式 | 用户体验 | QueryEngine 亲和度 |
|------|----------|-------------------|
| 非流式 | 等整段生成完才显示 | 差：长推理像卡死 |
| 流式 | **边生成边显示** | 优：与 `async generator` 同构 |

**生活类比**：非流式像 **等整桌菜齐才上**；流式像 **火锅边涮边吃**——你立刻有反馈，心理等待时间更短。

```mermaid
flowchart TB
  REQ["HTTP 请求 stream true"]
  WIRE["TCP 上的字节流"]
  SSE["SSE 事件流 event + data 行"]
  SDK["SDK 解析为事件对象"]
  GEN["QueryEngine yield StreamEvent"]
  UI["TUI 渲染"]

  REQ --> WIRE --> SSE --> SDK --> GEN --> UI
```

---

## Anthropic Messages API：教学级请求骨架

下面是 **结构等价** 的 JSON 示意（字段名以官方 Messages API 为准）：

```json
{
  "model": "claude-sonnet-5-5",
  "max_tokens": 8192,
  "stream": true,
  "system": "你是 Claude Code 代理……",
  "messages": [
    { "role": "user", "content": "请读取 package.json" }
  ],
  "tools": [ /* 工具 schema 列表 */ ]
}
```

> **模型 ID 说明**：示例 `claude-sonnet-5-5` 为截至 2026-12 的当前世代写法（也可用别名 `sonnet`；另有 `opus` → Opus 5.5、`fable` → Fable 5.2 等）。模型 ID 更新频繁，请以官方 `model-config` 文档为准。`max_tokens` 为示例值，按当前模型输出上限设置。

| 字段 | QueryEngine 侧职责 |
|------|-------------------|
| `model` | 来自配置 / CLI flag |
| `system` | **顶层参数**（字符串或 text 块数组），不放进 `messages[]`；可带 `cache_control` 断点 |
| `messages` | [4.4](./04-message-preparation.md) 准备，只含 `user` / `assistant` |
| `tools` | 工具注册表序列化 |
| `stream` | **必须为 true** 才能边下边解析 |

---

## 流式响应：事件类型「家族树」

Anthropic Messages API 的 SSE 流由以下事件构成（官方协议；**没有** OpenAI 式的 `[DONE]` 哨兵）：

```mermaid
flowchart TB
  ROOT["stream events"]
  ROOT --> M["message_start 含 input / cache usage"]
  ROOT --> CB["content_block_start"]
  ROOT --> CD["content_block_delta"]
  ROOT --> CS["content_block_stop"]
  ROOT --> MD["message_delta 含 stop_reason 与 output usage"]
  ROOT --> MS["message_stop"]
  ROOT --> PING["ping 心跳"]
  ROOT --> ERR["error 流中途错误"]
```

### `content_block_delta`：UI 最关心的节点

```typescript
// 教学伪类型
type TextDelta = {
  type: "content_block_delta";
  index: number;
  delta: { type: "text_delta"; text: string };
};

type ToolInputDelta = {
  type: "content_block_delta";
  index: number;
  delta: { type: "input_json_delta"; partial_json: string };
};
```

| Delta 类型 | 说明 |
|------------|------|
| `text_delta` | 用户可见的逐段文本 |
| `input_json_delta` | `tool_use.input` 的 JSON **增量**（按 `index` 拼接，`content_block_stop` 后再 parse） |
| `thinking_delta` | 思考文本增量（见 [4.10](./10-thinking-mode.md)） |
| `signature_delta` | 思考块的签名增量；回传历史时需与 thinking 块原样带回 |

---

## 从字节到 `yield`：三层解码器

```mermaid
sequenceDiagram
  participant HTTP as HTTP 连接
  participant Line as SSE 行分割器
  participant JSON as JSON 解析
  participant Acc as 块累积器
  participant QE as queryLoop

  HTTP-->>Line: raw chunk
  Line-->>JSON: event: content_block_delta / data: {...}
  JSON-->>Acc: event object
  Acc-->>QE: 可归一为 StreamEvent
  QE-->>QE: yield 给 UI
```

### 教学伪代码：`for await` + `yield`

```typescript
async function* streamAssistant(
  apiStream: AsyncIterable<StreamRawEvent>,
): AsyncGenerator<StreamEvent, AssistantMessage, undefined> {
  const acc = createMessageAccumulator();

  for await (const ev of apiStream) {
    acc.ingest(ev);

    // 立刻把「可展示增量」泵出去
    if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") {
      yield {
        kind: "assistant_text_delta",
        text: ev.delta.text,
      };
    }

    if (ev.type === "content_block_delta" && ev.delta.type === "input_json_delta") {
      yield {
        kind: "tool_input_delta",
        index: ev.index,
        partialJson: ev.delta.partial_json,
      };
    }
  }

  return acc.finalizeAssistantMessage();
}
```

**要点**：`return` 的 `AssistantMessage` 在 TypeScript 异步生成器里需通过 **消费者** 特殊方式获取；真实代码可能用 **辅助结构** 或 **非 generator** 子函数。此处强调 **概念**：**yield 负责「过程」，`finalize` 负责「结果」**。

---

## 背压与取消：流式不是「无限快」

| 问题 | 工程对策 |
|------|----------|
| 终端渲染跟不上 | 把 `yield` 节流 / 合批（如每 N ms 或每帧合并一次重绘，Ink 本身也会合并渲染） |
| 用户 Ctrl+C | `AbortController` 中断 fetch |
| 网络抖动 | [4.7](./07-silent-error-handling.md) 重试 |

```mermaid
flowchart LR
  U["用户中断"]
  AC["AbortController.abort"]
  FT["fetch 抛出 DOMException"]
  QE["QueryEngine catch 收敛为 StreamEvent error 或 return"]

  U --> AC --> FT --> QE
```

---

## `usage`、`stop_reason` 与流式结束

用量分两处到达，**不要都从 `message_delta` 里读**：

| 事件 | 携带字段 | 用途 |
|------|----------|------|
| `message_start`（`message.usage`） | `input_tokens`、`cache_creation_input_tokens`、`cache_read_input_tokens` | 窗口占用、输入侧计费 |
| `message_delta`（`usage`） | 累计 `output_tokens` | 输出侧计费、是否逼近 `max_tokens` |
| `message_delta`（`delta.stop_reason`） | `stop_reason` | 决定循环是否继续（见下） |

```typescript
// 教学示意：用量与停止原因分两处记录
if (event.type === "message_start") {
  const u = event.message.usage;
  state.usage.input_tokens = u.input_tokens ?? 0;
  state.usage.cache_read_input_tokens = u.cache_read_input_tokens ?? 0;
  state.usage.cache_creation_input_tokens = u.cache_creation_input_tokens ?? 0;
}
if (event.type === "message_delta") {
  state.usage.output_tokens = event.usage?.output_tokens ?? state.usage.output_tokens;
  state.lastStopReason = event.delta?.stop_reason;
}
```

### `stop_reason`：循环该不该继续的规范字段

| `stop_reason` | 含义 | QueryEngine 的动作 |
|---------------|------|--------------------|
| `tool_use` | 模型请求执行工具 | 执行工具、回写结果、继续循环 |
| `end_turn` / `stop_sequence` | 模型正常说完 | 正常结束 |
| `max_tokens` | 输出达到上限被截断 | 续写或提示用户，**不能**当正常完成 |

### 缓存 token 与计费

Claude Code 重度依赖 prompt caching：缓存**读取**通常远便宜于基础输入价（2026-12 官方：Fable 5.2 为 0.025×，Opus 5.5 / Sonnet 5.5 为 0.05×，其余多数模型 0.1×），缓存**写入**为 5 分钟 1.25×、1 小时 2×。估算费用时要把 `cache_read_input_tokens` 与 `cache_creation_input_tokens` 分开计价，否则会明显算错（详见 [4.8](./08-budget-checks.md)）。

---

## 错误在流中途出现怎么办？

| 阶段 | 表现 | 处理 |
|------|------|------|
| 连接建立前 | `fetch` 失败、DNS/超时 | 4.7 重试 |
| 响应头到达时（**首个事件之前**） | HTTP 非 200（429 / 5xx / 401 等） | 4.7 按状态码分类处理 |
| 流中途 | SSE `error` 事件（如 `overloaded_error` / `api_error`），或 `message_stop` 未到达即断开 | 视为本轮可恢复，退避后重试或向用户报错 |
| 解析到一半 | SSE 行/JSON 损坏 | 4.7，可能整轮重拉 |

```mermaid
stateDiagram-v2
  [*] --> Open
  Open --> Streaming: 收到首个 event
  Streaming --> Streaming: delta
  Streaming --> Closed: message_stop
  Streaming --> Broken: SSE error 事件或解析异常
  Broken --> Retry: 可恢复
  Broken --> Fatal: 不可恢复
```

---

> 本节对应 [4.2](./02-eight-steps.md) 的 **步骤 2 / 3**（调用 API、收集响应），流中断的恢复策略见 [4.7](./07-silent-error-handling.md)。

---

## 小结

- **流式** 让 QueryEngine 与 **异步生成器** 天然契合：`content_block_delta` → **`yield`**。  
- 解码链路是 **字节 → SSE 行 → JSON 事件 → 累积消息 → UI**；没有 `[DONE]` 哨兵，以 `message_stop` 收尾。  
- **用量** 分两处：`message_start` 给 input/cache，`message_delta` 给 output 与 `stop_reason`，供预算与终止判断使用。  

下一篇：[4.6 工具请求收集](./06-tool-collection.md)。
