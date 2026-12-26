# 16.5 MCP 指令注入 — instructions 与系统提示词拼接

> **版本与来源**：本部分架构描述基于 2026-03 公开流传的 Claude Code v2.1.88 快照的社区还原与分析，未经 Anthropic 官方确认；涉及产品行为处已按 2026-12 官方文档核对（https://code.claude.com/docs/en/mcp）。本书为非官方独立读本。
>
> **导航**：[← 16.4 Plugins](./04-plugins.md) · [16.6 自定义命令 →](./06-custom-commands.md)

---

## 学习目标

完成本节学习后，你应该能够：

1. **解释** MCP（Model Context Protocol）服务器连接后，其 `initialize` 结果中的 **`instructions`** 如何进入 Claude 的上下文；在 v2.1.88 社区还原中，这一步被描述为**动态拼接进系统提示词**（未经官方确认）。
2. **区分** 静态系统提示、项目 `CLAUDE.md`、Skill 渐进披露与 **MCP server instructions** 的来源、加载时机与长度上限。
3. **识别** 动态注入带来的风险：**提示注入**、**工具描述膨胀**、**多 MCP 源冲突**。
4. **列举** 缓解策略：精简与截断、`alwaysLoad`、工具延迟加载（见 16.7）、Hook 审计。

---

## 生活类比：外聘专家的「当天简报」

把 **MCP 服务器**想象成按项目聘请的**外部专家**：

- 专家进会议室（**连接成功**）时，会递上一份**当天简报**（`instructions`）：「我今天带的仪器能测什么、不能测什么、报告格式要求」。
- 会议主席（**上下文合成器**）把简报**夹进总议程**（系统提示词；据社区还原），让所有人（**模型**）知道边界。
- 若三位专家同时发言且彼此矛盾，主席需要**合并规则**或**标注优先级**——这就是**多 MCP 注入**的工程难题。

---

## 数据流要素表

| 要素 | 来源 | 去向 |
|------|------|------|
| 服务器元数据 | `initialize` 结果（`serverInfo`、`capabilities`） | 运行时注册表 |
| `instructions` | `InitializeResult.instructions`（MCP 规范定义，可选） | 会话启动即进入上下文（官方：启用 tool search 时也会加载） |
| 工具 schema | `tools/list` | 工具名先进入上下文，完整定义由 `ToolSearch` 按需展开（16.7） |
| 提示（prompts） | `prompts/list` | 可作为 `/` 命令（MCP prompts） |
| 资源 | `resources/list` | 上下文引用 |

> MCP 规范把 `instructions` 定义为 `InitializeResult` 的可选字段，用于说明服务器如何工作以及如何使用其功能；见 https://modelcontextprotocol.io/specification 。Claude Code 官方文档说明 server instructions 会帮助 Claude 判断何时搜索该服务器的工具，并默认在 **4,096 字符**处截断。

---

## Mermaid：连接与注入时序

```mermaid
sequenceDiagram
  participant C as Claude Code
  participant M as MCP Server
  participant L as LLM
  C->>M: initialize（协议版本、客户端能力）
  M-->>C: InitializeResult{serverInfo, capabilities, instructions}
  C->>M: tools/list
  M-->>C: 工具名与描述（延迟工具先只加载名称）
  Note over C: 启动：工具名 + server instructions 进入上下文；完整 schema 由 ToolSearch 按需展开
  C->>L: 请求（上下文含 MCP instructions 片段）
  L-->>C: 调用 ToolSearch，或直接调用已加载的工具
```

---

## Mermaid：多 MCP 片段合并

```mermaid
flowchart TD
  A["服务器 A 的 instructions"] --> O["按连接顺序拼接"]
  B["服务器 B 的 instructions"] --> O
  C["服务器 C 的 instructions"] --> O
  O --> T["按字符预算截断（官方默认 4,096 字符/服务器）"]
  T --> P["进入上下文的 MCP 指令片段"]
  P -.-> H["PreToolUse / PostToolUse Hook 审计"]
```

---

## 设计示意：合成器（教学伪代码，非源码）

