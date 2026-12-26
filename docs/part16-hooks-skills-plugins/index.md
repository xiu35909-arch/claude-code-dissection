# 16.1 Hooks 事件系统 — Hooks / Skills / Plugins 扩展点总览

> **版本与来源**：本部分架构描述基于 2026-03 公开流传的 Claude Code v2.1.88 快照的社区还原与分析，未经 Anthropic 官方确认；涉及产品行为处已按 2026-12 官方文档核对（https://code.claude.com/docs/en/hooks 、https://code.claude.com/docs/en/skills 、https://code.claude.com/docs/en/plugins）。本书为非官方独立读本。

> **导航**：本部分共 8 节。本节建立 **钩子（Hooks）**、**技能（Skills）**、**插件（Plugins）** 三者的边界与协作模型；后续各节深入 `PreToolUse`、Skills、Plugins、MCP 注入、斜杠命令、延迟加载与综合演练。

> **口径说明**：Hook 事件以 2026-12 官方 `hooks` 文档为准，共 **35 种**；社区对 v2.1.88 快照的统计口径约为 **13 种**。旧稿的「六个事件」只是最小子集，本篇已改为全景表。本篇教学代码均为作者自写的设计示意，文件名为虚构，不摘自泄露源码；可直接复制落盘的配置均以官方文档格式给出。

---

## 学习目标

完成本节学习后，你应该能够：

1. **定义** **Hooks**：写在 settings.json、插件 `hooks/hooks.json` 或 Skill/子代理 frontmatter 里的回调（`command` / `http` / `mcp_tool` / `prompt` / `agent`），在**特定生命周期事件**触发时自动执行。
2. **枚举** 官方 Hook 事件全景：2026-12 官方文档列 **35 种**（如 `SessionStart`、`UserPromptSubmit`、`PreToolUse`、`PermissionRequest`、`PostToolUse`、`Stop`、`SessionEnd` 等），并分清 **`Stop`（本轮回复结束）** 与 **`SessionEnd`（会话终止）**。
3. **对比** **Skills**（`.claude/skills/<name>/SKILL.md` 目录 + 渐进披露，`allowed-tools` 是激活期间的预授权）与 **Plugins**（`.claude-plugin/plugin.json` + 组件目录，可打包 skills、agents、hooks、MCP）。
4. **叙述** 端到端管线：**事件触发 → 匹配 matcher 组 → 并行执行 handler → 聚合决策**（`permissionDecision`：`allow` / `deny` / `ask`；以及 `updatedInput`、`additionalContext`）。
5. **预告** **MCP 动态指令**、**斜杠自定义命令（已并入 Skills）**、**`defer_loading` / Tool Search** 与本部分的衔接章节。

---

## 生活类比：机场联检流水线

把一次完整的 Claude Code 会话想象成**国际航班抵达通道**：

- **SessionStart**：航班靠桥，边检系统**开机自检**（环境变量、工作区、MCP 连接）。
- **UserPromptSubmit**：旅客递交入境卡——Hook 可**预审**表单（过滤敏感词、附加审计 ID）。
- **PreToolUse**：行李过 **X 光机**：可 **放行 / 扣留 / 退回复核**（`allow` / `deny` / `ask`），也可**改单**——改写同一件行李的申报参数（`updatedInput`），但不能把它换成另一件行李（不能更换工具名）。
- **PermissionRequest**：海关抽查需**人工柜台**——Hook 可自动批准或拒绝。
- **PostToolUse**：行李离开传送带后**二次拍照存档**（写日志、同步外部工单）。
- **Stop**：旅客取完行李、**本轮通关结束**（可做收尾检查；Hook 还能把旅客叫回来继续办手续）。
- **SessionEnd**：旅客离开航站楼——做**清场与埋点**（清理缓存、保存统计）。

**Skills** 像「**海关张贴的多语言告示**」：轻量、可复制、告诉模型**遇到某类场景按某流程走**；告示上列出的证件（`allowed-tools`）在办理时**免于重复查验**，但不会剥夺其它证件。**Plugins** 像「**航站楼里的特许经营店**」：自带装修（目录结构）、员工手册（skills/agents/commands）、自己的安检流程（hooks）与供货渠道（MCP）；某些操作规定「只能本人到柜台按」（命令/Skill 的 `disable-model-invocation`），而且店里干什么都**以你的身份**进行。

---

## 三件套对比总表

