# Lab 7：实现上下文压缩（摘要替换旧历史）

> **系列**：拆解 Claude Code · 第 19 篇实战 Lab  
> **对应正文**：第 8 篇 8.2–8.5（三层压缩与九节摘要）、8.8（手动 `/compact`）、8.7（API 层 compaction）  
> **前置**：完成 [Lab 1](./index.md)～[Lab 2](./02-tool-registry.md)；理解 `MessageParam[]` 的维护。  
> **版本提示**：示例代码已按 2026-12 官方 API 核对；模型 ID 与摘要模型以官方 model-config 文档为准（摘要默认用别名 `haiku`）。

---

## 学习目标

1. 在每次用户发话前（或每 N 轮后）评估**上下文长度**；本 Lab 用 **字符数近似 token**（教学用），避免引入额外 tokenizer 依赖。
2. 当总字符数超过触发阈值 `TRIGGER_CHARS` 时，调用 **Claude** 生成一段**不丢失关键决策与未完成事项**的对话摘要。
3. 用摘要 **替换** 旧消息，但 **保留最近 `keepLastTurns` 个完整「轮次」**（一条用户消息 + 其后直到下一条用户新意图之前的 assistant/tool_result 链算一轮）；并解释为什么不能按消息条数 `slice`。
4. 压缩后的 history 仍以合法 `MessageParam[]` 形式继续调用 `messages.create`，不出现孤立的 `tool_result`。

---

## 压缩策略流程图

```mermaid
flowchart TB
  H[当前 history] --> M{approxChars > triggerChars?}
  M -->|否| OK[直接请求]
  M -->|是| SPLIT["切分: splitIntoTurns 按轮拆成 head 待压缩 + tail 完整轮次"]
  SPLIT --> SUM[调用 Claude 生成摘要]
  SUM --> NEW[新 history = 摘要 user 消息 + tail]
  NEW --> OK
```

本 Lab 与 Lab 8 统一使用同一组常量：`triggerChars = 50_000`、`maxChars = 40_000`、`keepLastTurns = 6`（Lab 8 的 `mini-agent.config.json` 是唯一真值）。

---

## 近似 Token 与阈值

真实场景应使用官方 token 计数或 tokenizer；为保持依赖最小，本 Lab：

```typescript
export function approxChars(messages: import("@anthropic-ai/sdk/resources/messages").MessageParam[]): number {
  return JSON.stringify(messages).length;
}
```

经验系数：`chars / 4 ≈ tokens`（英文）；中文偏差更大，可把 `maxChars` 调低。

---

## 步骤 1：`compaction.ts` 实现

创建 `src/context/compaction.ts`（按「轮」切分是默认实现；按条 `slice` 作为反例在下一节说明）：

```typescript
import Anthropic from "@anthropic-ai/sdk";
import type { MessageParam } from "@anthropic-ai/sdk/resources/messages";

// 摘要默认用 Haiku 别名：官方会把 haiku 解析到当前 Haiku 系列（2026-12 为 Haiku 5.5/4.5，按提供商）
const SUMMARY_MODEL = process.env.SUMMARY_MODEL ?? "haiku";

export function approxChars(messages: MessageParam[]): number {
  return JSON.stringify(messages).length;
}

/** 该消息是否只含 tool_result 块（属于上一轮的延续，不是新一轮的起点） */
export function isOnlyToolResults(m: MessageParam): boolean {
  return (
    Array.isArray(m.content) &&
    m.content.length > 0 &&
    m.content.every(
      (b) =>
        typeof b === "object" &&
        b !== null &&
        "type" in b &&
        b.type === "tool_result"
    )
  );
}

/**
 * 按「轮」切分：一条非 tool_result 的 user 消息开启新的一轮；
 * 其后直到下一条用户新意图之前的 assistant / user(tool_result) 都归入该轮。
 */
export function splitIntoTurns(messages: MessageParam[]): MessageParam[][] {
  const turns: MessageParam[][] = [];
  let cur: MessageParam[] = [];
  for (const m of messages) {
    if (m.role === "user" && cur.length > 0 && !isOnlyToolResults(m)) {
      turns.push(cur);
      cur = [];
    }
    cur.push(m);
  }
  if (cur.length) turns.push(cur);
  return turns;
}

/**
 * 保留尾部 keepLastTurns 个完整轮次，将其余前缀压缩为一条 user 摘要消息。
 */
export async function maybeCompact(
  client: Anthropic,
  messages: MessageParam[],
  options: { maxChars: number; keepLastTurns: number }
): Promise<MessageParam[]> {
  if (approxChars(messages) <= options.maxChars) return messages;

  const turns = splitIntoTurns(messages);
  if (turns.length <= options.keepLastTurns + 1) return messages; // 至少留 1 轮给摘要

  const head = turns.slice(0, -options.keepLastTurns).flat();
  const tail = turns.slice(-options.keepLastTurns).flat();

  // 兜底断言：splitIntoTurns 保证 tail 首条是一条普通 user 消息，不会以孤立 tool_result 开头
  if (tail.length > 0 && tail[0].role === "user" && isOnlyToolResults(tail[0])) {
    throw new Error("compaction bug: tail starts with an orphan tool_result");
  }

  const summaryPrompt: MessageParam[] = [
    {
      role: "user",
      content: `请将下列对话历史压缩为简洁中文摘要，保留：
