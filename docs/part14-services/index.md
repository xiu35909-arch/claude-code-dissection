# 14.1 API 客户端 — Anthropic Messages 与流式 SSE

> **版本与来源**：本部分架构描述基于 2026-03 公开流传的 Claude Code v2.1.88 快照的社区还原与分析，未经 Anthropic 官方确认；涉及产品行为处已按 2026-12 官方文档核对（https://code.claude.com/docs）。本节协议细节以 Anthropic Messages API 官方文档为准，代码均为**教学示意（非源码）**。本书为非官方独立读本。

> **拆解 Claude Code** · 本篇共 8 节。本节聚焦 **Messages API** 的封装：**流式 SSE**、超时、**重试与降级**，以及与上层 Agent 循环的边界。

---

## 学习目标

| 能力项 | 说明 |
|--------|------|
| **协议** | 描述 Messages API 请求/响应中 `messages`、`system`、`tools`、`stream` 等核心字段 |
| **SSE** | 解析 `event:` / `data:` 帧，增量拼出 assistant 消息与 tool_use |
| **韧性** | 设计指数退避、可重试状态码、熔断与降级（模型/上下文截断） |
| **边界** | 区分「传输层客户端」与「业务编排」（谁负责多轮 tool loop） |
| **观测** | 在日志中安全打点 requestId、latency，避免泄露正文 |

---

## 生活类比：挂号窗口与叫号屏

医院挂号（**发请求**）后，你不会堵在窗口等医生把病历全写完——而是去大厅看**叫号屏逐条刷新**（**SSE 流**）。若网络抖动叫号屏卡了，你会**过会儿抬头再看**（**重试**）；若全院系统挂了，护士可能给你**纸质临时号**（**降级**：换模型或缩短上下文）。API 客户端就是**窗口柜员 + 叫号屏协议解析器**：保证你拿到**有序、完整**的就诊序列，而不是一堆乱序纸条。

---

## 请求骨架（教学示意）

```typescript
// 教学示意：非官方 SDK 类型定义；路径名为教学虚名，不是源码路径
export interface MessagesRequestBody {
  model: string;
  max_tokens: number;
  system?: unknown;
  messages: Array<{
    role: "user" | "assistant";
    content: unknown;
  }>;
  tools?: unknown[];
  tool_choice?: unknown;
  stream?: boolean;
  // 官方 Messages API 的 metadata 目前只有 user_id 一个字段（≤256 字符）
  // 只传哈希后的稳定 id，不要传邮箱或正文
  metadata?: { user_id?: string };
}
```

> 注：`system` 是**顶层独立参数**，不放进 `messages[]`（详见 [4.4](../part04-queryengine/04-message-preparation.md)）。

---

## 流式读取（fetch + ReadableStream）

> **Anthropic Messages 流没有 OpenAI 式的 `[DONE]` 哨兵**：事件以 `event: message_stop` 收尾，或由 EOF 结束；流中途可能收到 `event: error`（如 `overloaded_error`）。多行 `data:` 需以 `\n` 拼接，帧分隔符兼容 `\r\n\r\n`。

```typescript
// 教学示意（非源码）
export async function* streamSSE(
  response: Response
): AsyncGenerator<{ event: string; data: string }> {
  const reader = response.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";

  const parse = (text: string) => {
    const frames: Array<{ event: string; data: string }> = [];
    let m: RegExpMatchArray | null;
    while ((m = /\r?\n\r?\n/.exec(text))) {
      const block = text.slice(0, m.index);
      text = text.slice(m.index! + m[0].length);
      let event = "message";
      const dataLines: string[] = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
      }
      if (dataLines.length) frames.push({ event, data: dataLines.join("\n") });
    }
    return { frames, rest: text };
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const { frames, rest } = parse(buf);
    buf = rest;
    for (const f of frames) yield f;
  }
  buf += dec.decode(); // 刷新 TextDecoder 尾部残留字节
  if (buf.trim()) {
    // EOF 时最后一帧可能没带空行结尾：补一个再解析
    for (const f of parse(buf + "\n\n").frames) yield f;
  }
}
```

---

## 聚合流为最终消息（简化）

