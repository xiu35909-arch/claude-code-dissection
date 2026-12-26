# 附录 B · 命令速查表

> **版本与来源**：本表以 **2026-12-22** 官方文档（`commands`、`cli-reference`、`interactive-mode`、`settings`，https://code.claude.com/docs/en/commands 等）为准；与源码相关的位置描述来自 2026-03 公开流传的 Claude Code v2.1.88 快照的社区还原（未经 Anthropic 官方确认）。斜杠命令与 CLI 开关随版本变化很快，若与终端内 `/help`、`claude --help` 或官方文档冲突，**以运行时输出与官方文档为准**。路径以 macOS/Linux 为例（Windows 上 `~/.claude` 即 `%USERPROFILE%\.claude`）。本书为非官方独立读本。

---

## 1. 配置与状态文件位置（总表）

| 类别 | 路径（2026-12 官方 settings / claude-directory 口径） | 用途 |
|------|------------------------------------------------------|------|
| 用户级设置 | `~/.claude/settings.json` | 个人偏好：主题、编辑器模式、默认模型、个人权限规则 |
| 共享项目设置 | `.claude/settings.json` | 团队权限、Hooks、插件、项目环境变量（可提交入库） |
| 项目本地设置 | `.claude/settings.local.json` | 仅本人在本项目的覆盖（「Yes, and don't ask again」写入此处；不提交） |
| 托管设置 | 系统目录 `managed-settings.json`、MDM 策略或服务端托管（claude.ai 管理台） | 组织级安全策略，个人文件与 `--settings` 无法覆盖 |
| 自管全局状态 | `~/.claude.json` | 账号信息、个人 MCP 配置、目录信任决定、`/config` 写入的全局配置键 |
| 项目指令 | `./CLAUDE.md`、`./CLAUDE.local.md`、`.claude/rules/*.md` | 项目规则与文档入口（与 `~/.claude/CLAUDE.md` 拼接加载） |
| 用户指令 | `~/.claude/CLAUDE.md` | 跨项目的个人偏好 |
| 凭据 | macOS 钥匙串（`Claude Code-credentials`）；Linux/Windows：`~/.claude/.credentials.json` | 登录令牌；API Key 也可用 `ANTHROPIC_API_KEY` 或 `claude setup-token` |
| 会话记录 | `~/.claude/projects/<encoded-cwd>/<session-uuid>.jsonl` | transcript（单文件追加式 JSONL），供 `--resume`/`-c` 使用 |
| 自动记忆 | `~/.claude/projects/<project>/memory/MEMORY.md` | auto memory 入口与主题文件 |
| 文件快照 | `~/.claude/file-history/` | `/rewind` 回退用的编辑前快照 |
| 调试日志 | `~/.claude/debug/` | 开启 `--debug` 或 `/debug` 时写入的会话日志 |
| 命令历史 | `~/.claude/history.jsonl` | 输入历史，供上箭头与 `Ctrl+R` 搜索 |
| 插件与技能 | `~/.claude/plugins/`、`.claude/skills/<name>/SKILL.md` | 插件市场安装记录；技能定义（旧的 `.claude/commands/*.md` 仍兼容） |
| Shell 集成 | `~/.zshrc` / `~/.bashrc` | PATH、别名、`ANTHROPIC_*` 等环境变量 |

> 可用 `CLAUDE_CONFIG_DIR` 把 `~/.claude` 及 `~/.claude.json` 改到其他目录（企业多账号、隔离环境常用）。

**设置优先级（高 → 低，2026-12 官方）：**

```mermaid
flowchart TB
  subgraph 设置优先级_官方_2026_12
    M[托管设置 managed] --> C[命令行 --settings]
    C --> L[项目本地 .claude/settings.local.json]
    L --> P[共享项目 .claude/settings.json]
    P --> U[用户 ~/.claude/settings.json]
  end
```

> 环境变量**不是**这套优先级里的独立一层：某个行为同时有 shell 变量和 settings 键时，谁生效**按 key 逐对决定**（例如 `ANTHROPIC_MODEL` 覆盖任意文件里的 `model`，而 `ANTHROPIC_DEFAULT_MODEL` 只在没有文件设置 `model` 时生效）。权限规则合并时 **deny > ask > allow**，列表型键（如 `permissions.allow`）跨文件合并不是覆盖。

