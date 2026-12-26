# 14.3 MCP 协议 — Model Context Protocol 概览

> **MCP** 让模型以标准方式**发现**外部工具与资源：服务器**注册能力**，宿主**按名调用**。本节讲**消息形态、生命周期、动态发现**，与传输层（第4节）解耦。下文代码均为**教学示意（非源码）**；Claude Code 侧的 MCP 工具集成详见 [6.9](../part06-tool-system/09-mcp-tools.md)。

---

## 学习目标

| 能力项 | 说明 |
|--------|------|
| **角色** | 区分 host / client / server 三角关系 |
| **方法** | 列举 `initialize`、`tools/list`、`tools/call`、`resources/*`、`prompts/*` 等核心 JSON-RPC 意图 |
| **能力** | 解释 `capabilities` 协商与版本字段 |
| **动态发现** | 处理 `notifications/tools/list_changed` 与 `cursor` 分页 |
| **安全** | 工具调用的权限、用户确认、审计，以及工具描述中的指令注入面 |
| **扩展** | resources / prompts 与 tools 的并列关系 |

---

## 生活类比：万能转接头上的设备枚举

你的笔记本是 **host**，USB 集线器是 **client**，插上移动硬盘、键盘、打印机是多个 **server**。插上后系统先**问：你是什么设备、支持哪些指令**（**list**）；你点打印时系统发**具体打印任务**（**call**）。MCP 就是这套**问能力再派发任务**的协议，只不过对话发生在 **LLM 宿主**与**外部世界**之间。

---

