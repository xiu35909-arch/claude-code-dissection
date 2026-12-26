# Lab 5：构建 MCP 服务器（stdio）并在 Agent 中使用

> **系列**：拆解 Claude Code · 第 19 篇实战 Lab  
> **对应正文**：第 6 篇 6.9（MCP 工具集成）、第 14 篇第 3–4 节（MCP 协议与传输）  
> **前置**：完成 [Lab 2](./02-tool-registry.md)；理解工具在 API 中的声明方式。  
> **版本提示**：示例代码已按 2026-12 官方 API 核对；SDK 版本以 npm 当前发布与官方 README 为准；模型 ID 以官方 model-config 文档为准。

---

## 学习目标

1. 使用 **`@modelcontextprotocol/sdk`** 搭建一个最小 **MCP Server**，通过 **stdio** 与客户端通信。
2. 实现一个演示工具 **`get_weather`**（可返回模拟 JSON，不必调用真实气象 API）。
3. 在父进程中用 Node 的 `child_process` 拉起 MCP Server，并用 `@modelcontextprotocol/sdk` 的 `Client` + `StdioClientTransport` 连接它；Anthropic 侧仍只用 `@anthropic-ai/sdk` 调用模型。
4. 将 MCP 暴露的工具**动态合并**进 `messages.create` 的 `tools` 列表，并把执行路由到 MCP `callTool`。

---

## 架构总览

```mermaid
flowchart TB
  subgraph agent [Agent 进程]
    A[Anthropic Client]
    R[Tool 路由器]
    M[MCP Client stdio]
  end
  subgraph child [子进程 MCP Server]
    S[McpServer]
    W[Tool: get_weather]
  end
  A <--> R
  R -->|内置工具| FS[read_file 等]
  R -->|MCP 工具| M
  M <-->|JSON-RPC over stdio| S
  S --> W
```

---

## 步骤 1：工作区布局

```
lab5-mcp/
├── package.json
├── tsconfig.json
├── src/
│   ├── agent/
│   │   └── main.ts
│   └── mcp-server/
│       └── index.ts
```

根 `package.json`：

```json
{
  "name": "lab5-mcp",
  "type": "module",
  "private": true,
  "scripts": {
    "mcp": "tsx src/mcp-server/index.ts",
    "agent": "tsx src/agent/main.ts",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@anthropic-ai/sdk": "latest",
    "@modelcontextprotocol/sdk": "latest",
    "zod": "latest"
  },
  "devDependencies": {
    "@types/node": "^22.0.0",
    "tsx": "^4.19.0",
    "typescript": "^5.7.0"
  }
}
```

> **依赖版本说明**：这里用 `latest` 而不是写死 2025 年的 `^0.39.0` / `^1.12.0` / `^3.25.0`；装好后先跑 `npm run typecheck`。MCP SDK 的 `McpServer` / `registerTool` 与 zod 的导入路径在不同大版本间可能有变化，以 `@modelcontextprotocol/sdk` 官方 README 为准。`tsconfig.json` 直接沿用 Lab 1。

---

## 步骤 2：MCP Server（stdio）

截至 2026-12，npm 上的 **`@modelcontextprotocol/sdk`（v1.x 系列）** 推荐使用高层 **`McpServer`** + **`registerTool`**，并需安装 peer 依赖 **`zod`**（SDK 示例用 `zod/v4` 或 `zod/v3` 导入，见 SDK README；若你所用版本 API 已变，以官方 README 为准）。

`src/mcp-server/index.ts`：

```typescript
#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import * as z from "zod/v4";

const server = new McpServer({ name: "weather-demo", version: "0.1.0" });

server.registerTool(
  "get_weather",
  {
    description: "Get fake weather for a city (demo only).",
    inputSchema: {
      city: z.string().describe("City name"),
    },
  },
  async ({ city }) => {
    const payload = {
      city,
      unit: "C",
      condition: "sunny",
      temperature: 22,
      note: "This is simulated data for Lab 5.",
    };
    return {
      content: [{ type: "text", text: JSON.stringify(payload) }],
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("MCP weather server (stdio) ready.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
```

