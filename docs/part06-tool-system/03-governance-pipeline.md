# 6.3 工具治理流水线 — 教学归纳：核心 11 步 + 3 类可选扩展

> **前置阅读**：[6.2 Tool 接口设计](./02-tool-interface.md)

> **口径说明**：本节的「14 步」是**教学归纳**，**不是源码里编号 1–14 的函数或步骤**。官方文档没有「十四步治理流水线」这一说法；它把 3.4.6 的执行链（校验→权限→确认→执行→日志）与 7.6 的权限评估流程拼成一张便于记忆的图：**核心 11 步 + 3 类可选扩展（重试 / 限流 / 结果裁剪）**。真实流程中，权限规则、工具特定检查、auto 模式分类器与用户确认是紧耦合的，本节为讲解把它们拆开编号。

---

## 学习目标

完成本节学习后，你应该能够：

1. **按顺序复述** 本节教学流水线的各步职责：核心 11 步从解析输入到结构化输出，外加 3 类可选扩展。
2. **解释** `PreToolUse` 为何可以**改写或拦截**调用，以及它与正式权限决策的次序与边界。
3. **说明** 分类器在 Claude Code 中的位置：它是 **auto 模式**（以及 plan 模式的 shell 审批）里的安全检查环节，而不是对所有调用的固定步骤。
4. **关联** 遥测日志、`tool.call()` 与 `tool_result` 写回消息历史之间的数据流。
5. **对照** 自家产品：哪些步骤可省略、哪些**不可省略**（安全与合规）。

---

## 生活类比：银行大额转账

把一次工具调用想象成**柜台办理大额转账**：

1. **解析**客户填单（JSON）是否缺栏。
2. **Schema 校验**格式是否合法。
3. **`validateInput`** 业务规则（收款人黑名单等）。
4. **`PreToolUse`** 像**主管改单**：可要求补材料、改金额或直接拒办。
5. **权限规则匹配**看角色、额度、时间（授权岗）。
6. **分类器复核**像**风控预审**——只在走自动审批通道（auto 模式）时才上场。
7. **用户确认**像**客户签字**确认最终金额。
8. **`tool.call()`** 真正划账。
9. **遥测**记账本、供审计。
10. **`PostToolUse`** 事后短信通知、触发反洗钱规则。
11. **结构化输出**给客户一张**标准回执**（非手写便条）。

流水线越长，**延迟**可能越高，但**事故率**通常越低——工程上要在二者间折中。

---

## 治理步骤总表（核心 11 步 + 3 类可选扩展）

> 记住口径：**11 步是教学主线，12–14 是「按需叠加的工程扩展」**，不是每一步必经。不同实现可能合并或拆分步骤。

| 步骤 | 名称（教学用） | 一句话职责 |
|------|----------------|------------|
| 1 | 解析输入 | 将原始 tool_call 解析为结构化对象 |
| 2 | 校验 Schema | Zod / 等价校验入参形状与类型 |
| 3 | validateInput | 工具级业务规则（路径白名单、范围等） |
| 4 | PreToolUse Hook | 可拒绝、要求确认，或经 `updatedInput` 改写**同一工具**的入参 |
| 5 | 权限规则匹配 | `permissions.deny / ask / allow` 规则（deny 优先）+ 工具特定检查（如 Bash 命令模式、路径） |
| 6 | 分类器复核（仅 auto 模式） | 后台分类器对即将执行的操作做安全检查；plan 模式的 shell 审批也用它 |
| 7 | 用户确认 | 需要时弹出选项菜单（Yes / Yes, and don't ask again / No…）；后台会话忽略或转交 |
| 8 | tool.call() | 执行真实副作用或只读操作 |
| 9 | 遥测日志 | 事件、耗时、结果摘要、关联 traceId |
| 10 | PostToolUse Hook | 审计、缓存失效、副作用链；失败走 `PostToolUseFailure` |
| 11 | 结构化输出 | 映射为统一 `tool_result` 写回消息历史 |
| 12 | （扩展）重试策略 | 可选：可恢复错误（429 / 5xx 等）的有限重试与退避 |
| 13 | （扩展）速率限制 | 可选：令牌桶、并发上限与配额防刷 |
| 14 | （扩展）结果裁剪 | 可选：大 payload 截断、哈希存档（Bash 默认约 30,000 字符内联即属此类） |

