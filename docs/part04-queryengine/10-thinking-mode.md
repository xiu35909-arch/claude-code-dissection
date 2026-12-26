# 4.10 Thinking 模式：Extended Thinking 与 `thinking` 块

> **本节学习目标**
>
> - 解释 **Extended Thinking** 在 API 层面的基本语义（模型先「想」再答）。  
> - 理解 **`thinking` 内容块** 与 **`text` / `tool_use`** 的共存关系。  
> - 评估 Thinking 对 **工具调用时机、token 计费、UI 展示** 的影响。

---

## 为何需要「先想后说」？

常规模型输出是 **直接文本**；复杂推理任务中，用户希望看到 **中间推理链**（或至少让模型在内部有更长的推理预算）。**Extended Thinking** 让模型可以产出 **`thinking` 块**——在教学上可视为 **「草稿纸」**。

**生活类比**：数学题 **草稿纸** 与 **答题卡** 分离——草稿可以不交，但答题卡要工整；Thinking 类似 **草稿**，`text` 类似 **正式答案**。

```mermaid
flowchart LR
  TH["thinking 块 草稿推理"]
  TX["text 块 用户可见回复"]
  TU["tool_use 块 行动"]

  TH --> TX
  TH --> TU
```

---

## 消息内容中的块类型扩展

在 [4.4](./04-message-preparation.md) 的基础上，增加：

```typescript
type ThinkingBlock = {
  type: "thinking";
  thinking: string;
  signature: string; // 多轮工具调用回传 assistant 消息时必须原样带回
};

type RedactedThinkingBlock = {
  type: "redacted_thinking";
  data: string; // 思考内容被隐去/加密时返回，同样需原样回传
};

type AssistantContentBlock =
  | { type: "text"; text: string }
  | ThinkingBlock
  | RedactedThinkingBlock
  | ToolUseBlock;
```

> **`signature` 不是可选项**：扩展思考开启时，API 返回的 `thinking` 块带有一个 `signature`；下一轮把含 `tool_use` 的 assistant 消息原样带回时，thinking 块（含 signature）必须保留、不可改写或重排，否则请求会被拒绝。`redacted_thinking` 块同理。

| 块类型 | UI 默认 | 是否进入用户剪贴板 | 典型策略 |
|--------|---------|---------------------|----------|
| `thinking` | 可折叠（`Ctrl+O` 切换详细视图） | 依产品设置 | 尊重用户隐私与简洁 |
| `redacted_thinking` | 通常不直接展示 | 否 | 原样回传，不解析内容 |
| `text` | 完整展示 | 是 | 主通道 |
| `tool_use` | 显示为工具卡片 | 是（元数据） | 与执行器绑定 |

---

## 流式事件：Thinking 也有 delta

与 `text_delta` 并列，官方协议在 `content_block_delta` 里还有两类与思考相关的 delta（都按 `index` 归到对应块）：

| delta 类型 | 字段 | 说明 |
|------------|------|------|
| `thinking_delta` | `delta.thinking` | 思考文本增量 |
| `signature_delta` | `delta.signature` | 思考签名增量，拼接到该块的 `signature` |

```mermaid
sequenceDiagram
  participant API as API Stream
  participant Acc as Accumulator
  participant UI as TUI

  API-->>Acc: thinking_delta
  Acc-->>UI: 可选 实时折叠更新
  API-->>Acc: signature_delta
  Acc-->>Acc: 拼接到该块 signature
  API-->>Acc: text_delta
  Acc-->>UI: 主输出流
```

### 教学伪代码

```typescript
for await (const ev of stream) {
  if (isThinkingDelta(ev)) {
    yield { kind: "thinking_delta", text: ev.delta.thinking };
  }
  if (isSignatureDelta(ev)) {
    // 累积到对应块的 signature，不单独展示
    yield { kind: "thinking_signature_delta", index: ev.index };
  }
  if (isTextDelta(ev)) {
    yield { kind: "assistant_text_delta", text: ev.delta.text };
  }
}
```

