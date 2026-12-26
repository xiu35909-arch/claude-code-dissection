# 16.2 PreToolUse — 最强大的 Hook：allow / deny / ask 与 updatedInput

> **版本与来源**：本部分架构描述基于 2026-03 公开流传的 Claude Code v2.1.88 快照的社区还原与分析，未经 Anthropic 官方确认；涉及产品行为处已按 2026-12 官方文档核对（https://code.claude.com/docs/en/hooks）。本书为非官方独立读本。
>
> **导航**：[← 16.1 总览](./index.md) · [16.3 Skills →](./03-skills.md)

---

## 学习目标

完成本节学习后，你应该能够：

1. **解释** `PreToolUse` 在 Hook 事件中的特殊地位：每次工具调用**执行前**都会触发，可在权限流程之前给出 `allow` / `deny` / `ask` / `defer` 决策。
2. **使用** 官方决策语义：`hookSpecificOutput.permissionDecision`（`allow` / `deny` / `ask` / `defer`）+ `updatedInput`（改写同一工具入参）+ exit 2（阻断）。
3. **编写** matcher 规则以匹配内置工具与 **MCP 工具名** `mcp__server__tool`（server 与 tool 名可含下划线）。
4. **复述** 处理管线：**事件触发 → 收集 Hooks → matcher 过滤 → 并行执行 handler → 决策合并**。
5. **识别** 与权限系统、`PermissionRequest` 事件的协作与边界，并明确 **Hook 不能更换工具名**。

---

## 生活类比：海关开箱权

普通 Hooks 像「**监控摄像头**」——记录发生了什么。  
**PreToolUse** 像海关关员手里的「**退运章**」「**复核牌**」与「**改单笔**」：

- **deny**：整箱货物不准入境（该次工具调用直接作废，原因退回给模型）。
- **allow**：单据齐全，放行（透传模型生成的调用，跳过询问）。
- **ask**：请货主到场复核（弹出权限确认）。
- **updatedInput**：箱单写错了货值，关员**当场划线更正**后放行——只能改**同一件行李**的申报参数，不能把它换成另一件行李（不能更换工具名）。

没有这一环，事后审计只能「追责」，难以「止损」。

---

## 决策语义对照表

| 决策（`hookSpecificOutput.permissionDecision`） | 对执行器影响 | 对模型可见性 | 典型场景 |
|------|----------------|----------------|----------|
| `allow` | 跳过权限询问，按（改写后的）入参执行 | 原因仅写入 debug 日志 | 白名单命令、只读查询 |
| `deny`（或 exit 2） | **不执行** | 返回拒绝原因 | `rm -rf /`、未授权域名 |
| `ask` | 弹出权限确认，并把 Hook 来源标为 `[settings]` / `[plugin:<name>]` / `[skill]` | 用户可见原因 | 风险评分处于灰区 |
| `defer` | 不执行，结束本轮；仅用于 `-p` + SDK/宿主集成，之后可恢复 | `stop_reason: "tool_deferred"` | 无终端可回答 `AskUserQuestion` |
| `updatedInput`（配合 allow/ask） | 用返回对象**整体替换**入参后再评估权限并执行 | 可记录 diff | 规范化路径、收紧超时 |
| 无决策（exit 0 且无输出） | 走正常权限流程 | — | 默认路径 |

> 多个 PreToolUse Hook 返回不同决策时，优先级为 **`deny` > `defer` > `ask` > `allow`**；exit 2 与 `deny` 等效。deny/ask 规则仍然独立评估，Hook 不能绕过它们。

---

## MCP 工具名匹配

| 形式 | 示例 | 说明 |
|------|------|------|
| 内置工具 | `Bash`、`Read`、`Edit`、`Write` | 单个 PascalCase 工具名（官方名） |
| MCP 规范 | `mcp__github__create_issue` | `mcp__<server>__<tool>`，两段名都可含下划线 |
| 正则要点 | `^mcp__` | 批量策略：所有 MCP 先审；匹配某服务器全部工具写 `mcp__<server>__.*` |
| 插件自带 MCP | `mcp__plugin_<plugin>_<server>__<tool>` | server 段带插件名前缀，裸 server 名的 matcher 不会命中 |

