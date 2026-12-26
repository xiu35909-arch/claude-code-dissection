# Lab 3：添加权限控制

> **系列**：拆解 Claude Code · 第 19 篇实战 Lab  
> **对应正文**：第 7 篇 7.2（六种权限模式）、7.6（权限评估管道，教学归纳）、7.7（Bash AST 分析）、7.8（沙箱）  
> **前置**：完成 [Lab 2](./02-tool-registry.md)，已能执行 `read_file` / `list_directory`。  
> **版本提示**：示例代码已按 2026-12 官方 API 核对；模型 ID 以官方 model-config 文档为准；本 Lab 的 y/n 确认是教学简化，Claude Code 真实交互是选项菜单（见 7.6）。

---

## 学习目标

1. 在**工具真正执行前**插入统一的权限检查层（Policy / Gate）。
2. 实现简单规则：**读类操作默认通过**；**写类或敏感操作**需用户在终端输入 `y`/`n` 确认（教学简化；Claude Code 真实交互是选项菜单，见 7.6）。
3. 维护**命令黑名单**（如 `rm -rf`、`rm -fr`、`rm --recursive --force`、`mkfs` 等一律拒绝），防止模型或用户误触发毁灭性操作。
4. 将拒绝原因以字符串返回给模型（作为 `tool_result` 内容），使模型能向用户解释并重试。

---

## 权限模型概览

```mermaid
flowchart TB
  subgraph before [工具执行前]
    A[tool_use 请求] --> B{分类: 读/写/命令}
    B -->|读| C[自动通过]
    B -->|写或 shell| D{黑名单?}
    D -->|命中| E[拒绝 + 原因]
    D -->|未命中| F{需确认?}
    F -->|是| G[询问用户 y/n]
    G -->|y| H[执行工具]
    G -->|n| I[用户取消]
    F -->|否| H
    C --> H
  end
```

本 Lab 在 Lab 2 的 `ToolRegistry` 执行路径外包一层 **`PermissionGuard`**，主循环只调用 `guard.wrapExecute(def, input)`（下文统一用 `wrapExecute` 这个命名）。

---

## 步骤 1：定义工具风险等级与策略接口

创建 `src/permissions/types.ts`：

```typescript
export type RiskLevel = "read" | "write" | "command";

export interface PermissionContext {
  /** 异步询问用户（返回 Promise）；resolve true 表示允许 */
  confirm(message: string): Promise<boolean>;
}

export type ClassifyFn = (
  toolName: string,
  input: Record<string, unknown>
) => RiskLevel;
```

---

## 步骤 2：黑名单与分类逻辑

创建 `src/permissions/policy.ts`：

```typescript
import type { ClassifyFn, PermissionContext, RiskLevel } from "./types.js";

// 注意：本 Lab 的 run_shell 用 execFile 直接执行程序、不经过 shell，
// 所以重定向（>）、管道（|）、&& 都不会被解释；黑名单只匹配真正会执行的命令文本。
// 这是「字符串黑名单」的教学版：真实产品会做参数级 AST 分析（见 7.7），
// 单靠子串匹配总会有漏网写法，只能当第一道粗筛。
const COMMAND_BLACKLIST_PATTERNS: RegExp[] = [
  /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*|-[a-zA-Z]*f[a-zA-Z]*r[a-zA-Z]*|-r\s+-f|-f\s+-r|--recursive\s+--force|--force\s+--recursive)\b/i,
  /\brm\s+-[a-zA-Z]*r[a-zA-Z]*\s+\/(\s|$)/i, // 递归删除根目录
  /\bmkfs(\.\w+)?\b/i,
  /\bdd\s+if=.*of=\/dev\//i,
  /:\(\)\{\s*:\|:&\s*\};:/, // fork bomb 简例（需要 shell 才会执行，这里仅作字符串演示）
];

export function isBlacklistedCommand(cmd: string): string | null {
  const c = cmd.trim();
  for (const re of COMMAND_BLACKLIST_PATTERNS) {
    if (re.test(c)) return `黑名单命中: ${re.source}`;
  }
  return null;
}

/** 演示用分类：按工具名粗分；你可按 input 细化 */
export const classifyTool: ClassifyFn = (
  toolName: string,
  _input: Record<string, unknown>
): RiskLevel => {
  if (toolName === "read_file" || toolName === "list_directory") return "read";
  if (toolName === "run_shell") return "command";
  return "write";
};

export async function ensureAllowed(
  level: RiskLevel,
  toolName: string,
  input: Record<string, unknown>,
  ctx: PermissionContext
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (level === "read") return { ok: true };

  if (level === "command") {
    const cmd = String(input.command ?? input.cmd ?? "");
    const bl = isBlacklistedCommand(cmd);
    if (bl) return { ok: false, reason: bl };
    const ok = await ctx.confirm(
      `[命令执行] 是否允许运行?\n工具: ${toolName}\n命令: ${cmd}`
    );
    return ok ? { ok: true } : { ok: false, reason: "用户拒绝执行命令" };
  }

  // write 或其他
  const ok = await ctx.confirm(
    `[写操作] 是否允许工具 ${toolName} 修改系统状态?\n输入: ${JSON.stringify(
      input
    )}`
  );
  return ok ? { ok: true } : { ok: false, reason: "用户拒绝写操作" };
}
```