---

## 对工具调用的影响：「想完再动手」？

| 行为 | 说明 |
|------|------|
| 同一轮内顺序 | 按 Messages API 规范，**thinking 块位于同一 assistant 消息的 `text` / `tool_use` 之前**；其后的 text 与 tool_use 可混排 |
| 多 `tool_use` | Thinking 可能 **预先规划** 多个调用 |
| 错误恢复 | 若 thinking 显示「我搞错了」，模型可能在 **下一轮** 自纠 |

```mermaid
flowchart TB
  subgraph round["同一 assistant 消息"]
    T0["thinking: 分析仓库结构"]
    T1["tool_use: list_dir"]
    T2["text: 向用户解释"]
  end
  T0 --> T1 --> T2
```

**教学结论**：QueryEngine **不必** 等 thinking 结束才开始收集 `tool_use`——收集逻辑仍 **以块类型为准**；但 UI 可能 **延迟高亮工具卡片** 直到 thinking 折叠完成（产品决策）。

---

## Token 与计费：Thinking 通常不免费

| 维度 | 影响 |
|------|------|
| 费用口径 | thinking 文本计入 **output tokens**，无论 UI 是否折叠或隐去都照常计费 |
| 压缩 | 长 thinking 占用历史、加速触达 **约 80% 自动压缩阈值**（阈值随模型/配置） |
| 回传成本 | 多轮工具调用要把 thinking 块原样带回，后续请求的输入侧也会变大 |

---

## 与历史压缩的摩擦

压缩策略需要决定：**是否保留 thinking**。

| 策略 | 优点 | 缺点 |
|------|------|------|
| 保留 | 调试价值高 | 占空间 |
| 丢弃 | 省 token | 丢推理轨迹 |
| 摘要 | 平衡 | 实现复杂 |

```mermaid
flowchart LR
  H["完整历史"]
  C["压缩器"]
  O["输出较短历史"]

  H --> C --> O
  C -.->|可选| DROP["strip thinking"]
```

---

## 安全与隐私：Thinking 可能更「直白」

| 风险 | 缓解 |
|------|------|
| 泄露内部策略 / 敏感上下文 | 建议：不把 thinking 写入共享日志或第三方遥测（产品策略建议，不是源码事实） |
| 误导用户 | UI 标注「模型思考过程，非最终结论」 |
| 合规 / 展示 | 默认折叠思考输出，`Ctrl+O` 切换；`showThinkingSummaries` 控制摘要；注意 Opus 5.5 / Sonnet 5.5 / Haiku 5.5 / Fable 等模型**无法关闭** thinking，以 2026-12 官方 `model-config` 为准 |

---

## QueryEngine 集成检查清单

| 检查项 | 说明 |
|--------|------|
| 解析器 | 识别 `thinking` 起止事件 |
| Accumulator | 与 `text`、`tool_use` 同索引管理 |
| `extractToolUses` | **忽略** thinking，只扫 `tool_use` |
| `yield` | 单独事件类型，供 UI 订阅 |
| 预算 | 将 thinking token 计入 `usage` |

---

## 与八步循环的映射

| 八步 | Thinking 相关 |
|------|----------------|
| 2～3 | 流式解析新增 delta 类型 |
| 1 | 压缩是否保留 thinking |
| 6 | token 预算更快触线 |

---

## API / SDK 侧：如何控制 thinking（2026-12 现状）

截至 2026-12，扩展思考（Extended Thinking）已是 Claude Code 的默认行为，不再是需要手动「打开」的可选开关。公开可调的入口主要有：

