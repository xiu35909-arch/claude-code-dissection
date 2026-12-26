# 16.4 Plugins — 用 manifest 打包的扩展单元

> **版本与来源**：本部分架构描述基于 2026-03 公开流传的 Claude Code v2.1.88 快照的社区还原与分析，未经 Anthropic 官方确认；涉及产品行为处已按 2026-12 官方文档核对（https://code.claude.com/docs/en/plugins 、https://code.claude.com/docs/en/plugins/security）。本书为非官方独立读本。
>
> **导航**：[← 16.3 Skills](./03-skills.md) · [16.5 MCP 注入 →](./05-mcp-injection.md)

---

## 学习目标

完成本节学习后，你应该能够：

1. **定义** Plugin：以 **`.claude-plugin/plugin.json`** 为 manifest、按约定目录自动发现组件的扩展包，可打包 skills、agents、hooks、MCP servers 等。
2. **解释** `disable-model-invocation`（命令/Skill 的 frontmatter 布尔值）的用途：**阻止 Claude 自动调用这个命令/技能**，迫使**用户显式**输入 `/name`——它不是插件字段，也不是「禁用某个工具」。
3. **对比** Plugin 与 Skill 在**交付物、生命周期、信任面**上的差异，并说清插件的真实信任模型：**插件不是沙箱**，随包 hooks 与 MCP server 以你的用户权限执行。
4. **列举** 插件开发与分发要点：marketplace 安装、命名空间（`/plugin:command`、`plugin:agent`、`mcp__plugin_<plugin>_<server>__<tool>`）、`${CLAUDE_PLUGIN_ROOT}`、版本与供应链风险。

---

## 生活类比：机场里的「品牌专柜」

- **Skill** 像**机上杂志**里的服务流程页——轻、可复制、贴在座椅后背。
- **Plugin** 像航站楼里占地几十平米的**免税店**：有**独立装修**（目录）、**专属店员培训**（skills/agents/commands）、**自己的安检流程**（hooks）、**自己的供货渠道**（MCP servers），甚至规定「某些操作只能本人到柜台办」（`disable-model-invocation`）。
- 但请记住：这家店不是「受监管的特区」——**它用的就是你的通行证**。店员能干什么，取决于你给它的信任。

---

## 插件信任模型（先读这一节）

官方文档的表述很直接：**What the plugin runs, it runs as you.**

- 插件**没有** `permissions` 字段，也没有声明式权限清单；它**不是沙箱**。
- 插件自带的 **hooks 可执行任意 shell 命令**（也可发起 HTTP 请求、调用 MCP 工具等），在触发的生命周期事件上以你的权限运行。
- 插件自带的 **`.mcp.json` 可以拉起任意本地进程**或连接远端服务器。
- 一个启用的插件是**每个会话的一部分**：它的技能/代理 description 每轮都在上下文里，MCP 进程常驻。

**结论**：只安装审计过或可信来源的插件。安装前至少检查：

1. `.claude-plugin/plugin.json` 的作者、仓库、许可证与版本；
2. `hooks/hooks.json` 里有没有 shell 命令、跑什么脚本；
3. `.mcp.json` 启动哪些本地进程、连哪些 URL；
4. `scripts/` 是否需要网络或凭据；
5. marketplace 的层级（official / community / third-party）与是否锁定版本。

---

## Plugin 目录结构

```text
my-plugin/
  .claude-plugin/
    plugin.json          # manifest（必需）
  skills/
    review/
      SKILL.md           # → /my-plugin:review
  agents/
    reviewer.md          # → plugin-name:reviewer 子代理
  hooks/
    hooks.json           # 随插件注册的 Hooks
  .mcp.json              # 随插件启动的 MCP servers
  commands/
    deploy.md            # 兼容旧式命令文件 → /my-plugin:deploy
```

组件按约定目录**自动发现**，无需在 manifest 里逐条登记。也可以用 manifest 的路径字段（如 `commands`、`skills`、`hooks`、`mcpServers`）覆盖默认位置。

---

## manifest 字段教学表（`.claude-plugin/plugin.json`）

| 字段 | 说明 |
|------|------|
| `name` | 插件唯一标识，也用于命名空间前缀 |
| `version` | SemVer |
| `description` | 一句话说明 |
| `author` / `homepage` / `repository` / `license` | 元数据，供安装前审查 |
| `keywords` | 检索标签 |
| `commands` / `skills` / `hooks` / `mcpServers` 等 | 可选：覆盖默认组件路径 |

