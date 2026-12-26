# 6.12 实践 — 构建自定义工具（步骤指南）

> **前置阅读**：[6.2 Tool 接口](./02-tool-interface.md) · [6.3 治理流水线](./03-governance-pipeline.md) · [6.10 Fail-closed](./10-fail-closed.md)

> **口径说明**：本节是**教学/工程实践**：`defineTool`、`ToolRegistry`、`prompt.ts` 与 `InvoiceTotal` 都是本书自拟的示意，用于演示「契约 → 实现 → 安全位 → 治理」的完整流程，不是 Claude Code 的公开扩展 API。Claude Code 本体不提供把自定义内置工具注册进主循环的公开接口——扩展点请用 **MCP、Skills、Plugins 与 Hooks**（见第 14、16 篇）。下文的路径校验、导入与测试已按可直接编译/运行的目标修订。

---

## 学习目标

完成本节学习后，你应该能够：

1. **按步骤** 从零实现一个宿主可加载的自定义工具：目录结构、Schema、`call`、注册。
2. **编写** 配套的 `prompt` 模块，让模型**稳定**选对工具并填对参数。
3. **接入** PreToolUse / 权限策略，演示**拦截**与**参数改写**。
4. **选择** 正确的 `isReadOnly` / `isConcurrencySafe` 默认与覆盖条件。
5. **验证** 输入输出 Zod 校验与**遥测**字段是否齐全。

---

## 生活类比：定制专用印章

自定义工具像**刻一枚法务专用章**：要有**印模尺寸**（Schema）、**用印流程**（治理流水线）、**谁能盖**（权限）、**盖完留底**（遥测）。刻完还要给文员一张**「何时盖此章」**的便签（`prompt.ts`），否则章会被盖在无关合同上。

---

## 步骤总览（表）

| 步号 | 步骤 | 产出 |
|------|------|------|
| 1 | 定义能力与边界 | 一句话 spec |
| 2 | 设计入参出参 Zod | `Input` / `Output` schema |
| 3 | 实现 `call`（无模型依赖） | 可含文件 I/O 的实现 |
| 4 | `defineTool` 包装安全位 | fail-closed 元数据 |
| 5 | 编写 `prompt` 模块 | whenToUse + tips |
| 6 | 注册到 Registry | 名称唯一 |
| 7 | 接 Hook / 权限 | 风险分级 |
| 8 | 单元测试 + 契约测试 | `safeParse` 用例 |
| 9 | 遥测与文档字符串 | 运维可观测 |
| 10 | 灰度发布 | 特性开关 |

---

## 步骤 1：规格示例

**工具名**：`InvoiceTotal`（**示意的自定义工具名**，代表一个宿主自建工具）

**做什么**：给定本地 JSON 路径，汇总 `items[].amount` 返回总和与币种。

**不做什么**：不访问网络；不修改文件。

→ 可得：`isReadOnly: true`（只读文件）；`isConcurrencySafe: true` 仅在「文件在调用期间不被外部修改」的前提下成立，否则应标 `false`（见 6.10）。

---

## 步骤 2–3：Schema 与实现

```typescript
// tools/InvoiceTotal/invoice-total.ts
import { z } from "zod";
import fs from "node:fs/promises";

export const InvoiceTotalInput = z.object({
  path: z.string().min(1),
  currency: z.string().length(3).optional(),
});

export const InvoiceTotalOutput = z.object({
  total: z.number(),
  currency: z.string(),
  itemCount: z.number().int().nonnegative(),
});

export type In = z.infer<typeof InvoiceTotalInput>;
export type Out = z.infer<typeof InvoiceTotalOutput>;

export async function invoiceTotalCall(input: In): Promise<Out> {
  const raw = await fs.readFile(input.path, "utf8");
  let data: { items?: Array<{ amount: number; currency?: string }> };
  try {
    data = JSON.parse(raw);
  } catch (e) {
    throw new Error(`InvoiceTotal: 无法解析 JSON：${(e as Error).message}`);
  }
  const items = data.items ?? [];
  const currency = input.currency ?? items[0]?.currency ?? "USD";
  const total = items.reduce((s, it) => s + it.amount, 0);
  return { total, currency, itemCount: items.length };
}
```

---