| 控制 | 官方方式（2026-12） |
|------|---------------------|
| 会话内切换 | `Option+T`（macOS）/ `Alt+T`（Windows/Linux）；或 `/config` 里的 thinking 开关（保存为 `alwaysThinkingEnabled`） |
| 关闭 | `MAX_THINKING_TOKENS=0` 环境变量；但 Opus 5.5 / Sonnet 5.5 / Haiku 5.5 / Fable 等模型**无法关闭**，由模型按 effort 自适应决定每步思考量 |
| 深度控制 | `/effort`、`--effort`、`CLAUDE_CODE_EFFORT_LEVEL` 或 `effortLevel` 设置；档位 `low` / `medium` / `high` / `xhigh` / `max`（随模型支持）；提示词中的 `ultrathink` 关键词可加深当轮推理 |
| 展示 | 默认折叠；`Ctrl+O` 切换详细输出；`showThinkingSummaries` 设置显示摘要（Anthropic API 交互会话默认收到 redacted thinking） |
| Messages API（自行调用） | 请求体 `thinking: { type: "enabled", budget_tokens: N }` 开启固定预算；或使用自适应思考配合 `output_config.effort`；交错思考见 `interleaved-thinking` beta |

```mermaid
flowchart LR
  CLI["CLI 配置 /effort /config"]
  CTX["QueryContext.flags（教学名）"]
  REQ["Messages 请求（thinking / effort）"]
  CLI --> CTX --> REQ
```

> 具体字段与可用档位以官方 `model-config` 文档与平台 Messages API 文档为准；本节的 QueryContext 是教学拟名，不代表源码符号。

---

## UI 策略矩阵

| 用户画像 | 推荐展示 |
|----------|----------|
| 默认开发者 | 折叠面板 + 「显示思考过程」快捷键 |
| 演示模式 | 仅显示 `text`，避免泄露中间推理 |
| 调试模式 | 完整 thinking + 原始事件时间线 |

```mermaid
flowchart TB
  subgraph modes["显示模式"]
    M1["hidden"]
    M2["collapsed"]
    M3["expanded"]
  end
  USER["用户设置"] --> modes
```

---

## 与工具治理的交叉：Thinking 里「计划」是否算承诺？

| 观点 | 工程处理 |
|------|----------|
| 计划可变更 | **以实际 `tool_use` 为准**，thinking 仅为解释 |
| 计划误导用户 | UI 提示「可能修订」 |

这能避免 **把草稿当合同** 的法律/体验风险。

---

## 调试清单：Thinking 相关 bug 从哪查？

1. **事件类型未识别** → 流解析器缺分支，`thinking` 被丢弃。  
2. **块顺序错乱** → `index` 与 `content_block_start` 映射错误。  
3. **token 暴涨** → 长 thinking 未参与压缩策略。  
4. **工具未触发** → 误以为 thinking 结束才算「模型说完」—应检查 **`tool_use` 是否已闭合**。

```mermaid
flowchart TB
  BUG["症状: 工具不执行"]
  A["accumulator 是否 finalize?"]
  B["tool JSON 是否 parse 成功?"]
  C["权限是否 deny?"]
  BUG --> A --> B --> C
```

---

## 与异步生成器：`yield` 顺序保证

Thinking delta、signature delta 与 text delta 到达时按事件顺序 `yield`，UI 按时间序渲染即可：按 Messages API 规范，thinking 块本就位于同一条 assistant 消息的 `text` / `tool_use` 之前，客户端不需要也不应该「强行重排」。

| 做法 | 结果 |
|------|------|
| 保序 | 与模型真实节奏一致 |
| 强行重排 | 可能 **误导** 用户理解因果，还会破坏 `index` 与块的对应 |

---

## 小结

- **Extended Thinking** 通过 **`thinking` 块**（以及 `redacted_thinking`）暴露或强化推理过程；块里的 **`signature` 必须原样回传**。  
- QueryEngine 把它当作 **又一类 `content` 块** 做流式累积（`thinking_delta` + `signature_delta`）与 `yield`。  
- **工具调用** 仍以 `tool_use` 为准；2026-12 官方产品中 thinking 默认开启，主要由 **effort 档位** 与 `MAX_THINKING_TOKENS` / `ultrathink` 调节，影响 **体验、计费与压缩策略**。  

下一篇：[4.11 并行工具执行器](./11-parallel-executor.md)。