**matcher 求值规则（官方 2026-12）**：

- 省略、空字符串或 `"*"`：匹配**全部**工具（不是跳过）。
- 只含字母、数字、`_`、`-`、空格、`,`、`|`：按精确字符串（可用 `|` 或 `,` 分隔多个）匹配，如 `Bash`、`Edit|Write`。
- 含其它任何字符：按 **JavaScript 正则**（未锚定）匹配，如 `^Edit$`、`mcp__memory__.*`。注意 `mcp__memory` 只含精确字符，会被当成精确字符串而匹配不到任何工具。

---

## Mermaid：PreToolUse 决策流

```mermaid
flowchart TD
  Req["模型发起 tool_call(name, args)"] --> Pre["触发 PreToolUse"]
  Pre --> Col["收集事件为 PreToolUse 的 hooks"]
  Col --> Mat["matcher 过滤（省略/* = 全部）"]
  Mat --> Loop["并行执行匹配的 handler"]
  Loop --> CB["读取退出码与 stdout JSON"]
  CB --> Mer["聚合：deny > defer > ask > allow；exit 2 = deny"]
  Mer -->|deny| Stop["不执行工具，把原因返回模型"]
  Mer -->|ask| Ask["弹出权限确认"]
  Mer -->|defer| Def["结束本轮，待 -p 调用方恢复"]
  Mer -->|allow + updatedInput| Edit["以替换后的入参执行工具"]
  Mer -->|allow / 无决策| Run["按原入参进入正常权限流程并执行"]
```

---

## Mermaid：updatedInput 与参数改写

```mermaid
sequenceDiagram
  participant M as Model
  participant T as ToolRuntime
  participant H as PreToolUseHook
  M->>T: tool_call(name, args)
  T->>H: stdin JSON（tool_name, tool_input, cwd, session_id…）
  alt 改写后放行
    H->>T: exit 0 + {permissionDecision: allow, updatedInput: {...}}
    T->>T: 用 updatedInput 整体替换入参（含未改字段）
    T-->>M: tool_result
  else 拒绝
    H->>T: exit 2 或 {permissionDecision: deny, permissionDecisionReason}
    T-->>M: 拒绝原因（不执行）
  else 请用户确认
    H->>T: {permissionDecision: ask, permissionDecisionReason}
    T->>T: 弹出权限确认
  end
```

---

## 设计示意：matcher 与 MCP 判定

```typescript
// 设计示意（非源码）：与官方文档一致的 matcher 求值语义
const EXACT_CHARSET = /^[A-Za-z0-9_\- ,|]+$/;

export function matchesToolName(matcher: string | undefined, toolName: string): boolean {
  if (matcher === undefined || matcher === '' || matcher === '*') return true;
  if (EXACT_CHARSET.test(matcher)) {
    return matcher.split(/[|,]/).map((s) => s.trim()).includes(toolName);
  }
  // 正则路径：未锚定，test 命中任意位置即真
  return new RegExp(matcher).test(toolName);
}

// MCP 工具名形如 mcp__<server>__<tool>；server 与 tool 名都可含下划线
export const MCP_TOOL_PATTERN = /^mcp__.+__.+/;
// 匹配某台服务器的全部工具：matcher = "mcp__memory__.*"
```

```typescript
// 设计示意（非源码）：官方 PreToolUse JSON 输出协议与决策合并
export type PermissionDecision = 'allow' | 'deny' | 'ask' | 'defer';

export interface PreToolUseOutput {
  hookSpecificOutput: {
    hookEventName: 'PreToolUse';
    permissionDecision?: PermissionDecision;
    permissionDecisionReason?: string;
    updatedInput?: Record<string, unknown>; // 整体替换入参，需带齐未修改字段
    additionalContext?: string;
  };
}

const PRECEDENCE: Record<PermissionDecision, number> = {
  allow: 0,
  ask: 1,
  defer: 2,
  deny: 3,
};

export function mergePreToolUse(outputs: PreToolUseOutput[]): PreToolUseOutput | undefined {
  const decided = outputs
    .filter((o) => o.hookSpecificOutput.permissionDecision)
    .sort(
      (a, b) =>
        PRECEDENCE[b.hookSpecificOutput.permissionDecision!] -
        PRECEDENCE[a.hookSpecificOutput.permissionDecision!]
    );
  return decided[0]; // deny 优先；同优先级取先返回者
}
```

