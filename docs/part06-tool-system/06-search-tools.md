# 6.6 搜索工具族 — Glob / Grep / LSP / ToolSearch

> **前置阅读**：[6.1 全景](./index.md) · [6.3 治理流水线](./03-governance-pipeline.md)

> **版本说明**：2026-12 官方文档中，`Glob` 与 `Grep` 在 macOS / Linux / WSL 默认**不提供**（Claude 改用 Bash 里内嵌的 `bfs` / `ugrep` 做 `find` / `grep`，以 `Bash` 调用形式走 Hook 与权限规则），Windows 默认提供；在 v2.1.88 快照时期两者存在。本章按工具族讲设计，同时标注这一变化。`LSP` 是官方工具，依赖已安装的 code intelligence 插件与运行中的 language server（详见 14.5）；`ToolSearch` 面向**延迟工具**，官方文档中主要对应 MCP tool search（详见 6.11）。

---

## 学习目标

完成本节学习后，你应该能够：

1. **区分** `Glob`、`Grep`、`LSP`、`ToolSearch` 的适用场景与返回形态。
2. **解释** 为何搜索类工具通常标为 **只读** 且更易 **并发安全**（与 fail-closed 默认值对照）。
3. **说明** `ToolSearch` 与「工具全景」的关系：**元层**发现能力，延迟注入节省 Token。
4. **列举** 大仓库上使用 Grep/Glob 的**配额**与**截断**策略。
5. **关联** LSP 工具与语言服务器 / 插件：定义跳转、引用查找、类型信息。

---

## 生活类比：图书馆四件套

- **Glob** = **书架分区目录**：「三楼科技类所有书名」。
- **Grep** = **全文索引卡片**：「哪本书第几页出现关键词」。
- **LSP** = **专业编目员**：告诉你术语的**标准定义**与他人**引用关系**。
- **ToolSearch** = **问管理员「你们馆有哪些延迟开放的查询服务」**——先问目录，再决定用哪台终端。

---

## 四工具对比总表

| 工具 | 输入要点 | 输出要点 | Token 风险 | 典型失败 |
|------|----------|----------|------------|----------|
| `Glob` | `pattern`, `path?` | 路径列表（按修改时间排序、有上限） | 中（结果多） | 模式过宽 |
| `Grep` | `pattern`, `path?`, `glob?`, `type?`, `output_mode?`, `-i`, `-A`/`-B`/`-C`, `multiline?`, `head_limit?`, `offset?` | 文件列表 / 匹配行 / 计数 | 高 | 正则灾难、ripgrep 语法 |
| `LSP` | 文件位置 + 操作（定义、引用、类型、符号等） | 结构化符号 / 位置 | 中 | 语言服务器未就绪 |
| `ToolSearch` | `query` | 延迟工具的完整定义 | 低 | 词不达意、没有匹配 |

---

## Glob：模式匹配与性能

```typescript
// 依据官方文档可见参数整理（教学示意）
const GlobInput = z.object({
  pattern: z.string(),          // 支持 ** 递归、*.{json,yaml} 等
  path: z.string().optional(),  // 搜索起点目录
});
```

**官方行为**：

- 结果按修改时间排序，并有上限；触顶时结果里带截断标记，Claude 可收窄模式。
- **默认不读 `.gitignore`**（会找到被忽略的文件）；设 `CLAUDE_CODE_GLOB_NO_IGNORE=false` 才让它遵循 `.gitignore`。
- 含空字节的 `pattern` / `path` 会报错；权限判断先于「目录是否存在」的检查。

**作者建议（非源码）**：自建工具时可加 `limit`、排除 `node_modules` 等配额策略；不要把这类建议当成产品内置字段。

---

## Grep：内容与正则

