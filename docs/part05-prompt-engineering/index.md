# 第 5 篇：提示词工程（Prompt Engineering）

> **拆解 Claude Code** · 全新篇章 · 从「写一段提示」到「理解系统如何拼装提示」

> **版本与来源**：本部分架构描述基于 2026-03 公开流传的 Claude Code v2.1.88 快照的社区还原与分析，未经 Anthropic 官方确认；涉及产品行为处已按 2026-12 官方文档核对（https://code.claude.com/docs）。本篇的 `getSystemPrompt`、`SYSTEM_PROMPT_DYNAMIC_BOUNDARY` 等标识符多为**本书教学命名**，用来讲解常见拼装架构，不代表官方源码中的逐字命名；官方可查的机制（`cache_control` 断点、`ToolSearch`、`Read`/`Edit`/`Bash` 工具名）均已按官方文档核对。本书为非官方独立读本。

---

## 本篇学习目标

完成本篇后，你应能够：

1. **解释** 教学函数 `getSystemPrompt()`（本书命名）如何把多段文本「编译」成最终系统提示词，而不是把它当成单一静态字符串。
2. **区分** 静态「系统宪法」与动态「当期政策」的职责边界，并说明各自对缓存与行为的影响。
3. **读懂** 边界标记 `SYSTEM_PROMPT_DYNAMIC_BOUNDARY`（教学名）在工程上的意图：把可缓存前缀与每次必变后缀切开，并对应到真实 API 的 `cache_control` 断点语义。
4. **预判** 哪些用户侧或环境侧变化会让提示词缓存失效，从而推高 Token 成本。
5. **对照** 行为约束与工具手册在提示词中的角色：前者是铁律，后者是可检索的操作说明。

---

## 5.1 动态拼装机制：系统提示不是「一篇文章」

### 生活类比：餐厅后厨的「固定菜谱 + 当日特供」

想象一家餐厅：

- **固定菜谱**（对应静态部分）：刀工规范、卫生标准、上菜顺序、口味基调——**天天一样**，可以印在墙上长期不改。
- **当日特供**（对应动态部分）：今天进了什么海鲜、哪桌客人过敏、现在几点是否还能做复杂菜——**每餐不同**，必须写在小黑板上。

Claude Code 的系统提示词同理：**底层「怎么做 AI 员工」是宪法；「此刻为谁、在什么环境、读到了什么记忆」是政策。** 二者拼在一起，才是模型真正看到的系统消息。

### 核心论断：`getSystemPrompt()` 像编译器，不是「打开一个 .txt」

在工程实现上，系统提示词通常由函数 **动态拼装**：

- 多个模块各自产出片段（身份、规范、工具说明、环境、记忆……）。
- 按固定顺序 **concat**（或模板填充）成一个大字符串。
- 可能还有 **条件分支**（例如内部用户类型、是否启用 MCP）。

因此，你在文档里看到的「系统提示词示例」往往是 **某次运行的快照**；源码里真正重要的是 **拼装管线** 与 **边界标记**。

### 拼装流程概览（教学伪代码）

下面用 TypeScript 风格伪代码表达「编译器式」输出（**教学示意，非某版本逐行源码**；函数名与常量名为本书命名）：

```typescript
// 概念示意：系统提示 = 静态缓存前缀 + 动态后缀
function getSystemPrompt(ctx: SessionContext): string {
  const staticCore = buildStaticConstitution(); // 身份、规范、哲学、风险、工具总则、语气

  const dynamicTail = [
    buildSessionPreamble(ctx),
    buildMemoryInjections(ctx.memories, { max: 5 }),
    buildEnvironmentBlock(ctx.env),
    loadClaudeMd(ctx.workspace),
    buildMcpPluginSection(ctx.mcp),
    buildTokenBudgetHint(ctx.budget),
  ].join("\n\n");

  return (
    staticCore +
    "\n\n" +
    SYSTEM_PROMPT_DYNAMIC_BOUNDARY +
    "\n\n" +
    dynamicTail
  );
}
```

