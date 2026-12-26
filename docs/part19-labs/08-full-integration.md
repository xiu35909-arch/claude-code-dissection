# Lab 8：完整项目整合与架构对照

> **系列**：拆解 Claude Code · 第 19 篇实战 Lab  
> **对应正文**：第 3 篇 3.4（数据流全景）、第 4 篇 4.2–4.3（QueryEngine 循环）、第 6 篇（工具系统）、第 7 篇（权限）、第 8 篇（上下文管理）、第 10 篇（多 Agent）  
> **前置**：建议按顺序完成 [Lab 1](./index.md)～[Lab 7](./07-context-compaction.md)。  
> **版本提示**：示例代码已按 2026-12 官方 API 核对；模型 ID 以官方 model-config 文档为准。本 Lab 是「整合蓝图 + 核心循环实现」：`config.ts` / `loop.ts` / `main.ts` 可直接使用，MCP 与多 Agent 为可选扩展，按文末步骤从 Lab 5/6 迁移。

---

## 学习目标

1. 把 **Agent Loop、工具注册表、权限、流式输出（可选开关）、上下文压缩** 整合进同一目录结构，并了解 MCP 客户端（可选）与多 Agent（可选）的接入点；核心的 `createAgentLoop` 在本文给出可运行实现，其余按「逐 Lab 合并步骤」从 Lab 2–7 迁入。
2. 使用 **配置文件**（`mini-agent.config.json`）管理模型名、阈值、是否启用可选模块，避免硬编码散落。
3. 提供 **`npm run build` / `npm start`** 与最小「冒烟」验证步骤。
4. 对照 **真实 Claude Code** 的架构维度做总结，明确教学项目与生产产品的差距。

---

## 推荐最终目录结构

```mermaid
flowchart TB
  subgraph src [src/]
    main[main.ts]
    config[config.ts]
    loop[agent/loop.ts]
    reg[tools/registry.ts]
    perm[permissions/guard.ts]
    stream[streaming/accumulate.ts]
    ctx[context/compaction.ts]
    mcp[mcp/client.ts]
    multi[multi/orchestrator.ts]
  end
  main --> config
  main --> loop
  loop --> reg
  loop --> perm
  loop --> stream
  loop --> ctx
  loop --> mcp
  main --> multi
```

```
mini-agent-full/
├── package.json
├── tsconfig.json
├── mini-agent.config.json
├── src/
│   ├── main.ts
│   ├── config.ts
│   ├── safe-path.ts            # 来自 Lab 2
│   ├── agent/
│   │   └── loop.ts
│   ├── tools/
│   │   ├── registry.ts
│   │   ├── types.ts
│   │   ├── read-file.ts
│   │   ├── list-dir.ts
│   │   └── run-shell.ts        # 来自 Lab 3
│   ├── permissions/
│   │   ├── types.ts
│   │   ├── guard.ts
│   │   └── policy.ts
│   ├── streaming/
│   │   └── accumulate.ts
│   ├── context/
│   │   └── compaction.ts
│   ├── mcp/
│   │   └── client.ts           # 可选，来自 Lab 5（见目录映射）
│   ├── mcp-server/
│   │   └── index.ts            # 可选，从 lab5-mcp/src/mcp-server/index.ts 复制
│   └── multi/
│       └── orchestrator.ts     # 可选，来自 Lab 6（见目录映射）
└── README.md（可选，本教程不强制）
```

---

## 目录映射：Lab 2–7 → Lab 8

Lab 2 起就统一使用 `src/tools/` 目录，因此整合时大部分文件可以原样复制：

| 来源（Lab） | 旧路径 | Lab 8 路径 | 备注 |
|---|---|---|---|
| Lab 2 | `src/safe-path.ts` | `src/safe-path.ts` | 原样复制 |
| Lab 2 | `src/tools/types.ts` | `src/tools/types.ts` | 原样复制 |
| Lab 2 | `src/tools/registry.ts` | `src/tools/registry.ts` | 原样复制 |
| Lab 2 | `src/tools/read-file.ts`、`list-dir.ts` | 同路径 | 原样复制 |
| Lab 3 | `src/permissions/*.ts` | `src/permissions/*.ts` | 原样复制 |
| Lab 3 | `src/tools/run-shell.ts` | `src/tools/run-shell.ts` | 原样复制 |
| Lab 4 | `src/streaming/accumulate.ts` | 同路径 | 原样复制 |
| Lab 5（可选） | `lab5-mcp/src/agent/main.ts` | `src/mcp/client.ts` | 把 `startMcpClient()` 抽出来导出为 `connectMcp()` |
| Lab 5（可选） | `lab5-mcp/src/mcp-server/index.ts` | `src/mcp-server/index.ts` | 原样复制 |
| Lab 6（可选） | `src/multi-agent.ts` | `src/multi/orchestrator.ts` | 把 `executeTool()` 改为从 `loop.ts` 导入的共享实现 |
| Lab 7 | `src/context/compaction.ts` | `src/context/compaction.ts` | 原样复制；选项名用 `keepLastTurns`（见 Lab 7） |
| 本文新增 | — | `src/config.ts`、`src/agent/loop.ts`、`src/main.ts` | 见下文 |

