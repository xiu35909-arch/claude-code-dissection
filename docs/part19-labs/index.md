# Lab 1：从零搭建最简 Agent Loop

> **版本与来源**：本 Lab 为实战教程，示例代码已按 2026-12 官方 Messages API 与 Anthropic SDK 口径核对；示例模型 ID 为 `claude-sonnet-5-5`（截至 2026-12 的当前世代写法，也可用别名 `sonnet`），模型 ID 以官方 [model-config](https://code.claude.com/docs/en/model-config) 文档为准。本书为非官方独立读本，与 Anthropic 无隶属或授权关系。

> **系列**：拆解 Claude Code · 第 19 篇实战 Lab  
> **对应正文**：第 4 篇 4.3–4.5（QueryEngine 循环与 Messages API 请求/流式）、第 6 篇（工具系统）  
> **前置**：已安装 Node.js 20 或 22 LTS、npm；拥有 [Anthropic API Key](https://console.anthropic.com/)  
> **系列导读**：8 个 Lab 是一条递进链路：Loop → 工具 → 权限 → 流式 → MCP → 多 Agent → 压缩 → 整合。建议先读第 4 篇（QueryEngine 与 Messages API）、第 6 篇（工具系统）和第 7 篇（权限），再来动手；每个 Lab 只需要一个 API Key 和本地终端。

---

## 学习目标

完成本 Lab 后，你将能够：

1. 使用 `npm init` 与 TypeScript 配置搭建一个最小 Node.js 项目。
2. 理解 **Agent Loop** 的核心：`读入 → 调用模型 → 输出 → 判断是否继续（含工具调用）→ 循环`。
3. 使用官方 `@anthropic-ai/sdk` 调用 Claude Messages API。
4. 在终端中与模型进行多轮对话，并认识响应中的 `tool_use` 块结构（本 Lab 未挂载工具，`tool_use` 要到 Lab 2 才会真正出现）。

---

## 核心概念

### 什么是 Agent Loop？

Agent 不是「问一句答一句」的静态接口，而是一个**持续运转的循环**：每次把当前对话状态发给模型，根据返回决定是结束、继续对话，还是执行工具并把结果再喂回模型。

```mermaid
flowchart LR
  A[用户输入] --> B[组装消息]
  B --> C[调用 Claude API]
  C --> D{响应类型}
  D -->|纯文本| E[输出并等待下一轮]
  D -->|含 tool_use| F[执行工具 / 预留分支]
  F --> B
  E --> G{退出?}
  G -->|否| A
  G -->|是| H[结束]
```

本 Lab 中，遇到 `tool_use` 时我们先**打印说明并继续循环**（真正执行工具在 Lab 2）。需要提醒的是：本 Lab 调用 `messages.create` 时**没有传 `tools` 参数**，所以正常情况下模型不会返回 `tool_use`；代码里的检测分支只是为了让循环结构完整、并为 Lab 2 预留位置。想亲眼看到 `tool_use`，可按文末「课后作业」声明一个极简桩工具（stub）。

---

## 环境准备

### 步骤 1：创建项目目录

```bash
mkdir mini-agent-lab1 && cd mini-agent-lab1
npm init -y
```

### 步骤 2：安装依赖

```bash
npm install @anthropic-ai/sdk
npm install -D typescript @types/node tsx
```

- **@anthropic-ai/sdk**：官方 Anthropic SDK。  
- **tsx**：直接运行 TypeScript，无需先编译（开发体验好）。

### 步骤 3：配置 TypeScript

创建 `tsconfig.json`：

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "skipLibCheck": true,
    "outDir": "dist",
    "rootDir": "src",
    "esModuleInterop": true
  },
  "include": ["src/**/*"]
}
```

### 步骤 4：配置启动脚本

在 `package.json` 的 `scripts` 中增加：

```json
{
  "scripts": {
    "start": "tsx src/main.ts"
  }
}
```

### 步骤 5：设置 API Key

```bash
export ANTHROPIC_API_KEY="sk-ant-api03-..."
```

本 Lab 直接用 `export` 设置环境变量，不引入 `.env` 依赖（Node 20.6+ 也可用 `node --env-file=.env` 加载）。

---

## 完整可运行代码

将下列文件保存为 `src/main.ts`。代码约 **90 行**，实现：`while(true)` 循环、读取 `readline` 用户输入、调用 Claude、打印助手文本，并**检测** `tool_use`（暂不执行）。注意 **`system` 是 `messages.create` 的独立参数**，不放进 `history`。

```typescript
/**
 * Lab 1：最简 Agent Loop
 * 运行：ANTHROPIC_API_KEY=xxx npm start
 */