---

## 2. 常用 CLI 参数（大表）

先看子命令；`claude --help` 不会列出全部 flag，完整列表见官方 `cli-reference`。

| 参数 / 子命令 | 说明 | 备注 |
|---------------|------|------|
| `claude` / `claude "query"` | 启动交互会话（可带初始提示） | 首次会询问是否信任工作目录 |
| `-p` / `--print` | 非交互输出后退出（脚本/CI） | 注意秘文不要进日志 |
| `-c` / `--continue` | 继续当前目录最近一次会话 | `-p --continue` 也会包含 `-p`/SDK 会话 |
| `-r` / `--resume [id\|name]` | 按 ID 或名称恢复，或打开会话选择器 | 可配合 `--fork-session` 复制分叉 |
| `--fork-session` | 恢复时创建新 session ID | 与 `-r`/`-c` 连用 |
| `--model <alias\|id>` | 指定模型（`opus`/`sonnet`/`haiku`/`fable` 等） | 覆盖 `model` 设置与 `ANTHROPIC_MODEL` |
| `--effort <low…max\|ultracode>` | 设置推理力度档位 | 可选档位取决于模型 |
| `--permission-mode <mode>` | 以指定权限模式启动：`default`（别名 `manual`）、`acceptEdits`、`plan`、`auto`、`dontAsk`、`bypassPermissions` | 覆盖设置里的 `defaultMode` |
| `--dangerously-skip-permissions` | 等价于 `--permission-mode bypassPermissions` | 仅限隔离容器/VM；deny 规则仍生效 |
| `--allowedTools` / `--allowed-tools` | 列出免询问的工具/规则 | 可写 `"Bash(npm test)" "Read"` |
| `--disallowedTools` / `--disallowed-tools` | 拒绝规则；裸工具名会从上下文移除该工具 | `"Bash(git log *)" "Edit"` |
| `--tools` | 限制可用的内置工具（`""` 全禁、`"default"` 默认集） | **不是**权限白名单；不影响 MCP 工具 |
| `--add-dir <path>` | 追加可读写的工作目录 | 不会自动发现该目录下的 `.claude/` 配置 |
| `--settings <file\|json>` | 单次会话覆盖设置（位于托管之下、文件之上） | 只对本次会话生效 |
| `--mcp-config <file\|json>` | 从指定配置加载 MCP 服务器 | 配合 `--strict-mcp-config` 可忽略其他来源 |
| `--strict-mcp-config` | 只用 `--mcp-config` 提供的 MCP 服务器 | 多项目隔离常用 |
| `--append-system-prompt "…"` | 在默认系统提示末尾追加文本 | `--system-prompt` 会整体替换默认提示 |
| `--agents '<json>'` | 以 JSON 动态定义自定义子代理 | `-p` 模式下也可传 JSON 文件路径 |
| `--plugin-dir <path>` | 仅为本次会话加载插件目录 / `.zip` | 可重复 |
| `--worktree` / `-w [name]` | 在 `<repo>/.claude/worktrees/<name>` 的隔离工作树启动 | 配合 `--tmux` 可用分屏 |
| `--bg` / `--background` | 作为后台 agent 启动并立即返回 | 与 `-p` 互斥 |
| `--bare` | 精简模式：跳过 hooks/技能/MCP/CLAUDE.md 等自动发现 | 快速脚本调用 |
| `--safe-mode` | 禁用自定义配置以排查坏配置 | 认证、模型、内置工具、权限照常 |
| `--debug [=cats]` / `--verbose` | 调试日志（可分类）/ 逐轮详细输出 | 生产流水线慎用 |
| `--max-turns <n>` | 限制 agentic 轮数（仅 `-p`） | 默认不限 |
| `--max-budget-usd <amount>` | 估算花费达到上限即停（仅 `-p`） | 客户端估算，可能略有超出 |
| `--output-format text\|json\|stream-json` | 打印模式输出格式 | `stream-json` 需配合 `--verbose` |
| `--json-schema '<schema>'` | 让打印模式输出符合 JSON Schema 的结果 | 仅 `-p` |
| `--no-session-persistence` | 不把会话写入磁盘（仅 `-p`） | 任何模式可用 `CLAUDE_CODE_SKIP_PROMPT_HISTORY` |
| `--fallback-model <list>` | 主模型过载时按序回退 | 如 `--fallback-model sonnet,haiku` |
| `--init` / `--init-only` | 运行 Setup/SessionStart Hook（仅 `-p`） | 用于会话前置初始化 |
| `--name` / `-n <name>` | 给会话起显示名（`/resume` 与终端标题可见） | 之后可用 `claude -r <name>` |
| `--session-id <uuid>` | 指定会话 UUID | 必须是合法 UUID |
| `--ide` | 启动时自动连接唯一可用的 IDE | 多 IDE 时无效 |
| `--chrome` / `--no-chrome` | 启用/禁用 Chrome 浏览器集成 | 需扩展配合 |
| `--remote-control` / `--rc` | 交互会话同时开启 Remote Control | 也可用 `claude remote-control` 服务端模式 |
| `--version` / `-v` | 显示版本 | 提 issue 时附上 |
| `--help` / `-h` | 帮助 | 首选真相源之一 |
| `claude update` | 升级到最新版本 | 或使用对应包管理器 |
| `claude doctor` | 终端内只读诊断：安装健康、设置校验错误等 | 会话内 `/doctor` 可提出并应用修复 |
| `claude install [version]` | 安装/重装原生二进制（`stable`/`latest` 或具体版本号） | 修复安装用 |
| `claude auth login\|logout\|status` | 登录 / 登出 / 查看认证状态（`--console` 走 Console 计费） | `status --text` 输出人类可读 |
| `claude setup-token` | 生成供 CI/脚本使用的长时 OAuth token（仅打印，不保存） | 需要 Claude 订阅 |
| `claude mcp …` | 管理 MCP：`add`、`add-json`、`list`、`get`、`remove`、`login`、`logout` | `--transport stdio\|http\|sse` |
| `claude plugin …` | 管理插件（`install`、`list`、`enable`、`disable` 等） | 别名 `claude plugins` |
| `claude agents` | 打开 agent view 管理后台会话 | `--json` 便于脚本 |
| `claude logs <id>/attach <id>/stop <id>/respawn <id>/rm <id>` | 查看、接入、停止、重启、移除后台会话 | 后台会话管理 |
| `claude purge [path]` | 清理某项目的本地状态（transcript、调试日志、历史等） | 先 `--dry-run` 预览 |
| `claude remote-control` | 启动 Remote Control 服务器（别名 `claude rc`） | 从 claude.ai / 手机控制会话 |

