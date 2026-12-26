# 17.4 懒加载优化：ToolSearch 与按需加载

> **本节焦点**：把**数十个内置工具 + MCP 工具**的 schema 从「一次性全塞进每轮请求」改为**按需加载**：通过 **`ToolSearch`（旧称 `ToolSearchTool`）** 等机制削减每轮请求中的工具定义体积。

> **口径说明**：2026-12 官方 `tools-reference` 列出 **50+ 个**内置工具；社区对 v2.1.88 快照的统计口径约 **40+ 个**（旧版常引的「42」即属此类社区口径）。官方现行机制中，**内置工具通常每轮随请求下发**，`ToolSearch` 主要面向 **MCP 等延迟工具**（默认只给工具名与 server instructions，完整 schema 按需载入）；把「全部内置工具也走按需挂载」当作现行实现是教学/社区假设。架构主章节见 [6.11 延迟加载](../part06-tool-system/11-lazy-loading.md) 与 [16.7 defer_loading](../part16-hooks-skills-plugins/07-defer-loading.md)，本节只讲成本视角。

---

## 学习目标

1. **解释** 全量工具加载如何线性放大 **输入 Token**（工具 JSON Schema 之和）。
2. **描述** `ToolSearch` 式「元工具」如何把「工具目录」与「当前可用工具子集」分离。
3. **区分** 教学示例中的动态 `import()` / 打包拆分，与 Claude Code 的实际机制（内置工具通常常驻；MCP 工具延迟加载）。
4. **对比** 延迟加载与 **Prompt 缓存**：前者减「每轮子集」，后者减「重复前缀」。
5. **制定** 工具分层策略：核心工具常驻、MCP / 插件工具延迟加载。

---

## 生活类比：瑞士军刀 vs 工具箱在车库里

若你每次出门都把**整个车库**背在背上（全量工具），走路都费劲。  
懒加载是：**口袋里只留一把常用小刀**（核心工具），需要电钻时**回家取**（动态加载）或通过**目录卡片**（ToolSearch）让店员递给你。

---

## 问题陈述：Schema 体积爆炸

参数化公式：**工具定义总 Token ≈ N（工具数）× 平均单工具 schema 长度**。下面取 **1.5k Token/工具** 作为偏高的**上界示意**（不同工具 schema 长度差异很大；实际值应使用 tokenizer 对请求中的 `tools` JSON 实测）：

| 策略 | 每轮附带 schema 量 | 42 工具示意（上界假设） |
|------|-------------------|-------------|
| 全量加载 | 全部 | ~63k Token 仅工具 |
| 延迟加载 + 子集 | 8 个常用 | ~12k Token（8 × 1.5k） |

> 现实中几十个工具的 schema 合计常见量级低于此上界；若读者要引用数字，请以自己对 `tools` JSON 的实测为准（`/context` 也会给出当前上下文占用的大致构成）。

```mermaid
flowchart LR
  subgraph 全量
    T1["Tool1..ToolN"] --> API1[每轮全送]
  end
  subgraph 延迟加载
    M[ToolSearch] --> S["子集 Tool A,B,C"]
    S --> API2[轻量请求]
  end
```

---

## 教学示意（非源码）：ToolSearch 注入模式

> 官方 2026-12 口径：`ToolSearch` 是内置工具，入参为 `query`；被选中的延迟工具以 `tool_reference` 载入完整 schema 与描述，请求侧对应 `defer_loading` 字段。下面代码为**教学示意**，把流程简化成「返回工具名再动态拉 schema」。

```typescript
// 教学示意（非源码）：元工具返回「可加载工具名列表」
const toolSearchTool = {
  name: "ToolSearch", // 2026-12 官方工具名；社区对 v2.1.88 快照常称 ToolSearchTool
  description: "根据任务关键词检索延迟工具的名称与摘要。",
  input_schema: {
    type: "object",
    properties: {
      query: { type: "string" },
    },
    required: ["query"],
  },
  async run({ query }: { query: string }) {
    const hits = searchDeferredCatalog(deferredToolMetadata, query); // 仅元数据，非全 schema
    return { tools: hits.map((h) => h.name) };
  },
};

// 会话状态：当前已「挂载」完整 schema 的工具（核心内置工具 + 元工具）
let mountedTools = new Set<string>(["Read", "Edit", "Write", "Bash", "ToolSearch"]);

function buildAnthropicTools() {
  return [...mountedTools].map((name) => loadToolSchema(name));
}
```

**流程（教学简化）**：

1. 首轮只挂载 **核心工具 + `ToolSearch`**；MCP 等延迟工具只暴露名称与摘要。
2. 模型调用 `ToolSearch`（`query` 为任务关键词）→ 宿主检索并返回匹配项，例如 `["mcp__github__create_issue", "mcp__github__list_prs"]`。
3. 被选中的工具载入完整 schema 与描述，下一轮即可调用（官方口径为 `tool_reference` / `defer_loading`）。

> 官方详细流程与「`prompt.ts` 写给 AI 看的说明」见 [6.11](../part06-tool-system/11-lazy-loading.md)；`defer_loading` 与 Prompt 缓存保护见 [16.7](../part16-hooks-skills-plugins/07-defer-loading.md)。

---

## 动态 import 与打包拆分（构建侧示意）

Claude Code 以 **Bun + ESM** 打包。教学示例中可用动态 `import()` 把按需加载的工具模块拆成独立 chunk；注意这属于**构建/分发优化**——它影响的是 CLI 的安装体积与冷启动，**不直接改变每轮发给模型的 `tools` 列表**（那由运行时的 tools 数组决定）。

