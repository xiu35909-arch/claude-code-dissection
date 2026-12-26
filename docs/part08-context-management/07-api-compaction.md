# 8.7 API 层 compaction：`compact-2026-01-12` 与上下文编辑

> 在请求里贴一张「达到阈值请帮我摘要」的标签（`anthropic-beta: compact-2026-01-12`），Messages API 才知道该在服务端替你压缩旧历史。

> 来源：本节 API 字段与参数以 Anthropic 官方文档 *Compaction at a token threshold*（https://platform.claude.com/docs/en/build-with-claude/compaction-threshold，2026-12 核对）为准。注意：`compact-2026-01-12` 是 **Messages API 的 beta 头**，不是 Claude Code 客户端发往 API 的「compaction profile」；也不存在 `X-Compaction-Profile` 这类请求头。

---

## 本节学习目标

1. **区分** Messages API 的服务端 compaction 与 Claude Code 的自动压缩/`/compact`：**协议层能力** vs **客户端编排的交互流程**。
2. **识别** 真实字段：`anthropic-beta: compact-2026-01-12`、`context_management.edits[].type = "compact_20260112"`、`trigger` 默认 `{"type":"input_tokens","value":150000}`（最小 50,000）。
3. **了解** 2026-12 官方支持面，以及 `pause_after_compaction`、`instructions` 与 `max_tokens` 对摘要的约束。
4. **解释** `compaction` block 的往返方式：把响应内容原样 append 回 messages，API 会在下一轮忽略 `compaction` block 之前的内容。
5. **对照** 服务端 compaction 与 context editing：前者把旧历史压成摘要，后者清理旧工具结果/旧思考块。

---

## 生活类比：快递箱上的「易碎/冷链」标签

同样的包裹：

- 贴上 **冷链** 标签，分拣系统会走冷库线路；
- 没贴标签，可能当普通件处理，夏天就化了。

`anthropic-beta: compact-2026-01-12` 就是这张标签：**显式 opt-in，告诉 Messages API 这套请求可以用服务端 compaction 能力**。不贴标签，API 不会替你压缩。

---

## 概念架构表

| 层级 | 角色 | 典型载体 |
|------|------|----------|
| 交互层 | 用户触发 | 客户端 `/compact [instructions]`（Claude Code 发起独立摘要请求） |
| 会话层 | 占用治理 | Claude Code 自动压缩（autocompact，客户端编排） |
| API 层 | 服务端能力 | Messages API：`anthropic-beta: compact-2026-01-12` + `context_management.edits[]` 的 `compact_20260112` |
| 协议层 | 更轻量的上下文编辑 | `context_management.edits[]` 的清理类 edit（context editing：清理旧工具结果/旧思考块） |

> Claude Code 自身的自动压缩**不依赖**这个 beta 头；它按 [8.4](./04-auto-compaction.md) 的方式在客户端编排。本节讲的是「你自己调用 Messages API 时」的服务端能力。

---

## Mermaid：请求中的服务端 compaction

```mermaid
sequenceDiagram
  participant App as 调用方（你的服务）
  participant API as Messages API
  participant M as 模型
  App->>API: POST /v1/messages（anthropic-beta: compact-2026-01-12；context_management.edits: compact_20260112）
  API->>API: 输入 token 达到 trigger 阈值
  API->>M: 生成摘要（包在 summary 标签中）
  M-->>API: 摘要文本
  API->>API: 创建 compaction block
  API-->>App: 响应（先 compaction block，再继续正文）
  Note over App,API: 下一轮把响应原样 append 回 messages；API 自动忽略 compaction block 之前的内容
```

---

## 最小可运行示例（官方字段）

```bash
curl https://api.anthropic.com/v1/messages \
  -H "x-api-key: $ANTHROPIC_API_KEY" \
  -H "anthropic-version: 2026-10-21" \
  -H "anthropic-beta: compact-2026-01-12" \
  -H "content-type: application/json" \
  -d '{
    "model": "claude-opus-5-6",
    "max_tokens": 16000,
    "messages": [
      { "role": "user", "content": "Help me build a website" }
    ],
    "context_management": {
      "edits": [
        { "type": "compact_20260112" }
      ]
    }
  }'
```

