# 17.2 Prompt 缓存：从「每轮全价」到「前缀命中」

> **本节焦点**：Prompt Caching 如何把重复出现的**长前缀**从「全价输入」变成「低价缓存读」，从而在长会话中实现数量级节省。

> **相关章节**：原理与 100 轮推演以 [5.5 Token 缓存经济学](../part05-prompt-engineering/05-token-economics.md) 为唯一数字源；失效原因见 [5.6 缓存失效陷阱](../part05-prompt-engineering/06-cache-pitfalls.md)；压缩与缓存的关系见 [8.6 缓存感知压缩](../part08-context-management/06-cache-aware.md)；官方口径见 https://code.claude.com/docs/en/prompt-caching 。本节补充 Claude Code 使用侧的约定与观测方法。

---

## 学习目标

1. **说明** Prompt 缓存的「前缀一致」原理与**字节级**匹配直觉。
2. **量化** 100 轮 Opus 5.5 级会话的成本：无缓存约 **$84**、高缓存命中约 **$9**（教学推算，假设与算式见 5.5）。
3. **解释** 缓存读倍率（按模型 **0.025×–0.1×**；Opus 5.5 / Sonnet 5.5 为 **0.05×**，即 $0.10 vs $2 / 百万）意味着什么。
4. **列举** 提高命中率的工程手段：稳定 system、工具顺序固定、避免无意义抖动。
5. **规避** 反模式：在每轮前缀末尾追加时间戳、随机 UUID 等「破坏前缀」的做法。

---

## 生活类比：图书馆编目与「快速取书」

想象你在写博士论文，每天都要引用同一套**基础参考书目 + 实验室安全守则**（几十页）。  

- **无缓存**：每天去图书馆，馆员把**整套守则重新复印一遍**再给你 —— 贵、慢。  
- **有缓存**：第一天「登记入库」（**缓存写**，一次性较贵），之后只给你**索书号条**（**缓存读**，极便宜）。

模型侧的「前缀」就是那套**永远不变的章节目录**；你每轮新问的问题只是**目录后面的新页**。

---

## 核心数据（教学用，2026-12-22 官方价）

沿用 [5.5](../part05-prompt-engineering/05-token-economics.md) 的简化模型：每轮有 **200k token 的稳定前缀** + **10k token 新增输入**，共 100 轮，**只计输入侧**，按 Opus 5.5（输入 $4/M、缓存读 $0.20/M、5m 缓存写 $5/M）估算：

| 场景 | 粗算（示意） | 相对 |
|------|--------------|------|
| 100 轮会话，**无缓存**，Opus 5.5 | **约 $84**（210k × 100 × $4/M） | 基准 100% |
| 同会话，**有缓存**、高命中（5m TTL） | **约 $9**（每轮 $0.08 × 100 + 首轮写入 $1.00） | **约省 89%** |
| 同为高命中，改用 1h TTL | 约 $9.6（首轮写入 $1.60） | 约省 89% |
| 缓存**读**倍率 | Opus 5.5 / Sonnet 5.5 = 0.05×；Fable 5.2 = 0.025×；Haiku 5.5 等 = 0.1× | 不是一个固定「一折」 |

> 注：真实数字取决于每轮输入输出 Token、前缀长度、TTL 是否过期、是否跨模型失效等。旧版曾写的「$50–100 vs $10–19」是在 $15/$75 历史价下的另一组算例，本版统一以上表与 5.5 为准。此处强调**数量级与前提**。

```mermaid
sequenceDiagram
  participant C as 客户端
  participant API as Claude API
  Note over C,API: 首轮：建立可缓存前缀
  C->>API: 请求(system+tools+历史前缀A, 新问题1)
  API-->>C: 响应1 + 缓存写入完成
  Note over C,API: 次轮：前缀A不变
  C->>API: 请求(前缀A, 新问题2)
  API-->>C: 响应2（前缀A走缓存读）
```

---

## 教学示意（非源码）：标记可缓存块

Anthropic Messages API 通过在 `system` / `tools` / `messages` 的内容块上加 `cache_control` 断点来标记可缓存前缀（每条请求最多 **4 个**断点）。下面为**教学伪代码**：