要点：

- **静态块** 尽量稳定，便于 **prompt caching**（前缀命中）。
- **动态块** 每轮/每会话可能变化，放在 **边界标记之后**，避免「污染」整个前缀缓存。

### Mermaid：从「模块」到「最终 system 字符串」

```mermaid
flowchart TB
  subgraph Static["静态：系统宪法（可缓存前缀）"]
    A1[身份定位]
    A2[系统规范]
    A3[任务哲学]
    A4[风险规范]
    A5[工具使用总则]
    A6[语气风格]
  end

  subgraph Dynamic["动态：当期政策（边界之后）"]
    B1[会话引导]
    B2[记忆片段 ≤5]
    B3[环境信息]
    B4[CLAUDE.md]
    B5[MCP 插件说明]
    B6[Token 预算提示]
  end

  Static --> MERGE[字符串拼接 / 模板渲染]
  Dynamic --> MERGE
  MERGE --> OUT["最终 system prompt"]
```

### Mermaid：`getSystemPrompt()` 数据流（编译器视角）

```mermaid
flowchart LR
  CTX[SessionContext] --> GSP[getSystemPrompt]
  GSP --> SC[buildStaticConstitution]
  GSP --> DT[buildDynamicTail]
  SC --> OUT[静态段]
  DT --> OUT2[动态段]
  OUT --> MERGE[静态段 + 边界 + 动态段]
  OUT2 --> MERGE
  MERGE --> SYS[System Message to Model]
```

> 注意：真实 Claude Code 的最终请求并非只有一段 system 字符串——**工具定义**走 API 的 `tools` 参数，部分提醒以 `system-reminder` 随消息注入；这里的「静态段 + 边界 + 动态段」是用于讲解缓存前缀的**教学模型**。

### 为什么要这样设计？（表格小结）

| 维度 | 若全是静态 | 若全是动态 | 静动分离 |
|------|------------|------------|----------|
| **缓存** | 易命中，但无法感知环境 | 难命中，成本高 | 前缀命中 + 后缀更新 |
| **一致性** | 行为稳，但「不知此刻上下文」 | 上下文全，但规则易漂移 | 规则稳、上下文新 |
| **可测试** | 易测静态块 | 难测组合爆炸 | 分测静态生成器与动态注入 |

### 与本篇其他章节的关系

| 章节 | 文件 | 你将深入的内容 |
|------|------|----------------|
| 5.2 | [02-static-constitution.md](./02-static-constitution.md) | 六大静态模块各自写什么、为何不变 |
| 5.3 | [03-dynamic-policy.md](./03-dynamic-policy.md) | 六大动态注入如何塑造「当期智能」 |
| 5.4 | [04-cache-boundary.md](./04-cache-boundary.md) | 边界标记如何把缓存风险「关进后院」 |
| 5.5 | [05-token-economics.md](./05-token-economics.md) | 缓存单价与长对话成本估算 |
| 5.6 | [06-cache-pitfalls.md](./06-cache-pitfalls.md) | 七种失效陷阱与规避 |
| 5.7 | [07-behavior-constraints.md](./07-behavior-constraints.md) | 行为铁律、工具死规矩、Fail-closed |
| 5.8 | [08-tool-manuals.md](./08-tool-manuals.md) | 每工具 `prompt.ts` 如何写给模型读 |
| 5.9 | [09-comparison.md](./09-comparison.md) | 与 OpenAI / Google 工具策略对照 |
| 5.10 | [10-practice.md](./10-practice.md) | 动手设计迷你 Agent 系统提示 |

### 自测清单（学完 5.1 应能回答）

1. 为什么说「系统提示词 = 编译器输出」比「提示词 = 配置文件」更贴切？
2. 静态块与动态块若顺序颠倒，对缓存与一致性分别有什么风险？
3. 若把「环境信息」误放进静态块，会带来什么工程后果？

