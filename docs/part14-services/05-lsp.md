# 14.5 LSP 集成 — Language Server Protocol

> **LSP** 是编辑器与**语言服务器**之间的标准协议：把「语法树、补全、诊断」放在独立进程里，通过 JSON-RPC 对外提供。Claude Code 的 `LSP` 工具把**已配置的语言服务器**能力暴露给模型（经 code intelligence 插件配置、server 二进制由用户自行安装），提供跳转定义、引用、类型信息与实时诊断，而不仅靠全文搜索。**未安装插件或无法启动 server 时，LSP 工具保持未激活，退化为 Grep/Glob**（见 [6.6](../part06-tool-system/06-search-tools.md)）。下文代码均为**教学示意（非源码）**。

---

## 学习目标

| 能力项 | 说明 |
|--------|------|
| **生命周期** | `initialize` → `initialized` → `textDocument/*` |
| **分帧** | LSP base protocol 的 `Content-Length` 头 + 定长 JSON（不是换行分帧） |
| **能力** | `textDocumentSync`、`completionProvider`、`publishDiagnostics` |
| **上下文** | 如何把 `hover`/`definition` 结果注入 prompt |
| **接入** | Claude Code 的 `LSP` 工具如何经 code intelligence 插件接入语言服务器 |
| **容错** | 服务器崩溃重启、降级为纯文本工具 |

---

## 生活类比：专业翻译坐席

你是作家（**模型**），写外文小说时旁边有**专业翻译坐席**（**LSP**）：你问「这个词在合同里出现过吗」，翻译查**术语库**（**符号表**）再答。你不会自己背整本词典（**不解析全 AST 在宿主**）。LSP 就是**随叫随到的语言专家进程**。

---

## 初始化请求（概念 JSON-RPC）

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "initialize",
  "params": {
    "processId": 12345,
    "rootUri": "file:///path/to/project",
    "capabilities": {
      "textDocument": {
        "completion": { "dynamicRegistration": false },
        "publishDiagnostics": {}
      }
    }
  }
}
```

> 上面是**消息体**。真正在线路上传输时，每条消息前面要加 `Content-Length` 头（见下一节），而不是像 MCP stdio 那样直接换行。

---

## 分帧：LSP 用 `Content-Length`，MCP stdio 用换行

LSP base protocol 的每条消息形如：

```
Content-Length: 123\r\n
Content-Type: application/vscode-jsonrpc; charset=utf-8\r\n
\r\n
{"jsonrpc":"2.0","id":1,"method":"initialize",...}
```

`Content-Length` 是 **body 的 UTF-8 字节数**；读端先按 `\r\n\r\n` 找到头部结束，再按长度取满 body。**照抄 MCP 的换行分帧无法与任何 language server 通信。**

| 协议 | 分帧方式 | 许可的换行 | 典型场景 |
|------|----------|-----------|----------|
| LSP（VS Code JSON-RPC） | `Content-Length: N\r\n\r\n` + 定长 body | body 可含任意换行 | 编辑器 ↔ 语言服务器 |
| MCP stdio | 每行一条 JSON（换行分隔） | 单行 JSON，不允许内嵌换行 | 宿主 ↔ MCP server 子进程 |
| MCP Streamable HTTP | HTTP 响应体：JSON 或 SSE 事件 | 由 HTTP/SSE 界定 | 远程 MCP |

```typescript
// 教学示意：LSP base protocol 帧编解码
export function encodeLsp(msg: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(msg), "utf8");
  return Buffer.concat([
    Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, "ascii"),
    body,
  ]);
}

