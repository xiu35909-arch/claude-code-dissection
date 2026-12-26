# 第 8 篇：上下文管理（Context Management）

> **拆解 Claude Code** · 从「对话越长越贵」到「预算、压缩与缓存」的系统化理解

> **版本与来源**：本部分关于三层压缩、内部阈值与缓存机制的架构描述，参考 2026-03 公开流传的 Claude Code v2.1.88 快照的社区还原与分析，未经 Anthropic 官方确认；涉及产品行为（`/compact`、`/autocompact`、`/context`、自动压缩阈值、提示词缓存，以及 Messages API 的 compaction）已按 2026-12 官方文档核对（https://code.claude.com/docs 与 https://platform.claude.com/docs）。本书为非官方独立读本。

---

## 本篇学习目标

完成本篇后，你应能够：

1. **用预算思维** 描述上下文窗口（常见为 **200K**，当前模型多提供 **1M**；下文记作 **W**）：它不是「无限记事本」，而是**可耗尽、可计价、可优化**的资源。
2. **区分** 三层压缩的**教学归纳**（Tier1 微压缩 → Tier2 自动压缩 → Tier3 完全压缩，对应社区对 v2.1.88 快照还原中常称的 microcompact / autocompact / reactive compact）的触发条件、是否调用模型，以及失败后退避/熔断的策略。
3. **解释** **缓存感知**：客户端原地改写历史会让后续前缀全部失配，只有服务端在视图上应用 context edit，才能在不改原始字节的前提下缩短上下文。
4. **对照** **API 层 compaction**（Messages API 的 beta 头 `anthropic-beta: compact-2026-01-12` 与 `context_management.edits[].type = "compact_20260112"`）与交互层 **`/compact`** 命令：谁在服务端做摘要、谁给你「焦点提示」的控制权。
5. **估算** 长上下文请求的**相对成本**（有效输入成本 = 未命中 token × 输入价 + 命中 token × 缓存读价），并在 **~60% 使用量** 时主动介入，而不是等到撞墙。

---

## 8.1 为什么「上下文管理」是 Claude Code 的必修课

### 生活类比：行李箱与登机行李额

把一次长会话想象成**国际航班**：

- **上下文窗口 W**（如 200K，或 1M）像是航空公司给你的**总行李额度**（托运+随身有上限）。
- **工具返回的大段日志** 像是你在免税店不断往里塞的「纪念品」——很快箱子就满了。
- **压缩（compaction）** 不是把记忆删掉，而是把「占体积但不影响决策」的东西**折叠成摘要**或**丢掉过期副本**，让你还能继续装下一段旅程必需品。

如果你从不整理行李，最后要么**超重加钱**（更多输入 token 成本），要么**塞不进去**（触发更激进的压缩甚至丢信息）。

### 核心论断：上下文 = 工作记忆 + 证据链 + 系统拼装

在 Claude Code 中，上下文通常同时承载：

| 成分 | 典型内容 | 对窗口的影响 |
|------|----------|----------------|
| 系统与规范 | 身份、工具定义、CLAUDE.md 与项目规则 | 相对稳定，利于缓存前缀 |
| 用户与助手消息 | 需求、方案、追问 | 持续增长 |
| 工具 I/O | `Read`、`Grep`、`Bash` 输出（读文件、搜索、测试） | **极易膨胀** |
| 隐式状态 | 当前任务焦点、未决错误 | 往往散落在消息里 |

因此，**上下文管理**的目标不是「越短越好」，而是：**在可接受的信息损失下，把窗口留给高价值 token**。

### 窗口预算表（教学用示意）

下列数字用于建立直觉；窗口大小与自动压缩阈值随模型和设置变化，实际计费以官方定价与计量为准。

| 概念 | 说明 |
|------|------|
| 窗口上限 W | 常见 **200K**（Sonnet 4.6 / Opus 4.6 无扩展上下文时）；当前原生 1M 模型（Fable、Sonnet 5+、Opus 4.7+、Haiku 5.5 等）为 **1M** |
| 自动压缩阈值 | 按模型与设置配置：默认是模型的上下文边界（200K 模型在 200K 边界；原生 1M 模型 `auto` 约在 400K）；社区对 v2.1.88 快照常引 167K/200K≈83.5% |
| 软预警 | 建议在总占用约 **60%** 时开始整理（手动 `/compact`、减少大输出、拆分任务） |
| 硬压力 | 更高占用会提高触发**自动压缩（autocompact）**的概率 |
| 成本直觉 | 同模型下，**输入 token 越多，单次请求通常越贵**；但命中缓存前缀的部分只按缓存读价计费（见 8.9 与 [第 17 篇](../part17-performance-cost/index.md)） |