## 步骤 4：defineTool 包装（与 6.10 同一签名）

```typescript
// tools/InvoiceTotal/tool.ts
import path from "node:path";
import fs from "node:fs/promises";
import { defineTool } from "./define-tool"; // 6.10 的工厂函数（含 SafetyFlags）
import { InvoiceTotalInput, InvoiceTotalOutput, invoiceTotalCall } from "./invoice-total";

const BLOCKED_BASENAME = /^(\.env(\..+)?|.*\.(pem|key|p12))$/i;

export const invoiceTotalTool = defineTool({
  name: "InvoiceTotal",
  description: "汇总仓库内发票 JSON 的金额",
  isReadOnly: true,
  isConcurrencySafe: true,
  inputSchema: InvoiceTotalInput,
  outputSchema: InvoiceTotalOutput,
  call: invoiceTotalCall,
  validateInput: async (input, ctx) => {
    // 1) 先把仓库根与目标都 realpath，处理符号链接；2) 用 path.relative 判断包含关系
    const repoRoot = await fs.realpath(ctx.repoRoot);
    const resolved = await fs.realpath(path.resolve(repoRoot, input.path)).catch(() => null);
    if (resolved === null) {
      return { ok: false, reason: "文件不存在，或路径无法解析" };
    }
    const rel = path.relative(repoRoot, resolved);
    // 注意：不要用 resolved.startsWith(repoRoot)——/repo-evil 能骗过 /repo 前缀检查
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      return { ok: false, reason: "路径必须在仓库内（含符号链接解析后）" };
    }
    if (BLOCKED_BASENAME.test(path.basename(resolved))) {
      return { ok: false, reason: "拒绝读取 .env 或密钥类文件" };
    }
    return { ok: true };
  },
});
```

> **为什么不用 `startsWith`**：`"/repo-evil/x".startsWith("/repo")` 为 `true`；大小写不敏感文件系统与符号链接还会带来更多绕过。`path.relative` + `fs.realpath` 是更稳妥的组合。

---

## 步骤 5：prompt 模块（教学示意）

> 社区还原称工具目录下会有 `prompt.ts` 这类模块（见 6.11，未经官方确认）；下面是本书自拟的形态。

```typescript
// tools/InvoiceTotal/prompt.ts
export default {
  whenToUse:
    "当用户给出仓库内发票 JSON 路径并需要汇总金额时使用；不要用于任意二进制文件。",
  tips: [
    "path 使用相对仓库根路径",
    "若多币种需先在业务层规范，本工具仅做简单默认",
  ],
  antiPatterns: ["不要用本工具读取 .env 或密钥文件（validateInput 会拒绝）"],
};
```

---

## 步骤 6：注册（教学示意）

```typescript
// registry 为宿主自建的注册表（教学示意）
const registry = new ToolRegistry();
registry.register(invoiceTotalTool);
```

---

## 步骤 7：Hook 示例（PreToolUse 官方输出形态）

```typescript
// 教学示意：按官方 PreToolUse 输出协议（hookSpecificOutput.permissionDecision，见第 16 篇）
hooks.preToolUse = async ({ tool_name, tool_input }) => {
  if (tool_name === "InvoiceTotal") {
    const p = (tool_input as { path?: string }).path ?? "";
    if (/\.(pem|key)$/i.test(p) || p.includes(".ssh/")) {
      return {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason: "敏感扩展名/路径",
        },
      };
    }
  }
  return {}; // 不表态，交回权限规则
};
```

---

## Mermaid：自定义工具生命周期

```mermaid
flowchart TD
  SPEC["1规格"]
  ZOD["2Zod契约"]
  IMPL["3call实现"]
  SAFE["4安全位"]
  PR["5prompt模块"]
  REG["6注册"]
  GOV["7治理接入"]
  TST["8测试"]
  SPEC --> ZOD
  ZOD --> IMPL
  IMPL --> SAFE
  SAFE --> PR
  PR --> REG
  REG --> GOV
  GOV --> TST
```

```mermaid
sequenceDiagram
  participant D as 开发者
  participant R as Registry
  participant G as 治理层
  participant M as 模型
  D->>R: register自定义工具
  R->>G: 暴露name与schema
  M->>G: tool_call
  G->>G: Schema加validateInput
  G->>R: call
  R-->>G: output
  G-->>M: 结构化结果
```