---

## `mini-agent.config.json` 示例

```json
{
  "model": "claude-sonnet-5-5",
  "maxTokens": 4096,
  "streaming": false,
  "compaction": {
    "enabled": true,
    "triggerChars": 50000,
    "maxChars": 40000,
    "keepLastTurns": 6
  },
  "mcp": {
    "enabled": false,
    "serverScript": "src/mcp-server/index.ts"
  },
  "multiAgent": {
    "enabled": false
  }
}
```

示例与下方 `DEFAULTS` 保持一致；`streaming` 默认 `false`，想看逐字输出时再改为 `true`。`compaction` 的 `triggerChars=50000`、`maxChars=40000`、`keepLastTurns=6` 与 Lab 7 统一。

---

## `src/config.ts`

```typescript
import * as fs from "node:fs";
import * as path from "node:path";

export interface AppConfig {
  model: string;
  maxTokens: number;
  streaming: boolean;
  compaction: {
    enabled: boolean;
    triggerChars: number;
    maxChars: number;
    keepLastTurns: number;
  };
  mcp: {
    enabled: boolean;
    serverScript: string;
  };
  multiAgent: {
    enabled: boolean;
  };
}

const DEFAULTS: AppConfig = {
  model: process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5",
  maxTokens: 4096,
  streaming: false,
  compaction: {
    enabled: true,
    triggerChars: 50000,
    maxChars: 40000,
    keepLastTurns: 6,
  },
  mcp: { enabled: false, serverScript: "src/mcp-server/index.ts" },
  multiAgent: { enabled: false },
};

export function loadConfig(cwd: string): AppConfig {
  const p = path.join(cwd, "mini-agent.config.json");
  if (!fs.existsSync(p)) return structuredClone(DEFAULTS);
  const raw = JSON.parse(fs.readFileSync(p, "utf8")) as Partial<AppConfig>;
  return {
    ...DEFAULTS,
    ...raw,
    compaction: { ...DEFAULTS.compaction, ...raw.compaction },
    mcp: { ...DEFAULTS.mcp, ...raw.mcp },
    multiAgent: { ...DEFAULTS.multiAgent, ...raw.multiAgent },
  };
}
```

---

## `src/main.ts`（整合入口）

```typescript
import * as readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import * as path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { loadConfig } from "./config.js";
import { createAgentLoop } from "./agent/loop.js";

async function main() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error("缺少 ANTHROPIC_API_KEY");
    process.exit(1);
  }
  const cwd = process.cwd();
  const cfg = loadConfig(cwd);
  const client = new Anthropic({ apiKey });
  const rl = readline.createInterface({ input, output });

  const loop = await createAgentLoop({
    client,
    cfg,
    workspaceRoot: path.resolve(cwd),
    rl,
  });

  console.log("Mini Claude-Agent 已启动（Lab8 整合版）。exit 退出。\n");
  while (true) {
    const line = (await rl.question("你: ")).trim();
    if (!line) continue;
    if (/^(exit|quit)$/i.test(line)) break;
    await loop.handleUserLine(line);
  }
  rl.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
```

---

## `src/agent/loop.ts`（核心循环实现）

下面给出把 Lab 2/3/4/7 串起来的 `createAgentLoop`；MCP（Lab 5）与多 Agent（Lab 6）作为可选扩展，接入点见本节末尾。