### Mermaid：上下文在会话中的「流入—膨胀—压缩」循环

```mermaid
flowchart LR
  U[用户输入] --> CTX[上下文缓冲区]
  SYS[系统拼装] --> CTX
  TL[工具输出] --> CTX
  CTX --> M[模型推理]
  M --> R[助手回复]
  R --> CTX
  CTX --> T1{Tier1 微压缩 microcompact}
  T1 -->|清旧工具结果| CTX
  CTX --> T2{Tier2 自动压缩 autocompact}
  T2 -->|约 80% 阈值| SUM[客户端调用模型生成摘要并写回]
  SUM --> CTX
  CTX --> T3{Tier3 完全压缩 reactive}
  T3 -->|压力仍在或手动触发| NINE[九节结构化摘要]
  NINE --> CTX
```

> 注：Tier1/2/3 是本书的**教学分级**；对应社区对 v2.1.88 快照还原中常称的 microcompact / autocompact / reactive compact。官方文档不使用 Tier 编号，只说「自动压缩与 `/compact` 走同一条摘要链路」。

### 教学示意（TypeScript）：把「窗口占用」当成可观测指标

下面用伪代码表达「你应该在脑子里有的仪表板」（非源码，也不绑定某一发行版的真实字段名）：

```typescript
type ContextBudget = {
  maxTokens: number; // 窗口 W：200_000 或 1_000_000
  usedTokens: number;
  toolResultsBytes: number;
  cachePrefixStable: boolean;
};

function recommendAction(b: ContextBudget): string {
  const ratio = b.usedTokens / b.maxTokens;
  // 自动压缩的默认阈值随模型/设置变化：200K 模型在 200K 边界；
  // 原生 1M 模型 auto 约在 400K；v2.1.88 社区还原常引 167K/200K ≈ 83.5%。
  if (ratio >= 0.8) return "接近自动压缩阈值；准备接受自动摘要或手动 /compact";
  if (ratio >= 0.6) return "建议主动整理：删大输出、拆分任务、焦点压缩";
  return "正常推进";
}
```

### 把「上下文」拆成可管理的块

#### 工具输出为何是头号膨胀源

在一次典型重构会话中，模型可能多次：

- 读取大文件全文；
- 运行测试并捕获完整 stdout/stderr；
- 对目录做递归列举。

这些输出**对当时一步推理**可能必要，但对**十步之后**往往只剩一句「当时测试失败原因是 X」有价值。Tier1（microcompact）的目标就是：**在不调用模型的情况下**，先把这种「过期证据」移出前排。官方在 `/cost` 的 `Prompt cache` 行中，也会把「清理旧工具结果（tool-result clearing）」列为一种预期的缓存重建。

#### Mermaid：上下文块的「保质期」

```mermaid
flowchart TB
  subgraph Hot["热区：应尽可能保留"]
    H1[当前用户目标]
    H2[未解决错误与复现步骤]
    H3[已确认的设计决策]
  end
  subgraph Warm["温区：可摘要"]
    W1[历史探索路径]
    W2[中间版本讨论]
  end
  subgraph Cold["冷区：优先被 Tier1 清理"]
    C1[旧工具完整输出]
    C2[重复 Read 的同文件快照]
  end
  Hot --> M[模型注意力应聚焦]
  Warm --> M
  Cold --> T1[Tier1 微压缩]
```

#### 表：各块在压缩中的典型命运

| 块类型 | Tier1（microcompact） | Tier2（autocompact） | Tier3（reactive） |
|--------|-------|-------|-------|
| 最近用户消息 | 保留 | 保留/压缩视策略 | 进入摘要骨架 |
| 旧工具输出（非最近保留数） | 删除/截断 | 强摘要 | 极大折叠 |
| 系统提示与 CLAUDE.md 稳定前缀 | 尽量不碰 | 压缩后从磁盘重载 | 压缩后从磁盘重载 |
| 思考块/中间推理 | 可能保留 | 可能被摘要（官方：压缩块之前的 thinking 不随摘要保留） | 不单独「剥离」，随摘要折叠 |

#### 教学示意：会话循环中的「预算守门人」

