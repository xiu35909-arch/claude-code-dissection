# 6.11 延迟加载 — ToolSearch、prompt.ts 与 Token 节省

> **前置阅读**：[6.1 全景](./index.md) · [6.6 搜索工具](./06-search-tools.md)

> **口径说明**：本节分三层讲，避免把推测写成事实。
>
> | 层次 | 内容 | 依据 |
> |------|------|------|
> | 官方可查（2026-12） | `ToolSearch` 工具存在、入参 `query`；tool search 默认开启；**MCP 工具默认延迟加载**，会话开始只给工具名与 server instructions，完整 schema 按需载入；`/context` 里的 `(deferred)` / `(loaded on-demand)` 标记；`alwaysLoad`、`ENABLE_TOOL_SEARCH`；请求里的 `defer_loading` / `tool_reference` 字段 | 官方 Tools reference / MCP 文档 |
> | 社区还原（未经官方确认） | v2.1.88 快照中每个工具目录下有 `prompt.ts`（或等价模块）承载「何时用 / 怎么用」的长说明；内置工具也随快照源码组织成目录 | 社区对快照的分析 |
> | 作者提案 / 教学假设 | **内置工具也走延迟加载**、本地 BM25/向量索引、返回 Top-K、激活时动态 `import()`；文中指标为建议观测项 | 本书设计讨论，非官方 |
>
> 2026-12 官方文档中，**内置工具通常每轮随请求下发**，ToolSearch 主要面向 MCP 等延迟工具；请不要把「按需挂载全部内置工具」当作 Claude Code 的现行机制。

---

## 学习目标

完成本节学习后，你应该能够：

1. **解释** 为何一次性向模型暴露数十个工具的**完整说明**会浪费 Token。
2. **描述** `ToolSearch` **按需加载延迟工具**的工作流：查询 → 命中工具 → 载入 schema 与描述。
3. **说明** 社区还原中每个工具目录下的 **`prompt.ts`**（或等价文件）写给谁看、包含哪些内容。
4. **对比** 「全量工具列表」与「分层工具列表」在**首包延迟**与**误选率**上的权衡。
5. **列举** 实现延迟加载时的坑：schema 版本、缓存失效、命中排序。

---

## 生活类比：餐厅菜单与厨房小抄

**全量工具**像**一本 200 页菜单**：顾客（模型）从头读到尾才点菜，**点餐时间（首 Token）**很长。**延迟加载**像**先给分类目录**，顾客说「我想吃鱼」，服务员只递上**海鲜页**再加**今日特供小抄**（`prompt.ts`）。**ToolSearch** 就是**「请问有哪几种做法」**的问询台。

---

## Token 经济学（教学归纳）

| 策略 | system+tools 体积 | 误选风险 | 实现复杂度 |
|------|-------------------|----------|------------|
| 全量暴露 | 高 | 低 | 低 |
| 静态分组 | 中 | 中 | 中 |
| ToolSearch + 动态加载 | 低 | 中-高 | 高 |

---

## ToolSearch 流程

| 步 | 行为 | 依据 |
|----|------|------|
| 1 | 模型调用 `ToolSearch`，`query` 为任务关键词 | 官方 |
| 2 | 宿主在延迟工具（官方主要是 MCP 工具）的名字与描述中检索 | 官方（排序算法未公开） |
| 3 | 返回匹配到的工具定义；被选中的工具以 `tool_reference` 载入完整 schema 与描述 | 官方（请求字段 `defer_loading` / `tool_reference`） |
| 4 | 下一轮即可 `call` 该工具 | 官方 |
| 5 | 若服务器连接失败，结果里会带上失败信息 | 官方 |

> **教学假设（非官方）**：第 2 步用 BM25 / 向量 / 标签检索、返回 Top-K 摘要、失败时降级给「最接近的 3 个」——官方文档未公开排序算法与数量，这些写法仅作自建宿主时的设计讨论。

---

## prompt.ts：写给 AI 看的说明（社区还原口径）

社区对 v2.1.88 快照的分析称，每个工具目录下有类似 `prompt.ts` 的模块，提供比 `description` 更长的「何时用、怎么用」说明（**未经官方确认**）。下表的区块划分是教学示例：

| 区块 | 内容示例 |
|------|----------|
| 何时使用 | 「多文件重命名用我，不用 Bash sed」 |
| 输入诀窍 | 「path 必须相对仓库根」 |
| 反模式 | 「不要对大二进制用 Read」 |
| 与其他工具协作 | 「先 Grep 再 Edit」 |

`prompt.ts` 是**岗位培训卡片**，不是给人看的 README 全文。

---

## 教学示意（非源码）：工具元数据索引

> 下面演示「目录 → 按需加载 prompt 与 schema」的形态，**不是泄露源码**；它假设内置工具也可延迟加载，属于作者提案，官方当前仅对 MCP 等延迟工具这么做。

```typescript
// 教学示意（非源码）：延迟加载目录（作者提案形态）
interface ToolPromptModule {
  whenToUse: string;
  tips?: string[];
  antiPatterns?: string[];
}

interface ToolCatalogEntry {
  name: string;
  summary: string;
  tags: string[];
  loadPrompt: () => Promise<ToolPromptModule>;
  loadSchema: () => Promise<{ input: ZodType<unknown> }>;
}

const catalog: ToolCatalogEntry[] = [
  {
    name: "Edit",
    summary: "对文本文件应用结构化编辑，需先读",
    tags: ["write", "patch", "file"],
    // 路径示意：社区还原称工具目录下有 prompt / schema 模块
    loadPrompt: () => import("./tools/Edit/prompt.js").then((m) => m.default),
    loadSchema: () => import("./tools/Edit/schema.js").then((m) => m.EditInput),
  },
];

async function toolSearch(query: string, k: number) {
  const ranked = rankByQuery(catalog, query); // 教学简化：关键词打分
  return ranked.slice(0, k).map((e) => ({ name: e.name, summary: e.summary }));
}

async function activateTool(name: string, session: Session) {
  const entry = catalog.find((e) => e.name === name);
  if (!entry) throw new Error("unknown tool");
  const [prompt, schema] = await Promise.all([entry.loadPrompt(), entry.loadSchema()]);
  session.attachTool({ name, prompt, inputSchema: schema.input });
}
```

