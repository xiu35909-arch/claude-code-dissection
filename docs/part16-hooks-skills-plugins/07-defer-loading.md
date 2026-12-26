# 16.7 defer_loading — 工具延迟加载与 Prompt 缓存保护

> **版本与来源**：本部分架构描述基于 2026-03 公开流传的 Claude Code v2.1.88 快照的社区还原与分析，未经 Anthropic 官方确认；涉及产品行为处已按 2026-12 官方文档核对（https://code.claude.com/docs/en/mcp）。本书为非官方独立读本。
>
> **口径说明**：本节以 2026-12 官方 MCP 文档中的 **tool search** 语义为准（`ENABLE_TOOL_SEARCH`、`ToolSearch`、`defer_loading` / `tool_reference` 字段，以及工具 `_meta["anthropic/alwaysLoad"]` 与服务器配置 `alwaysLoad`）。2026-03 v2.1.88 快照中的工具定义也带 `defer_loading` 标志（据社区还原）。旧稿把该机制写成「本地 ToolRegistry stub + hydrate + LRU 缓存」，那是未经证实的教学模型，已在本版废弃。架构主章节见 [6.11 延迟加载](../part06-tool-system/11-lazy-loading.md)，性能视角见 [17.4 懒加载](../part17-performance-cost/04-lazy-loading.md)。
>
> **导航**：[← 16.6 自定义命令](./06-custom-commands.md) · [16.8 综合演练 →](./08-practice.md)

---

## 学习目标

完成本节学习后，你应该能够：

1. **解释** `defer_loading` / MCP tool search 的目标：被标记的工具定义**不进入初始上下文**；模型先用 `ToolSearch` 检索，拿到 `tool_reference` 后工具定义才展开并可调用。
2. **描述** 延迟加载如何**保护 Prompt 缓存**：避免每轮请求都携带全部 MCP 工具 schema，保持工具定义前缀紧凑稳定；同时理解「加载新工具」会追加内容、改变后续前缀。
3. **对比** eager load 与 deferred load 在**上下文 Token、首轮请求体积、可发现性、调试复杂度**上的权衡。
4. **关联** [16.5 MCP 注入](./05-mcp-injection.md) 中的 server instructions 长度问题，以及 [6.11](../part06-tool-system/11-lazy-loading.md)、[17.4](../part17-performance-cost/04-lazy-loading.md) 的架构与性能视角。

---

## 生活类比：图书馆闭架借书

- **Eager loading** 像开业时把**所有书**都摊在大厅——看一眼就有，但**搬书累死**（每轮请求都背着全部 schema）、**灰尘多**（上下文很快被工具描述占满）。
- **Defer loading** 像**闭架书库**：目录卡片在前台（工具名与 server instructions），真有人要某本书时，管理员才去库房取（模型调用 `ToolSearch`，命中后返回 `tool_reference`，详细编目进入你的桌面）。书一旦取来就留在桌上（当前会话上下文）；新会话又要从目录卡片开始。

---

## 核心概念表

| 概念 | 说明 |
|------|------|
| **延迟工具（deferred tool）** | 工具定义带 `defer_loading` 标志；初始请求只带工具名与 server instructions |
| **`ToolSearch`** | Claude Code 提供的检索工具：按查询匹配延迟工具，返回 `tool_reference` 块 |
| **`tool_reference`** | 模型拿到后据此展开对应工具定义的引用块 |
| **server instructions** | 服务器 `initialize` 返回的使用说明；tool search 下帮助模型判断何时搜索（见 16.5） |
| **`alwaysLoad`** | 服务器配置字段；或工具 `tools/list` 中的 `_meta["anthropic/alwaysLoad"]`，让工具提前加载 |
| **`ENABLE_TOOL_SEARCH`** | 环境变量：未设置 / `true` / `auto` / `auto:N` / `false` |
| **Prompt cache** | 前缀逐字节匹配 + `cache_control` 断点；读/写按倍率计费（见 17.2） |

---

## Mermaid：延迟工具的发现与加载状态

```mermaid
stateDiagram-v2
  [*] --> Deferred: 会话启动（仅工具名 + server instructions 入上下文）
  Deferred --> Searched: 模型调用 ToolSearch 检索
  Searched --> Loaded: 命中并返回 tool_reference，工具定义展开
  Searched --> Deferred: 未命中，继续用已有信息
  Loaded --> Called: 模型发起 tool_call
  Called --> Loaded: 同一会话后续继续可用
```