export function createLspParser(onMessage: (msg: unknown) => void) {
  let buf = Buffer.alloc(0);
  return (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      const sep = buf.indexOf("\r\n\r\n");
      if (sep < 0) return; // 头部还没收全
      const header = buf.slice(0, sep).toString("ascii");
      const m = /Content-Length:\s*(\d+)/i.exec(header);
      if (!m) {
        buf = buf.slice(sep + 4);
        continue;
      }
      const len = Number(m[1]);
      const start = sep + 4;
      if (buf.length < start + len) return; // 半包：等下一个 chunk
      const body = buf.slice(start, start + len).toString("utf8");
      buf = buf.slice(start + len);
      onMessage(JSON.parse(body));
    }
  };
}
```

---

## TypeScript 宿主封装骨架

```typescript
// 教学示意（路径名为教学虚名，非源码）
type Pending = {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

export class LspClient {
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private serverCapabilities: Record<string, unknown> = {};

  constructor(private send: (msg: unknown) => void) {}

  get capabilities() {
    return this.serverCapabilities;
  }

  setCapabilities(caps: Record<string, unknown>) {
    this.serverCapabilities = caps;
  }

  request(method: string, params: unknown, timeoutMs = 10000): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`LSP timeout: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.send({ jsonrpc: "2.0", id, method, params });
    });
  }

  notify(method: string, params: unknown): void {
    // 无 id：通知不需要响应
    this.send({ jsonrpc: "2.0", method, params });
  }

  onMessage(raw: unknown) {
    const m = raw as {
      id?: number;
      method?: string;
      params?: unknown;
      result?: unknown;
      error?: { code: number; message: string };
    };
    if (m.id != null && this.pending.has(m.id)) {
      const p = this.pending.get(m.id)!;
      clearTimeout(p.timer);
      this.pending.delete(m.id);
      if (m.error) p.reject(new Error(`LSP ${m.error.code}: ${m.error.message}`));
      else p.resolve(m.result); // 只返回 result，而不是整个响应壳
      return;
    }
    if (m.method === "textDocument/publishDiagnostics") {
      this.onDiagnostics(m.params); // 服务器通知
    }
  }

  failAll(reason: string) {
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error(reason));
      this.pending.delete(id);
    }
  }

  onDiagnostics(_params: unknown) {
    /* 合并到 AppState 或本地缓存 */
  }
}
```

---

## 用于 Agent 的典型请求

| 方法 | 用途 |
|------|------|
| `textDocument/hover` | 类型/文档字符串 |
| `textDocument/definition` | 跳转定义 URI+range |
| `textDocument/references` | 引用列表 |
| `workspace/symbol` | 粗粒度符号搜索 |
| `textDocument/completion` | 与 IDE 类似，Agent 少用 |

> Claude Code 的 `LSP` 工具把上述能力封装为「文件位置 + 操作」的入参（见 6.6）；除显式调用外，**每次文件编辑后**它还会自动报告类型错误与警告，让模型无需单独构建即可修复。

---

## 启动与诊断流（Mermaid）

```mermaid
sequenceDiagram
  participant H as Host
  participant L as Language Server
  H->>L: initialize（Content-Length 帧）
  L-->>H: capabilities
  H->>L: initialized（通知）
  H->>L: textDocument/didOpen
  L-->>H: publishDiagnostics（通知）
  H->>L: textDocument/hover
  L-->>H: Hover
```

## 与模型上下文拼接（Mermaid）

```mermaid
flowchart LR
  U[用户问题 + 文件路径] --> H[LSP 查询]
  H --> R[hover/definition 结果]
  R --> P[压缩为引用块]
  P --> M[Messages API user content]
```

---

## 文档同步策略

| 策略 | 说明 |
|------|------|
| Full | 每次全量发 `textDocument/didChange` |
| Incremental | 发变更 range；需与磁盘一致 |
| None | 仅打开/关闭事件；服务器自读盘 |

Agent 工具若已修改文件，宿主需 **didChange** 或 **didSave** 避免 LSP 与磁盘漂移。

---

## LSP vs 朴素 grep

| 维度 | LSP | grep/ripgrep |
|------|-----|----------------|
| 语义 | 强 | 弱 |
| 启动成本 | 高 | 低 |
| 语言覆盖 | 需对应 server | 通用 |
| 实时诊断 | 有 | 无 |

---

## Claude Code 的接入路径（2026-12 官方口径）

Claude Code **不是**「凭文件扩展名自动拉起任意 language server」：

1. `LSP` 工具在安装对应语言的 **code intelligence 插件**前保持未激活；
2. 语言服务器的配置来自插件，**server 二进制由用户自行安装**；
3. 云会话（claude-code-on-the-web）不启动插件语言服务器，`LSP` 在那边同样未激活；
4. 对无法启动语言服务的文件，每次 `LSP` 调用返回错误结果；此时模型回退到 Grep/Glob 等纯文本工具；
5. 与 6.6 的口径一致：可用的 `LSP` 能力依赖已配置的 language server / IDE code intelligence 能力，而不是宿主内置的 `typescript-language-server`。

---

## 若自建宿主：进程管理（教学示意）

下面这段**仅作为「如果你自己写一个 LSP 宿主」的参考**，不是 Claude Code 的行为描述，也不是源码。注意它用了上面的 `Content-Length` 编解码，而非换行分帧。

```typescript
// 教学示意（非源码）
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import path from "node:path";

const pathToUri = (p: string) => pathToFileURL(path.resolve(p)).href;
const minimalCaps = { textDocument: { publishDiagnostics: {} } };

export async function startServerForWorkspace(
  root: string,
  command = "typescript-language-server",
  args = ["--stdio"]
): Promise<LspClient> {
  const proc = spawn(command, args, { cwd: root, stdio: ["pipe", "pipe", "pipe"] });
  const client = new LspClient((msg) => proc.stdin.write(encodeLsp(msg)));
  proc.stdout.on("data", createLspParser((msg) => client.onMessage(msg)));
  proc.stderr.on("data", (d) => console.error("[lsp stderr]", d.toString()));
  proc.on("exit", (code, signal) => {
    console.error("lsp exited", code, signal);
    client.failAll(`lsp exited code=${code} signal=${signal}`); // 拒绝所有挂起请求
  });

  const init = (await client.request("initialize", {
    processId: process.pid, // 宿主进程 PID，便于 server 在宿主退出时自行清理
    rootUri: pathToUri(root),
    capabilities: minimalCaps,
  })) as { capabilities?: Record<string, unknown> };
  client.setCapabilities(init.capabilities ?? {}); // 保存协商结果用于能力判断
  client.notify("initialized", {});
  return client;
}

// 关闭：先请求 shutdown，再发 exit 通知
export async function stopClient(client: LspClient): Promise<void> {
  try {
    await client.request("shutdown", null, 3000);
  } finally {
    client.notify("exit", null);
  }
}
```

---

## 容错与降级

| 故障 | 策略 |
|------|------|
| 未安装插件 / 无 server | `LSP` 工具保持未激活，回退 Grep/Glob |
| 启动失败 | 关闭 LSP 功能位，回退 ripgrep |
| 超时 | 取消请求，提示「语言服务无响应」 |
| 进程崩溃 | reject 全部挂起请求；按需重启（注意退避） |

---

## 多工作区与多根（概念）

| 场景 | 策略 |
|------|------|
| monorepo | `workspaceFolders` 初始化 |
| 单根 | 传统 `rootUri` |
| Agent 切换 cwd | 重新 `didChangeWorkspaceFolders` 或重启 server |

语言服务器若不支持多根，宿主应**按主项目根**启动，避免符号解析漂移。

---

## 与 ripgrep 的协同

典型流水线：**rg 粗定位** → **LSP 精修**（hover/definition）。在超大仓库中可节省 LSP 负载，并减少无响应超时。

---

## 小结

LSP 为 Claude Code 提供**结构化代码理解**：初始化协商能力，**诊断**可反馈用户，**hover/definition** 可压缩进上下文。集成关键是 **`Content-Length` 分帧**、**同步模型** 与 **进程生命周期**；在 Claude Code 里，工具是否可用取决于 code intelligence 插件与语言服务器安装，失败时**优雅降级**到文本搜索。

---

## 自测

1. LSP 为何用 `Content-Length` 分帧，而 MCP stdio 用换行分帧？写错会有什么后果？  
2. `rootUri` 与单文件打开的关系？  
3. 为何增量同步对 Agent 自动改文件更危险？  
4. `publishDiagnostics` 是请求还是通知？

---

## 延伸阅读与动手

- [6.6 搜索工具族 — Glob / Grep / LSP / ToolSearch](../part06-tool-system/06-search-tools.md)：Claude Code 中 `LSP` 工具的入参与边界
- [14.4 MCP 传输](./04-mcp-transport.md)：stdio 换行分帧与 Streamable HTTP
- 官方文档：[Tools reference · LSP tool behavior](https://code.claude.com/docs/en/tools-reference#lsp-tool-behavior) · [LSP 规范](https://microsoft.github.io/language-server-protocol/specifications/lsp/3.17/specification/)

---

**上一节**：[04-mcp-transport.md](./04-mcp-transport.md) · **下一节**：[06-oauth.md](./06-oauth.md)
