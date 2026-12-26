# 16.8 综合演练 — 从 Hooks 到 Tool Search 的端到端配置

> **版本与来源**：本部分架构描述基于 2026-03 公开流传的 Claude Code v2.1.88 快照的社区还原与分析，未经 Anthropic 官方确认；涉及产品行为处已按 2026-12 官方文档核对（https://code.claude.com/docs/en/hooks 、https://code.claude.com/docs/en/skills 、https://code.claude.com/docs/en/plugins 、https://code.claude.com/docs/en/mcp）。本书为非官方独立读本。
>
> **导航**：[← 16.7 defer_loading](./07-defer-loading.md) · [返回 16.1](./index.md)

---

## 学习目标

完成本节学习后，你应该能够：

1. **整合** 本部分知识点：在同一示例项目 `payments-service` 中同时配置 **PreToolUse Hook**、**Skill**、**Plugin 命令**、**MCP** 与 **MCP Tool Search**。
2. **演练** 一次完整会话：**SessionStart → 用户提交 → MCP 连接 / Tool Search → Skill 加载 → 模型发起 MCP 工具 → PreToolUse 审计/拦截 → PostToolUse 记录 → SessionEnd 清理**。
3. **输出** 可交付团队的**验证命令**、**上线检查清单**与**回滚策略**。
4. **复盘** 上下文 Token、延迟、安全三者的权衡决策。

---

## 生活类比：支付团队的值班室

把这次演练想象成**支付团队的值班室**：

- **MCP（Jira）** 是**外部工单系统**：连着它就能查单、建单，但它只听「值班手册」与「值班长」的。
- **Skill（payments-regression）** 是值班手册里的「**支付回归排查 SOP**」。
- **Plugin `/payments-plugin:triage`** 是墙上的**高优先级工单授权按钮**：只能值班人员亲手按（`disable-model-invocation`），按下后留下授权标记。
- **PreToolUse Hook** 是**值班长在提交前最后一眼**：发现没有授权标记的高优先级工单立刻 **deny**。
- **MCP Tool Search** 是**资料柜**：不把 Jira 所有字段说明书摊在桌上，模型需要时再检索取出。

---

## 演练场景设定

| 要素 | 取值 |
|------|------|
| 仓库 | `payments-service` monorepo |
| MCP | `jira`（stdio；工具 `mcp__jira__create_ticket` 等） |
| Skill | `.claude/skills/payments-regression/SKILL.md` |
| Plugin | `payments-plugin`，命令 `/payments-plugin:triage` |
| 风险 | 禁止模型自动建**高优先级**工单：必须先由用户运行 `/payments-plugin:triage` |
| 合规 | 所有 MCP 调用写审计日志 |
| 延迟加载 | 默认 MCP tool search；Jira 工具按需发现 |

---

## Mermaid：端到端序列（综合）

```mermaid
sequenceDiagram
  participant U as User
  participant S as SessionStart Hook
  participant M as MCP Jira
  participant L as LLM
  participant K as Skill
  participant P as PreToolUse Hook
  participant T as ToolRuntime
  participant Q as PostToolUse Hook
  participant Z as SessionEnd Hook
  U->>S: 打开会话
  S->>M: 记录 MCP 配置与审计环境
  M-->>L: 工具名 + server instructions 进入上下文
  U->>K: 描述「支付回归缺陷」
  K->>L: 加载 payments-regression 正文
  L->>L: 调用 ToolSearch 发现 jira 工具
  L->>P: tool_call mcp__jira__create_ticket(priority=High)
  P-->>L: deny（需先由用户运行 /payments-plugin:triage 授权）
  U->>K: 运行 /payments-plugin:triage PAY-123（生成授权标记）
  L->>P: 再次 create_ticket(priority=High)
  P->>T: allow
  T-->>L: ticket id
  T->>Q: 写审计日志
  U->>Z: /exit
  Z->>Z: 清理授权标记与缓存
```

---

## Mermaid：组件依赖图

```mermaid
flowchart TB
  H1["Hooks: SessionStart / PreToolUse / PostToolUse / SessionEnd"]
  SK["Skill: payments-regression"]
  PL["Plugin: /payments-plugin:triage"]
  MCP["MCP: jira"]
  TS["Tool Search: 按需展开 Jira 工具定义"]
  H1 --> TR["ToolRuntime"]
  SK --> CTX["Context Composer"]
  PL --> CTX
  MCP --> CTX
  TS --> TR
```

