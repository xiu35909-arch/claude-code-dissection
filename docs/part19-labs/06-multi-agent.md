# Lab 6：多 Agent 协调（主 Agent + 只读子 Agent）

> **系列**：拆解 Claude Code · 第 19 篇实战 Lab  
> **对应正文**：第 10 篇 10.2（内建子代理）、10.3（Explore 只读）、10.10（消息路由与独立上下文）、10.9（防无限递归）；第 6 篇 6.7（`Agent` 工具）  
> **前置**：完成 [Lab 2](./02-tool-registry.md) 与 [Lab 3](./03-permissions.md)（本 Lab 的工具执行会统一走 `PermissionGuard`）。  
> **版本提示**：示例代码已按 2026-12 官方 API 核对；模型 ID 以官方 model-config 文档为准。

---

## 学习目标

1. 实现 **主 Agent（Orchestrator）** 与 **子 Agent（Explorer）** 两个独立调用链（两次 `messages.create` 序列，或两套 system 提示）。
2. 约束 **子 Agent 仅使用只读工具**（`read_file`、`list_directory`），并在 system prompt 中明确禁止写操作与 shell。
3. 主 Agent 接收 **用户原始目标**，先委派子任务（例如「总结 src 目录结构」），再将 **子 Agent 的最终文本报告** 作为上下文，由主 Agent 给出决策与面向用户的答案。
4. 用清晰的 TypeScript 类型表达「子任务输入 / 输出」，便于后续替换为并行子 Agent。

---

## 角色与数据流

```mermaid
flowchart TB
  U[用户] --> M[主 Agent]
  M -->|子任务描述| S[子 Agent]
  S -->|只读工具| FS[文件系统]
  FS --> S
  S -->|探索报告 文本| M
  M -->|最终答复| U
```

---

## 设计说明

- **子 Agent** 使用专用 system：仅输出结构化 Markdown 报告，不直接对用户说话；工具集只来自 `registry.listReadOnlyDefinitions()`（即 `readOnly: true` 的工具）。  
- **主 Agent** 拥有完整工具集（含 `run_shell`，若已做 Lab 5 还可接 MCP），但**所有工具执行都必须经过 `PermissionGuard`**——组合 Lab 3/5 时不要把「子 Agent 过滤」误解成「主 Agent 可以不问用户直接执行」。  
- 本 Lab **串行**执行：先跑完子 Agent，再跑主 Agent；后续扩展可做 `Promise.all` 多子任务。

---

## 完整示例代码

`src/multi-agent.ts`：