```typescript
// 依据官方文档可见参数整理（教学示意，字段名以官方为准）
const GrepInput = z.object({
  pattern: z.string(),
  path: z.string().optional(),
  glob: z.string().optional(),       // 如 "**/*.tsx"
  type: z.string().optional(),       // 语言类型，如 "py" / "rust"
  output_mode: z.enum(["files_with_matches", "content", "count"]).optional(),
  "-i": z.boolean().optional(),
  "-A": z.number().int().nonnegative().optional(),
  "-B": z.number().int().nonnegative().optional(),
  "-C": z.number().int().nonnegative().optional(),
  multiline: z.boolean().optional(),
  head_limit: z.number().int().positive().optional(),
  offset: z.number().int().nonnegative().optional(),
});
```

**要点**：

- Grep 基于 **ripgrep**，用 ripgrep 的正则语法；含元字符的 `interface{}` 之类要转义。
- 默认输出模式是 `files_with_matches`（只有路径）；`content` 给出行号与匹配行；`count` 给每文件计数。
- **默认跳过 `.gitignore` 中的文件**（与 Glob 相反）；要搜被忽略的文件就直接传路径。
- `multiline: true` 才跨行匹配；`offset` 超出最后一个匹配时返回 `No entries at this offset`。

**提示**：在**整库复印**前先用**便利贴**标上下文（`-C`），否则每 hit 一页 A4，账单惊人。

---

## LSP：语言服务桥接

`LSP` 工具把 **Language Server Protocol** 的能力暴露给模型，**前提**是已安装对应语言的 code intelligence 插件并自行安装 language server 二进制；Claude Code 从插件读取语言服务器配置，**不会**由宿主自动 spawn 一个 `typescript-language-server`。云会话中不启动插件语言服务器，LSP 保持未激活；对无法启动语言服务的文件，每次调用都返回错误结果。与 14.5 的口径一致。

| 能力 | 对应 LSP 能力（教学用方法名） | 模型用途 |
|------|-------------------------------|----------|
| 跳定义 | `textDocument/definition` | 找实现 |
| 引用 | `textDocument/references` | 影响分析 |
| 类型信息 | `textDocument/hover` | 确认类型 |
| 文件符号 | `textDocument/documentSymbol` | 粗定位 |
| 工作区符号 | `workspace/symbol` | 按名搜索符号 |
| 实现 | `textDocument/implementation` | 找接口实现 |
| 调用层级 | call hierarchy | 追踪调用链 |

此外，每次文件编辑后 LSP 会自动报告类型错误与警告，Claude 无需单独构建即可修复。

---

## ToolSearch：按需发现工具

**官方口径（2026-12）**：`ToolSearch` 在启用 tool search 时「搜索并加载延迟工具」。Tool search **默认开启**，MCP 工具默认被延迟——会话开始时只加载**工具名与 server instructions**，完整 schema 与描述按需载入。相关机制包括 `ENABLE_TOOL_SEARCH`、`/context` 里的 `(deferred)` / `(loaded on-demand)` 标记、MCP 配置的 `alwaysLoad`、以及请求里的 `defer_loading` / `tool_reference` 字段。详见 6.11。

| 维度 | 说明（官方可查） |
|------|------------------|
| 延迟加载 | MCP 工具默认延迟；`ToolSearch` 命中后加载其完整定义 |
| 查询 | 自然语言/关键词，匹配工具名与描述（描述前段更利于命中） |
| 无匹配 | 结果为「没有匹配工具」；若某 MCP 服务器连接失败，结果里会带上失败信息 |
| 上线条件 | 较新的模型（如 Opus 4 / Sonnet 4 / Haiku 4.5 及之后）；早期模型直接把 MCP 工具全部前置加载 |

**教学假设（非官方）**：检索用 BM25/向量/标签、返回 Top-K 摘要、失败时降级给「最接近的 3 个」——官方文档未公开排序算法与数量，这些写法仅作设计讨论。内置工具是否也走 ToolSearch 延迟加载同样**不是官方行为**（内置工具通常随请求下发），见 6.11。

---

## Mermaid：搜索工具协作