---

## Mermaid：延迟加载时序（教学示意）

```mermaid
sequenceDiagram
  participant M as 模型
  participant H as 宿主
  participant IDX as 延迟工具索引
  participant MOD as prompt与schema模块
  M->>H: ToolSearch query
  H->>IDX: 匹配延迟工具
  IDX-->>H: 命中的工具定义
  H-->>M: 载入工具定义（tool_reference）
  Note over M,H: 官方当前主要针对 MCP 等延迟工具
  M->>H: Edit tool_call
```

```mermaid
flowchart LR
  S["会话开始"]
  L["内置工具与MCP工具名"]
  TS["ToolSearch"]
  INJ["载入完整schema与描述"]
  USE["正式调用"]
  S --> L
  L --> TS
  TS --> INJ
  INJ --> USE
```

---

## 与 Tool 接口的衔接

延迟加载不改变 **Tool 接口**，只改变**何时**把 `description` + `inputSchema` 放进**可见上下文**（以官方口径描述）：

| 阶段 | 模型可见 |
|------|----------|
| 初启 | 内置工具（Read / Bash / 搜索等随请求下发）+ 延迟 MCP 工具的**名称**与 server instructions + `ToolSearch` |
| 命中后 | 被搜索工具的完整 schema 与描述 |

---

## 缓存与失效

| 策略 | 说明 |
|------|------|
| 按版本哈希 | schema 变更 bump |
| 会话级缓存 | 避免重复 import / 重复加载 |
| 冷启动预热 | 对高频工具同步加载（`alwaysLoad`） |

---

## 风险：检索失误

| 问题 | 缓解 |
|------|------|
| 搜不到 | 返回「相近」+ 建议关键词 |
| 搜错工具 | 多轮澄清；保留安全默认值 |
| 注入恶意条目 | 目录签名、可信源（MCP 服务端本身不可全信，见 6.9） |

---

## 遥测

| 指标（建议观测项） | 用途 |
|------|------|
| `toolsearch_query` | 优化索引与别名 |
| `activate_latency_ms` | 加载性能 |
| `mismatch_rate` | 选错工具比例 |

---

## 常见反模式

| 反模式 | 后果 |
|--------|------|
| 动态加载无版本 | 新旧 schema 混用 |
| prompt.ts 过长 | 激活后仍爆 Token |
| 无 ToolSearch 回退 | 新用户不会用库 |
| 把内置工具当成官方必走 ToolSearch | 与 2026-12 官方机制不符 |

---

## 小结

- **延迟加载**把「**工具说明书**」从**首包**挪到**真正需要时**。
- **`ToolSearch`** 是元工具，官方主要面向 MCP 延迟工具；**`prompt.ts`** 是社区还原中面向模型的**操作手册**。
- 权衡：**Token↓** 可能带来 **误选↑**，需检索与默认核心工具兜底。

---

## 自测题

1. 哪些工具应始终常驻而不走延迟加载？
2. `prompt.ts` 与 `description` 字段如何避免重复冗长？
3. ESM 动态 `import()` 在 Serverless 冷启动下有何影响？

**上一节**：[6.10 Fail-closed](./10-fail-closed.md) · **下一节**：[6.12 实践](./12-practice.md)

---

## 附录 A：常驻工具集建议（教学建议）

| 常驻（建议） | 理由 |
|------|------|
| Read | 几乎所有开发任务需读 |
| Glob / Grep（或 Bash 搜索） | 导航仓库 |
| ToolSearch | 延迟加载入口 |
| Bash（受限）或替代 | 用户期望跑测试 |

| 可延迟（官方默认面向 MCP） | 理由 |
|--------|------|
| NotebookEdit | 仅笔记本任务 |
| WebFetch | 仅联网任务 |
| 低频 MCP 工具 | 减攻击面与体积（官方默认延迟） |

---

## 附录 B：与「工具裁剪」关系

**裁剪**：从全集删永不用的工具。**延迟加载**：全集仍在，但**描述与 schema 按需出现**。二者可组合：先裁剪高危/无用，再对长尾延迟。

---

## 附录 C：FAQ

**问：延迟加载会增加一轮对话吗？**  
答：通常 **会**（先 ToolSearch 再调用）；换得 **首包更小** 与 **更聚焦上下文**。

**问：如何避免循环依赖（搜不到就永远不用）？**  
答：**核心工具常驻** + **文档化典型工作流**（如「改配置先 Grep」）。

**问：prompt.ts 能否用多语言？**  
答：`prompt.ts` 属社区还原口径；若自建类似机制，应与**用户界面语言策略**一致，避免模型混读。

---

## 生产实践补充

- **ToolSearch + prompt 模块 + 按需加载** 是自建宿主时可借鉴的 Token 策略；Claude Code 官方的延迟加载以 **MCP tool search** 为主。
- **常驻最小集**决定「是否多一轮」与「误选率」的平衡。
- 监控 **`toolsearch_query` → 工具调用** 漏斗，持续优化索引与别名。