> **注意**：MCP server 进程应**只通过 stdout 写协议数据**；调试请用 `console.error` 打到 stderr，避免破坏 JSON-RPC 流。

> **关于 v2 预览包**：社区中曾出现关于拆分版 v2 预览包（如 `@modelcontextprotocol/server`）的讨论，截至写作时未经官方确认，也不是本 Lab 的依赖；若你所在时间点官方发布版不同，以官方 README 的 import 路径为准，逻辑保持一致即可。

---

## 步骤 3：Agent 连接 MCP 并桥接到 Claude

`src/agent/main.ts`（**教学版**：启动时用当前 Node 进程加载本地 `tsx` 运行 `src/mcp-server/index.ts`，再用 `StdioClientTransport` 连接；为缩短篇幅，内置工具可省略，仅演示 MCP）：

```typescript
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";
const MAX_TURNS = 8;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "../..");

async function startMcpClient(): Promise<Client> {
  const serverPath = path.join(root, "src/mcp-server/index.ts");
  const transport = new StdioClientTransport({
    // 用当前 Node + 本地 tsx 启动子进程：跨平台、不依赖全局 npx，也不额外访问网络
    command: process.execPath,
    args: ["--import", "tsx", serverPath],
    cwd: root,
  });
  const client = new Client({ name: "lab5-agent", version: "0.1.0" });
  await client.connect(transport);
  return client;
}

function mcpToolToAnthropic(t: {
  name: string;
  description?: string;
  inputSchema?: unknown;
}): Anthropic.Messages.Tool {
  return {
    name: t.name,
    description: t.description ?? "",
    input_schema: (t.inputSchema ?? {
      type: "object",
      properties: {},
    }) as Anthropic.Messages.Tool["input_schema"],
  };
}

async function main() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY required");

  const mcp = await startMcpClient();
  try {
    const listed = await mcp.listTools();
    const anthropicTools = listed.tools.map(mcpToolToAnthropic);

    const anthropic = new Anthropic({ apiKey });

    const userPrompt =
      "请用 get_weather 查询 Beijing 的天气，并用一句话中文总结。";

    const messages: Anthropic.Messages.MessageParam[] = [
      { role: "user", content: userPrompt },
    ];

    for (let turn = 0; turn < MAX_TURNS; turn++) {
      const msg = await anthropic.messages.create({
        model: MODEL,
        max_tokens: 1024,
        tools: anthropicTools,
        messages: messages,
      });

      messages.push({ role: "assistant", content: msg.content });

      const toolUses = msg.content.filter((b) => b.type === "tool_use");
      if (toolUses.length === 0) {
        const text = msg.content
          .filter((b) => b.type === "text")
          .map((b) => b.text)
          .join("\n");
        console.log("助手:", text);
        return;
      }

      const results: Anthropic.Messages.ToolResultBlockParam[] = [];
      for (const u of toolUses) {
        let text: string;
        let isError = false;
        try {
          const res = await mcp.callTool({
            name: u.name,
            arguments: (u.input ?? {}) as Record<string, unknown>,
          });
          isError = res.isError === true;
          text =
            res.content
              .filter((c) => c.type === "text")
              .map((c) => (c.type === "text" ? c.text : ""))
              .join("\n") || "(empty result)";
        } catch (e) {
          isError = true;
          text = `MCP callTool failed: ${e instanceof Error ? e.message : String(e)}`;
        }
        results.push({
          type: "tool_result",
          tool_use_id: u.id,
          content: text,
          is_error: isError,
        });
      }
      messages.push({ role: "user", content: results });
    }

    console.log(`[Loop] 已达到最大工具轮次 ${MAX_TURNS}，停止。`);
  } finally {
    // MCP SDK 的 client.close() 会一并关闭其 transport，无需再单独 transport.close()
    await mcp.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
```

