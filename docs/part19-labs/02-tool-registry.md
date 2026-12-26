# Lab 2：实现工具注册与执行

> **系列**：拆解 Claude Code · 第 19 篇实战 Lab  
> **对应正文**：第 6 篇 6.2（Tool 接口与 Schema）、6.3（工具治理流水线）；第 4 篇 4.5（请求骨架）  
> **前置**：完成 [Lab 1](./index.md)，理解 Messages API 与 `history` 维护方式。  
> **版本提示**：示例代码已按 2026-12 官方 API 核对；模型 ID 以官方 model-config 文档为准。

---

## 学习目标

1. 定义统一的 **Tool 接口**：`name`、`description`、`inputSchema`、`readOnly`、`execute`。
2. 实现 **ToolRegistry**：注册、按名查找、列出全部工具定义（供 API `tools` 参数使用），以及只读工具过滤（供 Lab 6 的只读子 Agent 使用）。
3. 实现两个示例工具：**ReadFileTool**、**ListDirectoryTool**（仅读文件系统，注意路径安全）。
4. 在 `messages.create` 中传入 `tools`，处理 `stop_reason === "tool_use"`，执行工具并以 **`tool_result` user 消息** 追加后继续请求，直到模型输出自然语言结束（同时设最大轮次 `MAX_TURNS = 8`）。

---

## 概念：Claude 工具调用流程

```mermaid
sequenceDiagram
  participant QE as Agent QE
  participant API as Claude API
  participant Reg as ToolRegistry

  QE->>API: messages + tools definitions
  API-->>QE: assistant(content含tool_use)
  QE->>Reg: execute(name, input)
  Reg-->>QE: 字符串结果
  QE->>API: user(tool_result) + 原history
  API-->>QE: 最终文本或再次tool_use
```

要点：