```typescript
// 教学伪代码：展示「前缀可缓存」思想（anthropic 为 Messages API 客户端实例，初始化从略）
// MODEL_ID 示例：2026-12 当前世代写作 "claude-sonnet-5-5"（别名 "sonnet"）；
// 模型 ID 更新频繁，请以官方 model-config 文档为准。
const MODEL_ID = "claude-sonnet-5-5";

const stablePrefix = [
  {
    type: "text",
    text: SYSTEM_PROMPT + TOOL_SCHEMAS_FROZEN_ORDER,
    cache_control: { type: "ephemeral", ttl: "5m" }, // ttl 可选 "5m"（默认）| "1h"
  },
];

const userTurn = {
  type: "text",
  text: userMessage, // 通常不放 cache_control，避免污染前缀键
};

async function sendTurn(history: Message[]) {
  return await anthropic.messages.create({
    model: MODEL_ID,
    max_tokens: 4096, // 示例值：按当前模型的输出上限设置
    system: stablePrefix,
    messages: history,
    tools: TOOL_SCHEMAS_FROZEN_ORDER, // 同一份冻结顺序的工具定义
  });
}
```

**要点**：

- **可缓存段**应尽可能**长且稳定**。
- **易变字段**（时间、随机 id）应放在**前缀之后**，否则整段前缀失效。
- `ttl` 选择：**5m**（默认，写入 = 1.25× 输入价）或 **1h**（写入 = 2× 输入价，适合会话中途长时间空闲）。

---

## 命中率工程检查表

| 检查项 | 建议 | 反例 |
|--------|------|------|
| system 文本 | 版本化、可复用 | 每轮插入 `Date.now()` |
| 工具列表顺序 | 固定排序 | 按对象哈希无序遍历 |
| 依赖文件摘要 | 摘要 hash 变才更新 | 全量文件每轮重传 |
| 模型与 endpoint | 切换可能使缓存失效 | 频繁 A/B 切模型 |

**真实约束（官方 API 口径，2026-12）**：

| 约束 | 数值 / 说明 |
|------|-------------|
| 最小可缓存前缀 | 约 1024 token（部分模型 2048）；太短的前缀不会进缓存 |
| 断点数 | 每条请求最多 **4 个** `cache_control` 断点 |
| TTL | 默认 **5 分钟**；可选 **1 小时**（写入更贵） |
| 写入倍率 | 5m = 1.25× 输入价；1h = 2× 输入价 |
| 隔离 | 缓存按**模型与组织**隔离；换模型、在多数模型上改 effort、开 fast mode 都会重建 |
| 回本点 | 写入仅比普通输入贵 25%，同一前缀被复用 **≥1 次**即可回本（1.25 + 0.1 < 2.0） |

> Claude Code 默认替你处理 prompt caching（除非显式禁用）；system prompt 改变、工具定义集合变化、`/compact`、切换模型等都会让相应层失效（见 [5.6](../part05-prompt-engineering/06-cache-pitfalls.md) 与官方 https://code.claude.com/docs/en/prompt-caching ）。`/usage` 中的 `Prompt cache (main)` 行会给出缓存命中占比、misses 与 warm/cold 状态（需 v2.1.251+）。

---

## 成本对比表：同一 100 轮会话

假设（简化，与 5.5 一致）：每轮 **200k token 前缀 + 10k token 新增输入**；只计输入侧（输出另计）；Opus 5.5：输入 $4/M、缓存读 $0.20/M、5m 缓存写 $5/M。

| 模式 | 前缀每轮计费方式 | 100 轮前缀累计（示意） |
|------|------------------|------------------------|
| 无缓存 | 200k × 100 × $4/M | 约 **$80**（含新增输入合计约 **$84**） |
| 有缓存 | 首轮写 200k × $5/M = $1.00；后 99 轮读 200k × $0.20/M ≈ $3.96 | 约 **$4.96**（含新增输入合计约 **$9**） |

```mermaid
flowchart TB
  subgraph 无缓存
    A1[每轮全量输入计价]
  end
  subgraph 有缓存
    B1[首轮: 缓存写]
    B2[后续: 缓存读 0.05×]
  end
  A1 --> X[账单高：约 $84]
  B1 --> B2
  B2 --> Y[账单低：约 $9]
```

---

## 与各档定价的联动（2026-12-22 官方价）

当团队默认 **Sonnet 5.5** 时：

- **正常输入 $2/M** 是「未命中」锚点。
- **缓存读 $0.10/M（0.05×）** 让你愿意把「稳定知识」往前放。
- **缓存写 5m $2.50/M（1.25×）** 提醒：写缓存只贵 25%，同一前缀**复用 ≥1 次**就回本；真正要避免的是为「只出现一次的临时内容」写缓存，或前缀短于**最小可缓存长度**。

