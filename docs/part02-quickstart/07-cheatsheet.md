# 2.7 命令速查表

> **本节目标**：一页收藏 **斜杠命令**、**常用自然语言指令**、**快捷键**与**配置入口**。  
> **核对说明**：下表按 **2026-12-22** 官方 `commands` / `interactive-mode` / `cli-reference` 文档整理；Claude Code 持续迭代，命令是否出现还取决于平台、套餐与版本，以你本机 `/help` 与 `/` 菜单为准。

---

## 学习目标

- 能快速打开 `/help` 并定位所需命令。
- 知道 **`/compact`**、**`/memory`**、**`/model`**、**`/usage`**、**`/permissions`** 分别在什么场景用。
- 能把自然语言指令写成「目标 + 约束 + 验收标准」三段式。

---

## 斜杠命令总览（大表）

在提示符输入 `/` 会弹出可用命令菜单，继续输入可过滤。下列为**入门最常用**的一批：

| 命令 | 典型作用 | 小白什么时候用 |
|------|----------|----------------|
| `/help` | 显示帮助与可用命令 | 忘了有哪些斜杠命令时**第一站** |
| `/init` | 扫描项目并生成一份起始 `CLAUDE.md` | 第一次在仓库里用 Claude Code 时 |
| `/memory` | 编辑 `CLAUDE.md`、开关自动记忆、查看自动记忆条目 | 想固定团队规范、个人偏好 |
| `/compact [instructions]` | 把对话摘要压缩以释放上下文，可附一句「重点保留什么」 | 对话很长、开始变慢或答非所问时 |
| `/context` | 用彩色网格显示当前上下文被什么占满 | 想知道「是谁吃掉了窗口」时 |
| `/usage` | 会话费用估算、计划用量限制与活动统计（`/cost`、`/stats` 是别名） | 心里没底时看一眼「烧钱节奏」 |
| `/model [model]` | 切换或查看模型；对支持的模型可用左右键调 effort | 要在 **Opus / Sonnet / Haiku** 与成本、速度间权衡 |
| `/effort [low…max\|auto]` | 设置推理强度档位 | 同一模型下想「想深一点」或「省一点」 |
| `/permissions` | 管理 allow / ask / deny 规则与工作目录（别名 `/allowed-tools`） | 调整**工具审批**的严格程度 |
| `/rewind` | 回退代码与对话到之前的检查点（别名 `/checkpoint`、`/undo`） | 改坏了想回到修改前 |
| `/clear [name]` | 开始一个**新会话**（空上下文）；可给上一段会话命名（别名 `/reset`、`/new`） | 想「换话题从零开始」 |
| `/resume [session]` | 按 ID 或名称恢复会话，或打开会话选择器（别名 `/continue`） | 断线后继续刚才的上下文 |
| `/export [filename]` | 把当前对话导出为纯文本；带文件名时直接写入文件 | 需要留档复盘 |
| `/status` | 打开 Status 标签：版本、模型、账号、连通性 | 确认「现在用的哪个账号/模型」 |
| `/doctor` | 安装与配置体检（内置 skill，确认后可应用修复）；CLI 对应 `claude doctor` | 安装异常、连不上 API 时 |
| `/config` | 打开设置界面（别名 `/settings`），如 `/config theme=dark` | 改主题、默认模型、自动更新通道 |
| `/add-dir <path>` | 添加一个可访问的工作目录 | 需要读/改项目外的目录时 |
| `/agents` | 子代理入口：新版提示让 Claude 创建或直接编辑 `.claude/agents/`（v2.1.197 及更早为交互界面） | 想拆出专职子代理时 |
| `/hooks` | 查看 hook 配置 | 想自动化「工具调用前后」时 |
| `/mcp` | 管理 MCP server 连接与 OAuth | 接入外部工具/数据源时 |
| `/plan [description]` | 让 Claude 先写计划再动手（plan mode） | 大改动前先看方案 |
| `/sandbox` | 开关 Bash 沙箱（受支持的平台） | 想给 shell 命令加一层隔离时 |
| `/login` / `/logout` | 登录 / 退出登录 | 换账号、登录过期时 |
| `/exit` | 退出 Claude Code（别名 `/quit`） | 收工 |