按 `index` 维护 content block 累加器：`text_delta` 拼文本、`input_json_delta.partial_json` 拼工具的 JSON 串，**到 `content_block_stop` 才 `JSON.parse`**；以 `message_stop` 或 EOF 结束。`usage` 分两处到达：`message_start.message.usage` 带 input/cache，`message_delta.usage` 带 output。

```typescript
// 教学示意（非源码）
export async function collectStreamedMessage(resp: Response): Promise<{
  text: string;
  toolUses: Array<{ id: string; name: string; input: unknown }>;
  stopReason?: string;
  usage: { inputTokens?: number; outputTokens?: number };
}> {
  let text = "";
  const blocks = new Map<number, { type: string; id?: string; name?: string; json?: string }>();
  const toolUses: Array<{ id: string; name: string; input: unknown }> = [];
  let stopReason: string | undefined;
  const usage: { inputTokens?: number; outputTokens?: number } = {};

  for await (const frame of streamSSE(resp)) {
    if (frame.event === "error") {
      // 例如 overloaded_error / api_error：交给第 2 节错误模型决定重试或终止
      throw new Error(`stream error: ${frame.data}`);
    }
    const ev = JSON.parse(frame.data);
    switch (ev.type) {
      case "message_start":
        usage.inputTokens = ev.message?.usage?.input_tokens;
        break;
      case "content_block_start": {
        const cb = ev.content_block ?? {};
        blocks.set(ev.index, {
          type: cb.type,
          id: cb.id,
          name: cb.name,
          json: cb.type === "tool_use" ? "" : undefined,
        });
        break;
      }
      case "content_block_delta": {
        const b = blocks.get(ev.index);
        if (!b) break;
        if (ev.delta?.type === "text_delta") text += ev.delta.text;
        if (ev.delta?.type === "input_json_delta") {
          b.json = (b.json ?? "") + ev.delta.partial_json;
        }
        break;
      }
      case "content_block_stop": {
        const b = blocks.get(ev.index);
        if (b?.type === "tool_use") {
          const input = b.json ? JSON.parse(b.json) : {}; // 无参工具可能是空串
          toolUses.push({ id: b.id!, name: b.name!, input });
        }
        blocks.delete(ev.index);
        break;
      }
      case "message_delta":
        stopReason = ev.delta?.stop_reason ?? stopReason;
        usage.outputTokens = ev.usage?.output_tokens ?? usage.outputTokens;
        break;
      case "message_stop":
        return { text, toolUses, stopReason, usage };
    }
  }
  return { text, toolUses, stopReason, usage }; // EOF 兜底
}
```

> 与 [4.5 API 调用与流式响应](../part04-queryengine/05-api-streaming.md) 的事件表一致：`content_block_start/delta/stop`、`message_start`、`message_delta`、`message_stop`、`ping`、`error`。

---

## 重试与降级策略表

| 场景 | 策略 | 注意 |
|------|------|------|
| 429 / Rate limit | `retry-after` 或指数退避 | 尊重 header（秒数或 HTTP-date 两种形态） |
| 5xx | 有限次重试 + jitter | 避免惊群；具体次数/退避推荐值见 [4.7](../part04-queryengine/07-silent-error-handling.md) |
| 网络 reset | 重试整请求 | 流式需从头或支持 resume（若 API 提供） |
| 上下文过长 | 降级：摘要、删旧轮、换小模型 | 产品提示用户 |
| 401 | **不重试**同一凭据 | 订阅 OAuth → 刷新 token（见第 6 节）；API Key / 云平台凭据 → 提示检查密钥或凭据 |
| 403 | 不重试 | 检查权限 / 组织策略；只有产品显式定义的策略例外才可重试 |

> 本节给的是 **client 层的分类口径**；QueryEngine 层的重试策略、`maxAttempts` 推荐值与 `isRetriableError` 见 [4.7](../part04-queryengine/07-silent-error-handling.md)，两处数值不必逐字相同，但分类原则应一致。

---

## 单次流式请求（Mermaid）

```mermaid
sequenceDiagram
  participant A as Agent 循环
  participant C as API Client
  participant N as 网络
  participant API as Messages API
  A->>C: streamChat(request)
  C->>N: HTTPS POST stream=true
  N->>API: forward
  API-->>N: SSE chunks
  N-->>C: frames
  C-->>A: async iterator / 聚合结果
```

