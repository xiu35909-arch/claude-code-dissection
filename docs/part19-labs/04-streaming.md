# Lab 4：实现流式响应

> **系列**：拆解 Claude Code · 第 19 篇实战 Lab  
> **对应正文**：第 4 篇 4.5（API 调用与流式响应）、第 14 篇第 1 节（Anthropic Messages 与流式 SSE）  
> **前置**：完成 [Lab 2](./02-tool-registry.md)（Lab 3 权限可与本 Lab 独立合并）。  
> **版本提示**：示例代码已按 2026-12 官方 API 核对；模型 ID 以官方 model-config 文档为准。

---

## 学习目标

1. 使用 Anthropic SDK 的 **`stream: true`**（或 `messages.stream`）消费 Server-Sent Events 风格的分片。
2. 将**文本增量**实时写入终端（`process.stdout.write`），改善交互体验。
3. 从流中**重组完整 `Message`**（或等价结构），以便正确提取 **`tool_use` 块**并走与 Lab 2 相同的工具执行闭环。
4. 理解流式场景下 **`message_start` / `content_block_start` / `content_block_delta` / `message_delta`** 等事件顺序。

---

## 流式事件管线

```mermaid
flowchart LR
  S[stream 开始] --> MS[message_start]
  MS --> CBS[content_block_start]
  CBS --> CBD[content_block_delta 多次]
  CBD --> CBE[content_block_stop]
  CBE --> MD[message_delta]
  MD --> ME[message_stop]
```

SDK 的具体事件名以当前版本为准；核心是：**累积 text delta**，并对 `tool_use` 块累积 `partial_json` 直至块结束。Anthropic 的 SSE 没有 OpenAI 式的 `[DONE]` 哨兵，以 `message_stop` 收尾（见 4.5）。

---

## 步骤 1：依赖与模型常量

与前面 Lab 相同，确保：

```bash
npm install @anthropic-ai/sdk
```

---

## 步骤 2：流式辅助 — 推荐写法与手写累积器

**推荐写法**：SDK 已内置 `client.messages.stream()`：它返回一个可监听事件的流对象，自动把事件累积成完整内容，`await stream.finalMessage()` 得到真正的 `Message`：

```typescript
const stream = client.messages.stream({
  model: MODEL,
  max_tokens: 2048,
  system,
  tools,
  messages: history,
});
stream.on("text", (t) => process.stdout.write(t));
const message = await stream.finalMessage(); // message.content 可直接写入 history
```

下面的手写累积器用于**讲解事件顺序**（`message_start` → `content_block_*` → `message_delta` → `message_stop`），生产代码请优先用上面的推荐写法。

创建 `src/streaming/accumulate.ts`（适配 `@anthropic-ai/sdk` 的 stream 异步迭代器；若类型有差异，以官方类型为准微调）：