---

## Mermaid：启动路径对比

```mermaid
flowchart LR
  subgraph eager["Eager：全部预加载"]
    direction TB
    E1["枚举全部 MCP 工具"] --> E2["全部 schema 进入初始上下文"] --> E3["每轮请求前缀更大、刷新更贵"]
  end
  subgraph defer["Deferred：MCP tool search"]
    direction TB
    D1["只加载工具名与 server instructions"] --> D2["模型按需调用 ToolSearch"] --> D3["命中的工具定义才进入上下文"]
  end
```

---

## 官方机制：`defer_loading` 与 ToolSearch

Anthropic Messages API 的工具定义可带 `defer_loading: true`（社区对 v2.1.88 快照的还原中，内部工具注册也使用同名字段）。经 LLM gateway 时，Claude Code 会要求网关原样转发 `defer_loading` 工具字段与 `tool_reference` 块：

```json
{
  "name": "search_tickets",
  "description": "Searches the ticket tracker by keyword",
  "input_schema": {
    "type": "object",
    "properties": { "query": { "type": "string" } },
    "required": ["query"]
  },
  "defer_loading": true
}
```

让关键工具不延迟，有两种官方开关：

```json
{
  "name": "search_tickets",
  "description": "Searches the ticket tracker by keyword",
  "_meta": { "anthropic/alwaysLoad": true }
}
```

```json
{
  "mcpServers": {
    "core-tools": {
      "type": "http",
      "url": "https://mcp.example.com/mcp",
      "alwaysLoad": true
    }
  }
}
```

`ENABLE_TOOL_SEARCH` 的取值（官方 2026-12）：

| 值 | 行为 |
|----|------|
| 未设置 / `true` | 所有 MCP 工具默认延迟、按需加载；旧模型或部分平台（如 Azure 托管的 Foundry 部署）回退为全量加载 |
| `auto` | 阈值模式：延迟工具定义合计不到上下文窗口 10% 时提前加载；达到 10% 才开启 tool search |
| `auto:N` | 自定义百分比阈值（N 为 0–100，如 `auto:5`） |
| `false` | 全部 MCP 工具提前加载，不延迟 |

补充：tool search 默认开启；`CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS` 会关闭它；在 `permissions.deny` 中拒绝 `ToolSearch`（或 `--tools` 里不给它）也会让 MCP 工具改为全量加载。`/context` 会把延迟工具标为 `(deferred)` / `(loaded on-demand)`。

---

## 缓存保护含义

Prompt 缓存看的是**请求前缀是否逐字节一致**；工具定义通常位于前缀靠前位置。延迟加载从两方面帮助缓存与成本：

| 威胁 | defer / Tool Search 的缓解 |
|------|----------------|
| 每轮请求都携带全部 MCP schema，上下文与费用膨胀 | 只有工具名 + server instructions 常驻；命中的工具定义才进入上下文 |
| 连接多台 MCP 服务器导致工具前缀巨大 | 默认只加载用到的工具；关键工具再用 `alwaysLoad` 固定 |
| `tools/list` 变化使前缀变化、缓存失效 | 延迟工具不占据初始前缀；但 ToolSearch 加载新工具会追加内容，应把高频工具提前固定 |
| 长会话里工具集变动频繁 | 尽量在任务早期确定所需工具；避免中途反复 `/mcp reconnect` 或改插件（`/reload-plugins` 在可能使缓存失效时会提示） |

> 与旧稿的区别：这里**没有**「本地解析大 schema 的 LRU 缓存」「hydrate_ms」「requestIdleCallback 预热」。那些是针对「本地工具注册表」的假想设计；官方机制是模型驱动的检索与按需展开。

---

## 缓存 key 与失效（通用工程建议，非源码）

如果你在自建网关或工具索引服务里缓存 `tools/list` 结果，下面的思路是通用工程建议，不是 Claude Code 内部实现：

```typescript
// 设计示意（非源码）：通用工程建议
// key 用「服务器名 + 工具列表哈希」，不要带 session id（否则跨会话永不命中）
export function makeToolListCacheKey(parts: {
  serverName: string;
  toolListHash: string;
}): string {
  return `mcp:${parts.serverName}:tools:${parts.toolListHash}`;
}
```