- 用户目标与约束
- 已执行的重要工具结果（路径、结论）
- 未完成的行动项与错误信息

原始消息(JSON)：\n${JSON.stringify(head).slice(0, 120_000)}`,
    },
  ];

  const sum = await client.messages.create({
    model: SUMMARY_MODEL,
    max_tokens: 1024,
    messages: summaryPrompt,
  });

  const text = sum.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n");

  const summaryMessage: MessageParam = {
    role: "user",
    content: `[上下文已压缩] 以下为此前对话的摘要，请在此基础上继续协助用户：\n\n${text}`,
  };

  return [summaryMessage, ...tail];
}
```

> **注意**：`JSON.stringify(head).slice(0, 120_000)` 防止摘要请求本身过大；生产应分块或多段摘要。`summaryMessage` 是 `user`，而 `tail` 的第一条也是普通 `user` 消息——Messages API 会把连续同角色消息合并处理；若你的中间层要求严格交替，可把摘要文本拼进 `tail[0]` 的 content 数组开头。

---

## 步骤 2：接入主循环

在每次 `history.push(用户输入)` **之后**、调用模型 **之前**。注意把 Lab 2 的 `const history` 改为 `let history`（压缩会重新赋值）：

```typescript
import { approxChars, maybeCompact } from "./context/compaction.js";

const TRIGGER_CHARS = 50_000;
const COMPACT_OPTIONS = { maxChars: 40_000, keepLastTurns: 6 };

// 注意：用 let，因为压缩后会重新赋值；Lab 8 把这几个常量放进配置
let history: MessageParam[] = [];

// ... 每轮：
history.push({ role: "user", content: line });

if (approxChars(history) > TRIGGER_CHARS) {
  console.error("[context] 压缩中…");
  history = await maybeCompact(client, history, COMPACT_OPTIONS);
}

await runAgentTurn(client, history, system, tools, registry);
```

`keepLastTurns: 6` 表示保留最近 **6 个完整轮次**（不是 6 条消息）。

---

## 为什么不能按消息条数切片（`splitIntoTurns` 的原理）

简化写法 `messages.slice(-N)`（按消息条数保留尾部）在**工具密集**对话中会出问题：若 tail 恰好从一条 `user(tool_result)` 开始，与之配对的 `assistant(tool_use)` 已被摘要进 head，下一轮 `messages.create` 会因为 `tool_result` 找不到对应的 `tool_use_id` 而返回 400。正确做法就是步骤 1 里的 `splitIntoTurns`：

1. 将 `MessageParam[]` 从左扫描，按「一条非 `tool_result` 的 user 消息」作为一轮起点。  
2. 其后直到下一条「用户新意图」之前的 assistant / user(tool_result) 都归入该轮。  
3. 压缩时**永远保留完整最近 K 轮**，而不是 K 条消息。

```mermaid
flowchart LR
  R1["轮1: user + assistant + tool..."] --> R2["轮2: ..."]
  R2 --> R3["轮3 最近"]
  R3 --> KEEP[整轮保留]
  R1 --> OLD[可摘要]
```

---

## 风险与缓解

| 风险 | 缓解 |
|------|------|
| 摘要丢失 tool_use/tool_result 配对 | 默认实现按轮切分（`splitIntoTurns`），tail 不会以孤立 `tool_result` 开头；并对 tail 首条做断言 |
| 摘要请求超上下文 | 对 `head` 分段多次摘要（`slice(0, 120_000)` 只是最简单的保护） |
| 摘要消息与 tail 首条同为 user | Messages API 会合并连续同角色消息；要求严格交替的环境可把摘要文本拼进 `tail[0]` |
| 字符近似不准 | 换用官方 token 计数 / tokenizer |

---

## 与 Claude Code 的「Compaction」