---

## 运行方式

终端 1（可选手动调试 server）：

```bash
npm run mcp
```

运行 Agent（会自动拉起子进程 server）：

```bash
export ANTHROPIC_API_KEY=...
npm run agent
```

---

## MCP 与 Anthropic tools 字段映射

```mermaid
flowchart LR
  M[ListTools MCP] --> T[name/description/inputSchema]
  T --> A["Anthropic tools[]"]
  A --> API[messages.create]
  API --> TU[tool_use]
  TU --> CT[callTool MCP]
  CT --> TR[tool_result]
```

> **工具命名**：本 Lab 只有一个 server，直接沿用 MCP 工具原名（`get_weather`）。真实 Claude Code 会把 MCP 工具命名为 `mcp__<server>__<tool>`（server / tool 名可含下划线）再交给模型，并在执行前结合权限规则检查（见 6.9）。MCP 返回 `isError: true` 时，应在 `tool_result` 中带 `is_error: true`，让模型知道调用失败而不是拿到了一段普通文本。

---

## 常见问题

1. **`tsx` 找不到 / `ERR_MODULE_NOT_FOUND tsx`**：在 `lab5-mcp` 根目录先 `npm install`；本 Lab 用 `process.execPath --import tsx`，不依赖全局 `npx`。若你的 tsx 版本不支持 `--import`，可改用 `node_modules/.bin/tsx`（Windows 为 `.cmd`）。  
2. **Windows 路径**：`StdioClientTransport` 的 `command` 可改为 `node` + 预编译后的 `dist/mcp-server/index.js`。  
3. **与 Claude Code 对比**：真实 Claude Code 通过 MCP 配置（`.mcp.json`、`claude mcp add --transport stdio|http|sse`）管理多个 server，并支持 Streamable HTTP 远程传输；本 Lab 为单 server、stdio 的硬编码演示。

---

## 自检清单

- [ ] `npm run mcp` 启动后，stdout 没有混入调试日志（调试信息只走 stderr），否则会破坏 JSON-RPC 流。  
- [ ] Agent 的 `tools` 数组来自 `listTools()`，`name` / `description` / `inputSchema` 映射正确。  
- [ ] 模型发起 `tool_use(get_weather)` 后，`callTool` 结果作为 `tool_result` 回传，最终输出中文总结。  
- [ ] 请求一个不存在的工具名时，返回 `is_error: true` 的 `tool_result`，进程不崩溃。  

---

## 在 Claude Code 中对应什么

| 本 Lab | Claude Code（见正文） |
|---|---|
| `McpServer` + `registerTool` | 第 6 篇 6.9 的 MCP 工具发现与 `tools[]` 映射 |
| `StdioClientTransport` | 第 14 篇第 4 节：MCP 传输为 `stdio`、`http`（Streamable HTTP，推荐远程）、`sse`（旧、已弃用）；WebSocket 不是 MCP 标准传输 |
| 工具原名 `get_weather` | Claude Code 使用 `mcp__<server>__<tool>` 命名空间，便于权限规则与 Hook matcher 匹配 |
| `listTools()` 一次拿全 | 当前 Claude Code 支持 MCP tool search（`ToolSearch`）按需加载延迟工具，节省上下文（6.11） |

---

## 扩展练习

- 把 Lab 2 的 `read_file` 与 MCP `get_weather` **合并**到同一 `tools` 数组，路由器根据 `name` 前缀或注册表分流。  
- 增加 `resources` / `prompts` 能力（SDK 支持），体验完整 MCP。  
- 把 server 改成 Streamable HTTP 传输，对比 `stdio` 与远程传输的差异（见 14.4）。

---

## 下一 Lab

[Lab 6：多 Agent 协调](./06-multi-agent.md) 将实现主从 Agent：子 Agent 只读探索，主 Agent 决策。