```typescript
import * as readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import Anthropic from "@anthropic-ai/sdk";
import type { MessageParam, Tool } from "@anthropic-ai/sdk/resources/messages";
import * as path from "node:path";
import { ToolRegistry } from "./tools/registry.js";
import { createReadFileTool } from "./tools/read-file.js";
import { createListDirectoryTool } from "./tools/list-dir.js";
import { createRunShellTool } from "./tools/run-shell.js";
import { PermissionGuard } from "./permissions/guard.js";

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";
const SUB_MAX_TURNS = 8;
const MAIN_MAX_TURNS = 10;

const SUB_SYSTEM = `你是代码探索子代理。你只能使用提供的只读工具。
禁止建议写文件、执行 shell、或任何副作用操作。
输出一份简洁的 Markdown 报告：目录结构要点、关键文件、与任务相关的发现。`;

const MAIN_SYSTEM = `你是主代理。你会先收到子代理的探索报告，再结合用户目标给出最终方案。
你可以使用完整工具集；涉及命令执行时会请求用户确认。回答用户时使用中文，条理清晰。`;

/** 统一的工具执行入口：查注册表 → 过权限守卫 → 异常转成 tool_result 文本 */
async function executeTool(
  registry: ToolRegistry,
  guard: PermissionGuard,
  name: string,
  input: unknown
): Promise<string> {
  const def = registry.get(name);
  if (!def) return `unknown tool ${name}`;
  try {
    return await guard.wrapExecute(def, (input ?? {}) as Record<string, unknown>);
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** 子 Agent：仅使用 readOnlyTools；工具执行与主循环一样走 PermissionGuard */
async function runSubAgentWithRegistry(
  client: Anthropic,
  task: string,
  registry: ToolRegistry,
  guard: PermissionGuard,
  readOnlyTools: Tool[]
): Promise<string> {
  const messages: MessageParam[] = [
    { role: "user", content: `探索任务:\n${task}` },
  ];

  for (let turn = 0; turn < SUB_MAX_TURNS; turn++) {
    const msg = await client.messages.create({
      model: MODEL,
      max_tokens: 2048,
      system: SUB_SYSTEM,
      tools: readOnlyTools,
      messages,
    });

    messages.push({ role: "assistant", content: msg.content });

    const uses = msg.content.filter((b) => b.type === "tool_use");
    if (uses.length === 0) {
      return msg.content
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("\n");
    }

    const results = [];
    for (const u of uses) {
      const out = await executeTool(registry, guard, u.name, u.input);
      results.push({
        type: "tool_result" as const,
        tool_use_id: u.id,
        content: out,
      });
    }
    messages.push({ role: "user", content: results });
  }
  return "(subagent) max turns exceeded";
}

async function runMainAgent(
  client: Anthropic,
  userGoal: string,
  subReport: string,
  mainTools: Tool[],
  registry: ToolRegistry,
  guard: PermissionGuard
): Promise<void> {
  const messages: MessageParam[] = [
    {
      role: "user",
      content: `用户目标:\n${userGoal}\n\n--- 子代理探索报告 ---\n${subReport}`,
    },
  ];

  for (let turn = 0; turn < MAIN_MAX_TURNS; turn++) {
    const msg = await client.messages.create({
      model: MODEL,
      max_tokens: 4096,
      system: MAIN_SYSTEM,
      tools: mainTools,
      messages,
    });

    messages.push({ role: "assistant", content: msg.content });

    const text = msg.content
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("\n");
    if (text) console.log("\n[主代理]\n" + text + "\n");

    const uses = msg.content.filter((b) => b.type === "tool_use");
    if (uses.length === 0) return;

    const results = [];
    for (const u of uses) {
      const out = await executeTool(registry, guard, u.name, u.input);
      results.push({
        type: "tool_result" as const,
        tool_use_id: u.id,
        content: out,
      });
    }
    messages.push({ role: "user", content: results });
  }
  console.log(`[主代理] 已达到最大轮次 ${MAIN_MAX_TURNS}，停止。`);
}

async function main() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY required");

  const root = path.resolve(process.cwd());
  const registry = new ToolRegistry();
  registry.register(createReadFileTool(root));
  registry.register(createListDirectoryTool(root));
  registry.register(createRunShellTool(root));

  const rl = readline.createInterface({ input, output });
  const guard = new PermissionGuard({
    async confirm(msg: string) {
      console.log("\n" + msg + "\n允许? [y/N]: ");
      const ans = (await rl.question("")).trim().toLowerCase();
      return ans === "y" || ans === "yes";
    },
  });

  const allTools = registry.listDefinitions();
  // 代码级强制：只有 readOnly: true 的工具能进子 Agent；run_shell 不会被拿到
  const readOnlyTools = registry.listReadOnlyDefinitions();

  const client = new Anthropic({ apiKey });

  const userGoal = "我想了解这个项目的目录与 package.json 里定义了哪些脚本。";
  const subTask = `请在项目根目录下列出顶层文件，并读取 package.json 摘要关键字段。工作区: ${root}`;

  console.log("--- 子代理探索中 ---\n");
  const subReport = await runSubAgentWithRegistry(
    client,
    subTask,
    registry,
    guard,
    readOnlyTools
  );
  console.log("--- 子代理报告 ---\n", subReport, "\n");

  console.log("--- 主代理答复 ---\n");
  await runMainAgent(client, userGoal, subReport, allTools, registry, guard);
  rl.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
```

---

## 工具权限分离（Mermaid）

```mermaid
flowchart LR
  REG[ToolRegistry] -->|listReadOnlyDefinitions 仅 readOnly:true| S1[sub_read_file]
  REG -->|listReadOnlyDefinitions 仅 readOnly:true| S2[sub_list_directory]
  REG -->|listDefinitions 全部工具| M1[main_read_file]
  REG -->|全部工具| M2[main_list_directory]
  REG -->|全部工具，执行前需确认| M3[main_run_shell]
  REG -.->|可选：Lab 5 MCP 工具| M4[main_mcp_tool]
  subgraph sub [子 Agent 工具集]
    S1
    S2
  end
  subgraph main [主 Agent 工具集]
    M1
    M2
    M3
    M4
  end
```

