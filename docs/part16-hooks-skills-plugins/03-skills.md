# 16.3 Skills — Markdown 封装的轻量工作流

> **版本与来源**：本部分架构描述基于 2026-03 公开流传的 Claude Code v2.1.88 快照的社区还原与分析，未经 Anthropic 官方确认；涉及产品行为处已按 2026-12 官方文档核对（https://code.claude.com/docs/en/skills）。本书为非官方独立读本。
>
> **导航**：[← 16.2 PreToolUse](./02-pre-tool-use.md) · [16.4 Plugins →](./04-plugins.md)

---

## 学习目标

完成本节学习后，你应该能够：

1. **定义** Skill：放在 `.claude/skills/<name>/`（或 `~/.claude/skills/<name>/`）目录里的 `SKILL.md`，由 YAML frontmatter 与 Markdown 正文组成；目录名或 `name` 字段决定 `/命令名`。
2. **解释** `allowed-tools` 的真实含义：激活该 Skill 时这些工具**免询问预先批准**，不会移除其它工具，也不是「强制模型只能用这些工具」。
3. **描述** **渐进披露**：会话启动时只有 name+description 进入上下文，模型判断相关后调用 `Skill` 工具（或用户输入 `/name`）才加载正文；正文加载后在该会话后续轮次中保留。
4. **区分** Skill 与系统提示、项目 `CLAUDE.md`、插件（Plugin）与斜杠命令的边界（自定义命令已并入 Skills，旧式 `.claude/commands/*.md` 仍兼容）。

---

## 生活类比：后厨标准作业程序（SOP）卡片

把 **Skill** 想象成餐厅墙上塑封的 **SOP 卡片**：

- 每张卡片（一个 `SKILL.md`）写明：**何时启用**（frontmatter 里的 `description`）、**允许直接用哪些厨具**（`allowed-tools`，用了不额外请示）、**分步操作**（正文 Markdown）。
- 主厨（**模型**）在接到「海鲜过敏客诉」这类信号时，应**翻牌执行对应 SOP**，而不是即兴发挥。
- 墙上只贴**卡片目录**（description），真要做这道菜才把整张卡片取下来细读（渐进披露）。
- SOP 不是把整个厨房搬走（那是 **Plugin**），也不是监控摄像头（那是 **Hook**）。

---

## Skill 文件结构（真实格式）

推荐结构（官方口径）：

```text
.claude/skills/sql-migration-review/
  SKILL.md            # 必需：frontmatter + 流程
  reference.md        # 可选：需要时再读的参考资料
  scripts/
    check.sh          # 可选：被脚本执行，不整文件进上下文
```

```markdown
---
name: sql-migration-review
description: 审查 SQL 迁移脚本时使用；检查破坏性变更并给出回滚建议
allowed-tools: Read, Grep, Bash(git diff *)
---

## 步骤

1. 阅读 `migrations/` 下最新文件。
2. 搜索破坏性变更关键字 `DROP`、`TRUNCATE`。
3. 生成回滚建议段落。

当前 diff 摘要：

!`git diff --stat`
```

要点：

- **路径**：项目级 `.claude/skills/<name>/SKILL.md`；个人级 `~/.claude/skills/<name>/SKILL.md`；还有企业级、嵌套子目录、`--add-dir` 目录、插件 `skills/<name>/SKILL.md`、claude.ai 同步技能等位置。
- **旧式命令文件** `.claude/commands/<name>.md` 仍兼容，支持相同的 frontmatter（`name`、`paths` 除外），但新工作优先用 Skill。
- `` !`command` `` 是**动态上下文注入**：Claude Code 在把正文交给模型前执行命令并替换该行。
- 建议 `SKILL.md` 控制在 500 行以内，细节放到支持文件里按需读取。
- 验证：`/skills` 查看已加载技能与 token 占用；`/reload-skills` 重新扫描目录；`claude --debug` 排查 frontmatter 解析或命名问题。

---

## frontmatter 字段参考表

所有字段都可选，官方**推荐**写 `description`（Claude 靠它判断何时加载）。字段名必须逐字符匹配（含连字符）；不认识的字段会被静默忽略。**没有 `version` 字段**。