> 具体子命令名请以 `claude --help` 与官方 `cli-reference` 为准；不存在 `claude chat`、`claude diagnose` 等子命令。

---

## 3. 环境变量（大表）

| 变量名 | 作用 | 安全 / 使用提示 |
|--------|------|-----------------|
| `ANTHROPIC_API_KEY` | 使用 Anthropic API Key 认证 | 勿提交 git；CI 用密钥管理；首次运行会询问是否使用 |
| `ANTHROPIC_AUTH_TOKEN` | 部分网关 / 自定义端点的 Bearer 令牌 | 仅在你明确配置的网关下使用；同样不可入库 |
| `ANTHROPIC_BASE_URL` | 指向自定义 API 网关 / 代理 | 确认证书与租户策略；不要指向来源不明的中转 |
| `ANTHROPIC_MODEL` | 覆盖任意设置文件中的 `model` 键 | 与 `--model` 共用时以 `--model` 为准 |
| `ANTHROPIC_DEFAULT_MODEL` | 仅在没有任何文件设置 `model` 时生效 | 优先级低于 `ANTHROPIC_MODEL` 与 settings |
| `CLAUDE_CONFIG_DIR` | 把 `~/.claude` 与 `~/.claude.json` 改到其他目录 | 多账号 / 隔离环境；切换后自管状态不共享 |
| `CLAUDE_CODE_USE_BEDROCK` / `CLAUDE_CODE_USE_VERTEX` | 切换到 Amazon Bedrock / Google Cloud Agent Platform | 配合 `/setup-bedrock`、`/setup-vertex` 向导 |
| `CLAUDE_CODE_SIMPLE` | 等价于 `--bare` 的精简模式开关 | 跳过 hooks、技能、MCP、CLAUDE.md 等发现 |
| `CLAUDE_CODE_SKIP_PROMPT_HISTORY` | 不保存提示历史 / 会话持久化 | 任何模式都可用（`--no-session-persistence` 仅 `-p`） |
| `CLAUDE_CODE_DEBUG_LOGS_DIR` | 指定调试日志目录 | `--debug-file` 优先级更高 |
| `MCP_TIMEOUT` | MCP 服务器启动等待超时（默认 30 秒） | `-p` 模式下首个回合前会等待 |
| `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY` | 企业网络代理 | 企业网络常见；按组织策略配置 |
| `NO_COLOR` | 关闭 ANSI 颜色 | 通用约定，日志采集友好 |
| `CI` | 通用 CI 环境标记 | 不是 Claude Code 专属；CI 中应显式用 `-p` 等开关 |
| `NODE_OPTIONS` | Node 运行时参数 | 仅对需要 Node 的子进程/封装有效；原生二进制本身不由 Node 运行 |
| `CLAUDE_CODE_*`（其余产品开关） | 产品专属功能开关与环境变量 | 数量与含义随版本变化，查官方 `env-vars` 页面，不要照抄社区猜测 |