Claude Code 的上下文治理不是单一「摘要替换」，而是分层进行：约 **80%** 窗口时触发的自动压缩（阈值随模型与设置变化；`/autocompact <tokens>` 可调）、`/compact [focus]` 手动压缩、以及 API 层的上下文编辑（`context_management.edits` / compaction beta，见 8.7）。公开流传的摘要模板是**九节结构**（Primary Request and Intent / Key Technical Concepts / Files and Code Sections / Errors and fixes / Problem Solving / All user messages / Pending Tasks / Current Work / Optional Next Step，据社区对 v2.1.88 快照的还原，未经官方确认）。本 Lab 用「单条摘要 user 消息 + 尾部完整轮次」展示**最小可行实现**；详见第 8 篇 8.2–8.5 与 8.8。

> 提示：Claude Code 的「会话续接/恢复」（`claude -c`、`--resume`、`/resume`）属于会话持久化，不是上下文压缩；两者不要混为一谈（见第 8 篇与第 13 篇）。

---

## 使用更小模型做摘要（可选代码）

步骤 1 已把摘要模型改为环境变量 `SUMMARY_MODEL`（默认 `haiku` 别名，官方会解析到当前 Haiku 系列）。你也可以显式指定完整模型名，或回退到主模型：

```typescript
// 可选：显式指定完整模型名；或改成 process.env.ANTHROPIC_MODEL 回退到主模型
const SUMMARY_MODEL = process.env.SUMMARY_MODEL ?? "haiku";

const sum = await client.messages.create({
  model: SUMMARY_MODEL,
  max_tokens: 1024,
  messages: summaryPrompt,
});
```

摘要任务不要求最强推理，Haiku 类模型通常足够。模型 ID 随官方发布变化，以平台模型表与官方 `model-config` 文档为准。

---

## 扩展练习

1. 压缩时**剔除**纯寒暄轮次。  
2. 将摘要存盘为 `~/.mini-agent/sessions/id.json`（教学自定路径，非 Claude Code 真实路径），支持断点续聊。  
3. 把摘要模板改成正文 8.5 描述的九节结构，对比信息保真度。  
4. 在 `splitIntoTurns` 上写单元测试：构造「user → assistant(tool_use) → user(tool_result) → assistant(text)」的一轮，验证不会被切成两段。

---

## 压测脚本思路

1. 写脚本循环向 Agent 发送「再讲一个段子」类请求 30 次。  
2. 观察 `approxChars(history)` 曲线与压缩触发次数。  
3. 调整 `triggerChars` / `maxChars` / `keepLastTurns`，在**成本**与**遗忘率**之间折中。

---

## 小结

| 项目 | 建议 |
|------|------|
| 度量 | 教学用 `JSON.stringify` 长度；上线换 tokenizer |
| 切分 | 默认按「轮」保留尾部（`splitIntoTurns`），不要按消息条数 `slice` |
| 摘要 | 专用短模型（`SUMMARY_MODEL=haiku`）+ 明确 bullet 保留项 |
| 常量 | `triggerChars=50_000`、`maxChars=40_000`、`keepLastTurns=6`，与 Lab 8 配置一致 |

---

## 自检清单

- [ ] 构造 20 轮含工具调用的对话，超过 `triggerChars` 后触发压缩，下一轮 `messages.create` 不报 400（`tool_use` / `tool_result` 未错位）。  
- [ ] 压缩后 tail 的第一条是一条非 `tool_result` 的 user 消息。  
- [ ] 摘要中包含用户目标、关键工具结果、未完成事项与错误信息。  
- [ ] `history` 用 `let` 声明，压缩后新数组能继续被 `runAgentTurn` 使用。  

---

## 在 Claude Code 中对应什么

| 本 Lab | Claude Code（见正文） |
|---|---|
| `approxChars` 阈值触发 | 第 8 篇 8.4：自动压缩约 80% 阈值（随模型/设置变化；社区常引 167K/200K≈83.5%），`/autocompact` 可调 |
| `maybeCompact` 调模型生成摘要并写回 messages | 8.5 的九节摘要（社区还原）；压缩是客户端编排：估算 → 调模型摘要 → 写回 |
| 手动触发 | 8.8 `/compact [focus]`；`/rewind` 的「Summarize from here / up to here」 |
| 摘要请求本身 | 8.7 API 层 `context_management.edits[].type = "compact_20260112"`（`anthropic-beta: compact-2026-01-12`） |
| 保留最近 K 轮 | 对应 8.3 Tier1 微压缩「保留最近 5 个文件/工具结果」思路；本 Lab 保留的是完整轮次 |

---

## 下一 Lab

[Lab 8：完整项目整合](./08-full-integration.md) 将把 Lab 1～7 模块化为可配置工程并附运行检查清单。
