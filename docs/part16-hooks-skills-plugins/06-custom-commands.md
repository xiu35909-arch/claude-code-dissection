# 16.6 自定义命令 — Slash 命令与 Skills 的统一

> **版本与来源**：本部分架构描述基于 2026-03 公开流传的 Claude Code v2.1.88 快照的社区还原与分析，未经 Anthropic 官方确认；涉及产品行为处已按 2026-12 官方文档核对（https://code.claude.com/docs/en/skills 、https://code.claude.com/docs/en/commands）。本书为非官方独立读本。
>
> **导航**：[← 16.5 MCP 注入](./05-mcp-injection.md) · [16.7 defer_loading →](./07-defer-loading.md)

---

## 学习目标

完成本节学习后，你应该能够：

1. **定义** 斜杠（Slash）命令：消息**开头**以 `/` 触发的用户意图快捷方式，映射到内置逻辑、Skill/自定义命令模板或插件命令。
2. **描述** 自定义命令的真实格式：`.claude/commands/<name>.md`（项目）或 `~/.claude/commands/<name>.md`（用户），**文件名即命令名**；`$ARGUMENTS` / `$0` / `$1` / `@file` / `` !`cmd` `` 取参与注入。
3. **说明** 自定义命令已并入 Skills 的关系，以及插件命令 `/plugin-name:command` 的命名空间。
4. **列举** 良好命令设计的要素：`description`、`argument-hint`、参数用法说明、`allowed-tools` 预授权与 `disable-model-invocation`。

---

## 生活类比：快餐编号点餐

把 Slash 命令想象成快餐店的**编号餐**：

- 顾客不说长句，只喊 **`/12 套餐`**——收银机（解析器）知道对应**固定配方**（模板）与**可加选项**（参数原样传给后厨）。
- **自定义命令**就是门店总部允许加盟店在收银机里**新增编号**，但必须附带**价目表说明**（`description` / `argument-hint`）与**过敏原提示**（权限/风险）。
- 菜单编号之间**没有「/12 里再点 /3」这种嵌套**——编号后的一切都算这道菜的备注。

---

## 命令形态示例

| 输入 | 语义 |
|------|------|
| `/review` | 无参，触发代码审查流程 |
| `/deploy staging` | 参数 `staging` 经 `$ARGUMENTS` / `$0` 注入正文 |
| `/fix-issue 123 --draft` | 参数按**字符串**传入，正文自行判断是否 `--draft`（没有结构化 flags 解析） |

> 命令只在消息**起始处**被识别；`/skill-a /skill-b do XYZ` 可在终端堆叠多个技能（最多 6 个），尾部文本作为共同参数。

---

## Mermaid：Slash 解析管线

```mermaid
flowchart TD
  L["读取输入行"]
  P{"以 / 开头且在消息起始?"}
  N["普通用户消息"]
  R["查命令 / Skill 注册表（内置、用户、项目、插件 /plugin:cmd）"]
  A["替换占位符：$ARGUMENTS / $0 / $1 / $name"]
  B["执行动态上下文注入（! 前缀命令）、展开 @file"]
  X["渲染为一条用户消息"]
  E["送入对话管线"]
  L --> P
  P -->|否| N
  P -->|是| R
  R --> A
  A --> B
  B --> X
  X --> E
```

---

## Mermaid：内置命令、自定义命令与插件命令共存

```mermaid
flowchart LR
  B["内置命令与捆绑技能"] --> R["按输入的 /名称 匹配"]
  U["用户 ~/.claude/commands/ 与 ~/.claude/skills/"] --> R
  Pj["项目 .claude/commands/ 与 .claude/skills/"] --> R
  Pl["插件 /plugin-name:command"] --> R
  R --> Q["插件命令带前缀隔离；同名用户/项目技能可替换同名内置命令主体（别名仍指向内置）"]
```

---

## 最小可用示例：真实命令文件