---

## 配置蓝图：可直接落盘的真实文件

目录布局：

```text
payments-service/
  .claude/
    settings.json
    skills/
      payments-regression/
        SKILL.md
    hooks/
      jira-guard.sh
      audit-log.sh
      bootstrap-audit.sh
      teardown-cache.sh
  plugins/
    payments-plugin/
      .claude-plugin/
        plugin.json
      commands/
        triage.md
  .mcp.json
```

### 1. `.claude/settings.json`

```json
{
  "permissions": {
    "allow": ["mcp__jira__get_issue", "mcp__jira__search_issues"],
    "deny": ["Bash(curl *)"]
  },
  "hooks": {
    "SessionStart": [
      {
        "matcher": "startup|resume",
        "hooks": [
          {
            "type": "command",
            "command": "${CLAUDE_PROJECT_DIR}/.claude/hooks/bootstrap-audit.sh",
            "timeout": 30
          }
        ]
      }
    ],
    "PreToolUse": [
      {
        "matcher": "mcp__jira__.*",
        "hooks": [
          {
            "type": "command",
            "command": "${CLAUDE_PROJECT_DIR}/.claude/hooks/jira-guard.sh",
            "timeout": 30
          }
        ]
      }
    ],
    "PostToolUse": [
      {
        "matcher": "mcp__.*",
        "hooks": [
          {
            "type": "command",
            "command": "${CLAUDE_PROJECT_DIR}/.claude/hooks/audit-log.sh",
            "timeout": 30
          }
        ]
      }
    ],
    "SessionEnd": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "${CLAUDE_PROJECT_DIR}/.claude/hooks/teardown-cache.sh",
            "timeout": 5
          }
        ]
      }
    ]
  }
}
```

> 说明：`matcher` 含 `.` 与 `*` 时按正则处理，`mcp__jira__.*` 只匹配带正则字符的写法；写 `mcp__jira__` 会被当成精确字符串而匹配不到任何工具。`SessionEnd` 默认共享 1.5 秒预算，故脚本要轻；它支持按退出原因设置 matcher（`clear` / `resume` / `logout` / `prompt_input_exit` / `other`），这里省略即匹配全部。`permissions.deny` 里的 `Bash(curl *)` 只是「若组织要禁止外网 curl」的示例，**不是** Claude Code 的内置默认规则。

### 2. Hook 脚本

```bash
#!/bin/bash
# .claude/hooks/jira-guard.sh — 高优先级工单需用户先运行 /payments-plugin:triage
input=$(cat)
tool=$(jq -r '.tool_name // ""' <<<"$input")
priority=$(jq -r '.tool_input.priority // ""' <<<"$input")

if [[ "$tool" == "mcp__jira__create_ticket" && "$priority" =~ ^(High|Highest|Critical)$ ]]; then
  if [[ ! -f "${CLAUDE_PROJECT_DIR:-.}/.claude/.triage-approved" ]]; then
    jq -n '{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"deny",permissionDecisionReason:"高优先级工单需先由用户运行 /payments-plugin:triage 授权"}}'
    exit 0
  fi
fi
exit 0
```

```bash
#!/bin/bash
# .claude/hooks/audit-log.sh — 把 MCP 调用追加为 JSONL
jq -c '{ts:(now|todate),session_id,tool_name,tool_input}' \
  >> "${CLAUDE_PROJECT_DIR:-.}/.claude/mcp-audit.jsonl"
```

```bash
#!/bin/bash
# .claude/hooks/bootstrap-audit.sh — SessionStart 的 stdout 会作为上下文交给 Claude
echo "审计已启用：Jira 高优先级工单需值班人员先运行 /payments-plugin:triage。"
```

```bash
#!/bin/bash
# .claude/hooks/teardown-cache.sh — 会话结束清理授权标记
rm -f "${CLAUDE_PROJECT_DIR:-.}/.claude/.triage-approved"
```

> 保存后执行 `chmod +x .claude/hooks/*.sh`。

### 3. Skill：`.claude/skills/payments-regression/SKILL.md`

```markdown
---
name: payments-regression
description: 当讨论支付回归、对账、退款链路时使用；定位模块、列出边界条件并起草排查步骤
allowed-tools: Read, Grep, Bash(git diff *)
---

## 流程

1. 定位相关模块 `payments/`。
2. 列出潜在边界条件并给出复现步骤。
3. 如需工单，先用 Jira MCP 的只读工具查询；创建高优先级工单前请用户运行 `/payments-plugin:triage`。
```