```typescript
import type Anthropic from "@anthropic-ai/sdk";
import type { Message, MessageParam, ToolResultBlockParam } from "@anthropic-ai/sdk/resources/messages";
import type { Interface as ReadlineInterface } from "node:readline/promises";
import type { AppConfig } from "../config.js";
import { ToolRegistry } from "../tools/registry.js";
import { createReadFileTool } from "../tools/read-file.js";
import { createListDirectoryTool } from "../tools/list-dir.js";
import { createRunShellTool } from "../tools/run-shell.js";
import { PermissionGuard } from "../permissions/guard.js";
import { approxChars, maybeCompact } from "../context/compaction.js";
import { streamToMessage } from "../streaming/accumulate.js";

const MAX_TURNS = 8;

export interface AgentLoopOptions {
  client: Anthropic;
  cfg: AppConfig;
  workspaceRoot: string;
  rl: ReadlineInterface;
}

export interface AgentLoop {
  handleUserLine(line: string): Promise<void>;
}

export async function createAgentLoop(opts: AgentLoopOptions): Promise<AgentLoop> {
  const { client, cfg, workspaceRoot, rl } = opts;

  const registry = new ToolRegistry();
  registry.register(createReadFileTool(workspaceRoot));
  registry.register(createListDirectoryTool(workspaceRoot));
  registry.register(createRunShellTool(workspaceRoot));
  const tools = registry.listDefinitions();

  const guard = new PermissionGuard({
    async confirm(message: string) {
      console.log("\n" + message + "\n允许? [y/N]: ");
      const ans = (await rl.question("")).trim().toLowerCase();
      return ans === "y" || ans === "yes";
    },
  });

  const system =
    `你是简洁的编程助手。工作区根目录: ${workspaceRoot}。` +
    "优先使用 read_file / list_directory，谨慎使用 run_shell。";

  let history: MessageParam[] = [];

  async function callModel(): Promise<Message["content"]> {
    const base = {
      model: cfg.model,
      max_tokens: cfg.maxTokens,
      system,
      tools,
      messages: history,
    };

    if (!cfg.streaming) {
      const msg = await client.messages.create(base);
      return msg.content;
    }

    // 流式：复用 Lab 4 的累积器（教学版）；也可换成 client.messages.stream(base).finalMessage()
    const stream = await client.messages.create({ ...base, stream: true });
    process.stdout.write("\n助手: ");
    const acc = await streamToMessage(stream, (t) => process.stdout.write(t));
    process.stdout.write("\n\n");
    return acc.content;
  }

  async function runTurns(): Promise<void> {
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      const content = await callModel();
      history.push({ role: "assistant", content });

      const text = content
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("\n");
      if (!cfg.streaming && text) console.log("\n助手:\n" + text + "\n");

      const uses = content.filter((b) => b.type === "tool_use");
      if (uses.length === 0) return;

      const results: ToolResultBlockParam[] = [];
      for (const u of uses) {
        const def = registry.get(u.name);
        let out: string;
        if (!def) {
          out = `Unknown tool: ${u.name}`;
        } else {
          try {
            out = await guard.wrapExecute(def, (u.input ?? {}) as Record<string, unknown>);
          } catch (e) {
            out = e instanceof Error ? e.message : String(e);
          }
        }
        results.push({ type: "tool_result", tool_use_id: u.id, content: out });
      }
      history.push({ role: "user", content: results });
    }
    console.log(`\n[Loop] 已达到最大工具轮次 ${MAX_TURNS}，停止工具调用。\n`);
  }

  return {
    async handleUserLine(line: string) {
      history.push({ role: "user", content: line });

      if (cfg.compaction.enabled && approxChars(history) > cfg.compaction.triggerChars) {
        console.error("[context] 压缩中…");
        history = await maybeCompact(client, history, {
          maxChars: cfg.compaction.maxChars,
          keepLastTurns: cfg.compaction.keepLastTurns,
        });
      }

      await runTurns();
    },
  };
}
```

**可选扩展的接入点**（不接也能跑）：

- **MCP（Lab 5）**：在 `createAgentLoop` 初始化阶段 `const mcp = cfg.mcp.enabled ? await connectMcp(cfg.mcp.serverScript, workspaceRoot) : null;`，把 `mcp.tools` 并入 `tools`；执行工具时若 `registry.get(u.name)` 为空，再 `await mcp.callTool(...)`（并把 `isError` 映射为 `is_error`）。
- **多 Agent（Lab 6）**：在 `handleUserLine` 开头按路由规则决定是否先调 `orchestrator.runSubAgent(...)`，把返回的 `subReport` 拼进本轮 user 消息；主 Agent 的工具调用仍走 `guard.wrapExecute`（或共享的 `executeTool`）。
- 接入后请重新跑 `npm run typecheck`，并把冒烟清单里的相关条目打开验证。

---

## 逐 Lab 合并步骤

1. 新建 `mini-agent-full`，复制 Lab 1 的 `tsconfig.json`；按本页 `package.json` 补脚本，依赖用 `latest`（先 `npm install`）。
2. 从 Lab 2 复制 `src/safe-path.ts` 与 `src/tools/{types,registry,read-file,list-dir}.ts`。
3. 从 Lab 3 复制 `src/permissions/{types,policy,guard}.ts` 与 `src/tools/run-shell.ts`。
4. 从 Lab 4 复制 `src/streaming/accumulate.ts`。
5. 从 Lab 7 复制 `src/context/compaction.ts`（选项名为 `maxChars` / `keepLastTurns`）。
6. 可选：从 Lab 5 复制 `src/mcp-server/index.ts` 与改造后的 `src/mcp/client.ts`；从 Lab 6 复制 `src/multi/orchestrator.ts`。
7. 新建 `src/config.ts`、`src/agent/loop.ts`、`src/main.ts`（本页代码）与 `mini-agent.config.json`。
8. 运行 `npm run typecheck` → `npm start`，按下方冒烟清单验证。