```typescript
async function onTurnEnd(ctx: Session) {
  tier1MicroCompaction(ctx); // 无模型：清旧工具结果，保留最近若干条（教学取值 5）

  if (ctx.fillRatio >= 0.8) {
    const ok = await autoCompaction(ctx); // 客户端估算 → 调模型生成摘要 → 写回 messages
    if (!ok) ctx.autoFailStreak += 1;
    else ctx.autoFailStreak = 0;

    if (ctx.autoFailStreak >= 3) {
      pauseAggressiveAuto("熔断：连续 3 次自动压缩失败");
    }
  }

  if (ctx.mustRecoverFromPressure) {
    reactiveCompaction(ctx); // 九节结构化摘要
  }
}
```

#### 与「提示词缓存」的交界

即使你从不手动压缩，**缓存命中**仍可能因为以下行为变差：

- 在系统前缀后频繁插入大块动态内容；
- 让工具输出穿插在「希望稳定」的提示结构之前（取决于具体拼装顺序）；
- 同一轮内反复改动同一段前缀文本。

[8.6](./06-cache-aware.md) 会专门讲缓存感知的两条路线：**客户端原地改写历史会失配**，**服务端 context edit 才能在不改原始字节的前提下缩短视图**。

#### 实操清单（现在就能用）

| 时机 | 动作 | 目的 |
|------|------|------|
| 任务切换 | `/clear` 开新会话，或手动 `/compact` 带焦点 | 减少串台与旧日志干扰 |
| 大文件阅读 | 让模型分段读或指定行范围 | 控制单次工具输出 |
| CI 日志 | 先本地过滤再粘贴关键段 | 避免万行日志进上下文 |
| 长讨论 | 60% 占用时整理（用 `/context` 查看） | 降低自动压缩触发概率 |

#### FAQ

**Q：200K 是「硬上限」还是「建议值」？**
A：窗口 W 是模型层面的硬上限；200K 只是较早期的常见窗口。当前 1M 模型在 `auto` 下约 400K 就会自动压缩。触及上限会引发自动压缩或「prompt is too long」错误。

**Q：我为什么要在 60% 就行动？**
A：留出余量给下一轮工具输出突刺；否则你会频繁触发自动压缩，摘要节奏不再由你掌控。

**Q：压缩会影响代码修改正确性吗？**
A：可能影响**细节回忆**（例如很久以前贴过的栈追踪）。应对办法是：把关键约束写入 **CLAUDE.md** 或仓库文档（见[第 9 篇](../part09-memory-system/index.md)）。

#### 本篇自测题（简答）

1. 解释 Tier1 为何强调「无模型参与」：它省下了什么成本？
2. Tier2 的「熔断」保护的是哪一类失败场景？
3. 为什么说「缓存感知」是压缩系统的工程难点之一？

<details>
<summary>参考答案</summary>

1. 省下的是**推理 token、往返延迟与模型输出的非确定性**；规则能判定的事用确定性算法更可靠。
2. 保护的是「摘要刚完成，同一超大工具输出/文件又立刻把上下文填满」的**抖动（thrashing）**：重试会带来重试风暴、成本螺旋与不稳定状态。官方文档也说明，出现这种情况时 Claude Code 会在几次尝试后停止自动压缩并报错，而不是无限循环。
3. 因为 prompt cache 按**请求开头逐字节做前缀匹配**，任何改动都会让之后内容全部重算；而压缩必然要改对话历史。客户端原地改写会失配，只有由服务端在视图上应用 context edit（或接受一次缓存重建）才能在「减负」与「省钱」之间取舍。

</details>

---

### 本篇路线图（10 节）

| 节 | 文件 | 主题 |
|----|------|------|
| 8.1 | `index.md` | 总览与预算思维 |
| 8.2 | [02-three-tiers.md](./02-three-tiers.md) | 三层压缩总览（教学归纳） |
| 8.3 | [03-micro-compaction.md](./03-micro-compaction.md) | Tier1 微压缩：无模型清旧工具结果 |
| 8.4 | [04-auto-compaction.md](./04-auto-compaction.md) | Tier2 自动压缩、阈值与熔断 |
| 8.5 | [05-full-compaction.md](./05-full-compaction.md) | Tier3 完全压缩与九节摘要 |
| 8.6 | [06-cache-aware.md](./06-cache-aware.md) | 缓存感知：原地改写与 context edit |
| 8.7 | [07-api-compaction.md](./07-api-compaction.md) | API 层 compaction 与上下文编辑 |
| 8.8 | [08-manual-compact.md](./08-manual-compact.md) | `/compact` 与焦点提示 |
| 8.9 | [09-cost-analysis.md](./09-cost-analysis.md) | 成本与窗口经济学 |
| 8.10 | [10-best-practices.md](./10-best-practices.md) | 最佳实践清单 |

