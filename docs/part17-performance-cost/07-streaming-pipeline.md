# 17.7 流式管道：async generator 与逐词到达

> **本节焦点**：用 **async generator**、`yield` 分片推送模型输出，构建**不等完整响应**的 UX 与背压可控的管道，降低**首 token 延迟（TTFT 体感）**并改善取消语义。

> **分工与回链**：Anthropic Messages API 的 SSE 事件协议（`content_block_delta`、`input_json_delta`、`message_stop` 等）以 [4.5 API 调用与流式响应](../part04-queryengine/05-api-streaming.md) 为准；终端侧的合批与绘制见 [11.4 流式渲染](../part11-terminal-ui/04-streaming-render.md) 与 [17.6](./06-render-performance.md)。本节聚焦**传输层**的 async generator、SSE 切分、背压与取消。

---

## 学习目标

1. **实现** 基于 `async function*` 的流式读取循环，配合 `for await` 消费。
2. **对比** 「攒齐全文再渲染」与「边到边渲染」在**感知性能**与**可中断性**上的差异。
3. **解释** 流式与 **终端渲染合批 / 状态更新** 的节流策略（衔接 11.4 与 17.6）。
4. **描述** 背压：下游慢时如何暂停上游 `pull`（示意）。
5. **识别** 工具调用与流式混排时的解析边界：SSE 事件切分、`input_json_delta` 增量拼接（见 4.5）。

---

## 生活类比：听播客 vs 等整季下载完

- **非流式**：整季下载完才能听第一秒。
- **流式**：边下边播；不想听了就**停**（abort），已缓冲的还能保留。

---

## 核心思想：不等完整响应

```mermaid
sequenceDiagram
  participant API as 模型API
  participant Pipe as 流式管道
  participant UI as 终端UI
  API-->>Pipe: chunk1
  Pipe-->>UI: 更新可见文本
  API-->>Pipe: chunk2
  Pipe-->>UI: 追加
  API-->>Pipe: message_stop
```

用户**更早**开始阅读：合理推测是中途打断或重发会减少，从而**可能间接影响** Token 账单——但这属体验类收益，不是已测量的降费手段（见 17.1 的两类优化区分）。

---

## 教学示意（非源码）：async generator 包装传输层

```typescript
async function* streamClaudeText(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  try {
    while (true) {
      if (signal.aborted) throw new DOMException("aborted", "AbortError");
      const { value, done } = await reader.read();
      if (done) break;
      const text = decoder.decode(value, { stream: true });
      // 传输层：按网络 chunk 原样 yield；SSE 事件切分见下一小节
      if (text) yield text;
    }
  } finally {
    reader.releaseLock();
  }
}

// 消费端
async function renderLoop(gen: AsyncGenerator<string>, onDelta: (s: string) => void) {
  for await (const delta of gen) {
    onDelta(delta);
  }
}
```

---

## SSE 事件切分（教学示意）

Anthropic Messages API 的流是标准 SSE：事件以**空行（`\n\n`）**分隔，每个事件含 `event:` 与一行或多行 `data:`；**没有** OpenAI 式的 `[DONE]` 哨兵，结束以 `message_stop` 事件表示（事件族见 [4.5](../part04-queryengine/05-api-streaming.md)）。

```typescript
// 教学示意：跨 chunk 缓冲半行、按空行切事件；错误与结束交给上层处理
async function* sseEvents(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal
): AsyncGenerator<{ event: string; data: string }> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  try {
    while (true) {
      if (signal.aborted) throw new DOMException("aborted", "AbortError");
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let sep: number;
      while ((sep = buf.indexOf("\n\n")) !== -1) {
        const raw = buf.slice(0, sep);
        buf = buf.slice(sep + 2);
        let event = "message";
        const dataLines: string[] = [];
        for (const line of raw.split("\n")) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
        }
        if (dataLines.length) yield { event, data: dataLines.join("\n") };
        if (event === "message_stop") return;
      }
    }
  } finally {
    reader.releaseLock();
  }
}
```

> 拿到事件后：`content_block_delta` 里的 `text_delta.text` 直接追加显示；`input_json_delta.partial_json` 必须按 `index` 拼接到对应工具块，等 `content_block_stop` 后再 `JSON.parse`——**不要**对半截 JSON 逐字符展示或提前解析（见 4.5、4.6）。生产环境可直接用官方 SDK 的流式辅助方法，不必手写解析器。

---

## 与 fetch 结合（概念）

```typescript
async function startTurn(prompt: string, signal: AbortSignal) {
  const res = await fetch("/api/claude/stream", {
    method: "POST",
    body: JSON.stringify({ prompt }),
    signal,
    headers: { "content-type": "application/json", accept: "text/event-stream" },
  });
  if (!res.body) throw new Error("no body");
  // 若该后端只转发纯文本增量，用 streamClaudeText；若直通 Anthropic SSE，改用 sseEvents 解析
  for await (const chunk of streamClaudeText(res.body, signal)) {
    appendToTranscript(chunk);
  }
}
```

---

## 解析复杂度：工具调用穿插（按官方 SSE 语义）