---

## 本篇路线图（章节依赖）

```mermaid
flowchart LR
  A[5.1 拼装] --> B[5.2 静态]
  A --> C[5.3 动态]
  B --> D[5.4 边界]
  C --> D
  D --> E[5.5 经济学]
  E --> F[5.6 陷阱]
  F --> G[5.7 行为]
  G --> H[5.8 手册]
  H --> I[5.9 对比]
  I --> J[5.10 实践]
```

建议阅读顺序：**5.1 → 5.2 → 5.3 → 5.4**，再按需跳读 **5.5–5.8**；**5.9** 适合与架构师讨论选型；**5.10** 适合工作坊收尾。

---

## 术语速查（本篇口径）

| 术语 | 含义 |
|------|------|
| 系统宪法 | 静态、低频变更的系统提示前缀，承载身份与底线规范（本书教学模型） |
| 当期政策 | 动态、高频变更的后缀，承载环境与会话事实（本书教学模型） |
| `getSystemPrompt()` | 将多段文本拼装为最终 system 字符串的入口（**本书教学名**） |
| `SYSTEM_PROMPT_DYNAMIC_BOUNDARY` | 静态段与动态段之间的边界标记（**本书教学名**；对应真实 API 的 `cache_control` 断点） |
| Fail-closed | 元数据未显式声明安全能力时，按「不安全/不并行」保守处理 |
| `ToolSearch` | 官方工具：按需检索并加载延迟工具（MCP tool search）；本书借它类比「按需检索工具手册」 |

---

## 常见误解澄清

| 误解 | 实际情况 |
|------|----------|
| 「系统提示词就是运维写死的几页 Word」 | 多为 **运行时拼装**，且分静动两层 |
| 「提示词越长模型越聪明」 | 过长前缀 **稀释注意力**、抬高成本；应用 **分层 + 延迟手册** |
| 「缓存是云厂商魔法，与提示词无关」 | **前缀稳定性** 直接决定命中率与账单 |
| 「只要禁止 cat/sed 就安全了」 | 还需 **Git 协议、盲改拦截、Fail-closed** 等工程层 |

---

## 与「工具调用」章节的边界（预告）

本篇聚焦 **system 字符串如何构成**；具体 **JSON Schema、流式 tool_calls、错误重试** 属于 API 与宿主实现细节。阅读时请记住：**提示词定义倾向，代码定义底线。**

---

## 编者注：命名与来源约定

- 本篇是「受 Claude Code 启发的提示词工程方法论」：`getSystemPrompt`、`SYSTEM_PROMPT_DYNAMIC_BOUNDARY`、`buildStaticConstitution`、`prompt.ts` 等标识符为 **本书教学命名**，用于描述常见拼装架构，不代表 Anthropic 官方源码中的逐字命名；文中的伪代码均为 **教学示意（非源码）**。
- 官方可查的机制与名称——`cache_control` 断点、`ToolSearch`（MCP tool search）、`Read` / `Edit` / `Write` / `Bash` 工具名——已按 2026-12 官方文档核对（https://code.claude.com/docs）。
- 涉及 v2.1.88 快照的社区还原（如「静态/动态」两分、约 42 个工具口径）均属社区分析，**未经 Anthropic 官方确认**。
- 价格与缓存规则以 **供应商当期文档** 为准；本篇 5.5 的算例基于 2026-12-22 官方定价表，仅建立 **数量级直觉**。

---

## 导航

- **上一篇**：[4.12 协作全景图](../part04-queryengine/12-ecosystem.md)
- **下一篇**：[5.2 静态部分：系统宪法](./02-static-constitution.md)

---

*本篇为《拆解 Claude Code》教学章节，技术细节以官方实现与版本更新为准；文中教学命名与伪代码仅用于讲解常见架构。*