---

## 4. 斜杠命令 / 内置指令（2026-12 官方 `commands` 汇总）

> 下表按用途摘录 2026-12 官方 `commands.md` 收录的常用命令（含别名）；完整列表、版本要求（如 `/autocompact`、`/changelog`）与权限差异见官方文档。命令只在**消息开头**才被识别；一次消息里最多可链式调用 6 个 skill。

### 4.1 会话与上下文

| 斜杠命令 | 功能 |
|----------|------|
| `/clear [name]` | 开始一个上下文为空的新会话（别名 `/reset`、`/new`）；想保留对话只腾空间请用 `/compact` |
| `/compact [instructions]` | 压缩历史，可附带摘要焦点说明 |
| `/autocompact [auto\|<tokens>]` | 查看或设置自动压缩窗口（如 `500k`）；需 v2.1.221+ |
| `/context [all]` | 以彩色网格查看上下文占用与优化建议 |
| `/resume [session]` | 按 ID/名称恢复会话或打开选择器（别名 `/continue`） |
| `/rename [name]` | 重命名当前会话 |
| `/rewind` | 回退代码/对话到检查点，或从某条消息开始摘要（别名 `/checkpoint`、`/undo`） |
| `/branch [name]` | 从当前对话分支出去试另一条路，保留原对话 |
| `/fork [prompt]` | 把当前对话复制为新的后台会话，本会话继续工作 |
| `/btw [question]` | 问一个不进入对话历史的旁支问题 |
| `/recap` | 生成当前会话的一句话回顾 |
| `/export [filename]` | 把当前对话导出为纯文本 |
| `/copy [N]` | 复制最近（或第 N 近）条助手回复到剪贴板 |
| `/exit` | 退出 CLI（别名 `/quit`；在附加的后台会话里为断开连接，会话继续运行） |

### 4.2 仓库、配置与权限

