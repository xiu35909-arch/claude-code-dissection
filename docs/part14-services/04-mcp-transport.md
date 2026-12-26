# 14.4 MCP 传输 — stdio / Streamable HTTP / SSE

> 同一套 MCP 语义可跑在多种**传输**上。MCP 规范的两种标准传输是 **stdio** 与 **Streamable HTTP**（2025-03 起取代旧的 HTTP+SSE）；Claude Code 的 `claude mcp add --transport` 接受 `stdio | sse | http`。本节对比它们的适用场景、进程模型与安全边界；**WebSocket 不是 MCP 标准传输**，仅作为 Claude Code 的扩展旁注。下文代码均为**教学示意（非源码）**。

---

## 学习目标

| 能力项 | 说明 |
|--------|------|
| **stdio** | 解释父子进程、换行分帧、生命周期与 stderr 分离 |
| **Streamable HTTP** | 理解 POST + JSON/SSE 响应流、可选 GET 流与会话头 |
| **旧 SSE** | 知道 HTTP+SSE 已弃用，以及 `--transport sse` 的兼容位置 |
| **选型** | 本地插件 vs 远程服务 vs 旧端点的决策表 |
| **排错** | 日志分离 stderr、半包解析、代理缓冲 |

---

## 生活类比：对讲机、预约回电与电台广播

- **stdio** 像**对讲机专线**：两人独占频道，简单可靠，但必须**站得近**（本机进程）。  
- **Streamable HTTP** 像**打电话预约 + 回电**：你先 POST 提请求，对方可以当场答（JSON），也可以边办边回电播报（SSE 流）。  
- **旧版 HTTP+SSE** 像**电台广播 + 意见箱**：广播只能单向听，提交另走一个投递口，现已不推荐。  

选错介质就会出现：**电话里听广播的杂音**（把日志打进协议流）或**对讲机跨城**（误把 stdio 当远程）。

---

## stdio 传输要点

Claude Code 负责拉起子进程：`claude mcp add --transport stdio <name> -- <command> [args...]`（`--` 之后全部原样交给 server）。stdio 上每条 JSON-RPC 消息是**一行 JSON，以换行分帧**（与 LSP 的 `Content-Length` 分帧不同，见 14.5）。

```typescript
// 教学示意（路径名为教学虚名，非源码）
import { spawn } from "node:child_process";

export function spawnMcpStdio(command: string, args: string[]) {
  const child = spawn(command, args, {
    stdio: ["pipe", "pipe", "pipe"],
  });
  child.stderr.on("data", (d) => {
    // 仅记录诊断，绝不混入 stdout 解析器
    console.error("[mcp stderr]", d.toString());
  });
  return {
    stdin: child.stdin,
    stdout: child.stdout,
    kill: () => child.kill("SIGTERM"),
  };
}
```

| 注意 | 说明 |
|------|------|
| 缓冲 | 按 `\n` 切行并保留残余 buf，处理半包 JSON |
| 结束 | 子进程退出需 reject 挂起 promise；Claude Code 会先发信号、稍等再强杀 |
| 并发 | 单连接多 in-flight 需 id 关联 |
| 环境 | Claude Code 在子进程环境里设置 `CLAUDE_PROJECT_DIR` |

---

## Streamable HTTP（推荐的远程传输）

| 项 | 说明 |
|----|------|
| 入口 | 单个 HTTP 端点，如 `https://mcp.example.com/mcp` |
| 上行 | 客户端 `POST` JSON-RPC 消息 |
| 下行 | 响应可为 `application/json`（单条）或 `text/event-stream`（SSE 流，多条消息/通知）；客户端也可发 `GET` 打开服务器主动推送流 |
| 会话 | 服务器可返回 `Mcp-Session-Id`，客户端后续请求带上它；会话结束发 `DELETE` |
| 鉴权 | `claude mcp add --transport http <name> <url> --header "Authorization: Bearer …"`；或 `headersHelper` 动态生成 |
| 配置别名 | `.mcp.json` / `claude mcp add-json` 中 `type` 可写 `http` 或 `streamable-http` |