```mermaid
flowchart TB
  H["斜杠命令 /help"] --> A{我要做什么?}
  A -->|对话太长| C["/compact 或 /clear"]
  A -->|看占用了什么| CT["/context"]
  A -->|固定规范| M["/init 或 /memory"]
  A -->|换模型/强度| MD["/model 或 /effort"]
  A -->|看用量| U["/usage"]
  A -->|权限太烦/太松| P["/permissions 或 Shift+Tab"]
```

---

## 常用自然语言指令模板

把指令想成 **「目标 + 约束 + 验收」**，代理更少跑偏。

| 场景 | 模板示例 |
|------|----------|
| 只读分析 | 「只阅读 `src/a.ts`，解释 `foo` 函数做什么，**不要修改任何文件**。」 |
| 小步改代码 | 「在 `utils/date.ts` 增加 `formatIso(d: Date)`，**补单测**，改完 **跑测试**。」 |
| 修 bug | 「复现步骤：… 当前报错：… 请先 **定位文件与行号**，再给出 **最小修复**。」 |
| 重构 | 「把 `legacy.js` 里重复逻辑抽到 `helpers`，**行为不变**，用测试证明。」 |
| Git | 「`git status` 里这些改动，帮我写 **commit message**，**不要 push**。」 |
| 省钱 | 「回答尽量短；若需长文先列提纲；**不要随便读整个 node_modules**。」 |

**生活类比**：你对快递员说「放门口鞋柜上、别按门铃」——**约束越清楚，事故越少**。

---

## 键盘快捷键（Claude Code 会话内）

先记住「Claude Code 自己绑定」的键；终端模拟器的通用键另见下方提示。

| 快捷键 | 作用 |
|--------|------|
| `Esc` | 中断当前回复或工具调用（保留已完成的工作）；在审批菜单里等同于选 **No**；关闭对话框 |
| `Esc` `Esc`（输入为空时） | 打开 **rewind 菜单**：回退代码/对话到之前的位置，或从某处起做摘要 |
| `Shift+Tab` | 循环切换权限模式：`default`（Manual）→ `acceptEdits` → `plan` → …（`dontAsk` 不在循环里） |
| `Ctrl+C` | 中断当前操作；无任务时第一次清空输入，连按两次退出 |
| `Ctrl+D` | 退出（第一次显示确认提示，短时间内再按一次才退出）；输入框有字时是删除光标后的字符 |
| `Ctrl+O` | 切换 transcript 视图：查看详细工具调用、时间戳与所用模型 |
| `Ctrl+R` | 反向搜索历史输入 |
| `Tab` | 接受补全建议；在审批提示的 **Yes** / **No** 上按 `Tab` 可加一句备注 |
| `↑` / `↓` | 在输入框内移动光标；到首/末行后再按可翻历史 |
| `!` 开头 | Shell 模式：直接跑一条命令并把输出带进会话 |
| `@` | 引用文件路径（路径自动补全） |
| `#` 开头 | 快捷添加记忆（部分版本提供的入口；2026-12 官方文档的记忆管理入口是 `/memory` 与 `CLAUDE.md`） |
| `?`（输入为空时） | 显示快捷键帮助面板（全屏渲染模式下可用） |
| `Ctrl+L` | 强制重绘屏幕（显示花屏时救急） |
| `Ctrl+G` | 在默认文本编辑器里编辑当前提示 |
| `Option/Alt+P` | 切换模型（不清空已输入的提示） |
| `Option/Alt+T` | 开关扩展思考（对始终开启思考的模型无效） |

```mermaid
flowchart LR
  K[快捷键] --> CC[Claude Code 会话绑定]
  K --> ED[输入行编辑]
  K --> TERM[终端模拟器设置]
```