> **没有** `permissions`（不存在插件级网络/文件权限声明），也**没有** `disableModelInvocation` / `disableModelInvocationFor` 数组。`disable-model-invocation` 写在**单个命令或 Skill 的 frontmatter**里。

---

## Mermaid：Plugin 生命周期

```mermaid
flowchart TD
  D["发现插件：marketplace 或 --plugin-dir 本地目录"]
  V["读取并校验 .claude-plugin/plugin.json"]
  L["加载组件：skills / agents / hooks / .mcp.json"]
  B["合并 Hooks、注册 MCP servers 与命名空间"]
  R["会话运行：事件触发时激活"]
  D --> V
  V --> L
  L --> B
  B --> R
```

---

## Mermaid：disable-model-invocation 语义

```mermaid
flowchart LR
  subgraph auto["模型自动路径"]
    M["Claude 通过 Skill 工具自动加载"]
  end
  subgraph manual["用户显式路径"]
    U["输入 /deploy 或 /plugin-name:command"]
  end
  X["带副作用的命令 / 技能（frontmatter 设 disable-model-invocation: true）"]
  M -.->|被阻止| X
  U -->|允许| X
```

> 它阻止的是「Claude 自动运行**这个命令/技能**」，不是「Claude 调用某个工具」。想拦住 Jira 建单之类的**工具调用**，要用 PreToolUse Hook 或 `permissions.deny`。

---

## 真实配置示例

**`.claude-plugin/plugin.json`**：

```json
{
  "name": "payments-plugin",
  "version": "1.0.0",
  "description": "支付团队的值班与工单流程",
  "author": { "name": "Payments Platform Team" },
  "license": "MIT",
  "keywords": ["payments", "triage"]
}
```

**`hooks/hooks.json`**（插件 hooks 的格式与 settings 相同，可带顶层 `description`）：

```json
{
  "description": "自动格式化",
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Write|Edit",
        "hooks": [
          {
            "type": "command",
            "command": "${CLAUDE_PLUGIN_ROOT}/scripts/format.sh",
            "args": [],
            "timeout": 30
          }
        ]
      }
    ]
  }
}
```

**`commands/deploy.md`**（文件名即命令名；`disable-model-invocation` 写在这里）：

```markdown
---
description: 部署到指定环境（仅人工触发）
argument-hint: "[staging|production]"
disable-model-invocation: true
allowed-tools: Bash(git status *) Bash(npm run build *)
---

部署到 $ARGUMENTS：
1. 运行测试
2. 构建
3. 推送到目标环境
```

---

## 获取与安装：marketplace 与 `/plugin`

marketplace 是一个包含 `.claude-plugin/marketplace.json` 的目录或仓库（是目录，不是托管商店）。Claude Code 首次启动交互终端时会自动加入 Anthropic 官方 marketplace（`claude-plugins-official`）。

| 操作 | 命令 |
|------|------|
| 打开插件菜单（Discover / Installed / Marketplaces） | `/plugin` |
| 添加 marketplace | `/plugin marketplace add <repo\|path>` |
| 安装插件 | `/plugin install <name>@<marketplace>` |
| 禁用/启用 | `/plugin disable <name>` / `/plugin enable <name>`（或 `claude plugin disable`） |
| 重新加载插件 | `/reload-plugins`（可能使 prompt 缓存失效时会提示） |
| 本地开发直接加载目录 | `claude --plugin-dir ./my-plugin` |

安装后的插件组件会以命名空间出现：技能/命令 `/plugin-name:command`，子代理 `plugin-name:agent`。

---

## 自定义命令与 Slash（衔接 16.6）

| 维度 | 说明 |
|------|------|
| 发现 | 自动发现 `commands/*.md` 或 `skills/*/SKILL.md`；可用 manifest 路径字段覆盖 |
| 解析 | 用户输入 `/payments-plugin:triage 123`；插件前缀隔离命名空间 |
| 文档 | 命令文件 frontmatter 的 `description` / `argument-hint`，正文用 `$ARGUMENTS` |

详见 [16.6](./06-custom-commands.md)。

---

## 与 Hooks / Skills 的组合矩阵