> **与源码的关系**：步骤 1–11 是作者按官方文档与社区还原整理的教学顺序；v2.1.88 快照社区还原中可见的校验、权限与 Hook 逻辑并不以「14 个编号步骤」的形式出现，请勿把本节当作源码目录结构。

---

## Mermaid：完整流程图（主路径 + 拦截）

```mermaid
flowchart TD
  S1["1 解析输入"]
  S2["2 校验Schema"]
  S3["3 validateInput"]
  S4["4 PreToolUse（可改写入参/拒绝）"]
  S5["5 权限规则匹配"]
  S6["6 分类器复核（仅auto模式）"]
  S7["7 用户确认"]
  S8["8 tool.call()"]
  S9["9 遥测日志"]
  S10["10 PostToolUse"]
  S11["11 结构化输出"]
  E12["扩展：重试/限流/结果裁剪"]
  S1 --> S2
  S2 -->|"失败"| F1["返回校验错误"]
  S2 --> S3
  S3 -->|"失败"| F2["返回业务错误"]
  S3 --> S4
  S4 -->|"deny"| F3["返回Hook拒绝"]
  S4 --> S5
  S5 -->|"deny"| F4["返回未授权"]
  S5 --> S6
  S6 -->|"计划/自动模式下可能改判为ask"| S7
  S6 --> S7
  S7 -->|"拒绝"| F5["用户拒绝"]
  S7 --> S8
  S8 --> S9
  S9 --> S10
  S10 --> S11
  S8 -.-> E12
  E12 -.-> S9
```

> 读图提示：分类器只在 `auto` 模式（以及 plan 模式下审批 shell 命令）参与；`default`、`acceptEdits`、`plan` 的文件编辑、`dontAsk`、`bypassPermissions` 各自走不同的规则分支，详见第 7 篇。

---

## 教学示意（非源码）：流水线骨架（伪代码）

> 下面是把上表 11 步核心落成可读逻辑的**教学伪代码**，不是泄露源码；Hook 决策字段按官方 `PreToolUse` 输出（`hookSpecificOutput.permissionDecision` + `updatedInput`，见第 16 篇）简化书写。

```typescript
type ToolCallResult =
  | { status: "ok"; output: unknown }
  | { status: "error"; code: string; message: string; retryable?: boolean };

async function runGovernedToolCall(
  raw: unknown,
  tool: ToolDefinition<unknown, unknown>,
  ctx: ExecutionContext,
): Promise<ToolCallResult> {
  // 1 解析输入
  const parsed = parseToolCallPayload(raw);
  if (!parsed.ok) return { status: "error", code: "parse", message: parsed.error };

  // 2 校验 Schema
  const schemaResult = tool.inputSchema.safeParse(parsed.data);
  if (!schemaResult.success) {
    return { status: "error", code: "schema", message: formatZod(schemaResult.error) };
  }
  let input: unknown = schemaResult.data;

  // 3 validateInput（工具级业务规则）
  const vi = await tool.validateInput?.(input, ctx);
  if (vi && !vi.ok) return { status: "error", code: "validateInput", message: vi.reason };

  // 4 PreToolUse Hook：permissionDecision = allow | deny | ask；updatedInput 改写同一工具入参
  const pre = await ctx.hooks.preToolUse({ tool: tool.name, input });
  if (pre.permissionDecision === "deny") {
    return { status: "error", code: "pre_hook", message: pre.permissionDecisionReason };
  }
  input = pre.updatedInput ?? input;

  // 5 权限规则：deny > ask > allow；工具特定检查（路径 / 命令模式等）在这里合并
  const rule = await ctx.policy.matchRules({ tool: tool.name, input });
  if (rule === "deny") return { status: "error", code: "denied", message: "命中 deny 规则" };

  // 6 分类器复核：仅 auto 模式（教学简化为同步返回 safe / unsafe）
  let decision: "allow" | "ask" = rule === "allow" ? "allow" : "ask";
  if (ctx.permissionMode === "auto") {
    decision = (await ctx.classifier.review({ tool: tool.name, input })) === "safe" ? "allow" : "ask";
  }

  // 7 用户确认（选项菜单）；非交互会话中 ask 通常等价于拒绝
  if (decision === "ask" && !(await ctx.ui.confirm({ tool: tool.name, input }))) {
    return { status: "error", code: "user_denied", message: "用户拒绝" };
  }

  // 8 call
  const started = Date.now();
  let output: unknown;
  try {
    output = await tool.call(input, ctx);
  } catch (e) {
    emitTelemetry({ tool: tool.name, phase: "call", ms: Date.now() - started, error: String(e) });
    await ctx.hooks.postToolUseFailure?.({ tool: tool.name, input, error: String(e) });
    return { status: "error", code: "exception", message: String(e), retryable: isTransient(e) };
  }

  // 9 遥测
  emitTelemetry({ tool: tool.name, phase: "call", ms: Date.now() - started, ok: true });

  // 10 PostToolUse
  const post = await ctx.hooks.postToolUse({ tool: tool.name, input, output });
  output = post.output ?? output;

  // 11 结构化输出（写回消息历史中的 tool_result）
  const structured = structureToolResult(tool.name, output);
  return { status: "ok", output: structured };
}

// 扩展 12–14（重试 / 限流 / 结果裁剪）不在主函数内，通常以包装器叠在第 8–11 步之外。
function withRetry(fn: typeof runGovernedToolCall, maxRetries = 2) {
  return async (...args: Parameters<typeof runGovernedToolCall>): Promise<ToolCallResult> => {
    let delay = 300;
    for (let i = 0; ; i++) {
      const r = await fn(...args);
      if (r.status === "ok" || !r.retryable || i >= maxRetries) return r;
      await sleep(delay);
      delay *= 2;
    }
  };
}
```