| 维度 | Hooks | Skills | Plugins |
|------|-------|--------|---------|
| **载体** | settings.json / `hooks/hooks.json` / frontmatter 中的事件 → matcher → handlers | `.claude/skills/<name>/SKILL.md` 目录 + frontmatter | 目录 + `.claude-plugin/plugin.json` manifest |
| **主要用途** | 治理、审计、拦截、注入上下文 | 工作流模板与领域知识；激活期间预授权工具 | 打包分发 skills / agents / hooks / MCP |
| **执行时机** | 生命周期事件触发时 | 会话启动时仅描述入上下文，正文按需加载 | 会话启动/加载时注册组件，运行期按事件激活 |
| **能否阻止工具** | 能（PreToolUse 返回 `deny` 或 exit 2；PermissionRequest 可拒绝） | 间接：`disallowed-tools` 可临时禁用；`allowed-tools` 只是预授权，不删工具 | 取决于插件内含的 hooks；插件本身不提供沙箱 |
| **典型用户** | 平台/安全团队 | 团队模板作者 | 扩展开发者/团队分发者 |

---

## Hook 事件全景（节选）

2026-12 官方文档共列 **35 种**事件。下表是与日常治理最相关的「主链路」事件：

| 事件 | 触发时机（以官方文档为准） | 典型用途 |
|------|--------------------------|----------|
| `SessionStart` | 会话开始或恢复（matcher：`startup` / `resume` / `clear` / `compact` / `fork`） | 环境探测、注入审计上下文 |
| `UserPromptSubmit` | 用户提示词提交后、Claude 处理前 | 过滤、附加审计标签（`additionalContext`） |
| `PreToolUse` | 工具调用执行前（每次工具调用都触发） | **allow / deny / ask / defer**、`updatedInput` 改入参 |
| `PermissionRequest` | 即将询问用户授权时 | 代表用户 `decision.behavior: allow / deny` |
| `PostToolUse` | 工具调用成功后 | 日志、格式化、同步外部工单 |
| `Notification` | Claude Code 发出通知时（如权限提示等待约 6 秒后） | 桌面/IM 提醒 |
| `SubagentStop` | 子代理结束时 | 记录子代理结果或收尾 |
| `PreCompact` | 上下文压缩前 | 保存关键状态、给摘要加提示 |
| `Stop` | **主 Agent 完成本轮回复时** | 收尾检查（返回 `decision: "block"` 可让 Claude 继续），**不是会话结束** |
| `SessionEnd` | **会话终止时**（matcher：`clear` / `resume` / `logout` / `prompt_input_exit` / `other`） | 清理缓存、保存统计；无决策控制 |

其余事件同样按会话、轮次与工具调用三个节奏触发：`Setup`、`InstructionsLoaded`、`UserPromptExpansion`、`PreSkillShellCommand`、`MessageDisplay`、`PostToolUseFailure`、`PostToolBatch`、`PermissionDenied`、`SubagentStart`、`TaskCreated`、`TaskCompleted`、`StopFailure`、`Interrupt`、`TeammateIdle`、`ConfigChange`、`CwdChanged`、`DirectoryAdded`、`FileChanged`、`WorktreeCreate`、`WorktreeRemove`、`PostCompact`、`PreModelSwitch`、`PostModelSwitch`、`Elicitation`、`ElicitationResult`。完整输入/输出协议见官方 [Hooks reference](https://code.claude.com/docs/en/hooks)。

> 社区对 v2.1.88 快照的还原曾把事件归纳为约 13 种（多为早期子集）；不要把它当作当前产品的事件全集。**清理类脚本必须挂 `SessionEnd`**，挂 `Stop` 会在每轮回复后反复执行。

---

## Mermaid：Hook 管线总览

```mermaid
flowchart TD
  E["生命周期事件 E"]
  R["读取已注册 Hooks（settings / 插件 / 技能 / 子代理）"]
  M["matcher 过滤（省略或 * 匹配全部；纯字符串精确匹配，含正则字符则按正则）"]
  C["并行执行匹配的 handler（command / http / mcp_tool / prompt / agent）"]
  D["聚合决策：deny > defer > ask > allow；合并 updatedInput"]
  E --> R
  R --> M
  M --> C
  C --> D
  D --> Next["后续运行时步骤"]
```

---

## Mermaid：Skills / Plugins / MCP 共生

```mermaid
flowchart LR
  subgraph ext["扩展平面"]
    H["Hooks 治理"]
    S["Skills 提示工作流"]
    P["Plugins 命令与包"]
    MCP["MCP 工具与 instructions"]
  end
  subgraph core["核心运行时"]
    T["工具调度器"]
    L["LLM 上下文合成"]
  end
  H --> T
  S --> L
  P --> T
  MCP --> L
  MCP --> T
```

---

## Hook 配置：真实结构与输出协议

真实 hooks 写在 JSON 设置文件里，是**三层结构**：事件名 → matcher 组 → handler 数组。没有顶层 `event` 字段，也没有 `priority` 字段。

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash|Edit",
        "hooks": [
          {
            "type": "command",
            "command": "${CLAUDE_PROJECT_DIR}/.claude/hooks/guard.sh",
            "timeout": 60
          }
        ]
      }
    ]
  }
}
```

| 配置位置 | 作用域 |
|----------|--------|
| `~/.claude/settings.json` | 本机所有项目 |
| `.claude/settings.json` | 单个项目，可提交到仓库 |
| `.claude/settings.local.json` | 单个项目，仅本机 |
| Managed policy settings | 组织级，管理员控制 |
| 插件 `hooks/hooks.json` | 插件启用时生效，随插件分发 |
| Skill / 子代理 frontmatter | 分别在该技能/子代理生效期间 |

**Handler 的 `type` 有五种**：`command`（stdin 收 JSON，靠退出码与 stdout 回报）、`http`（把 JSON POST 到 URL，响应体用同一套 JSON 输出格式）、`mcp_tool`、`prompt`（单轮模型判断）、`agent`（子代理判断）。`matcher` 省略、为空或 `*` 时匹配全部；其余按「纯字符串精确匹配（可用 `|` 或 `,` 分隔多个）」或「JavaScript 正则（未锚定）」求值。MCP 工具要匹配某服务器全部工具时写 `mcp__<server>__.*`，只写 `mcp__<server>` 会被当成精确字符串而匹配不到任何工具。

**输出协议（两条路，选其一）**：

- **退出码**：`0` 成功（若 stdout 是合法 JSON 则应用其中字段）；`2` 阻断动作，stderr 作为给 Claude 的原因；其它退出码是非阻断错误（动作继续，除非 handler 设了 `onFailure: "block"`）。
- **JSON 输出**（exit 0 + stdout 打印一个 JSON 对象）：`hookSpecificOutput.permissionDecision` 取 `allow` / `deny` / `ask` / `defer`；`hookSpecificOutput.updatedInput` 改写**同一工具**的入参；`hookSpecificOutput.additionalContext` 追加给模型的上下文；`PostToolUse`、`Stop` 等事件用顶层 `decision: "block"`；所有事件通用 `continue`、`stopReason`、`systemMessage`。

```typescript
// 设计示意（非源码）：按官方协议并行分发并聚合 PreToolUse 决策
type PermissionDecision = 'allow' | 'deny' | 'ask' | 'defer';
const PRECEDENCE: Record<PermissionDecision, number> = { allow: 0, ask: 1, defer: 2, deny: 3 };