```typescript
// 教学示意：POST 请求 + 两种响应形态（复用 14.1 的 streamSSE 解析 text/event-stream）
export function postJsonRpc(
  endpoint: string,
  headers: Record<string, string>,
  msg: unknown,
  signal?: AbortSignal
): Promise<Response> {
  return fetch(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify(msg),
    signal,
  });
}

export async function* readJsonRpcResponse(res: Response) {
  const ct = res.headers.get("content-type") ?? "";
  if (ct.includes("text/event-stream")) {
    // streamSSE 见 14.1：按空行切帧、多行 data 以 \n 拼接
    for await (const frame of streamSSE(res)) yield JSON.parse(frame.data);
  } else {
    yield await res.json();
  }
}
```

> 浏览器原生 `EventSource` 只能 GET、也不能带自定义 header；远程 MCP 用 `fetch` 发 POST 并流式读响应即可（见 14.1）。

---

## 旧版 HTTP+SSE（已弃用）

| 项 | 说明 |
|----|------|
| 方向 | 客户端先 `GET` 建立 SSE 长连接（服务器 → 客户端），再 `POST` 到另一端点提交请求 |
| 帧 | `data:` 行承载 JSON-RPC 消息；SSE 事件还可带 `event: endpoint` 告知 POST 地址 |
| 代理 | 某些反向代理缓冲 SSE，需 `X-Accel-Buffering: no` 等 |
| 鉴权 | Cookie / Bearer 与长连接并存 |
| 现状 | MCP 规范自 2025-03 起用 Streamable HTTP 取代；Claude Code 仍可用 `claude mcp add --transport sse <name> <url>` 直连旧端点；v2.1.265+ 对 `--transport http` 的 SSE 端点会自动回退 |

---

## WebSocket（非 MCP 标准，Claude Code 扩展旁注）

MCP 规范**不包含** WebSocket。Claude Code 额外支持在 `.mcp.json` 或 `claude mcp add-json` 里配置 `"type": "ws"` 的远程 WebSocket 服务器（`claude mcp add --transport` 不接受 `ws`）；鉴权只能放在 `headers` / `headersHelper` 里。需要 OAuth 或 MCP 事件推送时官方建议改用 HTTP。

```typescript
// 教学示意：仅适用于 Node 的 ws 库；浏览器 WebSocket 没有 on("message")/ping()，也不能设握手 header
import WebSocket from "ws";

export function openWsTransport(
  url: string,
  headers: Record<string, string>,
  onFrame: (s: string) => void
) {
  const ws = new WebSocket(url, { headers });
  ws.on("message", (data) => onFrame(String(data)));
  const ping = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) ws.ping();
  }, 20000);
  ws.on("close", () => clearInterval(ping));
  return { send: (s: string) => ws.send(s), close: () => ws.close() };
}
```

| 项 | 说明 |
|----|------|
| 心跳 | 防止 NAT 超时（Node `ws` 库提供 `ping()`） |
| 重连 | 指数退避 + 会话恢复（若协议支持） |
| TLS | `wss://` 与证书校验 |
| 浏览器 | 只能用 `Sec-WebSocket-Protocol` 子协议或连接后首帧鉴权 |

---

## 传输拓扑（Mermaid）

```mermaid
flowchart TB
  subgraph stdio["stdio — 本机子进程"]
    H1[Host] <-->|stdin/stdout 换行 JSON| C1[MCP Server 子进程]
  end
  subgraph http["Streamable HTTP — 远程（推荐）"]
    H2[Host] -->|POST JSON-RPC| GW[MCP Endpoint]
    GW -->|JSON 或 SSE 流| H2
    H2 -.->|可选 GET 流| GW
  end
  subgraph old["旧版 HTTP+SSE — 已弃用"]
    H3[Host] -->|GET 建立 SSE 流| GW3[SSE Endpoint]
    GW3 -->|SSE events| H3
    H3 -->|POST 到 messages 端点| GW3
  end
```