### 与相邻篇章的关系

- **[第 5 篇（提示词工程）](../part05-prompt-engineering/index.md)**：静态/动态边界决定**缓存前缀**是否稳定；压缩策略必须**尊重**该边界（参见 [5.4 缓存边界](../part05-prompt-engineering/04-cache-boundary.md)）。
- **[第 9 篇（记忆系统）](../part09-memory-system/index.md)**：记忆注入会**增加**上下文消耗；压缩后仍要靠**项目记忆**找回长期约束。
- **[第 4 篇（QueryEngine）](../part04-queryengine/04-message-preparation.md)**：消息准备与压缩调用发生在同一循环里，压缩本身也调用模型。
- **[Lab 7：上下文压缩](../part19-labs/07-context-compaction.md)**：把 8.3 的滑动窗口代码落成一个可运行的小 Lab。

### 常见误解澄清

| 误解 | 更准确的表述 |
|------|----------------|
| 「压缩 = 失忆」 | 压缩是**信息折叠**；Tier 越高，折叠越激进，但仍尽量保留任务连续性的骨架。 |
| 「只要窗口够大就不用管」 | 窗口大 ≠ 成本低；窗口越大，每轮重读的输入越多，未命中缓存的部分仍然按全价计费。 |
| 「手动压缩一定比自动好」 | 手动给你**焦点**与**节奏**；自动在**阈值**下更省心力。二者应组合使用。 |
| 「自动压缩是服务端策略」 | 官方文档说明自动压缩与 `/compact` 走同一条链路：客户端估算占用后，发一个独立的摘要请求（重复系统提示、工具与被摘要的历史，末尾附摘要指令），再把摘要写回上下文。 |

### 练习（自检）

1. 用你自己的项目举一个「工具输出膨胀」的例子，并说明它主要伤害**延迟**、**费用**还是**可读性**。
2. 画一张草图：你的对话里哪些块应该尽量稳定以命中缓存，哪些块必然每轮变化。

### 小结

上下文管理的核心不是背诵阈值数字，而是建立三件事：**预算意识**（窗口 W 不是无限）、**分层策略**（微/自动/完全）、**缓存纪律**（剪枝时尽量不动前缀）。后续各节把这些原则落到机制与操作上。

---

## 延伸阅读（概念索引）

- Tier1：**无模型参与**的快速减负（清理旧工具结果，社区常称 microcompact）。
- Tier2：**约 80%（随模型/设置）** 触发的自动压缩；**连续 3 次失败熔断**为教学取值（官方称自动压缩在抖动时会在几次尝试后停止并报错）。
- Tier3：**九节摘要**（教学分级，社区常称 reactive compact）。
- 手动：`/compact`（可带焦点指令）+ `/autocompact`（调阈值）+ `/context`（看占用）。
- API：`anthropic-beta: compact-2026-01-12` + `context_management.edits[]`（见 [8.7](./07-api-compaction.md)）。

（以上产品细节以你所用客户端/服务端版本说明为准；本书以教学模型解释机制，内部名称与阈值来自社区还原、未经官方确认。）

---

## 术语表（本篇）

| 术语 | 含义 |
|------|------|
| Compaction | 压缩/折叠上下文以降低占用或成本 |
| microcompact / autocompact / reactive compact | 社区对三类压缩的称呼：微压缩、自动压缩、应急压缩；对应本书 Tier1/2/3 |
| Context edit | Anthropic Messages API 的 `context_management.edits`，由服务端在视图上应用的内容编辑（含 `compact_20260112`） |
| Cache prefix | 可缓存的提示前缀；破坏它可能让「便宜的前缀」失效 |
| Cache breakpoint | `cache_control` 断点（最多 4 个），决定哪些内容被写入/读取缓存 |
| Focus hint | 手动压缩时提示模型应优先保留什么 |

---

> **下一节**：[8.2 三层压缩总览](./02-three-tiers.md) —— 把三层压缩放进一张「决策树」，你会第一次完整看到：什么情况下系统会「悄悄整理」，什么时候会「大刀阔斧」。