import * as readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import Anthropic from "@anthropic-ai/sdk";
import type {
  Message,
  MessageParam,
  ToolUseBlock,
} from "@anthropic-ai/sdk/resources/messages";

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5"; // 模型 ID 以官方 model-config 文档为准
const SYSTEM_PROMPT =
  "你是一个简洁的编程助手。用户会在终端与你对话。若需要调用工具，请先说明意图；本演示环境尚未挂载真实工具。";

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

async function main(): Promise<void> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error("请设置环境变量 ANTHROPIC_API_KEY");
    process.exit(1);
  }

  const client = new Anthropic({ apiKey });
  const rl = readline.createInterface({ input, output });

  // history 只放真实的 user / assistant 消息；system 是独立参数
  const history: MessageParam[] = [];

  console.log("最简 Agent Loop 已启动。输入 exit 或 quit 退出。\n");

  while (true) {
    const userLine = await rl.question("你: ");
    const trimmed = userLine.trim();
    if (!trimmed) continue;
    if (/^(exit|quit)$/i.test(trimmed)) {
      console.log("再见。");
      rl.close();
      break;
    }

    history.push({ role: "user", content: trimmed });

    const message = await client.messages.create({
      model: MODEL,
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      messages: history,
    });

    const assistantText = extractText(message);
    const toolUses = extractToolUses(message);

    history.push({
      role: "assistant",
      content: message.content,
    });

    if (assistantText) {
      console.log("\n助手:\n" + assistantText + "\n");
    }

    if (toolUses.length > 0) {
      console.log(
        "[Loop] 检测到 tool_use（本 Lab 仅打印，Lab 2 将执行）：",
        toolUses.map((t) => t.name).join(", ")
      );
      // 本 Lab 未传 tools 参数，通常走不到这里；从 Lab 2 起，需把 tool_result 以 user 消息形式追加，再调 API
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
```

> **SDK 版本提示**：示例从 `@anthropic-ai/sdk/resources/messages` 引入类型。若你安装的 SDK 版本调整了类型导出路径，可改用命名空间写法（如 `Anthropic.Messages.MessageParam`），以编辑器提示与 SDK 官方 README 为准；模型 ID 同样以官方模型表为准。

---

## 运行与验证

```bash
cd mini-agent-lab1
export ANTHROPIC_API_KEY="你的密钥"
npm start
```

1. 输入普通问题，应看到助手回复。  
2. 本 Lab 未传 `tools`，通常不会出现 `tool_use`；若你想验证检测分支，可按「课后作业」第 4 题声明一个桩工具（stub），模型发起调用时终端会打印 `[Loop] 检测到 tool_use...`。

---

## 步骤指引小结

| 步骤 | 内容 |
|------|------|
| 1 | `npm init`、安装 SDK / TypeScript / tsx |
| 2 | 编写 `tsconfig.json` 与 `src/main.ts` |
| 3 | 用 `readline` 读用户输入，维护 `history: MessageParam[]` |
| 4 | `client.messages.create` 发请求，把 `message.content` 原样追加到 history |
| 5 | 解析文本与 `tool_use`，为 Lab 2 预留执行分支 |

---

## 架构一图读懂

```mermaid
sequenceDiagram
  participant U as 用户
  participant R as readline
  participant L as Agent Loop
  participant A as Anthropic API

  loop 直到 exit
    U->>R: 输入一行
    R->>L: userLine
    L->>L: history.push(user)
    L->>A: messages.create
    A-->>L: Message(content)
    L->>L: history.push(assistant)
    L->>U: 打印文本 / tool 提示
  end
```

---

## 在 Claude Code 中对应什么

| 本 Lab 的概念 | Claude Code 中的对应（见正文） |
|---|---|
| `while(true)` + `messages.create` | QueryEngine 的查询循环（第 4 篇 4.2–4.3；「QueryEngine」是本书的教学称呼） |
| `history: MessageParam[]` | 第 4 篇 4.4 的消息准备与历史维护：只含 `user` / `assistant` |
| `system` 独立参数 | 第 4 篇 4.5 的请求骨架：`system` 是顶层参数，不进 `messages[]`，可带 `cache_control` 断点 |
| `tool_use` 检测分支 | 第 6 篇 6.3 的工具治理流水线：模型返回工具意图 → 校验 → 执行 → 回传 `tool_result` |

---

## 常见问题

**Q：为什么要把 assistant 的 `content` 整块放进 history？**  
A：Claude Messages API 要求多轮对话时保留**完整**的 assistant 消息（含 `tool_use` 块），后续才能配对 `tool_result`。

**Q：本 Lab 为何不执行工具？**  
A：先保证循环与 API 调用正确；Lab 2 会接入 `tools` 参数与 `tool_result` 回传。

---

## 完整 `package.json`（Lab 1 可直接使用）

```json
{
  "name": "mini-agent-lab1",
  "version": "1.0.0",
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

使用 ESM 时务必设置 `"type": "module"`，与 `tsconfig` 的 `NodeNext` 一致。

> **依赖版本说明**：为避免把读者锁在 2025 年的旧 SDK 上，这里用 `latest` 而不是固定的 `^0.39.0`；装好后请先跑 `npm run typecheck`，若类型导出与示例有出入，以 `node_modules/@anthropic-ai/sdk` 中的类型定义与官方 README 为准。Node 要求 20 或 22 LTS（与 `@types/node ^22` 对齐；Node 18 已 EOL）。

---

## 术语速查

| 术语 | 含义 |
|------|------|
| Agent Loop | 反复「请求模型 → 处理输出 → 可能执行工具 → 再请求」的循环 |
| `MessageParam` | 发给 Messages API 的单条角色消息（user / assistant） |
| `system` 参数 | 与 `messages` 并列的顶层参数，用来放角色设定；**不进** `messages` 历史，也不应伪装成第一条 user 消息 |
| `tool_use` | 模型在 `content` 中声明要调用的工具及参数 |
| `tool_result` | 你把工具返回值回传给模型的 user 消息块 |

---

## 课后作业（建议）

1. 在检测到 `tool_use` 时，打印 **完整 JSON** 的 `input` 到 stderr，观察模型如何填参。  
2. 增加命令 `/reset`：清空 `history`（`system` 仍是独立参数，不在 `history` 里）。  
3. 增加 `--model` 命令行参数，用来覆盖 `process.env.ANTHROPIC_MODEL` 的默认值。  
4. 在 `messages.create` 里加一个极简桩工具（stub，例如 `echo`：只声明 `input_schema`、不实现执行），把 `tools: [{ name: "echo", description: "Echo text", input_schema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } }]` 传进去，提一个明确要求调用它的问题，观察 `tool_use` 块的 `id` / `name` / `input` 结构（Lab 2 再实现执行与 `tool_result`）。

---

## 下一 Lab

[Lab 2：工具注册与执行](./02-tool-registry.md) 将实现 `Tool` 接口、`ToolRegistry`，以及 `ReadFileTool` / `ListDirectoryTool` 的真实执行与 API 对接。