| 反模式 | 后果 |
|--------|------|
| cache key 含会话 id | 跨会话永不命中，缓存形同虚设 |
| cache key 过粗（只有服务器名） | 服务器升级后继续用陈旧 schema |
| 工具列表变化不失效 | 模型按旧 schema 调用，参数校验失败 |

---

## 与 Hooks 的交互

| 事件 | 说明 |
|------|------|
| `SessionStart` | 可输出 MCP 连接与延迟加载状态等环境信息（只读） |
| `PreToolUse` | 模型真正发起工具调用时触发；用 `matcher: "mcp__.*"` 时不会匹配 `ToolSearch` 调用本身，如要约束检索可显式匹配 `ToolSearch` |
| `PostToolUse` | 审计已执行的调用；延迟加载不改变其匹配语义 |
| `Notification` | MCP 认证或连接需要关注时的提醒信号之一 |

---

## 调试清单

| 步骤 | 动作 |
|------|------|
| 1 | `/context` 查看工具是否标 `(deferred)` / `(loaded on-demand)` 及上下文占用 |
| 2 | `/mcp` 确认服务器已连接、工具列表正常；必要时 `reconnect` |
| 3 | `claude --debug=mcp` 看 MCP 连接与工具发现日志 |
| 4 | 用 `ENABLE_TOOL_SEARCH=false` 与默认值对比首轮上下文占用 |
| 5 | 在 20+ MCP 服务器场景下压测：检查上下文是否仍可控、关键工具是否 `alwaysLoad` |

---

## 常见问题 FAQ

| 问题 | 回答方向 |
|------|----------|
| defer 影响确定性吗？ | defer 改变的是工具在上下文中的**可见时机**：在模型检索/发现之前它不进入上下文，模型可能不知道它存在。要让模型稳定发现，写好 server instructions 与工具 description（关键词前置），关键工具用 `alwaysLoad` 提前加载。 |
| 与流式首 token 关系？ | 初始上下文更小、首轮请求更轻，通常有利；不是「先返回对话再后台 hydrate」。 |
| 离线/服务器未连上？ | 工具不可用，`ToolSearch` 检索不到；模型会收到相应错误。 |
| 还有 `/tools warmup` 吗？ | 没有这个内置命令；`/tools` 也不是命令。用 `/context`、`/mcp` 与上面的环境变量调优。 |

---

## 小结

- **`defer_loading` + ToolSearch** 让工具定义**按需进入上下文**，降低每轮请求体积并让工具前缀更紧凑。
- **缓存 key** 设计与失效策略属于通用工程问题（若自建网关/索引）。
- 与 **MCP 大 schema**、**多插件**场景强相关；架构细节以 [6.11](../part06-tool-system/11-lazy-loading.md) 为准。

---

## 课后自测

1. 为「同一 MCP 服务器的 `tools/list` 拉取」写并发合并（coalescing）伪代码：同一 key 并发请求只触发一次 loader。
2. 计算：100 个工具每个 schema 8KB，全量 eager 与只加载 5 个工具的上下文体积差（量级），并说明如何用 `/context` 验证。
3. 设计缓存失效：MCP `tools/list` 变更或服务器重连时的监听点与失效时机。

---

## 并发合并（coalescing）示意（通用工程建议）

```typescript
// 设计示意（非源码）：并对同一服务器 tools/list 的并发拉取合并为一次
const inflight = new Map<string, Promise<ToolList>>();

async function getToolListCoalesced(
  key: string,
  loader: () => Promise<ToolList>
): Promise<ToolList> {
  const existing = inflight.get(key);
  if (existing) return existing;
  const p = loader().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
```

同一服务器在极短时间窗口内的重复拉取将共享**单次** `loader()`，避免惊群与重复网络 I/O；这与模型驱动的 `ToolSearch` 检索是两回事。

---

## 观测建议（自定字段，非内置埋点）

| 字段 | 类型 | 说明 |
|------|------|------|
| `deferred_tool_count` | gauge | 当前处于延迟状态的工具数 |
| `tool_search_calls` | counter | 模型调用 ToolSearch 的次数与命中率 |
| `mcp_tools_upfront_tokens` | gauge | 提前加载的工具定义估算 token |

---

**上一节**：[16.6 自定义命令](./06-custom-commands.md)  
**下一节**：[16.8 综合演练](./08-practice.md)