`.claude/commands/review.md`（文件名 `review` 即命令名 `/review`；没有 `command:` 字段，也没有 `{{args}}`）：

```markdown
---
description: 对当前 git diff 做结构化审查
argument-hint: "[path]"
allowed-tools: Read, Grep, Bash(git diff *)
---

请对 $ARGUMENTS（为空则审查当前工作区改动）按以下结构输出：

1. 变更摘要
2. 风险等级（低/中/高）
3. 测试建议
4. 可改进命名

当前改动统计：

!`git diff --stat`
```

旧格式用户级目录是 `~/.claude/commands/`（不是 `~/.config/...`）。需要多文件（脚本、参考资料）时，把 `.claude/commands/deploy.md` 迁到 `.claude/skills/deploy/SKILL.md`——目录名成为命令名，仍输入 `/deploy`。

---

## 设计示意：解析器（教学伪代码，非源码）

```typescript
// 设计示意（非源码）：斜杠命令解析
export interface ParsedSlash {
  name: string;      // 不含前导 /
  rawArgs: string;   // 原样参数串
}

export function parseSlashInput(line: string): ParsedSlash | null {
  if (!line.startsWith('/')) return null;
  const match = line.match(/^\/(\S+)\s*([\s\S]*)$/);
  if (!match) return { name: '', rawArgs: '' };
  return { name: match[1], rawArgs: match[2] };
}
```

---

## 插件中的命令如何被发现（衔接 16.4）

插件的命令**不需要**在 manifest 里逐个登记：Claude Code 自动发现 `commands/*.md` 与 `skills/*/SKILL.md`；也可用 manifest 的 `commands` 等路径字段覆盖默认目录。

```json
{
  "name": "payments-plugin",
  "version": "1.0.0",
  "description": "支付团队的值班与工单流程",
  "commands": "./commands"
}
```

调用时带插件前缀：`/payments-plugin:triage`。

---

## 参数与占位符语法

| 语法 | 含义 | 示例 |
|------|------|------|
| `$ARGUMENTS` | 全部参数原样字符串 | `/deploy staging` → `staging` |
| `$ARGUMENTS[0]` / `$0` | 第 1 个位置参数（0 起始） | `/migrate SearchBar JS TS` → `SearchBar` |
| `$1` | 第 2 个位置参数 | 上例 → `JS` |
| `$name` | `arguments` frontmatter 声明的命名参数 | `arguments: [issue, branch]` → `$issue`、`$branch` |
| `@path` | 文件引用（由模型读取） | `@src/app.ts` |
| `` !`cmd` `` | 动态上下文注入：执行命令并替换为输出 | `` !`git diff HEAD` `` |
| `${CLAUDE_SESSION_ID}`、`${CLAUDE_PROJECT_DIR}` 等 | 内置变量替换 | 日志与脚本路径 |

- 位置参数使用 shell 风格引号：`/my-skill "hello world" second` 时 `$0` 为 `hello world`。
- 缺少对应参数时，索引占位符（如 `$2`）保持原样；命名参数为空字符串。
- 字面 `$1.00` 需转义为 `\$1.00`。
- 没有结构化的 `positional` / `flags` / `env` schema，也没有据此生成的 IDE 补全。

---

## 与 `disable-model-invocation` 联动

| 场景 | 做法 |
|------|------|
| 高危 `/deploy prod` | 命令/Skill 的 frontmatter 设 `disable-model-invocation: true`，只能由用户输入 `/deploy` 触发 |
| 禁止模型直接调用某工具（如 `mcp__jira__create_ticket`） | 用 PreToolUse Hook 检查参数/授权标记并返回 `deny`，或写 `permissions.deny`；`disable-model-invocation` 做不到 |
| 只读 `/audit` | 允许模型自动调用；用 `disallowed-tools` 或 permissions 去掉写工具 |

---

## UX 清单

