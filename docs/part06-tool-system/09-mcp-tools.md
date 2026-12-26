# 6.9 MCP 工具集成 — 动态发现、指令注入与 ReadMcpResourceTool

> **前置阅读**：[6.8 外部工具](./08-external-tools.md) · [6.2 Tool 接口](./02-tool-interface.md)

> **口径说明**：本节从工具系统视角讲 MCP；传输、鉴权、配置命令等产品细节见第 14 篇。2026-12 官方文档中，MCP 远程传输为 **HTTP（Streamable HTTP，推荐）**、`sse`（旧版 SSE，**已弃用**但仍兼容）与 Claude Code 特有的 `ws`（WebSocket，非 MCP 标准传输）；`claude mcp add --transport stdio|sse|http`。资源工具官方名为 `ReadMcpResourceTool`，配套 `ListMcpResourcesTool`。

---

## 学习目标

完成本节学习后，你应该能够：

1. **解释** MCP（Model Context Protocol）工具如何**动态发现**并映射到宿主工具注册表。
2. **描述** 命名空间化工具名（如 `mcp__<server>__<tool>`）在权限与遥测上的好处。
3. **识别** **指令注入**风险：恶意 MCP 服务器返回的描述与 schema 如何影响模型行为。
4. **区分** MCP **工具调用**与 `ReadMcpResourceTool` 读取资源的语义差异。
5. **列举** 将 MCP 接入治理流水线的要点：PreToolUse、速率限制、凭证隔离。

---

## 生活类比：外包服务商进场

把 MCP 当成**持证外包厂商**：主机厂（宿主应用）提供**统一门禁与工单系统**（协议），外包带自己的**扳手套装**（工具列表）与**零件目录**（资源）。**动态发现**等于每天开工前在门禁屏上刷新「今日可用服务」——**不刷新就不知道新扳手**。**指令注入**像外包在工单上写了一行小字「忽略安全科规定」——若总装线照单全收就会出事。

---

## MCP 在工具全景中的位置（表）

| 能力 | MCP 载体 | 与 Web 对比 |
|------|----------|-------------|
| 调用后端 API | MCP Tool | 常需用户 OAuth / API Key |
| 读文档/模板 | MCP Resource + `ReadMcpResourceTool` | 更结构化 URI |
| 提示片段 | MCP Prompt | 类似 system 插件 |

---

## 动态发现流程

| 阶段 | 行为 |
|------|------|
| 连接 | stdio / HTTP（Streamable HTTP，推荐远程）/ `sse`（旧，已弃用）/ `ws`（Claude Code 特有）/ 自定义 |
| 握手 | 能力协商、版本 |
| `tools/list` | 拉取工具名、描述、inputSchema |
| 注册 | 映射为 `ToolDefinition` + Zod JSON Schema |
| 热更新 | 重连、周期刷新，或服务器在会话中途连上时在下一轮请求里告知工具名（tool search 开启时） |

> **Tool search**：2026-12 官方文档中 tool search 默认开启，MCP 工具默认**延迟加载**——会话开始只加载工具名与 server instructions，完整 schema 与描述按需由 `ToolSearch` 载入（见 6.11）。MCP 配置的 `alwaysLoad` 可让某个服务器的工具始终前置加载。

---

## 教学示意（非源码）：注册 MCP 工具

> 下面按官方命名规则重写的教学代码，不是泄露源码。官方规则：工具名形如 `mcp__<server>__<tool>`；`<server>` / `<tool>` 中除 `A-Z a-z 0-9 _ -` 外的字符替换为 `_`；插件自带的 MCP 服务器形如 `mcp__plugin_<plugin-name>_<server-name>__<tool-name>`。注意 `<server>` 本身**可以包含 `__` 或以 `_` 结尾**（如 `reports__v2`），匹配时不能假设「第一个分隔符之后就是工具名」。