| Token 类型 | Opus 5.5 | Sonnet 5.5 | Fable 5.2 | 策略含义 |
|------------|----------|------------|-----------|----------|
| 输入（全价） | $4/M | $2/M | $8/M | 压缩可变部分 |
| 缓存读（命中） | $0.20/M（0.05×） | $0.10/M（0.05×） | $0.20/M（0.025×） | 扩大稳定前缀 |
| 缓存写 5m | $5/M（1.25×） | $2.50/M（1.25×） | $10/M（1.25×） | 控制「重写」频率 |
| 缓存写 1h | $8/M（2×） | $4/M（2×） | $16/M（2×） | 长空闲会话才划算 |
| 输出 | $20/M | $10/M | $40/M | 约束冗长输出 |

> 完整价目表见 [17.1](./index.md)；Haiku 5.5 按 ≤100K / >100K 两档计价（$0.10→$0.50 输入）。

---

## 调试：如何知道「命中了没有」

真实集成应读取：

- API 响应中的 **usage** 字段（`cache_creation_input_tokens`、`cache_read_input_tokens` 等，以官方字段名为准）。
- 内部仪表盘：命中率、每轮前缀长度分布。

**教学用日志片段（伪）：**

```json
{
  "usage": {
    "input_tokens": 1200,
    "cache_creation_input_tokens": 0,
    "cache_read_input_tokens": 80000,
    "output_tokens": 900
  }
}
```

当 `cache_read_input_tokens` 与「稳定前缀长度」接近时，说明工程目标达成。

**在 Claude Code 里不用自己读 JSON**：交互模式运行 `/usage`（`/cost` 是它的别名），`Session` 区块会给出 `Usage by model` 与 `Prompt cache (main)` 行（命中占比、misses、是否 warm 及 TTL）；详见 [17.8](./08-cost-cheatsheet.md) 与官方 https://code.claude.com/docs/en/costs 。

---

## 与子 Agent 缓存的衔接（见 17.5 与 10.8）

普通子代理**从自己的 system prompt 与工具集起步**，首次请求不会读取父会话缓存；只有 **fork 子代理**（继承父会话的 system prompt、工具与历史）才能首次请求就读到父会话缓存。因此「统一前缀」指的是**同一类型子代理复用同一份 system/tools 定义**，或 fork 继承父前缀——而不是把一句 UI 任务描述（例如 `Fork started — processing in background`，它只显示在任务面板，**不进入请求**）拼进 system。字节级细节见 [`05-sub-agent-cache.md`](./05-sub-agent-cache.md)，官方口径见 https://code.claude.com/docs/en/prompt-caching#subagents-and-the-cache 。

---

## FAQ

**Q：缓存会降低模型「聪明度」吗？**  
A：缓存是**传输与计费**优化，不改变模型权重；但若错误地把动态状态放进「假稳定」前缀，会造成**陈旧上下文**问题，那是工程失误而非缓存本身。

**Q：小团队要不要上缓存？**  
A：只要存在**长 system + 多工具 + 长会话**，通常**值得**；短问答收益有限。

---

## 自测

1. 用 Sonnet 5.5 价（输入 $2/M、缓存读 $0.10/M）：80 万 Token 前缀若全走缓存读，输入侧费用约多少美元？（0.8M × $0.10/M = $0.08）
2. 举三种「破坏前缀」的代码写法。
3. 解释缓存写为何比普通输入略贵（Sonnet 5.5：5m 写 $2.50 vs 输入 $2，即 1.25×），以及为什么复用 1 次以上就回本。

---

## 小结

- **无缓存**的 100 轮 Opus 5.5 级会话约 **$84**；**高缓存命中**可压到 **约 $9**（约省 89%，5m TTL）。这是「比例 × 体量」的结果，不是每个 token 都打一折。
- **缓存读倍率按模型不同**：Fable 5.2 为 0.025×，Opus 5.5 / Sonnet 5.5 为 0.05×，其余多数 0.1×。
- 工程核心是：**长且稳的前缀 + 有序工具 + 无随机污染**；再叠加**正确的 TTL 与断点**。

---

*上一节：[index.md](./index.md) · 下一节：[03-parallel-prefetch.md](./03-parallel-prefetch.md)*