```typescript
// 设计示意（非源码）：把各 MCP 服务器的 instructions 拼成上下文片段
// 官方只说明 server instructions 会加载进上下文；「拼进系统提示词」属社区还原
export function composeMcpInstructions(
  servers: { serverId: string; instructions?: string }[],
  maxCharsPerServer = 4096 // 官方默认截断上限
): string {
  return servers
    .filter((s) => s.instructions?.trim())
    .map((s) => `## MCP Server: ${s.serverId}\n${s.instructions!.slice(0, maxCharsPerServer)}`)
    .join('\n\n');
}
```

> 社区对 v2.1.88 快照的还原提到存在负责拼接 MCP instructions 的上下文合成逻辑（未经官方确认）；本书不复原其内部类名或函数名，上面只是便于理解的最小示意。

---

## 与 PreToolUse 的协同

| 场景 | 说明 |
|------|------|
| instructions 诱导调用恶意工具 | PreToolUse 以策略覆盖（`deny` / `ask`） |
| 工具名 `mcp__*` 批量审计 | matcher 写 `mcp__.*` 或 `mcp__<server>__.*`（正则） |
| 敏感数据经 MCP 返回 | PostToolUse 审计/脱敏（可返回 `updatedToolOutput`） |

---

## 提示注入风险表

| 攻击面 | 示例 | 缓解 |
|--------|------|------|
| instructions 内含「忽略上文」 | 经典注入 | 只在可信 server 上启用；用分隔与来源标注；关键策略交给 Hook 与 permissions |
| 工具 description 过长 | 挤压用户消息与上下文 | 官方默认截断：常驻上限 4,096 字符，经 tool search 加载上限 16,384 字符；精简描述并把关键词前置 |
| 多源互相覆盖 | A 说可删库 B 说不行 | 在 instructions 中显式写边界；跨服务器规则用 PreToolUse 执行，不靠提示 |

---

## Token 经济学

| 组件 | 影响 |
|------|------|
| 每台 MCP 的 server instructions | 会话启动即加载；默认上限 4,096 字符 |
| 工具 schema | 更大头；默认 deferred，由 ToolSearch 按需加载（16.7） |
| MCP prompts / skills | 与 MCP 共享上下文预算；用 `/context` 查看 |

---

## 可观测性与排障

| 入口 / 指标 | 用途 |
|------|------|
| `/mcp` | 查看服务器连接状态、协议与工具列表；`reconnect` 重连 |
| `/context` | 查看上下文占用，以及工具是否标注 `(deferred)` / `(loaded on-demand)` |
| `claude --debug=mcp` | 查看 MCP 连接与工具发现日志 |
| `CLAUDE_CODE_MAX_MCP_DESCRIPTION_LENGTH` | 调整 instructions 与工具描述的长度上限（默认 4,096 / 16,384） |
| `mcp_instruction_chars`、`mcp_connect_failures` 等 | **示例指标名（自定，非 Claude Code 内置埋点）**，用于自建监控 |

---

## 版本与缓存

| 实践 | 说明 |
|------|------|
| 服务器版本变更 | 重连后重新读取 `instructions` 与工具列表（`/mcp reconnect`） |
| 工具列表变更 | 会改变工具定义前缀，可能影响 prompt 缓存；见 16.7 与 [17.2 Prompt 缓存](../part17-performance-cost/02-prompt-caching.md) |
| 连接失败 | 用 `/mcp` 重连排查；stdio server 启动慢时可改用已安装程序而非 `npx` |

---

## 常见问题 FAQ

| 问题 | 回答方向 |
|------|----------|
| instructions 可热更新吗？ | 取决于客户端是否重连/刷新；Claude Code 可用 `/mcp reconnect <server>` 重新连接。 |
| 无 instructions 的 MCP？ | 仅用工具名/工具 schema；模型仍可通过 ToolSearch 发现工具。 |
| 与企业代理冲突？ | TLS、域名 allowlist 与出站策略需预配。 |

---

## 小结

- **MCP 指令注入** = 服务器在 `initialize` 返回 **`instructions`**，Claude Code 把它加载进上下文（v2.1.88 社区还原描述为拼进系统提示词）。
- **多 MCP** 需要**合并策略 + 长度上限 + 安全审计**。
- 与 **Hooks**、**Tool Search / defer_loading** 形成「**能连、能控、能省**」三角。

---

## 课后自测

1. 手写一个三段式 system 模板：`BASE`、`PROJECT`、`MCP[{id}]`。
2. 解释为何工具 schema 往往比 instructions 更耗 Token，以及 Tool Search 如何缓解。
3. 设计一个 PostToolUse Hook：检测工具响应里是否包含疑似注入短语。

---

## 术语表（中英）

| 中文 | 英文 | 备注 |
|------|------|------|
| 系统提示词 | system prompt | 与 user/assistant 消息并列 |
| 初始化结果 | InitializeResult | `initialize` 响应：serverInfo、capabilities、instructions |
| 服务器指令 | server instructions | 可选字符串，说明服务器能力与何时使用 |
| 截断 | truncation | 官方按字符上限截断（4,096 / 16,384） |
| 合成器 | composer | 教学示意：负责拼接各片段的纯函数 |

---

## 与 defer_loading 的衔接说明

当 `instructions` 较短而 **tool schema** 极大时，官方机制（2026-12 的 **MCP tool search**）是：

1. 会话启动时只加载 **server instructions** 与**工具名称**；
2. 具体工具定义由模型调用 **`ToolSearch`** 按需检索，命中的工具才展开；
3. 关键工具可用服务器配置 `alwaysLoad: true` 或工具 `_meta["anthropic/alwaysLoad"]` 提前加载；
4. **PreToolUse / PostToolUse** 仍可对工具调用做审计，无需等待全量 schema。

这不是本地 `ensureHydrated(toolName)` 式的缓存，详见 [16.7 defer_loading](./07-defer-loading.md) 与 [6.11 延迟加载](../part06-tool-system/11-lazy-loading.md)。

---

**上一节**：[16.4 Plugins](./04-plugins.md)  
**下一节**：[16.6 自定义斜杠命令](./06-custom-commands.md)