| 项 | 说明 |
|----|------|
| `/` 菜单与 `/skills` 列出命令 | 可发现性；`/reload-skills` 重新扫描目录 |
| 错误信息 | 未知命令给提示（`Unknown command`）；命名被拒可看 `claude --debug` 日志中的 `[names]` |
| `description` 与 `argument-hint` | 自动补全提示；自定义命令没有自定义别名机制 |

---

## 测试表

| 用例 | 输入 | 期望 |
|------|------|------|
| T1 | `/review` | 渲染 review 模板并替换空参数 |
| T2 | `/unknown` | 提示 Unknown command，不发送给模型 |
| T3 | `/sql ; rm` | 参数按纯文本注入，不经过 shell；只有正文显式写的 `` !`cmd` `` 才会执行且受权限检查 |

---

## 国际化

| 话题 | 建议 |
|------|------|
| 命令名 | 保持 ASCII 稳定（避免零宽字符、`<`/`>` 等不可用字符） |
| 帮助文本 | `description` 与正文可本地化 |

---

## 常见问题 FAQ

| 问题 | 回答方向 |
|------|----------|
| Slash 与 @ 文件引用优先级？ | 消息起始的 `/` 先按命令/技能解析；正文与参数中的 `@path` 作文件引用。 |
| 命令能嵌套吗？ | 没有子命令嵌套：命令名后的所有文本都是参数；插件用 `/plugin-name:command` 前缀隔离，不是嵌套。 |
| 与 MCP 工具重名？ | MCP 工具不是斜杠命令（MCP prompts 会以命令形式出现）；命名空间相互独立。 |
| 与旧版文档的差异？ | 自定义命令已并入 Skills；`.claude/commands/*.md` 继续兼容，但新工作优先用 `.claude/skills/<name>/SKILL.md`。 |

---

## 小结

- **自定义 Slash 命令**把重复工作流压缩为**文件即命令、可文档化**的入口；现已与 Skills 统一。
- **Plugin** 通过组件目录 + frontmatter 扩展命令表，调用名带 `/plugin-name:` 前缀。
- 与 **权限、PreToolUse、`disable-model-invocation`** 组合可构造**安全的人工闸**。

---

## 课后自测

1. 为 `/migrate-db` 起草 `description`、`argument-hint` 与两个示例调用。
2. 写伪代码：在 `parseSlashInput` 后把结果转为「合成用户消息」。
3. 解释为何命令帮助应独立于模型自由文本。

---

## 合成用户消息（教学示意伪代码）

下列片段展示如何把 Slash 解析结果映射为**结构化用户消息**，便于在 transcript 中区分「显式命令」与自由输入（`metadata` 为教学扩展字段，非官方数据结构）：

```typescript
function slashToSyntheticUserMessage(parsed: ParsedSlash, template: string) {
  const filled = template.replace(/\$ARGUMENTS/g, parsed.rawArgs);
  return {
    role: 'user' as const,
    content: filled,
    metadata: { kind: 'slash', name: parsed.name },
  };
}
```

---

## 保留字与命名空间

| 类别 | 示例 | 规则 |
|------|------|------|
| 内置命令 | `/help`、`/clear` | 名称保留；本地会话中同名技能/命令可替换内置命令主体，但不替换其别名 |
| 保留名 | `synced`、`anthropic-skills` | 技能/命令不得使用（分别为 claude.ai 同步与捆绑技能占用） |
| 插件命令 | `my-plugin:review` | 自动加 `<plugin>:` 前缀隔离 |
| 子目录命令 | `.claude/commands/frontend/component.md` → `/frontend:component` | 相对命令目录的路径用 `:` 连接 |
| MCP prompts | 由 MCP 服务器提供 | 见官方 MCP 文档 |

---

**上一节**：[16.5 MCP 注入](./05-mcp-injection.md)  
**下一节**：[16.7 defer_loading](./07-defer-loading.md)