实现方式：**代码级强制**——`readOnlyTools = registry.listReadOnlyDefinitions()`，只有 `ToolDefinition.readOnly === true` 的工具才会进入子 Agent 的 `tools` 数组；`run_shell` 的 `readOnly` 为 `false`，子 Agent 拿不到。主 Agent 仍可拿到全部工具，但每次执行都经 `executeTool()` → `PermissionGuard.wrapExecute()`。

---

## 与 Claude Code 的类比

| 概念 | Claude Code | 本 Lab |
|------|-------------|--------|
| 子代理 | `Agent` 工具（旧称 `Task`）启动的 Explore / Plan / general-purpose 等子代理 | `runSubAgentWithRegistry` |
| 主代理 | 主对话 + 决策 | `runMainAgent` |
| 隔离 | **独立上下文窗口** + 角色 system 提示 + 工具/权限裁剪；只把蒸馏后的文本报告回传给父会话（见 10.10） | 各持一份 `messages` 数组 + 不同 `tools` 数组 + system prompt；只把 `subReport` 字符串交给主 Agent |

---

## 子任务路由策略（何时启用子 Agent）

不必每笔用户消息都跑子 Agent。常见启发式：

| 用户意图 | 建议 |
|----------|------|
| 「这个仓库是干什么的」 | 启用子 Agent 做目录 + README 扫描 |
| 「把 foo 改成 bar」 | 主 Agent 直接处理；子 Agent 可选做一次只读确认 |
| 「解释某文件第 N 行」 | 主 Agent `read_file` 即可 |

实现上可在 `main.ts` 增加轻量分类：先用 **小模型或关键词**（教学）判断 `needsExplorer`，再调用 `runSubAgentWithRegistry`。

```mermaid
flowchart TD
  Q[用户输入] --> K{关键词 / 规则}
  K -->|需要探索仓库| S[子 Agent]
  K -->|局部问题| M[仅主 Agent]
  S --> M
```

---

## 陷阱与建议

1. **不要把子 Agent 的 `messages` 与主 Agent 混在一个 history**，除非你做显式角色标注；否则模型易混淆。  
2. **子 Agent 输出可能过长**：可要求「最多 20 行」或在主 Agent 侧二次摘要（衔接 Lab 7）。  
3. **成本**：子 Agent 上限 8 轮、主 Agent 上限 10 轮，最坏情况约 18 次模型调用；通常是单 Agent 成本的 2–3 倍。重要场景再启用子 Agent，并在 `main.ts` 里设好轮次上限与预算、记录 token 用量。  
4. **子 Agent 不能再派子 Agent**：真实 Claude Code 在 Explore / Plan 子代理中移除 `Agent` 工具，防止递归（见 10.9）；本 Lab 的子 Agent 工具集本来就是只读集合，也不含 `Agent` 工具。

---

## 自检清单

- [ ] 子 Agent 收到的 `tools` 里没有 `run_shell`（可在日志里打印 `readOnlyTools.map(t => t.name)` 确认）。  
- [ ] 主 Agent 调用 `run_shell` 时弹出 y/N 确认；拒绝后模型收到 `[权限拒绝] …` 文本并继续对话。  
- [ ] 子 Agent 的 `messages` 与主 Agent 的 `messages` 是两个独立数组，主 Agent 只看到 `subReport` 文本。  
- [ ] 任一 Agent 达到轮次上限后会退出并打印提示，而不是死循环。  

---

## 在 Claude Code 中对应什么

- **子代理入口**：`Agent` 工具（旧称 `Task`），参数 `subagent_type` 取官方子代理名（`Explore`、`Plan`、`general-purpose` 等，大小写敏感），`model` 取 `sonnet`/`opus`/`haiku`/`inherit`。  
- **只读子代理**：Explore / Plan 的「只读」= 排除 `Edit`/`Write`/`NotebookEdit`，仍可用 `Bash`、MCP 与搜索/读取工具——**不是**「Bash 白名单只有 ls/git status」（见 10.3–10.4）。  
- **上下文隔离**：子代理是独立上下文窗口，不加载主会话的全部历史；父会话只收到最终报告（10.10）。  
- **权限**：子代理同样受权限系统约束（自定义子代理可设 `permissionMode`、`tools`/`disallowedTools`，见 10.2）。  

---

## 下一 Lab

[Lab 7：上下文压缩](./07-context-compaction.md) 将在历史过长时自动摘要旧消息。