---

## `package.json` 脚本

```json
{
  "name": "mini-agent-full",
  "type": "module",
  "private": true,
  "scripts": {
    "build": "tsc -p .",
    "start": "tsx src/main.ts",
    "start:dist": "node dist/main.js",
    "typecheck": "tsc -p . --noEmit"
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

> 完整 `package.json` 的其余字段与各 Lab 相同（`type: "module"`、Node 20/22 LTS）。若接入 Lab 5，再加 `@modelcontextprotocol/sdk`、`zod`；版本均可用 `latest`，装好后先跑 `npm run typecheck`。

---

## 运行测试（冒烟清单）

```mermaid
flowchart TD
  A[npm run typecheck] --> B[ANTHROPIC_API_KEY 设置]
  B --> C[npm start]
  C --> D[问: 列出当前目录]
  C --> E[问: 读 package.json]
  C --> F[可选: streaming 改为 true 观察逐字输出]
  C --> G[可选: compaction 长对话压测]
```

1. **`npm run typecheck`**：无 TypeScript 错误。  
2. **工具**：能列出目录、读取小文件。  
3. **权限**：`run_shell` + 黑名单命令应拒绝；普通命令需输入 `y` 确认。  
4. **配置生效验证**：修改 `mini-agent.config.json` 后重启进程，确认 `streaming` / `compaction` / `model` 的变化生效（配置在启动时读取一次，不是热重载）。

---

## 与真正 Claude Code 架构对比

| 维度 | 教学 Mini-Agent | Claude Code（对应正文） |
|------|-----------------|-------------|
| 上下文 | 单文件 history + 按轮摘要压缩 | 三层梯度压缩（约 80% 自动压缩 → `/compact` → API 层上下文编辑，第 8 篇）、持久化会话（第 13 篇） |
| 工具 | 自注册 + 可选 MCP | 2026-12 官方 50+ 内置工具（第 6 篇），含 `ToolSearch` 延迟加载与 MCP 生态 |
| 安全 | 路径校验（realpath）+ 黑名单 + 确认 | 六种权限模式、规则引擎、auto 分类器、沙箱（Seatbelt/bubblewrap）、托管策略（第 7 篇） |
| 体验 | 终端 + 可选流式 | 终端 TUI +（可选）IDE Bridge（diff 视图）、图片输入、持久会话（第 3 篇、第 11 篇） |
| 多 Agent | 可选：主 + 只读子 Agent（两份 messages） | `Agent` 工具派生独立上下文子代理、Agent Teams（第 10 篇） |
| 工程 | 单进程演示 | 版本化协议、兼容矩阵、规模化测试 |

---

## 在 Claude Code 中对应什么

| 本 Lab | Claude Code（见正文） |
|---|---|
| `mini-agent.config.json` + `loadConfig` | `settings.json` 的分层与优先级（托管 > 命令行 > `.claude/settings.local.json` > `.claude/settings.json` > `~/.claude/settings.json`） |
| `createAgentLoop` 的 `runTurns` | 第 4 篇 4.2–4.3 的 query 循环（教学归纳为八步）及 4.9 的终止条件 |
| `PermissionGuard.wrapExecute` | 第 7 篇 7.2 六种权限模式与 7.6 的评估流程（教学归纳为七步） |
| `maybeCompact` | 第 8 篇 8.2–8.5 的三层压缩与九节摘要 |
| `mcp/client.ts`（可选） | 第 6 篇 6.9 与第 14 篇第 4 节：MCP 配置、`mcp__<server>__<tool>` 命名与传输 |
| `multi/orchestrator.ts`（可选） | 第 10 篇：`Agent` 工具、独立上下文窗口、只把报告回传父会话 |

---

## 结语

八个 Lab 串联了 **「能对话 → 能调用工具 → 能控权 → 能流式 → 能接 MCP → 能分工 → 能控长度 → 能工程化」** 的完整学习路径。建议你在整合时**每合并一个 Lab 就提交一次 git**，便于回滚与对比。

恭喜你完成 **拆解 Claude Code · 第 19 篇实战 Lab** 全部内容。

---

## 系列索引

- [Lab 1：从零搭建最简 Agent Loop](./index.md)  
- [Lab 2：实现工具注册与执行](./02-tool-registry.md)  
- [Lab 3：添加权限控制](./03-permissions.md)  
- [Lab 4：实现流式响应](./04-streaming.md)  
- [Lab 5：构建 MCP 服务器（stdio）并在 Agent 中使用](./05-mcp-server.md)  
- [Lab 6：多 Agent 协调（主 Agent + 只读子 Agent）](./06-multi-agent.md)  
- [Lab 7：实现上下文压缩（摘要替换旧历史）](./07-context-compaction.md)  
- **Lab 8：完整项目整合与架构对照（本文）**