---

## 选型表

| 场景 | 推荐 | 原因 |
|------|------|------|
| 本地 CLI 插件 / 需直接系统访问 | stdio | 零端口暴露、由宿主拉起子进程 |
| 远程云服务（推荐） | Streamable HTTP | MCP 标准远程传输，适合标准 HTTP 鉴权与 OAuth |
| 只暴露旧 SSE 端点的服务 | `--transport sse`（或新版本 `http` 自动回退） | 向后兼容；规范已弃用 |
| 浏览器宿主 | Streamable HTTP | `fetch` POST 可带 header，不受 EventSource 限制 |
| 自建调试 / 网关 | WebSocket（`type: "ws"` 扩展） | 非 MCP 标准，`--transport` 不接受 |

---

## 安全对照

| 传输 | 风险 | 缓解 |
|------|------|------|
| stdio | 子进程命令注入 / 权限过大 | 固定 allowlist、不用 shell 解析；server 以宿主用户权限运行，**无 OS 沙箱** |
| Streamable HTTP | 凭据泄露 / 中间人 / 恶意端点 | TLS、Bearer/OAuth header、只连可信端点、校验 Origin |
| 旧 SSE | CSRF / 跨域 | Cookie SameSite、Token；尽量迁移到 HTTP |
| WebSocket（扩展） | 中间人 | `wss://` 与证书校验 |

---

## 与协议层（第3节）边界

传输只负责 **可靠送达字节**；**方法名、params、id** 由 MCP JSON-RPC 定义。换传输时不应改业务 `tools/call` 语义。

---

## 背压与流控（进阶）

| 传输 | 背压手段 |
|------|----------|
| stdio | `pause()` / 高水位标记，避免内存暴涨 |
| Streamable HTTP | 客户端停止读触发 TCP 窗口；`AbortController` 取消请求 |
| 旧 SSE | 客户端停止读触发 TCP 窗口 |
| WebSocket（扩展） | `bufferedAmount` 监控 + 分片发送 |

当 MCP 响应体极大（例如嵌入资源）时，应在协议层支持**分块**或**引用**，而非一次塞满管道。

**兼容性提示**：不同实现对「单连接多路复用」支持程度不一：集成测试应覆盖 **串行请求** 与 **有限并行** 两种模式，防止对端 server 仅实现半双工假设。

---

## 小结

**stdio** 最适合本地 **fork/exec** 模型，靠换行分帧；**Streamable HTTP** 是 **MCP 标准的远程传输**（POST + 可选 SSE 流，`Mcp-Session-Id` 管会话）；旧 **HTTP+SSE** 已弃用，只为兼容保留；**WebSocket** 仅作 Claude Code 的扩展，不是 MCP 标准。共性：**stderr 与协议流分离**、**半包解析**、**取消/退避**（远程）。

---

## 自测

1. 为何 MCP stdio 服务器不应向 stdout 打印调试日志？  
2. Streamable HTTP 一次 POST 的响应可能是 `application/json` 也可能是 `text/event-stream`，客户端解析时要注意什么？  
3. Streamable HTTP 的 `Mcp-Session-Id` 在重连或新建会话时起什么作用？旧 SSE 用哪条链路关联 POST 与事件流？

---

## 延伸阅读与动手

- [14.3 MCP 协议](./03-mcp-protocol.md)：JSON-RPC 方法、通知与错误语义
- [6.9 MCP 工具集成](../part06-tool-system/09-mcp-tools.md)：Claude Code 侧的命名、发现与指令注入
- [Lab 5：构建 MCP 服务器（stdio）](../part19-labs/05-mcp-server.md)
- 官方文档：[MCP](https://code.claude.com/docs/en/mcp) · [MCP Transports 规范](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports)

---

**上一节**：[03-mcp-protocol.md](./03-mcp-protocol.md) · **下一节**：[05-lsp.md](./05-lsp.md)