---

## 步骤 3：`PermissionGuard` 包装执行

创建 `src/permissions/guard.ts`：

```typescript
import type { ToolDefinition } from "../tools/types.js";
import type { PermissionContext } from "./types.js";
import { classifyTool, ensureAllowed } from "./policy.js";

export class PermissionGuard {
  constructor(private readonly ctx: PermissionContext) {}

  async wrapExecute(
    def: ToolDefinition,
    input: Record<string, unknown>
  ): Promise<string> {
    const level = classifyTool(def.name, input);
    const decision = await ensureAllowed(level, def.name, input, this.ctx);
    if (!decision.ok) return `[权限拒绝] ${decision.reason}`;
    return def.execute(input);
  }
}
```

---

## 步骤 4：演示用 `run_shell` 工具（可选但推荐）

创建 `src/tools/run-shell.ts`（**仅用于教学**，生产请用更严格的沙箱）：

```typescript
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ToolDefinition } from "./types.js";

const execFileAsync = promisify(execFile);

export function createRunShellTool(workspaceRoot: string): ToolDefinition {
  return {
    name: "run_shell",
    readOnly: false,
    description:
      "Run a single program with arguments (no shell). Dangerous; requires user confirmation and blacklist checks.",
    inputSchema: {
      type: "object",
      properties: {
        command: { type: "string", description: "Program and arguments, e.g. `echo hello`" },
      },
      required: ["command"],
    },
    async execute(input) {
      const command = String(input.command ?? "").trim();
      // 教学简化：按空白切分，不支持引号与转义。真实产品应做 shell 词法解析或 AST 分析（7.7）。
      const [bin, ...args] = command.split(/\s+/);
      if (!bin) throw new Error("empty command");
      const { stdout, stderr } = await execFileAsync(bin, args, {
        cwd: workspaceRoot, // 把执行目录锁在工作区内，与 Lab 2 的路径边界保持一致
        timeout: 10_000, // 10 秒超时，避免模型发起长跑命令
        maxBuffer: 1024 * 1024,
      });
      return (stdout || stderr || "(no output)").toString();
    },
  };
}
```

---

## 步骤 5：整合到主循环 `main.ts`

在 Lab 2 的 `runAgentTurn` 中，将执行段改为使用 `PermissionGuard`。下面给出**完整的 `src/main.ts`**（可直接替换 Lab 2 的 `src/main.ts`）。

```typescript
/**
 * Lab 3：带权限控制的 Agent Loop（替换 Lab 2 的 src/main.ts）
 * 依赖：Lab 2 的 src/tools/*、src/safe-path.ts；本 Lab 新增 src/permissions/* 与 src/tools/run-shell.ts
 */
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
import { createRunShellTool } from "./tools/run-shell.js";
import { PermissionGuard } from "./permissions/guard.js";

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";
const MAX_TURNS = 8;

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
  registry: ToolRegistry,
  guard: PermissionGuard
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
      const def = registry.get(u.name);
      let out: string;
      if (!def) {
        out = `Unknown tool: ${u.name}`;
      } else {
        try {
          const inputObj = (u.input ?? {}) as Record<string, unknown>;
          out = await guard.wrapExecute(def, inputObj);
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
  registry.register(createRunShellTool(workspace));
  const tools = registry.listDefinitions();

  const client = new Anthropic({ apiKey });
  const rl = readline.createInterface({ input, output });

  const guard = new PermissionGuard({
    async confirm(msg: string) {
      console.log("\n" + msg + "\n允许? [y/N]: ");
      const ans = (await rl.question("")).trim().toLowerCase();
      return ans === "y" || ans === "yes";
    },
  });

  const system =
    `你是一个简洁的编程助手。工作区根目录: ${workspace}。` +
    "读取文件与列目录可直接调用；执行命令前会请求用户确认。";
  const history: MessageParam[] = [];

  console.log("Lab3 Agent（带权限控制）已启动。exit/quit 退出。\n");
  while (true) {
    const line = (await rl.question("你: ")).trim();
    if (!line) continue;
    if (/^(exit|quit)$/i.test(line)) {
      rl.close();
      break;
    }
    history.push({ role: "user", content: line });
    await runAgentTurn(client, history, system, tools, registry, guard);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
```