---

## 步骤 8：测试清单（表）

| 用例 | 期望 |
|------|------|
| 缺字段 | Zod 失败 |
| 路径穿越（`../../../etc/passwd`） | validateInput 失败 |
| 前缀兄弟目录（`../repo-evil/invoice.json`） | validateInput 失败 |
| 符号链接指向仓库外 | validateInput 失败 |
| `sub/.env`（仓库内但属密钥文件） | validateInput 失败 |
| 超大 JSON | 可另加限额 |
| 并发两次 | 结果稳定（前提：文件不被外部修改） |

```typescript
// 教学示意：测试辅助函数（把 Schema 校验与 validateInput 串起来）
import { InvoiceTotalInput } from "./tools/InvoiceTotal/invoice-total";
import { invoiceTotalTool } from "./tools/InvoiceTotal/tool";

const repoRoot = process.env.TEST_REPO_ROOT ?? "/tmp/demo-repo";

async function runValidate(tool: typeof invoiceTotalTool, input: unknown) {
  const parsed = InvoiceTotalInput.safeParse(input);
  if (!parsed.success) return { ok: false, reason: parsed.error.message };
  return tool.validateInput
    ? tool.validateInput(parsed.data, { repoRoot })
    : { ok: true };
}

test("InvoiceTotal rejects traversal", async () => {
  expect((await runValidate(invoiceTotalTool, { path: "../../../etc/passwd" })).ok).toBe(false);
});

test("InvoiceTotal rejects prefix-sibling path", async () => {
  // 准备夹具：repoRoot 为 /tmp/demo-repo，兄弟目录 /tmp/demo-repo-evil 下放一份 invoice.json
  expect((await runValidate(invoiceTotalTool, { path: "../demo-repo-evil/invoice.json" })).ok).toBe(false);
});
```

---

## 步骤 9：遥测（教学示意）

```typescript
function withTelemetry(tool: typeof invoiceTotalTool) {
  return async (input: Parameters<typeof tool.call>[0]) => {
    const started = Date.now();
    const output = await tool.call(input, {});
    emitTelemetry({
      tool: tool.name,
      itemCount: (output as { itemCount?: number }).itemCount,
      durationMs: Date.now() - started,
    });
    return output;
  };
}
```

---

## 步骤 10：灰度

| 手段 | 说明 |
|------|------|
| 特性开关 | 仅内测 workspace |
| 配额 | 每会话 N 次 |
| 影子模式 | 执行但结果不返回模型，只记录 diff |

---

## 进阶：复用治理流水线

自定义工具**禁止**绕过统一入口；即使内部调用也应走：

`parse → schema → validateInput → hooks → authorize → call → telemetry → post`。

---

## 与 MCP 的对比

| 维度 | 宿主内自定义 | MCP 插件 |
|------|--------------|----------|
| 信任 | 高 | 低 |
| 部署 | 随版本发布 | 独立进程 |
| 默认安全位 | 仍建议保守 | 必须保守 |

---

## 常见反模式

| 反模式 | 后果 |
|--------|------|
| 用 `startsWith` 做路径前缀校验 | 同前缀兄弟目录、符号链接绕过 |
| call 内直接 `fetch` 无策略 | SSRF |
| 无 output 校验 | 静默错误 |
| prompt 与实现不一致 | 模型误用 |
| 把 `defineTool` / `prompt.ts` 当成 Claude Code 官方 API | 无法在真实产品里注册 |

---

## 小结

- **自定义工具** = **契约（Zod）** + **实现（call）** + **安全位** + **模型说明（prompt）** + **治理注册**。
- **测试**应覆盖 **Schema**、**路径规则**（穿越 / 前缀 / 符号链接 / 敏感文件）、**Hook**。
- **发布**用特性开关与遥测闭环。

---

## 自测题

1. 若工具只读但依赖进程全局缓存，并发安全位应如何标？
2. `validateInput` 与 Zod 的边界应如何划分？
3. 如何把自定义工具纳入 ToolSearch 索引？

**上一节**：[6.11 延迟加载](./11-lazy-loading.md) · **返回**：[6.1 全景](./index.md)