```typescript
import type {
  Message,
  MessageStreamEvent,
} from "@anthropic-ai/sdk/resources/messages";

type BlockAccumulator =
  | { kind: "text"; text: string }
  | { kind: "tool_use"; id: string; name: string; inputJson: string };

/**
 * 教学用返回值：字段少于完整 REST 响应，但 content 与真实的 Message["content"] 同构，
 * 可直接交给 Lab 2 的 extractToolUses 与 history。
 */
export interface AccumulatedMessage {
  content: Message["content"];
  stopReason: Message["stop_reason"] | null;
  usage: { input_tokens: number; output_tokens: number };
  model?: string;
}

/**
 * 按 content block 的 index 累积块，最后按 index 升序重建 content。
 * 关键点：数组下标 == 块序号只对「从 0 开始、每块都在开头声明」成立；
 * 用 Map<index, ...> 才能正确处理「text 块在 tool_use 之前」或「多个 tool_use」的响应。
 */
export async function streamToMessage(
  stream: AsyncIterable<MessageStreamEvent>,
  onTextDelta: (t: string) => void
): Promise<AccumulatedMessage> {
  const blocks = new Map<number, BlockAccumulator>();
  let stopReason: Message["stop_reason"] | null = null;
  let inputTokens = 0;
  let outputTokens = 0;
  let model: string | undefined;

  for await (const event of stream) {
    switch (event.type) {
      case "message_start": {
        // 官方字段：message_start 带 input / cache 用量；output_tokens 在 message_delta 中补齐为最终值
        const u = event.message.usage;
        inputTokens = u.input_tokens;
        outputTokens = u.output_tokens;
        model = event.message.model;
        break;
      }
      case "content_block_start": {
        const cb = event.content_block;
        if (cb.type === "text") {
          blocks.set(event.index, { kind: "text", text: cb.text ?? "" });
        } else if (cb.type === "tool_use") {
          blocks.set(event.index, {
            kind: "tool_use",
            id: cb.id,
            name: cb.name,
            inputJson: "",
          });
        }
        // thinking / redacted_thinking 等块本 Lab 从略（见 4.10）
        break;
      }
      case "content_block_delta": {
        const acc = blocks.get(event.index);
        if (!acc) break;
        if (event.delta.type === "text_delta" && acc.kind === "text") {
          acc.text += event.delta.text;
          onTextDelta(event.delta.text);
        } else if (
          event.delta.type === "input_json_delta" &&
          acc.kind === "tool_use"
        ) {
          acc.inputJson += event.delta.partial_json ?? "";
        }
        break;
      }
      case "message_delta": {
        if (event.delta.stop_reason) {
          stopReason = event.delta.stop_reason as Message["stop_reason"];
        }
        if (event.usage) outputTokens = event.usage.output_tokens;
        break;
      }
      default:
        break;
    }
  }

  const content: Message["content"] = [];
  for (const index of [...blocks.keys()].sort((a, b) => a - b)) {
    const acc = blocks.get(index)!;
    if (acc.kind === "text") {
      if (acc.text) content.push({ type: "text", text: acc.text, citations: null });
    } else {
      let input: Record<string, unknown> = {};
      try {
        input = acc.inputJson ? JSON.parse(acc.inputJson) : {};
      } catch {
        input = { _raw: acc.inputJson };
      }
      content.push({
        type: "tool_use",
        id: acc.id,
        name: acc.name,
        input,
      });
    }
  }

  return {
    content,
    stopReason,
    usage: { input_tokens: inputTokens, output_tokens: outputTokens },
    model,
  };
}
```

> **说明**：`TextBlock` 的 `citations` 字段与事件字段在不同 SDK 小版本间可能略有差异；若编译报错，请对照 `node_modules/@anthropic-ai/sdk` 中 `MessageStreamEvent` 与 `TextBlock` 的定义逐项对齐（本 Lab 末尾「SDK 版本与事件类型」有排查步骤）。若改用推荐写法 `client.messages.stream().finalMessage()`，这些累积细节由 SDK 负责，无需自己维护。

---

## 步骤 3：主循环中改用 `stream`

`src/main.ts` 核心片段：

```typescript
import Anthropic from "@anthropic-ai/sdk";
import { streamToMessage, type AccumulatedMessage } from "./streaming/accumulate.js";

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";

async function createMessageStreaming(
  client: Anthropic,
  params: Anthropic.Messages.MessageCreateParamsNonStreaming
): Promise<AccumulatedMessage> {
  const stream = await client.messages.create({
    ...params,
    stream: true,
  });
  process.stdout.write("\n助手: ");
  const message = await streamToMessage(stream, (t) => {
    process.stdout.write(t);
  });
  process.stdout.write("\n\n");
  return message;
}

// 在 runAgentTurn 内将 client.messages.create 替换为 createMessageStreaming
// （若用推荐写法，函数体改为：client.messages.stream(params).on("text", ...) 后 await finalMessage()）
```

完整逻辑仍为：

1. `createMessageStreaming` 得到 `message`。  
2. `history.push({ role: "assistant", content: message.content })`。  
3. 若有 `tool_use`，执行工具，`history.push(tool_result)`，再次流式请求，直到无工具（同样保留 Lab 2 的 `MAX_TURNS = 8` 上限）。

---

## 调试建议

1. 临时 `console.error(JSON.stringify(event))` 打印事件，确认 `content_block` 索引与 text/tool 交错顺序。  
2. `tool_use` 的输入以 `input_json_delta` 的 `partial_json` 分片到达，**必须拼接完再 `JSON.parse`**。  
3. 若模型先输出说明性文字再输出 `tool_use`，用户会先看到流式文本，再进入工具分支，体验与 Claude Code 类似；也正因如此，**不能用「数组下标」假设 `tool_use` 一定在 index 0**。  
4. 想验证累积器：分别测试「先 text 后 tool_use」与「两个 tool_use 块」两种响应，检查重建后的 `content` 顺序与每个 `input` 是否完整。