| 斜杠命令 | 功能 |
|----------|------|
| `/init` | 生成初始 `CLAUDE.md`（设 `CLAUDE_CODE_NEW_INIT=1` 可走交互向导） |
| `/memory` | 编辑 `CLAUDE.md`、开关 auto memory、查看自动记忆条目 |
| `/model [model]` | 切换模型并保存为新会话默认；选择器里按 `s` 仅切换本次会话 |
| `/effort [level\|auto\|status]` | 设置推理力度（`low`…`xhigh`、`max`、`auto`） |
| `/config [key=value]` | 打开设置界面或直接设键（别名 `/settings`）；Vim 模式在「Editor mode」里切换 |
| `/permissions` | 管理 allow / ask / deny 规则、工作目录与 auto 模式拒绝记录（别名 `/allowed-tools`） |
| `/sandbox` | 开关 Bash 沙箱（支持平台；默认关闭） |
| `/add-dir <path>` / `/cd <path>` | 追加工作目录 / 把当前会话移到新工作目录 |
| `/plan [description]` | 让 Claude 先写计划再动手（plan 模式或侧栏） |
| `/mcp [(reconnect\|enable\|disable) …]` | 管理 MCP 连接与 OAuth 登录 |
| `/hooks` | 查看 Hook 配置 |
| `/agents` | 提示如何管理子代理（`/agents` 在 v2.1.197 及更早版本打开交互式管理界面） |
| `/plugin [list\|install\|enable\|disable]` | 管理插件（无参数打开插件菜单） |
| `/skills` | 列出可用技能，可按 token 数排序并切换可见性 |
| `/tasks` | 查看与管理当前会话的后台工作（别名 `/bashes`） |
| `/status` | 打开设置界面的 Status 页：版本、模型、账号、连通性 |
| `/doctor` | 安装/设置/扩展/`CLAUDE.md` 体检，可提出并应用修复（别名 `/checkup`） |
| `/debug [description]` | 为当前会话开启调试日志并协助分析 |
| `/theme`、`/tui [classic\|fullscreen]`、`/terminal-setup`、`/keybindings` | 主题、渲染器、终端键位、自定义快捷键 |
| `/login`、`/logout` | 登录 / 登出 Anthropic 账号 |
| `/usage`（别名 `/cost`、`/stats`） | 查看会话费用、套餐用量限额与活动统计 |
| `/insights` | 生成近期会话使用模式的 HTML 报告 |

### 4.3 审查、交付与后台/远程

| 斜杠命令 | 功能 |
|----------|------|
| `/diff` | 查看工作区改动（含 Claude 已做的编辑） |
| `/code-review [level] [--fix] [pr#]` | 审查当前 diff 或指定 PR 的正确性缺陷（别名 `/review`；`ultra` 走云端多代理审查） |
| `/security-review` | 审查当前分支相对默认分支的安全风险 |
| `/simplify [target]` | 审查改动中的复用、简化、效率问题并应用修复（不找正确性 bug） |
| `/ship [level] [pr]` / `/steward [pr]` | 提交推送、开 PR 并持续跟进评审意见与失败检查（`/steward` 不先做本地审查） |
| `/background [prompt]` | 把整个会话分离为后台 agent，释放终端（别名 `/bg`） |
| `/batch <instruction>` | 把大改拆成 5–30 个独立单元，在各自 worktree 里并行推进 |
| `/remote-control` | 让本会话可从 claude.ai 远程控制（别名 `/rc`） |
| `/teleport` | 把云端会话拉回本地终端（别名 `/tp`） |
| `/desktop` | 在 Claude Code Desktop 应用里继续当前会话（别名 `/app`） |
| `/help` | 帮助与可用命令列表 |
| `/feedback` / `/bug` / `/share` | 反馈问题并附带会话上下文（发送前有同意确认） |

### 4.4 常见误记（不是当前官方内置命令）

| 名称 | 说明 |
|------|------|
| `/index`、`/grep`、`/tools` | 不是 Claude Code 内置斜杠命令；代码搜索交给 Bash /（旧版的）Grep、Glob 工具，工具列表见 `/status` 或官方 `tools-reference` |
| `/vim` | 已在 v2.1.92 移除；请用 `/config` → Editor mode 切换 Vim 编辑模式 |
| `/pr-comments` | 已在 v2.1.91 移除；直接让 Claude 查看 PR 评论 |
| `/ultraplan` | 已移除；改用 plan 模式 |
| `claude chat`、`claude diagnose` | 不是 CLI 子命令（见 `claude --help`） |

```mermaid
mindmap
  root((斜杠命令 2026-12))
    会话
      clear
      compact
      context
      resume
      rewind
    仓库与配置
      init
      memory
      model
      permissions
      mcp
      hooks
      skills
    审查与交付
      diff
      code-review
      security-review
      plan
      ship
    后台与远程
      background
      batch
      tasks
      remote-control
    帮助与诊断
      help
      status
      doctor
      debug
      usage
```