与 Lab 2 相比的改动点：`workspace` 在这里显式声明并传给三个工具的工厂函数；`runAgentTurn` 增加 `guard` 参数，执行工具统一走 `guard.wrapExecute` 并捕获异常；`system` 仍作为独立参数；`MAX_TURNS = 8` 与 Lab 2 一致。

---

## 行为矩阵

| 工具 | 分类 | 黑名单 | 用户确认 |
|------|------|--------|----------|
| read_file | read | — | 否 |
| list_directory | read | — | 否 |
| run_shell | command | 是 | 是 |
| 未来 write_file | write | 可扩展 | 是 |

> **关于重定向**：本 Lab 的 `run_shell` 用 `execFile` 直接执行程序、**不经过 shell**，所以 `>`、`|`、`&&` 都不会被解释；命令行里写 `echo hi > x.txt` 只会把 `>`、`x.txt` 当成普通参数传给 `echo`。这是教学取舍：无 shell 更安全，但模型也不能一次串联多条命令。真实 Claude Code 的 `Bash` 工具经由 shell 执行，并配合 AST 分析与权限规则（见 7.7）。

---

## 测试用例建议

1. **读文件**：应无确认提示。  
2. **`run_shell` + `echo hello`**：应弹出确认，`y` 后成功。  
3. **`run_shell` + `rm -rf /`、`rm -fr /tmp/x`、`rm --recursive --force /tmp/x`**：应直接拒绝，无需确认（黑名单）。  
4. **`run_shell` + `cat /etc/hosts`**：会弹出确认——黑名单只是粗筛，不能代替沙箱与用户判断。  

---

## Mermaid：与模型交互时的拒绝路径

```mermaid
sequenceDiagram
  participant M as Model
  participant L as Loop
  participant G as PermissionGuard
  participant U as User

  M->>L: tool_use(run_shell)
  L->>G: wrapExecute
  G->>G: blacklist?
  alt 命中黑名单
    G-->>L: tool_result(拒绝原因)
  else 需确认
    G->>U: 打印提示
    U-->>G: y/n
    G-->>L: 执行或拒绝字符串
  end
  L->>M: 下一轮 messages
```

---

## 设计取舍

- **为何不把黑名单放在模型侧？** 模型可被诱导；**执行前硬编码策略**更可靠。  
- **为何读操作不确认？** 降低摩擦；若工作区含密钥文件，应改为「敏感路径二次确认」（扩展练习）。本 Lab 的 `read_file` 已先拒绝隐藏文件作为兜底（见 Lab 2）。
- **为何黑名单只是第一道防线？** 字符串匹配天生可被等价写法绕过（`rm -fr`、`/bin/rm`、脚本封装……）；真实系统会把「规则匹配 → 工具特定检查 → 分类器 → 用户确认」串成多层（见 7.6），并在隔离容器里叠加 OS 沙箱（7.8）。

---

## 在 Claude Code 中对应什么

| 本 Lab | Claude Code（见正文） |
|---|---|
| `classifyTool`（read / write / command） | 工具风险分类与工具特定检查；第 7 篇 7.6 的评估流程 |
| `ensureAllowed` + `PermissionContext.confirm` | `default` 模式逐条询问；真实提示是选项菜单（`Yes` / `Yes, and don't ask again…` / `No, and tell Claude what to do differently`），不是 y/n |
| `COMMAND_BLACKLIST_PATTERNS` | 7.7 的 Bash AST 分析与 `permissions.deny` 规则；官方没有内置「全局禁用 curl/wget」，但可按组织策略自定义 deny |
| 读操作自动通过 | 工作目录内 `Read` 通常不询问；`acceptEdits` 还会自动允许常见文件系统命令（7.2–7.3） |
| `cwd` + `timeout` + 无 shell 的 `execFile` | 7.8 的沙箱执行（macOS Seatbelt / Linux bubblewrap）与 `Bash` 工具超时；沙箱默认关闭，需 `/sandbox` 开启 |

> 说明：Claude Code 当前交互式终端的默认起始模式是 `auto`（v2.1.283+），由后台分类器做安全检查；本 Lab 的「全部询问/黑名单」更接近 `default` 模式的简化模型。详见 7.2–7.6。

---

## 下一 Lab

[Lab 4：流式响应](./04-streaming.md) 将把 `messages.create` 改为流式 API，实现终端逐 token 输出。
