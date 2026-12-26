# 4.8 预算与护栏（教学模型）：Token、费用与轮次

> **本节学习目标**
>
> - 说出 **三类护栏** 各自守护什么，以及 **任一超限** 如何终止循环（教学模型）。  
> - 理解 **上下文窗口**（按模型 200K 或 1M）在教学中的数量级意义。  
> - 能把 **软预警（约 80% 自动压缩）** 与 **硬停止（预算 / 轮次上限）** 区分开，并分清哪些是官方公开机制、哪些是教学假设。

---

## 口径说明：这是「教学模型」，不是循环内固定闸门

> **口径说明**：「三重关卡」是本书把 token 窗口、费用、轮次放在一起讲的教学模型。2026-12 官方文档中公开的预算/轮次控制主要是 **print 模式** 的 `--max-budget-usd` 与 `--max-turns`，以及 Claude Console 组织层的用量/花费限额；**没有公开的循环内 `maxCostUsd` 字段或「组织预算 API」**。真实实现中这些检查可能不在 query 循环内部固定为一步——[4.2](./02-eight-steps.md) 的步骤 6 是 **教学检查点**。

## 一句话：三类护栏是「加油站 + 钱包 + 末班车」

| 护栏 | 类比 | 技术对象 | 官方对应（2026-12） |
|------|------|----------|----------------------|
| **Token 护栏** | 油箱表显剩余里程 | 上下文窗口 + 累计用量 | 自动压缩（约 80%，随模型/设置）、上下文窗口 200K 或 1M |
| **费用护栏** | 钱包里的额度 | 费用上限 | print 模式 `--max-budget-usd`；Console 组织层花费限额；`/cost`、`/usage` |
| **轮次护栏** | 末班车还剩几站 | 循环迭代计数 | print 模式 `--max-turns`；子代理 frontmatter `maxTurns` |

**在教学模型中**，任一失败 → 循环应终止并给出原因（既贵又可能被服务端拒绝）；真实产品中各类检查由 CLI 参数、调用方或组织策略在合适位置施加。

```mermaid
flowchart TB
  T1["Token 检查"]
  T2["费用检查"]
  T3["轮次检查"]
  AND["全部为真才继续"]
  STOP["终止 附原因码"]

  T1 --> AND
  T2 --> AND
  T3 --> AND
  T1 -->|否| STOP
  T2 -->|否| STOP
  T3 -->|否| STOP
```

---

## 关卡一：Token 窗口（200K 或 1M 的教学口径）

### 为何是「窗口」而不是「累计聊天字数」？

大模型每次推理看到的是 **当前请求里塞进去的全部 token**（系统提示 + 历史 + 工具结果）。因此：

- **长历史** 会挤占窗口；  
- **大工具输出** 可能一次性吃掉数万 token；  
- **输出长度** 也受 `max_tokens` 约束。

窗口大小按模型而定：常见为 200K，或 1M（截至 2026-12，Fable 系列、Sonnet 5 及以后、Haiku 5.5、Opus 4.7 及以后默认 1M；Opus 4.6 / Sonnet 4.6 需 `[1m]` 变体）。写作时可以把窗口记成变量 `W`，具体以模型文档为准。

| 概念 | 说明 |
|------|------|
| **上下文占用** | 估算 `messages` 序列化后的 token |
| **软阈值（自动压缩）** | 按模型/配置而定，常见约 **80%**（旧书常记 87%；快照还原常引 167K/200K≈83.5%），触发压缩，留出响应余量（见 [4.4](./04-message-preparation.md)）；可用 `/autocompact <tokens>` 调整 |
| **硬上限 100%** | 再请求可能被拒（或触发 `max_tokens` 截断） |

```mermaid
flowchart LR
  subgraph window["上下文窗口 W 示意"]
    USED["已用 token"]
    FREE["预留 给输出与安全"]
  end
  USED --> WIN["总窗口 W"]
  FREE --> WIN
```

### 估算 vs 精确

| 方法 | 精度 | 成本 |
|------|------|------|
| 本地 tokenizer 估算 | 中 | 低 |
| 依赖 API 返回 `usage` | 高 | 已付请求费 |
| 混合：估算 + 周期校准 | 工程常用 | 中 |