export async function dispatchHooks(
  event: string,
  payload: HookPayload,
  hooks: RegisteredHook[]
): Promise<PreToolUseOutput | undefined> {
  const matched = hooks.filter(
    (h) => h.event === event && matchesMatcher(h.matcher, payload)
  );
  // 官方文档：同一事件匹配的 hooks 并行执行
  const outputs = await Promise.all(matched.map((h) => runHandler(h, payload)));
  const decided = outputs
    .filter((o) => o.permissionDecision)
    .sort((a, b) => PRECEDENCE[b.permissionDecision!] - PRECEDENCE[a.permissionDecision!]);
  return decided[0]; // deny > defer > ask > allow；exit 2 等价于 deny
}
```

---

## `PreToolUse` 为何被单独成章？

| 原因 | 说明 |
|------|------|
| **权力最大** | 工具执行前可 `allow` / `deny` / `ask` / `defer`，并可用 `updatedInput` 改写同一工具的入参 |
| **安全关键** | 数据外泄、破坏性命令多在此拦截 |
| **复杂匹配** | 支持 MCP 工具名如 `mcp__server__tool`（server 与 tool 名可含下划线） |
| **决策语义** | `permissionDecision` + `updatedInput`（不能更换工具名） |

详见 [16.2 PreToolUse](./02-pre-tool-use.md)。

---

## Skills 核心句柄：`allowed-tools`

Skill 是**目录** `.claude/skills/<name>/SKILL.md`，frontmatter 常见：

```yaml
---
name: sql-migration-review
description: 审查 SQL 迁移脚本时使用；检查破坏性变更并给出回滚建议
allowed-tools: Read, Grep, Bash
---
```

`allowed-tools` 的含义是：**用户或模型激活该 Skill 时，这些工具免询问直接批准**（官方文档：临时预授权）。它不会把其它工具从工具集中删掉，也不是「强制模型只能用这些工具」。真正能硬限制工具的是 `permissions` 的 deny/allow 规则、Skill 的 `disallowed-tools`（激活期间禁用）与 PreToolUse Hook。截至 2026-12，Skill 没有 `version` 字段，也没有「语义相似度 0.35 阈值」的检索机制；而是**渐进披露**：启动时只把 name+description 放进上下文，模型判断相关后调用 `Skill` 工具加载正文。详见 [16.3 Skills](./03-skills.md)。

---

## Plugins 的「重型」特征（节选）

| 特征 | 含义 |
|------|------|
| 组件打包 | 一个目录同时带 skills、agents、hooks、MCP servers（`.mcp.json`）、mods |
| 独立目录与 manifest | `.claude-plugin/plugin.json` 提供名称、版本、描述等元数据 |
| 市场分发 | marketplace 由 `.claude-plugin/marketplace.json` 定义，经 `/plugin marketplace add` 与 `/plugin install` 安装 |
| `disable-model-invocation` | 写在**单个命令/Skill 的 frontmatter** 里，阻止 Claude 自动调用该命令/技能（不是插件字段，也不是工具开关） |

详见 [16.4 Plugins](./04-plugins.md)。

---

## MCP 与指令注入

MCP 服务器连接成功后，其 `initialize` 结果里的 **`instructions` 字段**会被纳入 Claude 的上下文，使模型「知道」该服务器的约束与能力；在 v2.1.88 社区还原中，这一步通常描述为「动态拼接进系统提示词」（据社区还原，具体拼接位置未经官方确认）。见 [16.5](./05-mcp-injection.md)。

---

## defer_loading（预告）

MCP 工具定义可被**延迟加载**（`defer_loading`）：会话启动时只把工具名与 server instructions 放进上下文，模型先调用 `ToolSearch` 检索，命中的工具定义才展开。收益是**节省上下文 Token** 并保持工具前缀稳定（利于 Prompt 缓存），而不是「本地解析 schema 的缓存保护」。见 [16.7](./07-defer-loading.md)，架构主章节见 [6.11 延迟加载](../part06-tool-system/11-lazy-loading.md)。

---

## 与本指南其他部分的衔接

| 概念 | 参考 |
|------|------|
| 工具系统与 ToolSearch | 第六部分（[6.1 全景](../part06-tool-system/index.md) · [6.11 延迟加载](../part06-tool-system/11-lazy-loading.md)） |
| 权限模型（六模式、deny/ask/allow、沙箱） | 第七部分（[7.1 权限](../part07-permissions/index.md)） |
| Prompt 缓存与懒加载性能 | 第十七部分（[17.4 懒加载](../part17-performance-cost/04-lazy-loading.md)） |
| Feature Flags | 第十五部分 |

---

## 常见问题 FAQ

| 问题 | 回答方向 |
|------|----------|
| Hooks 会显著拖慢吗？ | 同一事件匹配的 handler 并行执行，可用 `timeout` 按 Hook 配置（command/http/mcp_tool 默认 600 秒；`SessionEnd` 共享 1.5 秒预算）；尽量用 `matcher` 与 `if` 缩小命中范围。 |
| Skills 能替代单元测试？ | 不能；它是流程与提示治理。 |
| Plugins 与 MCP 冲突吗？ | 正交；插件可自带 MCP server，工具名以 `mcp__<server>__<tool>` 隔离，插件自带的 server 会带上插件名前缀。 |
| `Stop` 和 `SessionEnd` 怎么选？ | 收尾检查/阻止过早结束用 `Stop`；清理缓存、保存统计等会话级收尾用 `SessionEnd`。 |

---

## 官方文档依据

- Hooks：https://code.claude.com/docs/en/hooks
- Skills（含自定义命令与 frontmatter 参考）：https://code.claude.com/docs/en/skills
- Plugins：https://code.claude.com/docs/en/plugins
- MCP（含 tool search）：https://code.claude.com/docs/en/mcp
- 命令与内置命令表：https://code.claude.com/docs/en/commands

---

## 小结

- **Hooks** = 生命周期事件 + matcher + 并行 handlers + 决策聚合（`allow` / `deny` / `ask` / `defer` + `updatedInput`）；**PreToolUse** 是皇冠上的明珠。
- **Skills** = `SKILL.md` 目录 + 渐进披露；`allowed-tools` 是预授权，不是工具白名单。
- **Plugins** = 有 manifest 的组件包；**MCP** 的 `instructions` 进入上下文；**Tool Search / defer_loading** 优化工具定义的上下文占用。

---

## 课后自测

1. 将下列事件按会话生命周期排序，并各举一例非安全类用途：`SessionStart`、`UserPromptSubmit`、`PreToolUse`、`PermissionRequest`、`PostToolUse`、`PreCompact`、`Stop`、`SessionEnd`。
2. 画一张 Venn 图文字描述：Skills 与 Plugins 的重叠与差异。
3. 解释「matcher 过滤」在 O(n) Hook 列表下的性能注意点，并说明为什么「省略 matcher」不是跳过而是匹配全部。

---

**下一节**：[16.2 PreToolUse — allow / deny / ask 与 updatedInput](./02-pre-tool-use.md)