| 字段 | 必填 | 说明 |
|------|------|------|
| `name` | 否 | `/` 菜单显示的命令名，默认取目录名 |
| `description` | 推荐 | 做什么、何时用；与 `when_to_use` 合计在技能列表中截断于 1,536 字符 |
| `when_to_use` | 否 | 补充触发场景/示例请求，追加到 description |
| `argument-hint` | 否 | 自动补全时显示的参数提示，如 `[issue-number]` |
| `arguments` | 否 | 命名位置参数，供正文 `$name` 替换 |
| `disable-model-invocation` | 否 | `true` 时 Claude 不能自动加载；只能用户 `/name` 触发 |
| `user-invocable` | 否 | `false` 时只能由 Claude 调用，`/` 菜单中隐藏 |
| `allowed-tools` | 否 | 激活期间**免询问预批准**的工具列表（空格/逗号分隔或 YAML 列表） |
| `disallowed-tools` | 否 | 激活期间被拒绝的工具（无 `context: fork` 时作用于本回合后续调用） |
| `model` / `effort` | 否 | 用 `/name` 运行时的模型/推理档位（可 `inherit`） |
| `context` / `agent` / `background` | 否 | `context: fork` 时在子代理中运行，可指定子代理类型与是否后台 |
| `hooks` | 否 | 写在 frontmatter 里的 Hook 定义（与 settings 同格式，技能被调用后才注册） |
| `paths` | 否 | 触发该技能的文件 glob（仅 Skill 目录支持） |
| `shell` | 否 | `` !`command` `` 使用的 shell（`bash` / `powershell`） |
| `metadata` / `license` / `compatibility` | 否 | 自定义键值、许可证与兼容性说明（Claude Code 不主动解释前两者语义） |

> 官方文档说明：`allowed-tools` 在 `allowManagedPermissionRulesOnly` 等托管策略下会被忽略；项目技能可自带宽泛预授权，运行前应审查仓库里 `allowed-tools` 的宽度。

---

## Mermaid：Skill 渐进披露

```mermaid
flowchart TD
  S["会话启动：扫描 .claude/skills/*/SKILL.md"]
  I["仅 name + description 进入上下文"]
  U["用户消息 / 模型判断相关"]
  Q{"用户输入 /name 或模型调用 Skill 工具?"}
  L["读取 SKILL.md 正文并渲染（替换 $ARGUMENTS、执行动态上下文命令）"]
  C["正文作为一条消息进入对话并保留"]
  E["模型按正文流程推理与调用工具"]
  S --> I --> U --> Q
  Q -->|是| L --> C --> E
  Q -->|否| E
```

---

## Mermaid：allowed-tools 是预授权，不是工具过滤

```mermaid
flowchart LR
  G["permissions 规则（allow / ask / deny）"] --> J["权限判定"]
  S["Skill allowed-tools（激活期间免询问预批准）"] --> J
  D["Skill disallowed-tools（激活期间拒绝）"] --> J
  H["PreToolUse Hook（allow / deny / ask）"] --> J
  J --> R["执行 / 弹窗询问 / 拒绝"]
  T["模型可用工具集：不变（除非被规则或 Hook 阻断）"] -.-> R
```

---

## 设计示意：渐进披露的最小模型

```typescript
// 设计示意（非源码）：渐进披露，不是「相似度打分检索」
interface SkillEntry {
  name: string;
  description: string;
  dir: string;
}

// 1) 会话启动：只把索引（name + description）放进上下文
const catalog: SkillEntry[] = scanSkillDirs(['.claude/skills', `${os.homedir()}/.claude/skills`]);

// 2) 用户输入 /name，或模型根据 description 判断相关后调用 Skill 工具
async function loadSkillBody(entry: SkillEntry, args: string): Promise<string> {
  const raw = await readFile(`${entry.dir}/SKILL.md`, 'utf8');
  const body = renderFrontmatterAndSubstitutions(raw, args); // $ARGUMENTS、$0/$1、!`cmd`
  return body; // 作为一条消息进入对话
}
```

> 官方文档没有「语义向量打分、score > 0.35、topK」这类检索机制：是否加载由模型根据 `description` 自行判断并调用 `Skill` 工具，或由用户显式输入 `/name`。

---

## 「系统强制模型匹配场景必须调用」的含义

官方并没有「工具选择器过滤非 allowed-tools」的硬门控。真实的约束层次如下：