> **不能更换工具名**：Hook 没有「把 Bash 重定向到另一个工具」的字段。`updatedInput` 只改写**当前工具**的入参；要阻止某工具，用 `deny`/exit 2，或在 `permissions.deny` 里写规则。官方文档也未定义多个 Hook 的 `updatedInput` 依次叠加——多步改写请放进同一个脚本。

---

## 最小可用示例：`.claude/settings.json`

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "mcp__.*",
        "hooks": [
          {
            "type": "command",
            "command": "${CLAUDE_PROJECT_DIR}/.claude/hooks/audit-mcp.sh",
            "timeout": 60
          }
        ]
      }
    ]
  }
}
```

配套脚本（改造自官方 hooks 文档示例，保存到 `.claude/hooks/block-rm.sh` 后执行 `chmod +x`）：

```bash
#!/bin/bash
# Deny Bash calls containing rm -rf; read hook JSON from stdin.
COMMAND=$(jq -er '.tool_input.command // ""') || {
  echo '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"Hook could not read its input"}}'
  exit 0
}
if echo "$COMMAND" | grep -q 'rm -rf'; then
  jq -n '{
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: "Destructive command blocked by hook"
    }
  }'
else
  exit 0  # 无决策：走正常权限流程
fi
```

验证：在交互会话中运行 `/hooks` 查看已注册 Hook；用 `claude --debug` 看匹配与执行日志。

---

## deny vs PermissionRequest

| 维度 | PreToolUse `deny` / exit 2 | PermissionRequest Hook |
|------|------------------|-------------------------|
| 时机 | **每次**工具调用执行前都会运行（无论是否需要权限） | 仅在 Claude Code 即将向你请求权限时运行 |
| 输出字段 | `hookSpecificOutput.permissionDecision` + `permissionDecisionReason` | `hookSpecificOutput.decision.behavior: "allow" \| "deny"`，可附带 `updatedInput` / `updatedPermissions` |
| 用户感知 | 不弹窗，直接向模型返回拒绝原因 | 可代替用户批准或拒绝；批准时可顺手写 allow 规则 |
| 适合 | 硬规则（黑名单）、自动化放行 | 策略引擎（风险评分）、自动审批 |

> 二者都不对 `EndConversation` 触发。权限系统的 deny/ask 规则始终生效，Hook 的 `allow` 不能批准被 deny 规则拒绝的调用。

---

## 五类 Hook handler 权衡

| 类型（`type`） | 交互方式 | 优点 | 风险 / 成本 |
|------|------|------|------|
| `command` | stdin JSON → 退出码 + stdout | 与现有脚本生态集成，可本地测试 | 注入、超时、可移植性；默认 600 秒超时 |
| `http` | 把同一 JSON POST 到 URL，响应体用同一 JSON 输出格式 | 中心化策略服务 | 网络故障、SSRF 防护；可配 `allowedHttpHookUrls` 白名单 |
| `mcp_tool` | 调用已配置 MCP 服务器上的工具 | 复用已有服务 | 依赖 MCP 连接；`onFailure` 需 v2.1.328+ |
| `prompt` | 单轮模型判断，返回 JSON 决策 | 灵活语义判断 | Token 成本、延迟、非确定性 |
| `agent` | 子代理（可用 Read/Grep/Glob 等查证） | 能做证据核验 | 实验性、较慢 |

---

## 合并策略与优先级

| 规则 | 说明 |
|------|------|
| 并行执行 | 同一事件匹配的 hooks **并行**运行；超过 12 个 prompt/agent hook 时其余排队 |
| 决策优先级 | 多个 PreToolUse 决策按 `deny` > `defer` > `ask` > `allow` 合并；exit 2 等同 deny |
| `if` 细筛 | 单条 handler 可用权限规则语法（如 `"Bash(git *)"`、`"Edit(*.ts)"`）再过滤；在不支持 `if` 的事件上，带 `if` 的 Hook 不会运行 |
| `updatedInput` | 整体替换入参；不要假设多个 Hook 的改写会依次叠加 |
| 去重 | 同一 handler 在多个设置文件重复定义只运行一次；插件的副本单独计 |
| 顺序 | 没有 `priority` 字段；需要严格顺序时，把逻辑放进同一个脚本或利用 `if` 拆分场景 |

---

## 测试矩阵（节选）

| 用例 | 输入工具名 | 期望 |
|------|------------|------|
| A | `Bash` + `rm -rf` | exit 2 或 `permissionDecision: "deny"` |
| B | `mcp__github__create_issue` | 正则 `^mcp__.+__.+/` 可命中；可经 `updatedInput` 去掉字段 |
| C | `Read` 路径穿越 | deny，或用 `updatedInput` 规范化路径 |
| D | 无 matcher 的 Hook | 匹配**全部**工具，每次工具调用都触发（不是跳过） |
| E | `Bash` 返回 `allow` + `updatedInput` | 用改写后的入参执行并跳过询问；工具名不变 |
| F | matcher 写成 `mcp__memory` | 精确匹配，打不中 `mcp__memory__*`；应写 `mcp__memory__.*` |

---

## 性能与超时

| 实践 | 建议 |
|------|------|
| 超时 | command/http/mcp_tool 默认 600 秒，prompt 30 秒，agent 60 秒；按 Hook 用 `timeout` 调低。`UserPromptSubmit` 等为 30 秒；`SessionEnd` 共享 1.5 秒预算 |
| 并行 | 匹配的 hooks 并行执行，互不阻塞；不要指望用 A Hook 去「串行压住」B Hook |
| 缩小命中 | 用 matcher 正则 + `if` 权限规则减少无谓调用 |
| 静默放行 | exit 0 且无输出 = 不决策，走正常权限流程，开销最小 |
| 超时后果 | PreToolUse 超时默认**不**阻断调用；策略型 Hook 设 `"onFailure": "block"`（v2.1.295+） |
| 缓存 | 对重复工具名/命令的策略判断可做进程内 LRU（工程优化，不是官方字段） |

---

## 常见问题 FAQ

| 问题 | 回答方向 |
|------|----------|
| modify 能换工具名吗？ | 不能。Hook 只能改写**同一工具**的 `updatedInput` 或返回 `allow`/`deny`/`ask`；要禁止某工具请用 `permissions.deny` 或 `deny`。 |
| MCP 名大小写？ | 工具名大小写敏感，matcher 写工具全名；含正则字符时按未锚定正则处理，建议用 `^...$` 锚定。 |
| 与 Skills 冲突？ | Skills 偏提示与临时预授权；PreToolUse 是硬治理，两者叠加。 |
| exit 1 会阻断吗？ | 不会（除非 `onFailure: "block"`）；要阻断用 exit 2 或返回 `deny`。 |

---

## 小结

- **PreToolUse** 是 `allow` / `deny` / `ask` / `defer` + `updatedInput` 的决策器，位于工具真正执行之前；**不能更换工具名**。
- **MCP** 工具名 **`mcp__server__tool`**（字段可含下划线）是编写跨服务器策略的关键把手；匹配整台服务器用 `mcp__<server>__.*`。
- 管线记住八字：**收集 → 过滤 → 并行执行 → 合并**。

---

## 课后自测

1. 写一条正则：匹配任意 MCP 工具但排除 `mcp__internal__debug`。
2. 解释为何 `deny` 应优先于 `allow` 合并，以及 exit 2 等价于哪种决策。
3. 设计一个 HTTP hook 的请求/响应 JSON 字段（请求即 hook input，响应使用同一 JSON 输出格式）。

---

**上一节**：[16.1 总览](./index.md)  
**下一节**：[16.3 Skills](./03-skills.md)