> **终端提示**：Claude Code 基于**深度定制的 Ink（React 终端渲染器）+ Yoga 布局**（详见 3.5，属社区还原口径），部分快捷键可能与 shell 或终端模拟器**抢焦点**。`Option` 组合键在 macOS 上通常需要在终端里开启「Option as Meta」；多行输入可用 `\` + `Enter` 或 `Ctrl+J`。冲突时以[官方终端配置文档](https://code.claude.com/docs/en/terminal-config)为准。

---

## 配置选项与环境变量（速查）

Claude Code 的设置是 **JSON 文件**，按优先级从高到低读取（同一键以高优先级为准）：**托管策略（managed-settings） > 命令行参数 > `.claude/settings.local.json` > `.claude/settings.json` > `~/.claude/settings.json`**。

| 类型 | 位置 / 名称 | 作用 |
|------|-------------|------|
| 用户设置 | `~/.claude/settings.json` | 你在这台机器上的个人偏好、默认模型、个人权限规则 |
| 项目共享 | `.claude/settings.json` | 团队共享的权限、hooks、插件与 env（可提交） |
| 项目本地 | `.claude/settings.local.json` | 只对你自己生效的项目覆盖；「Yes, and don't ask again」的规则也写在这里 |
| 项目记忆 | `./CLAUDE.md`、`./CLAUDE.local.md` | 给代理的**固定说明**：技术栈、命令、禁忌 |
| MCP 配置 | `.mcp.json`（项目级） | 项目用到的 MCP server |
| 环境变量 | `ANTHROPIC_API_KEY` | API 鉴权（可选路径） |
| 环境变量 | `ANTHROPIC_MODEL` / `ANTHROPIC_BASE_URL` / `CLAUDE_CONFIG_DIR` | 默认模型 / 自定义 API 端点（企业网关）/ 指定配置目录 |

**`settings.json` 片段（权限规则 + 默认模式 + 环境变量）：**

```json
{
  "permissions": {
    "defaultMode": "acceptEdits",
    "allow": ["Bash(npm run test:*)"],
    "ask": ["Bash(git push:*)"],
    "deny": ["Read(./.env)", "Read(./secrets/**)"]
  },
  "env": {
    "ANTHROPIC_MODEL": "sonnet"
  }
}
```

- 规则优先级 **deny > ask > allow**；**deny 规则在所有模式（含 `bypassPermissions`）都生效**。
- 权限规则与目录管理更建议用 `/permissions` 对话框来加，不容易写错。
- 想给团队共享配置，提交 `.claude/settings.json`；个人覆盖放 `.claude/settings.local.json`（Claude Code 会自动把它排除在 git 之外）。详见[官方 settings 文档](https://code.claude.com/docs/en/settings)。

**`CLAUDE.md` 最小示例：**

```markdown
# 项目说明
- 包管理: pnpm
- 测试: pnpm test
- 禁止: 不要执行 rm -rf / 与任何 force push
- 风格: TypeScript strict，优先函数式小组件
```

---

## 六种权限模式（速查）

模式可在会话中用 **`Shift+Tab`** 循环切换；`/permissions` 管理细粒度规则；`--permission-mode <模式>` 指定启动模式；`permissions.defaultMode` 写入设置。

| 模式（配置值） | 不需询问就能做什么 | 新手建议 |
|----------------|----------------------|----------|
| `default`（界面标 **Manual**，别名 `manual`） | 工作目录内的读取、启动子代理等；其余逐条询问 | **练习期首选**：每个动作都看清 |
| `acceptEdits` | 读取、文件编辑，以及常见文件系统命令（`mkdir`/`touch`/`mv`/`cp`/`rm` 等） | 边看边改自己的代码时 |
| `plan` | 读取 + 经 auto 分类器审核的命令；**文件编辑在批准计划前被阻止** | 大改前先探索、先出方案 |
| `auto` | 全部操作，由后台分类器做安全检查；**v2.1.283+ 交互式终端与 VS Code 的默认起始模式** | 长任务、减少提示疲劳 |
| `dontAsk` | 只自动执行工作目录内读取与预批准工具；本应询问的一律**拒绝** | 锁定的 CI / 脚本 |
| `bypassPermissions` | 几乎全部（`deny` 规则、关键路径 `rm` 等仍生效）；需在启动时用 `--dangerously-skip-permissions`（或 `--permission-mode bypassPermissions`）进入，不能从普通会话中途切入；`--allow-dangerously-skip-permissions` 只是把它加入 `Shift+Tab` 循环 | **仅限隔离容器 / VM** |

- **工作目录外的写入**默认是「请求批准」；要扩展范围用 `/add-dir` 或 `additionalDirectories`。
- 「按目录信任 / 只信任 `src/` 子目录」**不是**权限模式；按目录放行靠 `/add-dir`，按命令/工具放行靠 `/permissions` 的 allow 规则。
- 完整说明与规则语法见 [第 7 篇 7.2 六种权限模式](../part07-permissions/02-six-modes.md)。

```mermaid
flowchart TB
  L1["default（Manual）：逐条审批"] --> L2["acceptEdits：文件编辑免询问"]
  L2 --> L3["plan：先出方案"]
  L2 --> L4["auto：分类器把关"]
  L4 --> X["bypassPermissions：仅隔离环境"]
  ANY[任意模式] --> STOP[Ctrl+C / Esc / No 随时刹车]