| 层级 | 行为 | 由谁实现 |
|------|------|----------|
| **软提示** | 正文进入上下文，模型遵循程度取决于指令清晰度 | Skill 正文 |
| **预授权** | 激活期间 `allowed-tools` 列出的工具免询问 | `allowed-tools`（主对话中，激活回合结束后的下一条消息即清除；想整个会话免询问请写 `permissions.allow`） |
| **临时禁用** | 激活期间禁用某些工具 | `disallowed-tools` |
| **硬阻止** | 指定工具或命令一律拒绝 | `permissions.deny`、PreToolUse Hook |
| **审计** | 记录模型是否跳过流程 | transcript / 遥测（自定义 Hook 亦可） |

**谁能硬阻止**：`permissions` 规则与 PreToolUse Hook。Skill 本身是「流程与知识」，不是安全边界。

---

## Skills 与 Hooks 协作

| 场景 | Hook | Skill |
|------|------|-------|
| 拦截非法 `Bash` | PreToolUse | 提供合规替代步骤 |
| 数据外泄 | deny | 正文写明脱敏清单 |
| 长流程一致性 | PostToolUse 记录 | 步骤模板 |
| 技能自带守卫 | Skill frontmatter 的 `hooks`（技能被调用后注册） | 同一 `SKILL.md` 内声明 |

---

## 组织治理建议

| 实践 | 说明 |
|------|------|
| **单一职责** | 一 Skill 一主题，避免万行 Markdown（正文建议 <500 行，长资料拆支持文件） |
| **可测试** | 给 `description` 写触发样例句；用 `/skills` 与真实提问验证是否会加载 |
| **版本化** | 用 Git 管理与 changelog；frontmatter 无 `version` 字段，可在 `metadata` 里记录 |
| **评审** | PR 模板检查 `allowed-tools` 是否过宽（它是免询问预授权） |
| **控制调用方** | 有副作用的工作流加 `disable-model-invocation: true`；纯背景知识加 `user-invocable: false` |

---

## 反模式表

| 反模式 | 后果 |
|--------|------|
| `allowed-tools` 写得过宽（如不限定命令的 `Bash`） | 激活期间大量操作免询问，失去最小权限 |
| `description` 不写触发场景 | 模型不知道何时加载，技能形同虚设 |
| 复制粘贴旧流程 | 模型上下文膨胀，且正文加载后跨轮持续计费 |
| 把密钥写进 `SKILL.md` | 随仓库提交、进入上下文，易泄露 |

---

## 与 Plugins 的边界（预告）

| 对比 | Skills | Plugins |
|------|--------|---------|
| 交付形态 | 单个目录（`SKILL.md` + 支持文件） | 目录包 `.claude-plugin/plugin.json` + 多类组件 |
| 命令扩展 | 自带 `/skill-name` | 打包 skills/commands，出现为 `/plugin:command` |
| 运行时成本 | 仅为 description 常驻；正文按需 | 同左，另可含常驻 MCP 进程与 Hook |
| 是否可独立使用 | 是 | 是（通常由 marketplace 分发） |

---

## 常见问题 FAQ

| 问题 | 回答方向 |
|------|----------|
| Skill 能访问密钥吗？ | 不应明文写进 `SKILL.md`；走环境变量/密钥管理，并配合权限规则。 |
| 多 Skill 同时命中？ | 终端提示符可在一条消息开头堆叠多个技能（最多 6 个），尾部文本作为共同 `$ARGUMENTS`；正文各自加载，注意 token 预算。 |
| 与 `CLAUDE.md` 的关系？ | `CLAUDE.md` 是每会话常驻的事实与约定；Skill 只有 description 常驻、正文按需加载，适合可复用的流程。 |
| 自定义命令还能用吗？ | 能。自定义命令已并入 Skills；`.claude/commands/<name>.md` 继续工作。 |

---

## 小结

- **Skills** = `.claude/skills/<name>/SKILL.md` + frontmatter，主打**渐进披露、可组合**的工作流。
- **`allowed-tools`** 是激活期间的**预授权**，不是工具白名单；硬限制靠 `permissions` 与 PreToolUse Hook。
- 与 **PreToolUse** 叠加可形成**软+硬**双层治理。

---

## 课后自测

1. 为一个「安全依赖升级」主题起草 frontmatter（含 `description` 与 `allowed-tools` 列表）。
2. 解释 `allowed-tools` 与 `permissions.allow` 的区别（作用时长、作用域、是否移除其它工具）。
3. 列举两个应放在 Hook 而非 Skill 的策略例子。

---

**上一节**：[16.2 PreToolUse](./02-pre-tool-use.md)  
**下一节**：[16.4 Plugins](./04-plugins.md)