---

## 5. 自然语言指令模板（可复制）

| 场景 | 模板 |
|------|------|
| Bug 修复 | 「在分支 `{branch}` 上修复 `{issue}`：先复现，再写失败测试，再最小修复；禁止扩大范围。」 |
| 重构 | 「行为不变重构 `{module}`：列出公开 API 不变清单；每步可编译通过。」 |
| 加测试 | 「为 `{path}` 补充覆盖 `{场景}` 的测试，使用现有测试框架与风格。」 |
| 文档 | 「面向 `{读者}` 更新 `{path}`：包含示例命令与常见错误。」 |
| 安全审查 | 「审查 `{PR}` 的秘文、注入、路径穿越风险；输出分级结论。」 |
| 性能 | 「分析 `{path}` 的热路径，给出可验证的基准或复杂度说明。」 |

---

## 6. Git 与 Agent 协作常用命令

| 命令 | 用途 |
|------|------|
| `git status -sb` | 快速看改动面 |
| `git diff` | 审查 Agent 改动 |
| `git stash push -m "wip"` | 人类临时接管前保存 |
| `git worktree add` | 并行尝试不同方案（Claude Code 侧可用 `claude -w` 或 `/batch` 自动建隔离工作树） |
| `git worktree list` | 看清当前有哪些工作树，回收前先核对 |

---

## 7. MCP 速查

| 项 | 说明 |
|----|------|
| 配置位置 | 项目共享 `.mcp.json`；用户级在 `~/.claude.json`；也可用 `--mcp-config` 临时指定 |
| 添加服务器 | `claude mcp add --transport http <name> <url>`；`--transport sse`（旧式、已弃用）；stdio 用 `claude mcp add <name> -- <command> [args...]` |
| 查看状态 | `claude mcp list`、`claude mcp get <name>`、会话内 `/mcp` |
| 登录 / 登出 | `claude mcp login <name>` / `claude mcp logout <name>`（HTTP/SSE 的 OAuth） |
| 启动失败 | 先查命令路径、环境变量、超时（`MCP_TIMEOUT`）与 `claude --debug='mcp'` 日志 |
| 权限 | 按最小暴露注册工具；工具名为 `mcp__<server>__<tool>`，可在 `permissions` 中按规则约束 |

> 注：官方文档说明 WebSocket（`type: "ws"`）可在 `.mcp.json` / `claude mcp add-json` 中配置，但 `--transport` 不接受 `ws`；它不属于 MCP 标准传输，远程服务优先用 Streamable HTTP。

---

## 8. 排障清单（命令级）

| 步骤 | 命令/动作 |
|------|-----------|
| 1 | `claude doctor`（安装与设置只读诊断）；会话内 `/doctor`（可应用修复） |
| 2 | `/status` 核对版本、模型、账号、配置来源；`claude auth status` 核对登录 |
| 3 | 复现时开 `claude --debug='mcp,startup'` 或会话内 `/debug`；日志在 `~/.claude/debug/`，脱敏后提交 issue |
| 4 | 怀疑自定义配置导致：`claude --safe-mode` 对照；最小仓库复现 |
| 5 | 网络问题用 `curl -v` / 代理探测；用 `/feedback`（或 `/bug`）提交前先去掉秘文 |

---

## 9. CI 片段示例（教学示例，非开箱即用配置）

```yaml
# 示例：仅教学；凭证、权限与预算请按组织策略调整
jobs:
  agent-smoke:
    runs-on: ubuntu-latest
    env:
      ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
    steps:
      - uses: actions/checkout@v4
      - name: Install Claude Code (native installer)
        run: curl -fsSL https://claude.ai/install.sh | bash
      - name: Print version
        run: claude --version
      - name: Non-interactive smoke task
        run: claude -p "Summarize the repository layout in 3 bullets" --output-format json --max-turns 3 --max-budget-usd 2
```

> 说明：CI 中应使用 `-p`、限制 `--max-turns` / `--max-budget-usd`，并按需用 `--allowedTools`/`--tools` 收窄能力；不要把会话 transcript 或密钥打进构建产物。`/install-github-app` 可引导安装 GitHub App 与 Actions 工作流。