> 不带 `trigger` 时，默认在 **150,000 input tokens** 触发；`trigger` 形如 `{"type":"input_tokens","value":150000}`，`input_tokens` 是唯一支持的 trigger 类型，`value` 最小为 **50,000**。请求的 `max_tokens` 同时给摘要长度封顶——太低时摘要可能被截断甚至缺失，且 API **不会报错**（Opus 5.6 建议至少 16,000；`xhigh`/`max` effort 至少 64,000 并开流式）。

---

## 支持模型（2026-12 官方）

| 模型族 | 支持 API 层 compaction（beta） |
|--------|-----------------------------|
| Fable 5.2 / 5.1 / 5、Mythos 5.2 / 5.1 / 5 | 支持 |
| Opus 5.6 / 5.5 / 5、Opus 4.8 / 4.7 / 4.6 | 支持 |
| Sonnet 5.6 / 5.5 / 5、Sonnet 4.6 | 支持 |
| Haiku 5.5、Haiku 4.5（`claude-haiku-4-5-20251001`） | 支持 |

支持平台：Claude API（beta）、Amazon Bedrock（beta）、Claude Platform on AWS（beta）、Claude Models on Google Cloud（beta）、Microsoft Foundry（beta）。官方列表会随模型发布更新，以文档为准。

---

## TypeScript SDK 示例（官方）

```typescript
const client = new Anthropic();

const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [
  { role: "user", content: "Help me build a website" }
];

const response = await client.beta.messages.create({
  betas: ["compact-2026-01-12"],
  model: "claude-opus-5-6",
  max_tokens: 16000,
  messages,
  context_management: {
    edits: [
      { type: "compact_20260112" }
    ]
  }
});

// 把响应（含可能的 compaction block）原样 append 回 messages，才能继续压缩后的对话
messages.push({ role: "assistant", content: response.content });
```

> 这是**你自己调用 Messages API** 的写法，不是 Claude Code 内部实现。不要把它当成 Claude Code 发出的请求头。

---

## 参数表（官方）

| 参数 | 类型 | 默认 | 说明 |
|------|------|------|------|
| `type` | string | 必填 | 必须为 `"compact_20260112"` |
| `trigger` | object | `{"type": "input_tokens", "value": 150000}` | 何时触发压缩；`input_tokens` 是唯一支持的 trigger 类型；`value` 至少 50,000 |
| `pause_after_compaction` | boolean | `false` | 生成摘要后暂停，响应 `stop_reason` 为 `"compaction"` |
| `instructions` | string | `null` | 自定义摘要提示词；提供时**完全替换**默认提示词 |

补充：

- 默认摘要提示词因模型而异，但都把摘要包在 `<summary></summary>` 中，要求写出状态、下一步、经验教训等「未来上下文继续任务所需的信息」。
- 启用 `pause_after_compaction` 后，即使没写出摘要 API 也会暂停：此时 `compaction` block 的 `content` 为 `null`（若安全机制拦截摘要，`stop_reason` 可能为 `refusal`），继续时应保留原始 messages。
- 使用自定义 `instructions` 时，部分新模型（Fable 5.2/5.1、Mythos 5.2/5.1、Opus 5.6/5.5、Sonnet 5.6/5.5、Haiku 5.5）只从可见对话摘要，早先 thinking blocks 里的细节不会进入摘要；需要那些细节时保留默认提示词。
- 流式响应里，`compaction` block 的形态与文本块不同：`content_block_start` 之后是**单个** `content_block_delta`（`compaction_delta`，一次性给出完整摘要，无中间流式），再 `content_block_stop`。

---

## 自动摘要：用户可感知的信号

| 信号 | 可能含义 |
|------|----------|
| 下一轮上下文明显变短 | 响应里带有 `compaction` block，API 在下一轮忽略它之前的内容 |
| 旧栈追踪不见 | 被摘要成一句错误描述 |
| 任务仍在 | 摘要保留了请求、关键代码片段与下一步 |
| 摘要为空 | 摘要被 `max_tokens` 截断或被安全机制拦截；原始 messages 应保留 |

---

## 与 Claude Code 自动压缩（Tier2）的关系

两者是**独立的**：

```text
Claude Code 自动压缩（客户端编排）
  触发：Claude Code 自己估算占用（默认在模型上下文边界；原生 1M 模型 auto 约 400K）
  动作：发独立摘要请求 → 写回 messages
  控制：/autocompact、autoCompactWindow、CLAUDE_CODE_AUTO_COMPACT_WINDOW

Messages API compaction（服务端能力）
  触发：请求带 anthropic-beta: compact-2026-01-12 + compact_20260112 edit，input tokens 达 trigger（默认 150K，最小 50K）
  动作：API 生成 compaction block 并继续响应
  控制：trigger、instructions、pause_after_compaction、max_tokens
```