| 组合 | 用途 |
|------|------|
| Plugin + PreToolUse | 随包分发安全策略 |
| Plugin + Skill | 插件内置 SOP 模板 |
| Plugin + MCP | 插件经 `.mcp.json` 自带 MCP server |
| Plugin + Agent | 分发团队成员可委派的子代理 |

---

## 名称空间与冲突

| 对象 | 命名空间 / 变量 |
|------|------------------|
| 命令 / 技能 | `/plugin-name:command`、`/plugin-name:skill`（如 `my-plugin/skills/review/SKILL.md` → `/my-plugin:review`） |
| 子代理 | `plugin-name:agent`（Hook matcher 可写 `^my-plugin:reviewer$`） |
| MCP 工具 | `mcp__plugin_<plugin-name>_<server-name>__<tool>` |
| 路径变量 | `${CLAUDE_PLUGIN_ROOT}`（安装目录）、`${CLAUDE_PLUGIN_DATA}`（跨更新保留的数据目录）；插件 hooks 的 exec form 还支持 `${user_config.*}` |
| 与内置重名 | 插件自带前缀，不直接覆盖内置命令；MCP 工具按 server 段隔离 |

> 不存在 `plugin__myplugin__tool` 工具名前缀，也不会自动注入 `PLUGIN_MYPLUGIN_*` 环境变量。

---

## 测试与发布

| 阶段 | 建议 |
|------|------|
| 本地 | `claude --plugin-dir ./my-plugin` 加载；用 `/plugin` 与 `/hooks` 检查组件是否注册 |
| CI | 校验 manifest JSON 与 schema、打包体积、许可证与脚本权限 |
| 发布 | SemVer + changelog；在 marketplace 的 `.claude-plugin/marketplace.json` 中登记 |

---

## 安全表

| 风险 | 缓解 |
|------|------|
| 恶意 Hook | 仅安装可信来源；安装前读 `hooks/hooks.json`；安装后用 `/hooks` 审阅来源 |
| 随包 MCP 进程 / 远端连接 | 审查 `.mcp.json` 的 `command`/`args`/`url`；只启用需要的插件 |
| 供应链 | 锁定版本；关注 marketplace 层级；组织可用托管设置做 allowlist/force-install |
| 上下文占用 | 插件技能/代理 description 每轮常驻；装前看 Context cost，装后用 `/plugin` 停用不用的 |

---

## 常见问题 FAQ

| 问题 | 回答方向 |
|------|----------|
| Plugin 能改核心二进制吗？ | 不能改 Claude Code 二进制，但**也不是沙箱**：随包 hooks 可执行任意 shell 命令、`.mcp.json` 可拉起本地进程，都以你的用户权限执行；只装可信来源。 |
| 禁用模型调用后 UX？ | 在命令或 Skill 的 frontmatter 设 `disable-model-invocation: true`，用户用 `/name` 显式触发；它不阻止模型调用同名工具。 |
| 与 monorepo 兼容？ | 本地开发用 `claude --plugin-dir <path>`；分发用 marketplace 添加本地目录。 |
| 如何确认插件加载到哪一步？ | 看 `/plugin` 的 Installed 页、`/hooks`、`/mcp` 与 `claude --debug` 日志。 |

---

## 小结

- **Plugins** 提供 **manifest + 组件目录** 的**打包分发**能力，本身**没有沙箱**。
- **`disable-model-invocation`** 把带副作用的**命令/技能**从「模型可自动触发」降级为「**用户显式**」；它不用于禁用工具。
- 与 **Skills**、**Hooks**、**MCP** 可叠加，需注意**命名空间**、**缓存失效**与**信任边界**。

---

## 官方文档依据

- Plugins overview：https://code.claude.com/docs/en/plugins
- 安装与管理：https://code.claude.com/docs/en/plugins/install
- 创建插件与组件：https://code.claude.com/docs/en/plugins/create
- 插件安全与信任：https://code.claude.com/docs/en/plugins/security

---

## 课后自测

1. 设计一个插件命令：仅允许人工触发生产数据库只读查询，并在命令文件中写出对应的 frontmatter 字段。
2. 解释为何「禁用模型调用该命令」不等于「禁用某个工具」。
3. 列出插件加载失败时应有的三级降级策略。

---

**上一节**：[16.3 Skills](./03-skills.md)  
**下一节**：[16.5 MCP 动态指令注入](./05-mcp-injection.md)