```typescript
// 教学伪代码：预算检查点之一
function tokenBudgetOk(state: State, model: string): BudgetVerdict {
  const estimated = estimateTokens(state.messages, model);
  const limit = getContextWindow(model); // 如 200_000 或 1_000_000
  if (estimated >= limit) {
    return { ok: false, reason: "token_window_exceeded" };
  }
  return { ok: true };
}
```

---

## 关卡二：费用护栏（`--max-budget-usd` 与组织层限额）

费用护栏要分三层看，**不要**把下面的教学伪代码当成 Claude Code 的内置接口：

| 层 | 机制 | 说明 |
|----|------|------|
| CLI（print 模式） | `--max-budget-usd <金额>` | 按 **客户端估算** 的 API 花费停止运行；子代理花费计入；估算可能略超上限，需留余量；`--continue` / `--resume` 恢复的先前总额不计入（上限行为需 v2.1.217+） |
| API Console / 组织 | 个人花费限额、组织月度花费限额、团队共享预算 | 超过时请求被拒并给出提示（如 "You've hit your individual spend limit"），可在 Console 调整 |
| 会话观测 | `/cost` 查看当前会话费用；`/usage` 查看订阅用量 | 订阅（Pro/Max/Ultra/Team/Enterprise）与 API 是两套计费 |

```mermaid
flowchart TB
  U["每轮 usage 增量"]
  ACC["本地费用累加器（教学示意）"]
  P["价格表 每百万 token"]
  CMP{"累计 > 上限?"}

  U --> ACC
  P --> ACC
  ACC --> CMP
  CMP -->|是| DENY["停止 queryLoop"]
```

### 教学伪代码：把缓存读写计入估算

`addCost` 若只用 input/output 两个单价、忽略 prompt cache 的读写 token，费用会明显算错：

```typescript
type PriceTable = {
  inputPerMtokUsd: number;
  outputPerMtokUsd: number;
  cacheReadPerMtokUsd: number;
  cacheWritePerMtokUsd: number; // 5 分钟写缓存的单价（1.25× 输入价）
};

function addCost(state: State, usage: UsageDelta, prices: PriceTable) {
  const perM = (tokens: number, usdPerMtok: number) =>
    ((tokens ?? 0) / 1_000_000) * usdPerMtok;

  state.usage.estimated_cost_usd +=
    perM(usage.input_tokens, prices.inputPerMtokUsd) +
    perM(usage.output_tokens, prices.outputPerMtokUsd) +
    perM(usage.cache_read_input_tokens, prices.cacheReadPerMtokUsd) +
    perM(usage.cache_creation_input_tokens, prices.cacheWritePerMtokUsd);
  // 1 小时缓存写按 2× 输入价，需按 usage 中的 TTL 拆分另算
}

// 教学示意：Claude Code 并未公开名为 maxCostUsd 的循环内配置
function moneyBudgetOk(state: State, cap?: number): BudgetVerdict {
  if (cap == null) return { ok: true };
  if (state.usage.estimated_cost_usd > cap) {
    return { ok: false, reason: "money_budget_exceeded" };
  }
  return { ok: true };
}
```

### 参考单价表（官方 2026-12-22）

| 模型 | 输入 $/MTok | 输出 $/MTok | 缓存读 $/MTok（倍率） | 5 分钟缓存写 | 1 小时缓存写 |
|------|---:|---:|---:|---:|---:|
| Fable 5.2 | 8 | 40 | 0.20（0.025×） | 10（1.25×） | 16（2×） |
| Opus 5.5 | 4 | 20 | 0.20（0.05×） | 5 | 8 |
| Sonnet 5.5 | 2 | 10 | 0.10（0.05×） | 2.50 | 4 |
| Haiku 5.5（≤100K） | 0.10 | 0.50 | 0.01 | 0.125 | 0.20 |
| Haiku 5.5（>100K） | 0.50 | 2.50 | 0.05 | 0.625 | 1 |

> 旧模型（如 Opus 4.6 $5/$25、缓存读 $0.50；Sonnet 4.6 $3/$15、缓存读 $0.30）已非当前推荐，报价请以 `platform.claude.com/docs/en/about-claude/pricing` 为准。官方企业统计：平均约 **$13/开发者/活跃日**、**$150–250/开发者/月**，90% 用户低于 $30/活跃日。

---

## 关卡三：轮次限制（`--max-turns` / `maxTurns`）