```mermaid
flowchart TD
  Q["用户问题"]
  TS["ToolSearch（可选，面向延迟工具）"]
  GL["Glob找文件"]
  GR["Grep找内容"]
  LS["LSP找符号"]
  RD["Read细读"]
  Q --> TS
  TS --> GL
  TS --> GR
  TS --> LS
  GL --> GR
  GR --> RD
  LS --> RD
```

---

## 教学示意（非源码）：Grep 结果截断

> 这是通用配额逻辑，不是泄露源码；产品里 Grep 的截断由 `head_limit` 与输出上限控制。

```typescript
interface GrepHit {
  file: string;
  line: number;
  text: string;
}

function truncateGrepHits(hits: GrepHit[], maxHits: number, maxChars: number) {
  const out: GrepHit[] = [];
  let chars = 0;
  for (const h of hits) {
    if (out.length >= maxHits) break;
    if (chars + h.text.length > maxChars) break;
    out.push(h);
    chars += h.text.length;
  }
  return { hits: out, truncated: hits.length > out.length };
}
```

---

## 权限与治理

| 工具 | 常见默认 |
|------|----------|
| Glob / Grep / LSP | 只读；路径与读权限规则统一用 `Read(...)` 格式（如 `Read(./secrets/**)`） |
| ToolSearch | 只读；结果可能暴露 MCP 工具名（低敏感） |

**PreToolUse** 可限制 Grep 的 `path` 必须在子目录 `packages/app` 内等。

---

## 与 Bash 的边界

| 需求 | 优先 |
|------|------|
| 搜字符串 | `Grep`（2026-12 macOS/Linux/WSL 默认需在子代理或 `--tools` 中显式启用，否则走 Bash 的 `grep`/`rg`） |
| `find` + `wc` | 仍可能 Bash，但 Grep/Glob 更可控 |
| `git grep` | 若需版本感知，可在 Grep / Bash 内封装 |

---

## 遥测维度

| 指标（建议观测项） | 用途 |
|------|------|
| `hitCount` | 调整默认 limit |
| `regexCompileMs` | 恶意 ReDoS 监测 |
| `lspMethod` | 语言服务器健康度 |
| `toolsearchNoMatch` | 优化工具描述与别名 |

---

## 常见反模式

| 反模式 | 后果 |
|--------|------|
| 无限制的 Glob | 数万路径打爆上下文 |
| 巨型正则 | CPU 拒绝服务 |
| LSP 未就绪仍重试 | 卡死会话 |
| 把 ToolSearch 当成内置工具的必经步骤 | 与官方机制不符（官方主要面向 MCP 延迟工具） |

---

## 小结

- **Glob/Grep** 解决「**在哪、有什么**」；**LSP** 解决「**语义上是什么关系**」，但前提是语言服务器已配置。
- **ToolSearch** 解决「**有哪些延迟工具可用**」，官方主要对应 MCP tool search；与延迟加载强相关（6.11）。
- 搜索层尽量 **只读 + 截断**，为后续 **Edit** 铺路。

---

## 自测题

1. 何时应用 LSP 而非 Grep？举一对互斥场景。为什么 LSP 需要额外的插件与 language server？
2. ToolSearch 的结果若包含 MCP 工具名，会引入何种提示注入风险？
3. 如何为 Grep 设计「渐进式」结果（先文件列表再展开）？
4. Glob 与 Grep 对 `.gitignore` 的默认行为为何不同？

**上一节**：[6.5 文件工具](./05-file-tools.md) · **下一节**：[6.7 Agent 工具](./07-agent-tool.md)

---

## 延伸阅读

- [6.11 延迟加载 — ToolSearch、prompt.ts 与 Token 节省](./11-lazy-loading.md)
- [14.5 LSP 与语言服务](../part14-services/05-lsp.md)（服务集成视角）
- 官方：[Tools reference](https://code.claude.com/docs/en/tools-reference) · [Scale with MCP tool search](https://code.claude.com/docs/en/mcp#scale-with-mcp-tool-search)