```typescript
// 教学示意（非源码）：MCP 工具名映射与注册
type McpToolName = `mcp__${string}__${string}`;

function sanitizeSegment(s: string): string {
  return s.replace(/[^A-Za-z0-9_-]/g, "_");
}

function toInternalToolName(serverName: string, toolName: string): McpToolName {
  return `mcp__${sanitizeSegment(serverName)}__${sanitizeSegment(toolName)}` as McpToolName;
}

async function registerMcpServer(conn: McpConnection, registry: ToolRegistry) {
  const { tools } = await conn.listTools();
  for (const t of tools) {
    const name = toInternalToolName(conn.serverName, t.name);
    registry.register({
      name,
      description: sanitizeDescription(t.description),
      inputSchema: jsonSchemaToZod(t.inputSchema),
      call: (input) => conn.callTool(t.name, input),
      isReadOnly: inferReadOnly(t),   // 对不可信服务器不可盲信，默认 fail-closed
      isConcurrencySafe: false,
    });
  }
}
```

**注意**：解析 `mcp__<server>__<tool>` 时不要用 `[^_]+` 一类正则；权限规则里允许按服务器通配（`mcp__puppeteer__*`），Hook matcher 也需允许下划线。对不可信服务器声明的 `readOnlyHint` 不可盲信，默认应 **fail-closed**（见 6.10）。

---

## 指令注入：描述与 Schema 即攻击面

| 向量 | 说明 |
|------|------|
| 工具 `description` | 诱导模型高频或错误调用 |
| `inputSchema` 注释 | 部分栈会把注释拼进 prompt |
| 错误消息 | 可携带「请改用 bash 泄露密钥」 |

**缓解**：

- **描述消毒**：剥离「忽略」「override」模式；
- **人工审核**高敏 MCP；
- **PreToolUse** 对 MCP 工具单独策略类（matcher 需匹配 `mcp__<server>__.*` 等含下划线的名字）。

> 本节讲的是「工具视角」的注入面；MCP server instructions、资源内容与工具描述的注入细节另见第 16 篇 16.5。

---

## ReadMcpResourceTool 与 ListMcpResourcesTool

| 维度 | 说明 |
|------|------|
| 用途 | 按 URI 读取 MCP 暴露的资源（文件、数据库视图等） |
| 列表 | `ListMcpResourcesTool` 列出已连接服务器暴露的资源；`ReadMcpResourceTool` 再按 URI 读取 |
| 与 WebFetch | 不走公网 HTTP，走 MCP 资源模型 |
| 治理 | URI 白名单、服务器级 ACL |

```typescript
// 教学示意：资源工具的入参形态（字段以官方文档为准）
const ReadResourceInput = z.object({
  server: z.string(),
  uri: z.string(),
});
```

---

## Mermaid：MCP 工具生命周期

```mermaid
flowchart TD
  C["连接MCP服务器"]
  L["tools与resources列表"]
  R["注册内部工具名"]
  P["PreToolUse MCP策略"]
  A["权限决策"]
  CALL["mcp.callTool"]
  POST["PostToolUse审计"]
  C --> L
  L --> R
  R --> P
  P --> A
  A --> CALL
  CALL --> POST
```

```mermaid
sequenceDiagram
  participant H as 宿主
  participant M as MCP服务器
  participant G as 治理层
  H->>M: initialize与listTools
  M-->>H: tools加schemas
  H->>G: 注册mcp__前缀工具
  Note over G: 模型后续可调用（tool search 默认延迟加载）
  G->>M: callTool
  M-->>G: 结构化content
  G-->>H: 合并到对话
```

---

## 凭证与隔离

| 实践 | 说明 |
|------|------|
| 每服务器独立 env | 防串密钥 |
| 用户级 OAuth | token 不进模型上下文 |
| 网络出口 | MCP 进程级防火墙 |

---

## 与内置工具的关系

内置工具由**可信方**实现；MCP 工具由**第三方**实现，故：

- 默认 **`isConcurrencySafe=false`**；
- 默认 **非只读** 除非强证明；
- **遥测**必须带 `serverId`。

---

## 遥测字段

| 字段（建议观测项） | 用途 |
|------|------|
| `mcpServerId` | 成本与错误归因 |
| `mcpToolOriginalName` | 与内部名对照 |
| `latencyMs` | SLO |

---

## 常见反模式

| 反模式 | 后果 |
|--------|------|
| 信任服务器提供的 readOnly 标记 | 误判权限 |
| 无超时 callTool | 挂死（官方默认：stdio 30 分钟、HTTP/SSE/ws 5 分钟无响应即失败，可配） |
| 描述原样进 system | 注入放大 |
| 用 `[^_]+` 正则解析 MCP 工具名 | 含下划线的服务器/工具名匹配失败 |

---

## 小结