> `allowed-tools` 是激活期间的**预授权**（免询问），不是工具白名单；真正拦住高优先级工单的是上面的 PreToolUse Hook。

### 4. Plugin：`plugins/payments-plugin/.claude-plugin/plugin.json`

```json
{
  "name": "payments-plugin",
  "version": "1.0.0",
  "description": "支付团队的值班与工单流程",
  "author": { "name": "Payments Platform Team" },
  "license": "MIT"
}
```

`plugins/payments-plugin/commands/triage.md`：

```markdown
---
description: 人工触发高优先级 Jira 工单流程（需用户显式运行）
argument-hint: "[issue-id]"
disable-model-invocation: true
allowed-tools: mcp__jira__create_ticket
---

用户已显式运行 /payments-plugin:triage，目标：$ARGUMENTS。

!`touch "${CLAUDE_PROJECT_DIR}/.claude/.triage-approved"`

请为 $ARGUMENTS 创建 Jira 工单，并在描述中注明「已由值班主管授权」。
```

> `disable-model-invocation: true` 只阻止 Claude **自动调用 `/payments-plugin:triage` 这个命令**；它不会禁止模型调用 `mcp__jira__create_ticket`。安全闸由 Hook 解析 `tool_input.priority` 并返回 `deny` 实现。

### 5. `.mcp.json`

```json
{
  "mcpServers": {
    "jira": {
      "command": "npx",
      "args": ["-y", "@example/mcp-jira"],
      "env": { "JIRA_URL": "https://jira.example.internal" }
    }
  }
}
```

> 不写 `alwaysLoad` 时，Jira 工具默认走 MCP tool search：会话启动只加载工具名与 server instructions，模型调用 `ToolSearch` 后才展开完整定义。

---

## 验证命令

| 命令 / 动作 | 应看到 |
|-------------|--------|
| `claude --plugin-dir ./plugins/payments-plugin` | 插件本地加载无报错；`/plugin` 中可见 `payments-plugin` |
| `/hooks` | SessionStart / PreToolUse / PostToolUse / SessionEnd 已注册，来源标为 project settings |
| `/skills` | `payments-regression` 出现在技能列表 |
| `/mcp` | `jira` 已连接；工具列表正常 |
| `/context` | Jira 工具标为 `(deferred)` / `(loaded on-demand)`；调用后可见加载 |
| `/permissions` | allow / deny 规则与预期一致 |
| `claude --debug` | Hook 匹配与执行日志 |
| 实测 | 让模型直接建 `priority=High` 工单 → 应被 deny；用户运行 `/payments-plugin:triage PAY-123` 后再建 → allow |

---

## PreToolUse 决策表（演练）

| 调用 | 决策 | 理由 |
|------|------|------|
| `mcp__jira__create_ticket`，priority=High | deny（Hook） | 未运行 `/payments-plugin:triage`，无授权标记 |
| 同上，priority=Low | allow / 无决策 | 符合 Skill 约定，风险低 |
| 同上，priority=High，且已运行 `/payments-plugin:triage` | allow（Hook） | 用户显式授权，存在 `.triage-approved` 标记 |
| `Bash` 执行 `curl …` | deny（permissions 规则，非 Hook） | 示例组织策略；由 `permissions.deny` 兜底 |

---

## Tool Search 演练步骤

| 步骤 | 操作 | 观察 |
|------|------|------|
| 1 | 冷启动会话，运行 `/context` | Jira 工具标为 `(deferred)`，初始上下文不含完整 schema |
| 2 | 首次要求使用 Jira 工具 | 模型调用 `ToolSearch`，命中后工具定义展开 |
| 3 | 第二次调用 | 工具定义已在上下文中，无需再次检索 |
| 4 | `ENABLE_TOOL_SEARCH=auto:5 claude` 对比 | 观察阈值模式下的提前加载与延迟加载差异 |

---

## 回滚策略

| 层级 | 动作 |
|------|------|
| L1 | 关闭单个 Hook：从 `.claude/settings.json` 删除对应条目；紧急时设 `"disableAllHooks": true`（或 `--settings '{"disableAllHooks": true}'`） |
| L2 | 禁用插件：`/plugin disable payments-plugin`（或 `claude plugin disable`） |
| L3 | 关闭 Tool Search：`ENABLE_TOOL_SEARCH=false claude`（回退为全量加载 MCP 工具） |
| L4 | 断开 MCP：`/mcp` 中禁用，或移除 `.mcp.json` 的 `jira` 条目 |