**一轮**通常指 `queryLoop` 的一次完整迭代：准备消息 → 调模型 →（可能有）工具 → 写回历史。

> `--max-turns` 仅 **print 模式** 生效，默认不限制；交互式会话没有这个 CLI 上限。子代理可在 frontmatter 里用 `maxTurns` 限制自身轮次。

| 为何需要？ | 说明 |
|------------|------|
| 防无限循环 | 模型反复调用同一工具 |
| 防成本爆炸 | 每轮都花钱 |
| 防 UX 失控 | 用户以为「卡死」 |

```typescript
function turnBudgetOk(state: State, maxTurns: number): BudgetVerdict {
  if (state.turn > maxTurns) {
    return { ok: false, reason: "max_turns_exceeded" };
  }
  return { ok: true };
}
```

**生活类比**：出租车 **跳表次数** 有上限——不是路不能继续开，而是 **产品规则** 说「本次行程最多绕路 N 圈」。

```mermaid
flowchart LR
  T0["turn=1"]
  T1["turn=2"]
  T2["turn=..."]
  TN["turn>N 停止"]

  T0 --> T1 --> T2 --> TN
```

---

## 检查时机：放在循环的哪个节拍？

实现可能在 **多个点** 检查，教学中记住 **「出大钱之前」** 即可。下表中的 **步骤 6** 是教学模型里的检查点，真实实现中检查可能位于循环内部或调用方。

| 时机 | 理由 |
|------|------|
| 每轮开始 | 防止上下文已炸还请求 |
| 收到 `assistant` 后 | 已产生新用量（教学模型的步骤 6） |
| 工具执行前 | 防止并行工具放大 I/O 与后续 token |

```mermaid
sequenceDiagram
  participant QE as queryLoop
  participant B as checkBudgets

  QE->>B: 轮首检查
  B-->>QE: ok
  QE->>QE: API + 工具
  QE->>B: 轮末检查
  B-->>QE: ok 或 stop
```

### 聚合伪代码

```typescript
type BudgetVerdict =
  | { ok: true }
  | { ok: false; reason: string };

function checkBudgets(
  state: State,
  cfg: { maxTurns: number; moneyCapUsd?: number; model: string },
): BudgetVerdict {
  const a = turnBudgetOk(state, cfg.maxTurns);
  if (!a.ok) return a;

  const b = tokenBudgetOk(state, cfg.model);
  if (!b.ok) return b;

  const c = moneyBudgetOk(state, cfg.moneyCapUsd);
  if (!c.ok) return c;

  return { ok: true };
}
```

---

## 与压缩的协同：软 vs 硬

| 机制 | 类型 | 目的 |
|------|------|------|
| **约 80% 自动压缩** | 软 | 腾空间，尽量避免硬失败 |
| **Token 窗口超限 / 支出上限** | 硬 | 再跑会失败或超预算 |
| **熔断** | 硬 | 压缩自己失败太多次（教学口径） |

```mermaid
flowchart TB
  SOFT["软: 压缩"]
  HARD["硬: 停止"]
  EST["估算占用"]

  EST -->|"约 80%"| SOFT
  EST -->|">=100% 或达到配置上限"| HARD
```

---

## 用户可见文案 vs 内部原因码

| `reason`（内部） | 用户文案方向 |
|------------------|--------------|
| `token_window_exceeded` | 上下文过长，请 `/compact`、`/clear` 或精简文件 |
| `money_budget_exceeded` | 已达费用上限（如 `--max-budget-usd`），请调整上限或拆分任务 |
| `max_turns_exceeded` | 本轮交互步数过多，请拆分任务 |

---

## 与八步循环的对照

对应 [4.2](./02-eight-steps.md) 的 **步骤 6**：**检查预算与轮次（教学检查点）** —— 三类护栏在此汇合。

---

## 小结

- **Token / 费用 / 轮次** 是三道独立护栏，**逻辑 OR 式失败**：一个不行就停。  
- **约 80% 自动压缩** 是 **避免** 触发 token 硬限制的「软护栏」；**费用** 在官方产品里对应 `--max-budget-usd`（print 模式）与组织层限额，而非循环内自造字段。  
- 预算检查应 **贴近花钱点**，并输出 **可诊断的 reason**。  

下一篇：[4.9 循环终止条件](./09-termination.md)。