---

## 10. 与模型相关的常用开关

| 开关类型 | 示例 | 用途 |
|----------|------|------|
| 模型别名 | `opus`（Opus 5.5）、`sonnet`（Sonnet 5.5）、`haiku`（Haiku 4.5/5.5，按提供商）、`fable`（Fable 5.2）、`opusplan`、`[1m]` 变体 | 切换能力/成本档位；`--model` 或 `/model` |
| 力度档位 | `--effort low\|medium\|high\|xhigh\|max`、`/effort` | 控制推理投入；可选档位取决于模型 |
| 扩展思考 | `Alt+T` / `Option+T` 切换 | Opus 5.5、Sonnet 5.5、Haiku 5.5、Fable 系列始终使用扩展思考，切换对这些模型无效 |
| 模型回退 | `--fallback-model sonnet,haiku` | 主模型过载/停用时按序回退 |
| 温度 `temperature` | 不是 Claude Code 的常用 CLI 开关 | 属于 Messages API 参数；Claude Code 不直接暴露它，别把它当成斜杠命令 |

> 定价与成本口径见第 17 篇与附录 C 第 40 题：现行价以 2026-12-22 官方 `pricing` 为准（Fable 5.2 $8/$40、Opus 5.5 $4/$20、Sonnet 5.5 $2/$10、Haiku 5.5 $0.10/$0.50 起，单位均为输入/输出 $/MTok）。

---

## 11. 工作区忽略与项目规则（概念表）

| 文件/机制 | 用途 |
|-----------|------|
| `.gitignore` | git 的忽略规则；不会自动阻止 Claude 读文件 |
| `permissions.deny`（如 `Read(./.env)`、`Read(./secrets/**)`） | 真正约束 Claude 读取/写入/执行范围的规则（在所有模式下生效） |
| `CLAUDE.md` / `.claude/rules/*.md` | 注入稳定的项目规范（`rules/*.md` 可带 `paths:` 按路径生效）；注意不要写入秘文 |
| `.claude/settings.local.json` | 个人覆盖，避免把本机路径与令牌提交入库 |
| `.cursorignore` 等其他产品的文件 | 仅对相应工具有效；Claude Code 不读取 |

---

## 12. 常用排错环境变量

| 变量 | 场景 |
|------|------|
| `SSL_CERT_FILE` / `NODE_EXTRA_CA_CERTS` | 企业 MITM 证书链（视运行时/工具而定） |
| `NODE_TLS_REJECT_UNAUTHORIZED=0` | **慎用**，仅排障临时使用，绝不可进 CI 默认值 |
| `DEBUG` / `DEBUG=*` | 通用 Node 库级日志（非 Claude Code 专属） |
| `CLAUDE_CODE_DEBUG_LOGS_DIR` | 把调试日志落到指定目录（`--debug-file` 优先） |
| `MCP_TIMEOUT` | 调整 MCP 服务器启动等待超时（默认 30 秒） |

---

## 13. 自然语言指令扩展模板

| 场景 | 模板 |
|------|------|
| 依赖升级 | 「将 `{pkg}` 升级到 `{version}`：跑测试与类型检查，列出破坏性变更对照。」 |
| 国际化 | 「为 `{组件}` 抽取文案到 `{i18n路径}`，禁止硬编码中文留在 JSX。」 |
| API 对接 | 「实现 `{endpoint}` 客户端：超时、重试、错误映射、单元测试各一例。」 |
| 迁移 | 「从 `{旧库}` 迁到 `{新库}`：分 PR、每步可运行、附回滚说明。」 |

---

## 14. 小结

- **真相源**：终端内 `/help` 与 `claude --help` > 官方文档 https://code.claude.com/docs > 本书附录（核对日 2026-12-22）。
- **安全**：环境变量与日志脱敏优先于「先跑起来」；`bypassPermissions` 只在隔离环境使用。
- **模板**：自然语言也要 **结构化**（目标/约束/验收）。

---

*附录 B · 已按 2026-12-22 官方文档核对；命令与参数以运行时输出和官方文档为准*