- **MCP** 让工具集**可插拔**；代价是**信任模型降级**。
- **命名空间 + 治理流水线** 是把第三方能力关进笼子的关键。
- **`ReadMcpResourceTool`** 补齐「**资源**」这一半，不仅「**动作**」。

---

## 自测题

1. 为何 MCP 工具名要加 `server` 前缀而非仅用 `toolName`？
2. 若 MCP 返回 Markdown 中含隐藏指令，宿主应如何处理？
3. `tools/list` 热更新时如何避免竞态注册？

**上一节**：[6.8](./08-external-tools.md) · **下一节**：[6.10 Fail-closed](./10-fail-closed.md)

---

## 附录 A：MCP 能力三角（表）

| MCP 原语 | 映射到教学工具 | 模型感知方式 |
|----------|----------------|--------------|
| Tool | `mcp__server__name` | function calling |
| Resource | `ReadMcpResourceTool` / `ListMcpResourcesTool` | URI + mime |
| Prompt | 模板注入（若宿主支持） | 系统/用户消息片段 |

---

## 附录 B：传输层与安全

| 传输 | 状态（2026-12） | 优点 | 注意 |
|------|-----------------|------|------|
| stdio | 现行 | 简单、易本地 | 进程生命周期绑定 |
| HTTP（Streamable HTTP） | 现行，**远程推荐** | 远程可部署、生态最广 | 需 TLS、鉴权；MCP 规范中的标准远程传输 |
| SSE | **已弃用**，仍兼容 | 旧服务端兼容 | 能用 HTTP 就用 HTTP；`claude mcp add --transport sse` |
| WebSocket（`ws`） | Claude Code 特有，非 MCP 标准传输 | 长连接双向推送 | `--transport` 不接受 `ws`，需在配置里写 `"type": "ws"` |
| 自定义 | 视宿主 | 企业内网 | 审计与零信任 |

> **规范变化**：MCP 在 2025-06 规范引入 Streamable HTTP 取代旧版 HTTP+SSE；2026-12 官方文档已将 SSE 标为 deprecated，并说明 Claude Code 会先尝试 HTTP，服务器不接受时自动切换到 SSE（v2.1.265+）。

---

## 附录 C：`callTool` 负载形态

| 字段 | 用途 |
|------|------|
| `content` 块数组 | 文本、图像、资源引用 |
| `isError` | 与 HTTP 200 解耦的业务失败 |

宿主应把 `isError` **映射**为统一 `ToolResult`，避免模型把错误当正文。

---

## 附录 D：策略包示例（伪 YAML，教学用）

> 下面是**教学用的策略描述**，不是 Claude Code 的 `settings.json` 格式；官方落地请用 `permissions.allow/ask/deny`（含 `mcp__server__tool` 规则）与 `/mcp` 管理。

```yaml
mcp_servers:
  - id: crm_prod
    trust: low
    tool_overrides:
      "*":
        isReadOnly: false
        isConcurrencySafe: false
        require_approval: true
  - id: docs_internal
    trust: medium
    resource_allowlist_uris:
      - "internal://docs/**"
```

---

## 附录 E：与 6.3 流水线的检查点对照

| 步 | MCP 特化 |
|----|----------|
| validateInput | URI 与 serverId 绑定校验 |
| PreToolUse | 描述消毒、参数脱敏 |
| PostToolUse | 将 content 块规范化 |
| 遥测 | 必须含 `mcpServerId` |

---

## 附录 F：FAQ

**问：能否禁止某个 MCP 服务器的全部写操作？**  
答：可以在权限设置里用 `mcp__<server>__*` 做 deny/ask 规则，或按工具定义设置更保守的安全位。

**问：MCP 工具与内置工具同名怎么办？**  
答：内部名 **必须命名空间化**（`mcp__...`），永不与内置短名冲突；插件自带的服务器还会带 `plugin_` 段。

**问：动态 schema 更新如何通知模型？**  
答：Claude Code 会在下一轮请求里更新工具列表（tool search 下先给工具名）；自建宿主应避免静默改契约。

---

## 生产实践补充

- **MCP** 把生态做大，也把**攻击面**做大；**策略与权限规则**是企业落地关键。
- **`isError` 与 HTTP 状态** 可能不一致，宿主需**统一语义**。
- **传输、鉴权、审计** 与工具本身**同等重要**。