| 模式 | 说明 |
|------|------|
| 纯文本 | `content_block_delta` 的 `text_delta.text`，逐段追加即可 |
| 工具参数 | 同一条 SSE 流里的 `content_block_delta` → `input_json_delta.partial_json`，按 `index` 拼接，`content_block_stop` 后 `JSON.parse` |
| 文本与工具混排 | 同一 SSE 事件流中由 `content_block_start`（`type` 为 `text` / `tool_use` / `thinking`）区分，**不是**独立 channel；按 `index` 维护各自的累积器 |

> 旧稿「服务端先流式文本、工具走独立 channel」与 Anthropic Messages API 实际协议不符，也与其他章节（4.5 / 4.6）矛盾，本版已改。

```mermaid
stateDiagram-v2
  [*] --> TextStreaming
  TextStreaming --> TextStreaming: text_delta
  TextStreaming --> ToolPending: content_block_start(tool_use)
  ToolPending --> ToolPending: input_json_delta 拼接
  ToolPending --> TextStreaming: content_block_stop + JSON.parse
  TextStreaming --> [*]: message_stop
  ToolPending --> [*]: message_stop
```

---

## 背压示意（教学）

若 UI 渲染极慢，可**暂停读取**：

```typescript
async function* throttled<T>(source: AsyncIterable<T>, ms: number) {
  for await (const item of source) {
    yield item;
    await new Promise((r) => setTimeout(r, ms));
  }
}
```

终端渲染栈**没有**浏览器的 `requestAnimationFrame`（11.4 称为「伪 rAF」），生产环境更常用**时间窗合批**、`setImmediate`、`setTimeout(0)` 或**队列 + max pending**，详见 [11.4「节流与伪 rAF」](../part11-terminal-ui/04-streaming-render.md)。

---

## Abort：用户按「停止」时

```typescript
const ac = new AbortController();
startTurn("...", ac.signal).catch((e) => {
  if (e.name === "AbortError") return; // 用户取消
  showError(e);
});

// 用户点击停止
function onStop() {
  ac.abort();
}
```

流式让 **abort** 更有意义：不必等整包返回。

---

## 与虚拟滚动联动

长回答边生成边增长度（终端虚拟滚动见 [11.6](../part11-terminal-ui/06-virtual-scroll.md)，渲染侧合批见 [17.6](./06-render-performance.md)）：

- 列表应 **auto-scroll** 到底部，但避免与用户手动上翻冲突（「粘底」标志位，由 `scrollTop` 单一数据源驱动）。
- 大块 Markdown 应 **分阶段** highlight，避免每字符全量 re-parse。

---

## 错误恢复（预告第 18 篇）

| 事件 | 流式策略 |
|------|----------|
| 网络闪断 | 常见 SSE 实践用 `Last-Event-ID` 续传；但 **Anthropic Messages 流式本身不提供断点续传**，需整轮重试或依赖上层代理 |
| 5xx | 自动重试应**丢弃**不完整的工具 JSON |
| 429 | 退避 + 用户可见倒计时 |

---

## 性能指标

| 指标 | 目标直觉 |
|------|----------|
| TTFT（首 token 时间） | 从发出请求到第一个可见 token 到达的时间 |
| TTFB（首字节时间） | 响应头（首字节）到达时间，通常早于 TTFT；二者不是一回事 |
| chunk 间隔 | 过长 → 「卡住」感 |
| 取消传播延迟 | abort 后多久停止继续生成；**已生成部分通常仍计费**，以官方账单为准 |

---

## Node/Bun 侧等价

在服务端转发模型流时：

```typescript
import { Readable } from "node:stream";

function generatorToReadable(gen: AsyncGenerator<Uint8Array>) {
  return Readable.from(
    (async function* () {
      for await (const u8 of gen) {
        yield u8;
      }
    })()
  );
}
```

便于接入 **Express / Hono** 的 `response` 流。

---

## 自测

1. `for await` 与 `while + next()` 消费 async generator 有何区别？
2. 为何工具调用 JSON 不适合逐字符展示给用户？它通过什么 SSE 事件到达，应在何时 parse？
3. abort 后客户端还应做哪些 **UI 状态** 清理？

---

## 与成本的关系（重申）

| 链路 | 效果 |
|------|------|
| 更快可见输出 | 用户更少打断 / 重发（体验收益，属推测） |
| 可中断 | abort 后服务端停止继续生成；**已生成部分通常仍计费**，以官方账单为准 |
| 更细粒度观测 | 可对慢 chunk 打点优化 prompt |

---

## 小结

- **async generator + yield** 是表达「异步拉取 + 分段产出」的自然模型；SSE 事件切分按空行 `\n\n`，以 `message_stop` 结束（没有 `[DONE]`）。
- **流式**优化**体感首延迟（TTFT）**与**取消**，与**终端渲染合批（11.4）**、**虚拟滚动（11.6）** 组合完整。
- 工具参数以 `input_json_delta` 增量到达：按 `index` 拼接，`content_block_stop` 后再 `JSON.parse`；**不存在独立的工具 channel**，也不要把半截 JSON 展示给用户。

---

*上一节：[06-render-performance.md](./06-render-performance.md) · 下一节：[08-cost-cheatsheet.md](./08-cost-cheatsheet.md)*