## JSON-RPC 消息壳（概念）

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "read_file",
    "arguments": { "path": "./README.md" }
  }
}
```

---

## TypeScript 类型骨架

```typescript
// 教学示意：路径名为教学虚名，不是源码路径
export interface McpTool {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

export interface InitializeParams {
  protocolVersion: string;
  capabilities: Record<string, unknown>;
  clientInfo: { name: string; version: string };
}

export interface InitializeResult {
  protocolVersion: string;
  capabilities: Record<string, unknown>;
  serverInfo: { name: string; version: string };
}
```

---

## 宿主侧：动态工具发现

`tools/list` 支持 `cursor` / `nextCursor` 分页；MCP 的**动态发现**主要靠服务器主动发 `notifications/tools/list_changed`（前提是 `initialize` 时协商了 `capabilities.tools.listChanged`），宿主收到后重拉列表并 bump 版本号。

```typescript
// 教学示意（非源码）
export async function refreshTools(conn: McpConnection): Promise<McpTool[]> {
  const all: McpTool[] = [];
  let cursor: string | undefined;
  do {
    const res = (await conn.request("tools/list", cursor ? { cursor } : {})) as {
      tools: McpTool[];
      nextCursor?: string;
    };
    all.push(...res.tools);
    cursor = res.nextCursor;
  } while (cursor);
  return all;
}

// 服务器通知：订阅后重拉并递增版本
conn.onNotification("notifications/tools/list_changed", async () => {
  const tools = await refreshTools(conn);
  registry.replace(conn.serverName, tools);
  registry.version++; // 对应 AppState.tools.registryVersion（与第13篇 History 续接校验呼应）
});
```

---

## 初始化与 listing（Mermaid）

```mermaid
sequenceDiagram
  participant H as Host
  participant C as MCP Client
  participant S as MCP Server
  H->>C: 启动传输
  C->>S: initialize
  S-->>C: InitializeResult
  C->>S: initialized notification
  C->>S: tools/list
  S-->>C: tools[]
  C-->>H: 注册到 tool registry
```

## tools/call 与模型回合（Mermaid）

```mermaid
flowchart LR
  M[模型 output tool_use] --> P[宿主解析]
  P --> R[JSON-RPC tools/call]
  R --> S[MCP Server]
  S --> O[业务执行]
  O --> T[tool 结果 message]
  T --> M
```

---

## 能力协商表

| 能力键 | 含义 |
|--------|------|
| `tools` | 支持 `tools/list` / `tools/call`，可选 `listChanged` 通知 |
| `resources` | 可读资源 URI：`resources/list`、`resources/read`、`resources/templates/list` |
| `prompts` | 预置提示模板：`prompts/list`、`prompts/get` |
| `logging` | 服务端日志通道：`logging/setLevel` |
| `completions` | 参数补全（可选） |

> 通用方法：`ping`（存活探测）、`notifications/cancelled`（取消在途请求）；请求里可带 `_meta.progressToken`，服务器用 `notifications/progress` 回报进度。

---

## 安全与权限

| 机制 | 说明 |
|------|------|
| 用户确认 | 工具调用走 Claude Code 的权限模式（第 7 篇）；高危操作需确认 |
| 进程权限 | **MCP server 继承宿主用户权限，没有 OS 沙箱**；只安装可信 server，高危工具靠确认 + 审计兜底（与 [7.8](../part07-permissions/08-sandbox.md) 的 Bash 沙箱不是一回事） |
| 指令注入 | 工具描述、参数 schema、工具返回内容都可能携带指令 → 见 [6.9](../part06-tool-system/09-mcp-tools.md) |
| 审计 | transcript 记录 tool name + 参数摘要 |
| 版本锁 | 不兼容的 `protocolVersion` 拒绝连接 |

---

## 与 Anthropic tool_use 的映射

| 模型侧 | MCP 侧 |
|--------|--------|
| `tool_use.name` | `mcp__<server>__<tool>` → `tools/call.params.name` |
| `tool_use.input` | `arguments` |
| `tool_result` | JSON-RPC 响应 → 消息块；工具执行失败时为 `isError: true` |

---

## 教学示意：合并多服务器工具（非源码）

全书统一工具名格式为 **`mcp__${server}__${tool}`**（server 与 tool 名都可能含下划线，不能按 `__` 反向拆），并对非 `[a-zA-Z0-9_-]` 字符做替换（详见 [6.9](../part06-tool-system/09-mcp-tools.md)）。

```typescript
// 教学示意（非源码）
export function mergeToolNamespaces(
  servers: Array<{ server: string; tools: McpTool[] }>
): McpTool[] {
  const safe = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, "_");
  const out: McpTool[] = [];
  for (const s of servers) {
    for (const t of s.tools) {
      out.push({
        ...t,
        name: `mcp__${safe(s.server)}__${safe(t.name)}`,
      });
    }
  }
  return out;
}
```

| 注意 | 说明 |
|------|------|
| 前缀 | `mcp__<server>__<tool>`，避免多 server 同名冲突 |
| 清洗 | 非 `[a-zA-Z0-9_-]` 字符替换为 `_`，防止 API 工具名非法 |
| schema | 合并后仍需满足 API tools 数组大小限制；延迟加载见 6.11 |

---

## 故障模式与错误语义

| 现象 | 可能原因 | 反馈方式 |
|------|----------|----------|
| list 为空 | server 未实现或 capabilities 未声明 | 宿主记录并跳过 |
| call 超时 | 下游 I/O 慢 | 发 `notifications/cancelled`；结果可取消 |
| schema 不匹配 | 模型幻觉参数 | JSON-RPC `-32602 Invalid params`，或在 `tools/call` 结果中返回 `isError: true` + 说明 |
| 未知方法 | 版本不匹配 | JSON-RPC `-32601 Method not found` |
| 服务器内部异常 | 业务执行失败 | JSON-RPC `-32603 Internal error` 或 `isError: true` |

> MCP 走 JSON-RPC over stdio/HTTP，**没有 HTTP 4xx 业务错误码**这一层；不要把它和 REST 的 400 混为一谈。

---

## 调试清单（host 开发者）

| 步骤 | 检查 |
|------|------|
| 握手 | `protocolVersion` 双方兼容 |
| 列举 | `tools/list` 返回非空且 `inputSchema` 为合法 JSON Schema；循环处理 `nextCursor` |
| 调用 | `tools/call` 的 `name` 与 list 完全一致（含前缀策略） |
| 并发 | 同一 `id` 不重复使用直至响应返回 |
| 日志 | JSON-RPC 与 stderr 分离 |

---

## JSON-RPC 通知与请求对照

| 类型 | 需 id | 需 response |
|------|-------|-------------|
| request | 是 | 是 |
| response | 是（与请求同 id） | — |
| notification | 否 | 否 |

宿主应对未知 `method` 返回 `-32601` 规范错误，避免 server 悬挂。

---

## 小结

MCP 用 **JSON-RPC** 统一「发现 + 调用」：**initialize** 定调，**tools/list** 更新注册表（含 `list_changed` 通知与分页），**tools/call** 执行。宿主负责 **合并命名空间、权限与审计**，传输细节交给第4节。

---

## 自测

1. `initialized` 通知与 `initialize` 请求响应的先后顺序为何重要？  
2. resources 与 tools 在模型上下文注入上有何不同？  
3. 多 server 同名工具不加前缀会发生什么？

---

## 延伸阅读与动手

- [6.9 MCP 工具集成](../part06-tool-system/09-mcp-tools.md)：`mcp__<server>__<tool>` 命名、动态发现与指令注入
- [6.11 延迟加载](../part06-tool-system/11-lazy-loading.md)：MCP tool search 与 `ToolSearch`
- [Lab 5：构建 MCP 服务器（stdio）](../part19-labs/05-mcp-server.md)
- 官方文档：[MCP](https://code.claude.com/docs/en/mcp) · [MCP 规范](https://modelcontextprotocol.io/specification)

---

**上一节**：[02-error-handling.md](./02-error-handling.md) · **下一节**：[04-mcp-transport.md](./04-mcp-transport.md)