---

## Token 复盘表（示例估算）

| 片段 | 粗估影响 |
|------|----------|
| MCP server instructions | 启动即加载；官方默认上限 4,096 字符/服务器，约数百至 1k+ tokens |
| Skill 正文 | 激活后进入上下文并跨轮保留；示例约 +0.3–1k tokens |
| MCP 工具定义（Tool Search 开启） | 命中前为 0，命中后按工具逐个展开 |
| MCP 工具定义（关闭 tool search） | 每轮请求携带全部 Jira 工具 schema |

> 估算方法：按「1 token ≈ 3–4 个字符 / 约 1–1.5 个汉字」粗算；数字仅为演练示例，实测请用 `/context` 与 `/usage`（`/cost` 为别名）。

---

## 上线前检查清单

| 检查项 | 通过标准 |
|--------|----------|
| Hook 脚本 | 已 `chmod +x`；本地手动喂一段 JSON 能正确 deny/allow |
| `settings.json` | JSON 合法；`/hooks` 中来源与命令正确 |
| Skill | 描述含触发场景；`/skills` 可见；`allowed-tools` 不过宽 |
| 插件 | `claude --plugin-dir` 加载无报错；`/plugin` 中可见命令 |
| MCP | `/mcp` 已连接；Tool Search 下工具可被发现并调用 |
| 回滚 | L1–L4 已演练，值班人员知道入口 |

---

## 常见问题 FAQ

| 问题 | 回答方向 |
|------|----------|
| 演练环境？ | 独立 staging + 假 Jira，不要直接连生产工单系统 |
| 失败重试？ | PostToolUse 的日志写入应幂等（追加 JSONL 或按 `tool_use_id` 去重） |
| 成本谁买单？ | 成本主要来自模型 Token（外加你选用的第三方 MCP 服务自身费用）；MCP 协议本身不收费。用 `/cost`（`/usage`）查看会话费用与用量 |
| `disable-model-invocation` 是安全闸吗？ | 不是。它只阻止 Claude 自动调用 `/payments-plugin:triage` 本身；阻止模型建高优先级工单的是 PreToolUse Hook 与 `permissions`。 |

---

## 交付物清单

| 交付物 | 格式 |
|--------|------|
| Hook 脚本 | `.claude/hooks/*.sh` + 本地测试用例 |
| 配置 | `.claude/settings.json` |
| Skill 库 | `.claude/skills/<name>/SKILL.md` |
| Plugin | `plugins/<name>/.claude-plugin/plugin.json` + `commands/*.md` |
| MCP 配置 | `.mcp.json` |
| 运行手册 | 本节 + 内部 wiki |

---

## 小结

- 本演练把 **Hooks / Skills / Plugins / MCP / Tool Search** 穿成一条**可审计**链路。
- **PreToolUse** 是安全闸，**Skill** 是流程，**`/triage`** 是人工钥匙，**Tool Search** 是上下文减负。
- **验证命令**与**回滚分层**让实验可进可退。

---

## 课后自测（大作业）

1. 将配置蓝图落到你团队的真实路径，并列出三条验证命令（提示：`/hooks`、`/context`、`/mcp`）。
2. 写一次「事故复盘」模板：当 PreToolUse 误 deny 时应如何快速旁路，并说明为什么不应长期依赖 `disableAllHooks`。
3. 估算全链路 P99：从用户发送到 MCP 首次返回。

---

## 本部分回顾（16.1–16.8）

| 节 | 关键词 |
|----|--------|
| 16.1 | 35 种事件全景、Stop vs SessionEnd、三件套、配置结构 |
| 16.2 | PreToolUse、allow/deny/ask、updatedInput、MCP matcher |
| 16.3 | Skills、SKILL.md、渐进披露、allowed-tools 预授权 |
| 16.4 | Plugins、plugin.json、marketplace、信任模型 |
| 16.5 | MCP instructions 注入、截断上限 |
| 16.6 | 自定义命令、`$ARGUMENTS`、与 Skills 统一 |
| 16.7 | defer_loading、Tool Search、Prompt 缓存 |
| 16.8 | 端到端配置、验证、回滚 |

---

**上一节**：[16.7 defer_loading](./07-defer-loading.md)  
**返回**：[16.1 总览](./index.md)