- `tools` 数组中的每一项需符合 Anthropic 的 [tool schema](https://platform.claude.com/docs/en/api/messages)（`name`、`description`、`input_schema`）。
- `system` 提示是 `messages.create` 的独立参数，**不要**塞进 `history` 的第一条 user 消息。
- 收到 `tool_use` 后，必须用 **同一次对话** 追加一条 `user` 消息，`content` 为 `tool_result` 块，且 `tool_use_id` 与响应一致。

---

## 项目结构（在 Lab 1 基础上扩展）

```
mini-agent-lab2/
├── package.json
├── tsconfig.json
└── src/
    ├── main.ts
    ├── safe-path.ts     # 路径安全检查（realpath 版）
    └── tools/
        ├── types.ts     # Tool 接口（后续 Lab 沿用这个路径）
        ├── registry.ts  # ToolRegistry
        ├── read-file.ts
        └── list-dir.ts
```

安装依赖与 Lab 1 相同（`tsconfig.json` 直接沿用 Lab 1）；若从 Lab 1 复制项目，只需新增上述文件。后续 Lab 3–8 都沿用 `src/tools/types.ts` 与 `src/tools/registry.ts` 这套路径，避免到最后整合时再改名。

---

## 步骤 1：`Tool` 接口与 JSON Schema 类型

创建 `src/tools/types.ts`：

```typescript
import type { Tool as AnthropicTool } from "@anthropic-ai/sdk/resources/messages";

/** 单工具执行：返回给模型的文本（可序列化为字符串） */
export type ToolExecute = (input: Record<string, unknown>) => Promise<string>;

export interface ToolDefinition {
  name: string;
  description: string;
  /** JSON Schema object，对应 API 的 input_schema */
  inputSchema: Record<string, unknown>;
  /** 只读标记：true 的工具才能交给只读子 Agent（Lab 6）；写/命令类工具必须为 false */
  readOnly: boolean;
  execute: ToolExecute;
}

export function toAnthropicTool(def: ToolDefinition): AnthropicTool {
  return {
    name: def.name,
    description: def.description,
    input_schema: def.inputSchema as AnthropicTool["input_schema"],
  };
}
```

---

## 步骤 2：`ToolRegistry`

创建 `src/tools/registry.ts`：

```typescript
import type { Tool as AnthropicTool } from "@anthropic-ai/sdk/resources/messages";
import type { ToolDefinition } from "./types.js";
import { toAnthropicTool } from "./types.js";

export class ToolRegistry {
  private readonly map = new Map<string, ToolDefinition>();

  register(tool: ToolDefinition): void {
    if (this.map.has(tool.name)) {
      throw new Error(`Tool already registered: ${tool.name}`);
    }
    this.map.set(tool.name, tool);
  }

  get(name: string): ToolDefinition | undefined {
    return this.map.get(name);
  }

  listDefinitions(): AnthropicTool[] {
    return [...this.map.values()].map(toAnthropicTool);
  }

  /** 只返回 readOnly 工具的定义，供受限子 Agent 使用（Lab 6） */
  listReadOnlyDefinitions(): AnthropicTool[] {
    return [...this.map.values()]
      .filter((t) => t.readOnly)
      .map(toAnthropicTool);
  }
}
```

---

## 步骤 3：`ReadFileTool` 与 `ListDirectoryTool`

先创建 `src/safe-path.ts`（两个工具共用，避免重复代码）：

```typescript
import * as fs from "node:fs/promises";
import * as path from "node:path";

/**
 * 路径安全检查：把用户路径解析到 workspaceRoot 下的真实路径。
 * 注意：path.resolve + startsWith 只能挡住 "../" 穿越，挡不住指向工作区外的符号链接；
 * 这里对根目录与目标（或最近的已存在祖先）都做 realpath 后再比较。
 */
export async function resolveSafe(root: string, userPath: string): Promise<string> {
  const rootReal = await fs.realpath(root);
  const abs = path.resolve(rootReal, userPath);
  const real = await realpathOfNearestExisting(abs);
  if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
    throw new Error("Path escapes workspace root");
  }
  return abs;
}

/** 对路径本身做 realpath；若目标尚不存在，就一路回溯到最近的已存在祖先 */
async function realpathOfNearestExisting(p: string): Promise<string> {
  let cur = p;
  for (;;) {
    try {
      return await fs.realpath(cur);
    } catch (e) {
      const parent = path.dirname(cur);
      if (parent === cur) throw e; // 已到文件系统根仍失败
      cur = parent;
    }
  }
}

/** 教学用：拒绝读写隐藏文件/目录（.env、.git 等），与 list_directory 的过滤口径一致 */
export function assertNotHidden(userPath: string): void {
  const hidden = userPath
    .split(/[\\/]/)
    .some((seg) => seg !== "." && seg !== ".." && seg.startsWith("."));
  if (hidden) {
    throw new Error("Refusing to access hidden (dot) paths in this lab");
  }
}
```

`src/tools/read-file.ts`：

```typescript
import * as fs from "node:fs/promises";
import type { ToolDefinition } from "./types.js";
import { assertNotHidden, resolveSafe } from "../safe-path.js";

export function createReadFileTool(workspaceRoot: string): ToolDefinition {
  return {
    name: "read_file",
    readOnly: true,
    description: "Read UTF-8 text from a file under the workspace root.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative path from workspace root" },
      },
      required: ["path"],
    },
    async execute(input) {
      const p = String(input.path ?? "");
      assertNotHidden(p);
      const full = await resolveSafe(workspaceRoot, p);
      const data = await fs.readFile(full, "utf8");
      return data;
    },
  };
}
```

`src/tools/list-dir.ts`：

```typescript
import * as fs from "node:fs/promises";
import type { ToolDefinition } from "./types.js";
import { resolveSafe } from "../safe-path.js";

export function createListDirectoryTool(workspaceRoot: string): ToolDefinition {
  return {
    name: "list_directory",
    readOnly: true,
    description: "List non-hidden entries in a directory under the workspace root.",
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Relative directory path; use . for root",
        },
      },
      required: ["path"],
    },
    async execute(input) {
      const p = String(input.path ?? ".");
      const full = await resolveSafe(workspaceRoot, p);
      const entries = await fs.readdir(full, { withFileTypes: true });
      const lines = entries
        .filter((e) => !e.name.startsWith("."))
        .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
      return lines.length ? lines.join("\n") : "(empty)";
    },
  };
}
```

---

## 步骤 4：主循环（含工具执行）

创建 `src/main.ts`（完整可运行）：

```typescript
import * as readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import * as path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import type {
  Message,
  MessageParam,
  ToolResultBlockParam,
  ToolUseBlock,
} from "@anthropic-ai/sdk/resources/messages";
import { ToolRegistry } from "./tools/registry.js";
import { createReadFileTool } from "./tools/read-file.js";
import { createListDirectoryTool } from "./tools/list-dir.js";

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";
const MAX_TURNS = 8; // 单条用户消息内最多允许的工具轮次，Lab 3/4/7/8 沿用同一上限

function buildSystemPrompt(workspace: string): string {
  return `你是一个简洁的编程助手。工作区根目录: ${workspace}。请使用工作区内的相对路径，必要时调用 read_file 与 list_directory 协助用户。`;
}

function extractText(message: Message): string {
  const parts: string[] = [];
  for (const block of message.content) {
    if (block.type === "text") parts.push(block.text);
  }
  return parts.join("\n");
}

function extractToolUses(message: Message): ToolUseBlock[] {
  return message.content.filter(
    (b): b is ToolUseBlock => b.type === "tool_use"
  );
}

async function runAgentTurn(
  client: Anthropic,
  history: MessageParam[],
  system: string,
  tools: ReturnType<ToolRegistry["listDefinitions"]>,
  registry: ToolRegistry
): Promise<void> {
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const current = await client.messages.create({
      model: MODEL,
      max_tokens: 2048,
      system,
      tools,
      messages: history,
    });

    history.push({ role: "assistant", content: current.content });

    const text = extractText(current);
    if (text) console.log("\n助手:\n" + text + "\n");

    const uses = extractToolUses(current);
    if (uses.length === 0) return;

    const results: ToolResultBlockParam[] = [];
    for (const u of uses) {
      const tool = registry.get(u.name);
      let out: string;
      if (!tool) {
        out = `Unknown tool: ${u.name}`;
      } else {
        try {
          const inputObj = (u.input ?? {}) as Record<string, unknown>;
          out = await tool.execute(inputObj);
        } catch (e) {
          out = e instanceof Error ? e.message : String(e);
        }
      }
      results.push({
        type: "tool_result",
        tool_use_id: u.id,
        content: out,
      });
    }

    history.push({ role: "user", content: results });
  }

  // 达到轮次上限：不再提供工具，让模型基于已有信息收尾
  console.log(`\n[Loop] 已达到最大工具轮次 ${MAX_TURNS}，停止工具调用。\n`);
  const final = await client.messages.create({
    model: MODEL,
    max_tokens: 2048,
    system,
    messages: history,
  });
  const finalText = extractText(final);
  history.push({ role: "assistant", content: final.content });
  if (finalText) console.log("\n助手:\n" + finalText + "\n");
}

async function main(): Promise<void> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error("请设置 ANTHROPIC_API_KEY");
    process.exit(1);
  }

  const workspace = path.resolve(process.cwd());
  const registry = new ToolRegistry();
  registry.register(createReadFileTool(workspace));
  registry.register(createListDirectoryTool(workspace));
  const tools = registry.listDefinitions();

  const client = new Anthropic({ apiKey });
  const rl = readline.createInterface({ input, output });
  const system = buildSystemPrompt(workspace);

  const history: MessageParam[] = [];

  console.log("Lab2 Agent（带工具）已启动。exit/quit 退出。\n");

  while (true) {
    const line = (await rl.question("你: ")).trim();
    if (!line) continue;
    if (/^(exit|quit)$/i.test(line)) {
      rl.close();
      break;
    }
    history.push({ role: "user", content: line });
    await runAgentTurn(client, history, system, tools, registry);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
```

---

## `package.json` 参考

```json
{
  "name": "mini-agent-lab2",
  "type": "module",
  "private": true,
  "scripts": {
    "start": "tsx src/main.ts",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@anthropic-ai/sdk": "latest"
  },
  "devDependencies": {
    "@types/node": "^22.0.0",
    "tsx": "^4.19.0",
    "typescript": "^5.7.0"
  }
}
```

使用 ESM 时请在 `tsconfig.json` 中保持 `"module": "NodeNext"`；`tsconfig.json` 直接沿用 Lab 1。依赖版本用 `latest`，装好后先跑 `npm run typecheck`；若类型导出有出入，以 `node_modules/@anthropic-ai/sdk` 的类型定义与官方 README 为准。

---

## 运行与验证

```bash
export ANTHROPIC_API_KEY=...
npm start
```

尝试提问：「列出当前目录有哪些文件」或「读取 package.json 的内容」。应观察到模型发起 `tool_use`，终端打印工具执行后的第二轮助手回复。

---

## 内部状态机（Mermaid）

```mermaid
stateDiagram-v2
  [*] --> CallModel
  CallModel --> ShowText: 有文本块
  ShowText --> HasTools: 检查 tool_use
  HasTools --> ExecuteTools: 有 tool_use
  HasTools --> Done: 无 tool_use
  ExecuteTools --> AppendResults: tool_result -> history
  AppendResults --> CallModel
  Done --> [*]
```

---

## 安全提示

- `resolveSafe` 限制路径必须落在 `workspaceRoot` 下，避免任意文件读取。
- **`path.resolve` + `startsWith` 不等于 `realpath`**：它挡得住 `../../etc/passwd` 这类 `..` 穿越，却挡不住工作区里指向外部的符号链接。本 Lab 对根目录与目标（或最近的已存在祖先）都做 `realpath` 后再比较；真实产品还会考虑 TOCTOU（检查与使用之间的竞态）。
- `read_file` 拒绝隐藏文件/目录（`.env`、`.git` 等），与 `list_directory` 的隐藏项过滤保持同一口径——同一 Lab 里两个工具的安全口径必须一致。
- 生产环境还需限制文件大小、二进制检测、按路径设白名单等（本 Lab 从简）。

---

## 在 Claude Code 中对应什么

| 本 Lab | Claude Code（见正文） |
|---|---|
| `ToolDefinition` + `inputSchema` | 第 6 篇 6.2 的工具接口与 Schema 校验 |
| `ToolRegistry` | 第 6 篇 6.3 的工具注册与治理流水线起点；6.11 的延迟加载（`ToolSearch`） |
| `read_file` / `list_directory` | 官方工具名 `Read` / `Glob`、`Bash` 等（`Glob`/`Grep` 在 2026-12 的 macOS/Linux/WSL 默认不提供） |
| `readOnly` 标记与过滤 | 第 10 篇 10.3 Explore / 10.4 Plan 的「只读」= 排除 `Edit`/`Write`/`NotebookEdit`，仍可用 `Bash` 与搜索工具 |
| 路径安全 | 第 7 篇的权限规则（`Read(./secrets/**)` 等）与工作区边界 |

---

## 小结与下一 Lab

| 能力 | 说明 |
|------|------|
| 注册表 | 集中管理工具名与实现 |
| API 对齐 | `listDefinitions()` → `tools`；`listReadOnlyDefinitions()` → 只读子 Agent（Lab 6） |
| 闭环 | `assistant(tool_use)` → `user(tool_result)` → 再次 `create`，最多 `MAX_TURNS` 轮 |
| 安全 | `resolveSafe` 用 `realpath` 校验路径；隐藏路径拒绝访问 |

下一篇：[Lab 3：权限控制](./03-permissions.md) 将在执行工具前加入确认与黑名单策略。