---

## 关键交互：PreToolUse 与权限决策的边界

| 维度 | PreToolUse Hook | 权限规则 + 分类器（正式权限） |
|------|-----------------|-------------------------------|
| 典型实现 | 用户配置的 command / http Hook（见第 16 篇） | `settings.json` 的 allow/ask/deny、工具内置检查、auto 模式分类器 |
| 能否改参数 | **可以**：`updatedInput` 替换**同一工具**的入参 | **不能**：只返回 allow / ask / deny，不修改参数 |
| 能否换工具 | **不能**：Hook 不能把一次 `Bash` 调用改成别的工具名 | 不适用 |
| 失败体验 | 退出码 2 或 `permissionDecision: "deny"`，带原因给模型 | 选项菜单或直接拒绝 |
| 测试策略 | 单元 + 集成（喂 JSON 给 Hook 脚本） | E2E + 合规用例 |

> **注意**：`PreToolUse` 的 `allow` 不会绕过显式 `ask` 规则；`modify`（即 `updatedInput`）只能改同一工具的入参，且修改后的入参仍要通过校验与权限检查。

**反模式**：把「是否允许访问网络」只放在 PostToolUse —— 太迟，流量已发出。

---

## 遥测字段建议（表）

| 字段 | 用途 |
|------|------|
| `traceId` / `spanId` | 分布式追踪（宿主自建时） |
| `toolName` | 聚合 QPS、错误率 |
| `permissionMode` / `decisionSource` | 区分规则、分类器、用户确认、Hook |
| `classifierVerdict` | auto 模式分类器效果评估（仅 auto 模式有值） |
| `durationMs` | 性能回归 |
| `outcome` | ok / denied / error |
| `payloadBytes` | 大结果监控 |

---

## 小结

- **治理流水线**把「模型想做的事」变成「可被审计、可被拒绝、可修正的事」；它是**教学归纳**（核心 11 步 + 3 类扩展），不是源码里的 14 个编号步骤。
- **PreToolUse** 与 **权限规则 / 分类器 / 用户确认** 是前后两道闸门：前者能改「同一工具的参数」、能拒绝；后者决定放行、询问还是拒绝。
- **分类器不是万能关卡**：它只在 auto 模式（及 plan 的 shell 审批）中参与。
- **遥测 + PostToolUse** 连接运维与合规，**结构化输出**连接下一轮对话。

---

## 自测题

1. 若 PreToolUse 允许无限改写参数，可能引入何种攻击面？Hook 的 `updatedInput` 为什么只能改「同一工具」的入参？
2. PreToolUse 返回 `allow` 能否绕过用户在 `settings.json` 里写的显式 `ask` 规则？
3. 哪些步骤在**只读工具**上可以简化仍不破坏安全？为什么分类器只出现在 auto 模式？

**上一节**：[6.2](./02-tool-interface.md) · **下一节**：[6.4 BashTool](./04-bash-tool.md)