```typescript
// 教学示意：动态 import 让工具模块按需加载
async function loadToolModule(name: string) {
  switch (name) {
    case "git":
      return import("./tools/git.js");
    case "container":
      return import("./tools/container.js");
    default:
      throw new Error(`unknown tool ${name}`);
  }
}
```

| 实践（示意） | 作用 |
|------|------|
| 静态字符串路径 + `bun build --splitting` | 让 `import()` 生成独立 chunk，主包更瘦、冷启动更轻 |
| 避免 `export *` 滥用 | 减少「误保留」导出 |
| 完全动态路径（如 `import(\`./tools/${name}\`)`） | 需白名单/配置，否则可能**无法分块**或**整包打入** |

```bash
# 教学命令（示意）：bun build --splitting 拆出独立 chunk
bun build ./src/main.tsx --outdir=dist --minify --splitting
```

> 旧稿的 CommonJS `require()` 条件分支与 `sideEffects: false` 教程属通用前端打包知识，与 Claude Code 的 Bun + ESM 形态无关，本版已删去。**打包体积不是 Token 账单**；真正影响 token 的是请求里实际带了多少工具定义（见上一节）。

---

## 工具分层表（建议模板）

| 层级 | 示例工具（官方名） | 加载策略 |
|------|----------|----------|
| L0 核心 | `Read`、`Edit`、`Write`、`Bash` | 会话开始即随请求下发（官方现行：内置工具通常常驻） |
| L1 通用 | `WebFetch`、`WebSearch`、`Agent`、`TodoWrite` | 常驻或按设置启停 |
| L2 领域 | MCP 工具，如 `mcp__github__create_issue`、`mcp__postgres__query` | 默认延迟加载，由 `ToolSearch` 命中后载入 |
| L3 罕见 | 插件工具 / 低频 MCP 工具 | 仅 `ToolSearch` 命中或 `alwaysLoad` 显式常驻 |

> 「把 L0/L1 的内置工具也做成按需挂载」属教学/社区假设；2026-12 官方主要对 MCP 等延迟工具使用 `defer_loading`（见 [6.11](../part06-tool-system/11-lazy-loading.md)）。

---

## 与 Prompt 缓存的联合效果

```mermaid
flowchart TB
  A[稳定 system 前缀] --> B[Prompt 缓存命中高]
  C[工具子集小] --> D[每轮可变输入少]
  B --> E[费用下降]
  D --> E
```

- **缓存**优化「重复的大前缀」。
- **懒加载**优化「每轮都在变的工具块」若也能稳定成「当前挂载集合」则更可预测。

---

## 反模式

| 反模式 | 后果 |
|--------|------|
| 每次挂载按随机顺序序列化工具 | 前缀缓存失效（工具定义顺序逐字节不同） |
| `ToolSearch` 返回整份 schema | 元工具失去意义 |
| 延迟加载不做并发锁 | 两次并行加载同一工具重复 IO |

**简单互斥锁示意：**

```typescript
const inflight = new Map<string, Promise<ToolDef>>();

async function getTool(name: string): Promise<ToolDef> {
  if (inflight.has(name)) return inflight.get(name)!;
  const p = loadToolSchema(name);
  inflight.set(name, p);
  try {
    return await p;
  } finally {
    inflight.delete(name);
  }
}
```

---

## 安全与权限

懒加载不是「隐藏能力」：

- 权限仍应在 **执行层** 校验（`permissions.allow/ask/deny`，如某个 MCP 工具或某条 `Bash(...)` 命令；见第 7 篇）。
- `ToolSearch` 应对 **敏感工具** 打标签或分级，默认不向某些工作区暴露。
- `defer_loading` / `tool_reference` 只是下发时机，不改变权限判定；工具被发现不等于被授权。

---

## 观测指标

| 指标 | 含义 |
|------|------|
| 平均每轮挂载工具数 | 延迟加载是否过「碎」 |
| `ToolSearch` 调用率 | 模型是否常找不到工具 |
| 延迟工具加载失败次数 | 服务器未连接 / 打包路径 / 权限问题 |

---

## 自测

1. 用假设计算：42×1.5k vs 8×1.5k Token 的输入侧费用差（Sonnet 5.5 输入 $2/M）。
2. 说明 `ToolSearch` 与「把 42 个 schema 全写进 system」的本质差异。
3. 为何工具顺序稳定对缓存友好？

---

## 课堂扩展：伪代码 —— 会话状态机

```typescript
// 教学示意：项目探测后追加领域工具（MCP 工具名符合 mcp__<server>__<tool>）
type SessionState = {
  mounted: Set<string>;
  projectFlavor: "node" | "go" | "unknown";
};

function onProjectDetected(s: SessionState, flavor: SessionState["projectFlavor"]) {
  s.projectFlavor = flavor;
  if (flavor === "node") {
    ["mcp__npm__run_script", "mcp__eslint__lint"].forEach((t) => s.mounted.add(t));
  }
}
```

---

## 小结

- 几十个工具**全量**加载是实打实的 **Token 税**；**按需加载**（尤其是 MCP 延迟工具 + `ToolSearch`）是规模化后的必选项（见 6.11、16.7）。
- **`ToolSearch` 注入**把「发现」与「装载」拆开，是常见架构模式。
- **动态 import** 应配合 **打包拆分** 与 **稳定顺序**；打包体积影响分发与冷启动，token 账单仍取决于请求里的工具定义。

---

*上一节：[03-parallel-prefetch.md](./03-parallel-prefetch.md) · 下一节：[05-sub-agent-cache.md](./05-sub-agent-cache.md)*