## 重试状态机（Mermaid）

```mermaid
stateDiagram-v2
  [*] --> Sending
  Sending --> Success: 2xx + 完整流
  Sending --> RetryWait: 429/5xx/网络
  RetryWait --> Sending: backoff OK
  Sending --> FailHard: 401/403/4xx 业务错误
  RetryWait --> FailHard: 超限
  Success --> [*]
  FailHard --> [*]
```

> 流程以 `message_stop` 到达作为「完整流」判定；未收到 `message_stop` 即断开或收到 `event: error`，按可恢复性分类后进入重试。

---

## 客户端配置表

> 下表是**示意值，非源码常量**（与 4.7 的诚实标注一致）；真实默认值以运行时行为与官方文档为准。

| 参数 | 示意值 | 用途 |
|------|--------|------|
| `timeoutMs` | 120000（示意） | 首字节/整请求超时 |
| `maxRetries` | 3（示意） | 可恢复错误；推荐区间见 4.7 |
| `baseUrl` | 官方端点或代理 | 对应 `ANTHROPIC_BASE_URL`；企业网关或云平台端点。Bedrock、Google Cloud Agent Platform、Microsoft Foundry 走各自 SDK 与凭据 |
| `anthropic-version` header | 如 `2023-06-01` | 服务端 API 版本（示例值，以官方为准） |
| `anthropic-beta` header（可选） | beta 特性名 | 仅在使用对应 beta 能力时携带；经网关/代理时需确认会原样透传 |

---

## 与错误分类（第2节）的衔接

传输层应抛出**结构化错误**（`kind`, `status`, `requestId`），由上层统一映射为用户可见文案与 `AppState.tools.lastError`。不要在底层 `console.error` 打印完整 prompt。

---

## 安全与合规

| 项 | 做法 |
|----|------|
| API Key | 环境变量或 keychain；禁止写入项目仓库 |
| 日志 | 哈希 message id；截断正文 |
| 代理 TLS | 企业根证书信任链校验 |

---

## 与 Agent 循环的边界

| 层次 | 职责 | 非职责 |
|------|------|--------|
| API Client | 单次 HTTP/SSE、重试、解析 | 不决定下一轮是否调用 tool |
| Agent Loop | 多轮 messages、tool 结果回填 | 不直接操作 TLS socket |
| State | 记录 lastError、会话 id | 不实现指数退避细节 |

```typescript
// 边界示意：循环调用客户端，而非相反
export async function agentTurn(client: MessagesClient, state: ChatState) {
  const resp = await client.streamOnce(buildRequest(state));
  const parsed = await collectStreamedMessage(resp);
  return applyToolResultsToState(state, parsed);
}
```

---

## 小结

API 客户端负责 **HTTP/SSE 细节 + 韧性策略**，把「一坨字节流」变成「结构化的 assistant 输出 + tool 调用」。**重试要分级**，**401 与 429 不同对待**；流式解析要保持**缓冲半包**，并以 **`message_stop` / EOF** 判定结束（没有 `[DONE]` 哨兵）。

---

## 自测

1. SSE 半包时为何不能按行 `split` 后立即丢弃 `buf`？  
2. 流式中途连接断开、未收到 `message_stop`，业务层有哪些选择？  
3. `metadata` 字段应传什么、不应传什么？

---

## 延伸阅读与动手

- [4.5 API 调用与流式响应](../part04-queryengine/05-api-streaming.md)：Anthropic SSE 事件表与 `stop_reason`
- [4.7 静默错误修复](../part04-queryengine/07-silent-error-handling.md)：退避 + jitter 与重试次数推荐表
- [Lab 4：实现流式响应](../part19-labs/04-streaming.md)：动手实现本节的半包缓冲与事件聚合
- 官方文档：[Streaming Messages](https://platform.claude.com/docs/en/build-with-claude/streaming)、[Messages API](https://platform.claude.com/docs/en/api/messages)、[Errors](https://platform.claude.com/docs/en/api/errors)

---

**下一节**：[02-error-handling.md](./02-error-handling.md) — 错误分类与处理策略。