即使去掉 beta 头，Claude Code 的自动压缩照样存在；反过来，加了 beta 头的普通 API 请求也不会因此变成 Claude Code。

---

## 兼容性注意

| 场景 | 建议 |
|------|------|
| Claude Code 用户 | 不需要手动加这个 beta 头；用 `/compact`、`/autocompact`、`/context` 即可 |
| 自建调用 Messages API | 确认模型在官方支持列表中；beta 能力要显式加 `anthropic-beta` |
| 自建代理/网关 | 透传 `anthropic-beta` 与 `context_management` 字段，并确认会保留响应中的 `compaction` block |
| 模型切换 | 不同模型摘要长度不同；Opus 5.6 建议 `max_tokens` ≥ 16,000 |
| 安全 | 摘要可能包含敏感值；官方提醒不要直接把摘要展示给终端用户 |

---

## 练习

1. Claude Code 的自动压缩与 Messages API 的 `compact_20260112` 分别由谁触发？去掉 beta 头，Claude Code 还会自动压缩吗？  
2. 给一个使用 `pause_after_compaction` 的流程：收到 `stop_reason: "compaction"` 后你要做什么？如果 `compaction` block 的 `content` 为 `null` 呢？  
3. 写一段「发布说明」文案，告知团队自己的服务将启用这一 beta 能力与对应的回滚方式。

---

## FAQ

**Q：`2026-01-12` 是什么日期？**  
A：beta 头 `compact-2026-01-12` 名称里的版本日期，对应 edit 类型 `compact_20260112`；它标记这套服务端 compaction 能力的协议版本，不是 Claude Code 的版本号。2026-12 核对时仍为 beta，正式 GA 后名称或字段可能变化，以官方文档为准。

**Q：会改变计费吗？**  
A：会。生成摘要本身按模型正常计 token；之后的请求只发送压缩后的历史，输入更短。用响应的 `usage` 字段对比压缩前后的输入 token。

---

## 小结

API 层 compaction 是 **Messages API 的 beta 能力**：用 `anthropic-beta: compact-2026-01-12` 显式 opt-in，在 `context_management.edits` 里声明 `compact_20260112`；API 在 `trigger`（默认 150K，最小 50K）处生成 `compaction` block，下一轮忽略它之前的历史。它与 Claude Code 客户端编排的自动压缩、以及用户 `/compact [instructions]` 的主动控制是**三套可对照但独立的机制**。

---

## 附录：排障 checklist

| 现象 | 检查 |
|------|------|
| 没触发摘要 | `trigger.value` 是否高于实际 input tokens；`input_tokens` 是唯一 trigger 类型；最小 50K |
| 摘要被截断或缺失 | `max_tokens` 太低（还会静默无报错）；Opus 5.6 至少 16,000 |
| 请求报错不支持 | 模型是否在官方支持列表内；是否漏了 `anthropic-beta` 头 |
| 下一轮上下文没变短 | 是否把含 `compaction` block 的响应原样 append 回 messages |
| 摘要丢了关键信息 | 用 `instructions` 自定义提示词，并写清必须保留什么；或保留默认提示词以纳入 thinking 中的细节 |

---

## 扩展：用 `usage` 与 `stop_reason` 做可观测性

把每次响应的关键字段记进日志（示例为示意值）：

```json
{
  "stop_reason": "compaction",
  "usage": {
    "input_tokens": 151204,
    "cache_read_input_tokens": 98000,
    "cache_creation_input_tokens": 0,
    "output_tokens": 2100
  }
}
```

排障时对比压缩前后的 `input_tokens` 与缓存字段，确认摘要是否真的让后续请求变短。

---

## Mermaid：三种上下文编辑的分工

```mermaid
flowchart LR
  CTX[长会话上下文] --> Q{谁在改上下文?}
  Q -->|Claude Code 客户端| CC["自动压缩 / /compact：调模型生成摘要后写回 messages（替代旧历史）"]
  Q -->|你的 API 请求| API1["compact_20260112：达到阈值时生成 compaction block（摘要旧历史）"]
  Q -->|你的 API 请求| API2["context editing：清理旧工具结果 / 旧思考块，不生成摘要"]
```