```

---

## 自然语言 → 工具链 对照（概念）

| 你说的话 | 代理可能做的事 |
|----------|----------------|
| 「看看这个报错」 | `Read` 读日志/源码；`Grep` 搜索 |
| 「跑一下测试」 | `Bash`：`npm test` 等（原生 Windows 无 Git Bash 时为 `PowerShell`） |
| 「搜一下谁调用了 X」 | `Grep` / `Glob`（2026-12 官方文档：macOS/Linux/WSL 默认由 `Bash` 搜索替代，见 3.x） |
| 「提交一下」 | git 命令序列（走 `Bash` 审批） |

---

## 调试对话的三句「咒语」

1. 「**先复述**你理解的任务，再动手。」  
2. 「**每一步**只做一件事，做完停顿等我确认。」  
3. 「若需要权限，**先解释**为什么需要。」

---

## 本节自测

- [ ] 在会话里输入 `/help`，截图或复制保存到笔记。
- [ ] 故意发一个很长的对话后试 `/compact` 或 `/context`，观察前后差异。
- [ ] 写好自己的 **`CLAUDE.md`** 骨架并放入真实项目。

---

## 小结

- **斜杠命令**是终端里的「快捷菜单」：`/help` 为根。
- **自然语言**写清楚 **目标 / 约束 / 验收**，代理更稳。
- **配置**优先 **`CLAUDE.md` + `settings.json`**，与 **权限模式** 搭配使用。

---

## 按场景查表：我该说什么？

| 我想… | 一条指令示例 |
|------|----------------|
| 只看不动手 | 「只读分析，不要写文件不要跑命令」 |
| 小步迭代 | 「每次只改一个文件，改完等我确认」 |
| 加速写测试 | 「为 `src/foo.ts` 写 vitest 用例，覆盖边界」 |
| 国际化 | 「把界面文案抽到 `locales/zh.json`，不要改业务逻辑」 |
| 性能 | 「先 profile 再优化，禁止过早微优化」 |

---

## 与内置「数十个工具」的映射（概念级）

2026-12 官方文档列出 50+ 个工具；v2.1.88 快照的社区口径约 40+。不必背诵工具 ID，可按**动词**记忆：

| 动词 | 官方工具名 | 你常下的口令 |
|------|------------|----------------|
| 读 | `Read` / `Grep` / `Glob` | 「读取 `...` 前 80 行」 |
| 搜 | `Grep` / `Glob` / `WebSearch` | 「全仓搜 `deprecatedX` 的引用」 |
| 写 | `Edit` / `Write` / `NotebookEdit` | 「新建 `...`」「把第 N 段替换为 …」 |
| 跑 | `Bash` / `PowerShell` | 「在非交互方式跑 `pnpm test`」 |
| 协调 | `TodoWrite` / `Agent` | 「列出任务清单再逐项执行」 |

```mermaid
flowchart LR
  subgraph 工具族["工具族（示意）"]
    T1[读]
    T2[搜]
    T3[写]
    T4[跑]
  end
  T1 --> R[回答与分析]
  T2 --> R
  T3 --> R
  T4 --> R