---

## 与 Lab 3 合并

将 `createMessageStreaming` 与 `PermissionGuard.wrapExecute` 放在同一 `runAgentTurn` 即可；无额外冲突。

---

## 小结

| 要点 | 内容 |
|------|------|
| UX | `stdout.write` 逐字输出 |
| 正确性 | 累积完整 `content` 再写 history |
| 工具 | `input_json_delta` 拼接 |

---

## 非流式与流式统一封装（可选）

若希望同一套 `runAgentTurn` 在配置中切换模式，可提取：

```typescript
async function callModel(
  client: Anthropic,
  params: Anthropic.Messages.MessageCreateParamsNonStreaming,
  streaming: boolean
): Promise<AccumulatedMessage> {
  if (!streaming) {
    const message = await client.messages.create(params);
    return {
      content: message.content,
      stopReason: message.stop_reason,
      usage: {
        input_tokens: message.usage.input_tokens,
        output_tokens: message.usage.output_tokens,
      },
      model: message.model,
    };
  }
  const stream = await client.messages.create({ ...params, stream: true });
  process.stdout.write("\n助手: ");
  const message = await streamToMessage(stream, (t) => process.stdout.write(t));
  process.stdout.write("\n\n");
  return message;
}
```

注意：`streamToMessage` 返回的是本 Lab 自定义的 `AccumulatedMessage`（不是伪造的 `Message`），它不包含 `id` 等字段；但 **`content` 结构**与真实响应同构，足以驱动 `extractToolUses` 与 history 追加。若用 `client.messages.stream().finalMessage()`，拿到的则是完整的 `Message`。

---

## SDK 版本与事件类型

`MessageStreamEvent` 的联合成员名随 `@anthropic-ai/sdk` 小版本可能增减（依赖请装当前 `latest`，装好后先 `npm run typecheck`）。若 TypeScript 报错：

1. 在 `node_modules/@anthropic-ai/sdk/resources/messages` 中搜索 `MessageStreamEvent`。  
2. 为 `content_block_delta` 分支增加对新 `delta.type` 的 `switch` 分支，或用 `default` 忽略未知事件（但不要忽略 `error` 事件）。  
3. 升级 SDK 时运行 `npm run typecheck`，用编译器引导你补齐处理逻辑。

---

## 错误处理与重试（教学提示）

流中途若网络断开，`for await` 会抛错。可在循环外层包一层：

```typescript
async function withRetry<T>(fn: () => Promise<T>, times = 2): Promise<T> {
  let last: unknown;
  for (let i = 0; i <= times; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (i === times) break;
      await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
  }
  throw last;
}
```

生产环境还需区分 **429 / 5xx** 与 **4xx 业务错误**（Anthropic SDK 会抛出带 `status` 的错误对象）。

---

## 自检清单

- [ ] 纯文本对话时，终端逐字出现且无乱码。  
- [ ] 「先文本后 `tool_use`」的响应中，流结束后仍能解析出完整 `name` 与 `input`（且 `content` 顺序与原始块顺序一致）。  
- [ ] 响应含两个 `tool_use` 块时，两个 `input` 都能完整解析，不会互相覆盖。  
- [ ] 多轮工具调用中，每一轮 assistant `content` 均已写入 `history`。  

---

## 在 Claude Code 中对应什么

| 本 Lab | Claude Code（见正文） |
|---|---|
| SSE 事件顺序与 `message_delta` / `message_stop` | 第 4 篇 4.5：QueryEngine 消费 `stream: true` 并把事件映射为 `yield StreamEvent` |
| `streamToMessage` 累积块 | 4.10 / 4.11：除了文本与 `tool_use`，还要处理 `thinking` / `signature` 块与并行工具调用 |
| `input_json_delta` 拼接 | 4.6 工具请求收集：只有拼接完 `partial_json` 才能拿到合法入参、进入治理流水线 |
| `error` 事件与重试 | 第 14 篇第 2 节错误分类；本 Lab 末尾的 `withRetry` 只是教学提示 |

---

## 下一 Lab

[Lab 5：构建 MCP 服务器](./05-mcp-server.md) 将用 `@modelcontextprotocol/sdk` 实现 stdio MCP，并把远程工具挂入 Agent。