```

---

## 退出、挂起与会话生命周期

| 动作 | 操作 |
|------|------|
| 打断当前回复或命令 | `Esc`（或 `Ctrl+C`）；已完成的工作会保留 |
| 结束当前会话 | `/exit`（别名 `/quit`）；或连按两次 `Ctrl+D`；或无任务时连按两次 `Ctrl+C` |
| 暂时离开 | 关闭终端标签前确认**无长任务**；有长任务可 `Ctrl+B` 放到后台 |
| 续聊 | 会话内 `/resume`（别名 `/continue`）；或在 shell 运行 `claude -c`（最近会话）、`claude -r`（按 ID/名称或选择器） |
| 回到之前的状态 | 输入为空时连按两次 `Esc` 打开 rewind 菜单，或 `/rewind` |

### CLI 子命令与常用 flags（在 shell 里用）

| 命令 / flag | 作用 |
|-------------|------|
| `claude` | 启动交互会话 |
| `claude "问题"` | 带初始提示启动交互会话 |
| `claude -c` / `--continue` | 继续当前目录最近一次会话 |
| `claude -r` / `--resume [id\|name]` | 恢复指定会话，或打开选择器；`--fork-session` 可复制分叉 |
| `claude -p "问题"` | 非交互打印结果后退出（可管道输入：`cat logs.txt \| claude -p "explain"`） |
| `claude --model <别名或全名>` | 指定本次会话模型（如 `sonnet`、`opus`、`haiku`、`fable`、`opusplan`） |
| `claude --permission-mode <模式>` | 以指定权限模式启动（`default`、`acceptEdits`、`plan`、`auto`、`dontAsk`、`bypassPermissions`） |
| `claude --add-dir <path>` | 添加额外工作目录 |
| `claude --effort <level>` | 设置本次会话 effort（`low`…`max`） |
| `claude update` | 立即更新到最新版本 |
| `claude doctor` | 只读诊断：安装健康度、settings 校验、自动更新状态 |
| `claude auth login` / `logout` / `status` | 登录、退出登录、查看登录状态 |
| `claude setup-token` | 生成用于 CI 的长时 OAuth token |
| `claude --version` / `--help` | 版本号 / 命令行帮助 |

---

## 「反模式」口令合集（少踩坑）

| 反模式 | 为什么不好 |
|--------|------------|
| 「你随便改」 | 范围无限 → Token 与风险双高 |
| 「读整个项目」 | 上下文爆炸 → 又贵又慢 |
| 「帮我执行网上脚本」 | 供应链风险 |
| 「不用测试」 | 回归不可见 |

---

## 备份：纯文本速记卡

```text
/help          → 帮助与命令列表
/init          → 生成 CLAUDE.md
/memory        → 编辑 CLAUDE.md / 管理记忆
/compact       → 压缩上下文（可带焦点指令）
/context       → 看什么占满了上下文
/usage         → 费用估算 + 计划用量（/cost 别名）
/model         → 切换模型；/effort 调强度
/rewind        → 回退代码与对话；/resume 续聊
Esc            → 打断；审批菜单里 = No
Shift+Tab      → 切换权限模式
Ctrl+C ×2      → 退出
Ctrl+O         → 查看 transcript
claude -c      → 在 shell 里续聊
CLAUDE.md      → 项目固定说明
审批前三问     → 路径? 危险? 可回滚?
```

---

## 版本漂移时的自检清单

- [ ] 运行 `/help`，与本页表格逐条对照**是否改名或新增**。
- [ ] 记录你当前 `claude --version` 在笔记顶部（本页核对日期：2026-12-22）。
- [ ] 重大升级后**重读官方文档与 Release Notes** 一段。

上一章：[2.6 Git 工作流 ←](./06-git-workflow.md) · 下一章：[2.8 费用与省钱 →](./08-cost-tips.md)
