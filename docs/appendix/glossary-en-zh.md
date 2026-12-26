# 附录 E · 中英术语对照表

> **版本与来源**：本表以本书 2026-12 修订版口径为准——产品行为、权限、记忆、Hooks/Skills/Plugins 等按 2026-12-22 官方文档（https://code.claude.com/docs）核对；标注「社区还原」的条目来自 2026-03 公开流传的 Claude Code v2.1.88 快照的社区分析，未经 Anthropic 官方确认。本书为非官方独立读本。
>
> **说明**：同一英文词在不同产品中有不同译法，本表取 **教学常用译法**；括号内为可替换说法。术语按英文字母序排列。

---

## 术语表（94 条）

| 英文 | 中文 | 简要解释 |
|------|------|----------|
| Agent | 智能体 / Agent | 能感知环境、调用工具、多步推进任务的系统 |
| AI Agent | AI 智能体 | 以模型为推理核、外围含工具与策略的 Agent |
| Agent Teams | 团队智能体 | 2026-12 官方多 Agent 协作功能（见官方 `agent-teams`）；与本书第 10 篇讨论的社区还原「Coordinator」不是同一个概念 |
| Anthropic | Anthropic（公司名） | Claude 系列模型与相关产品的开发方 |
| API | 应用程序接口 | 程序间调用约定，含认证、限流、错误语义 |
| API Key | API 密钥 | 访问云端 API 的凭据，需保密与轮换 |
| Allowlist | 允许列表 | 仅显式列出的操作/工具可被自动执行；对应 `settings.json` 的 `permissions.allow` |
| Audit trail | 审计轨迹 | 关键动作的可追溯记录 |
| Auto memory | 自动记忆 | Claude 跨会话自动积累的笔记，位于 `~/.claude/projects/<project>/memory/`，入口为 `MEMORY.md` |
| Auto-compact | 自动压缩 | 上下文接近阈值时由客户端编排、调用模型生成结构化摘要并写回历史（阈值约 80%，随模型/设置变化） |
| Bash / Shell | Shell / 终端命令 | 在操作系统层执行命令的接口；Claude Code 中对应 `Bash` 工具 |
| Blast radius | 影响半径 | 一次故障或错误变更波及的系统范围 |
| Branch | 分支 | 版本控制中并行开发线 |
| Bridge | 桥接 | 本书对 CLI 与 IDE / 远程控制之间通信子系统的称呼；社区还原对应 `src/bridge/`（约 31 文件），官方可观察形态见 Remote Control 与 IDE 扩展 |
| BYOK | 自备密钥 | Bring Your Own Key，使用自有 API Key |
| Cache | 缓存 | 复用先前结果以降低延迟与成本；本书常特指 Prompt cache |
| Canary deployment | 金丝雀发布 | 小流量验证后再全量发布 |
| Checkpoint | 检查点 | 长任务中可恢复或回滚的中间状态；对话内用 `/rewind` 回退 |
| CI | 持续集成 | Continuous Integration，自动化构建与测试 |
| CLAUDE.md | 项目说明文件 | 由人维护的持久指令：`./CLAUDE.md`（项目根）、`~/.claude/CLAUDE.md`（用户级）、`.claude/rules/*.md` 等；各层加载是「拼接」而非覆盖 |
| Claude | Claude | Anthropic 的对话与工具模型产品线名称 |
| Claude Code | Claude Code | 面向终端/仓库的编程 Agent 产品（闭源；本书为非官方独立读本） |
| CLI | 命令行界面 | Command Line Interface；Claude Code 的 CLI 子命令（`claude update`、`claude mcp` 等）注册在 `main.tsx` |
| Commit | 提交 | 将变更记录到版本库的快照 |
| Compaction | （上下文）压缩 | 摘要化历史以释放窗口；分自动压缩（auto-compact）与手动 `/compact [instructions]` |
| Compression (context) | （上下文）压缩 | 将历史折叠为摘要以节省窗口 |
| Context | 上下文 | 提示、历史、检索结果等的总和 |
| Context window | 上下文窗口 | 模型单次可见的 token 上限（200K 或 1M，按模型） |
| Coordinator | 协调器 | 多 Agent 任务拆分与合并模块；社区还原中更像 `COORDINATOR_MODE` 一类内部模式，**不是官方内建子代理**（未经官方确认） |
| Copilot | 副驾驶 / Copilot | 辅助编程产品统称（多厂商使用） |
| Cursor | Cursor | 一款 AI IDE 产品名 |
| Denylist / Blocklist | 拒绝列表 | 明确禁止的动作或域；对应 `permissions.deny`，在所有权限模式下都生效 |
| Diff | 差异 | 两个版本之间的改动对比；交互中可用 `/diff` 查看 |
| E2E test | 端到端测试 | 覆盖完整用户路径的测试 |
| Embedding | 嵌入向量 | 文本/代码的稠密向量表示，用于检索 |
| Flaky test | 不稳定测试 | 间歇性失败、与环境或时序相关的测试 |
| Fork | 分叉 / 复刻 | 复制仓库以独立演进；会话层面 `--fork-session` 可复制分叉会话 |
| Git | Git | 分布式版本控制工具 |
| GitHub | GitHub | 代码托管与协作平台 |
| Hallucination | 幻觉 | 模型生成看似合理但事实错误的内容 |
| Harness | 套架 / 运行时框架 | 驱动模型循环、工具调用与状态机的代码（本书也把外围脚手架称为 harness） |
| Hook | 钩子 | 在 `SessionStart`、`PreToolUse`、`PostToolUse` 等事件点触发的自定义命令；2026-12 官方文档列 35 种事件 |
| Human-in-the-loop | 人类在环 | 关键步骤需人工确认或审批 |
| IDE | 集成开发环境 | Integrated Development Environment |
| Indexing | 索引 | 为检索对仓库建立结构或向量索引 |
| Issue | 议题 / 工单 | 缺陷或任务跟踪条目 |
| JSON Schema | JSON 模式 | 描述 JSON 结构与字段约束 |
| JWT | JWT 令牌 | 常用于无状态认证的令牌格式；本书第 12 篇的 JWT 验签细节属社区还原，非已证实官方协议 |
| Lab | 实战实验室 | 本书第 19 篇的 8 个动手项目（Lab 1–8） |
| Least privilege | 最小权限 | 仅授予完成任务所需的最小能力 |
| Lint | 静态检查 | 代码风格与部分错误的静态分析 |
| LLM | 大语言模型 | Large Language Model |
| MCP | 模型上下文协议 | Model Context Protocol，工具与资源的标准化扩展；标准传输为 stdio 与 Streamable HTTP（`http`），旧式 `sse` 已弃用 |
| Memory（auto memory） | 记忆（自动记忆） | 见 Auto memory；与 CLAUDE.md 分工：前者自动积累，后者由人维护 |
| Merge | 合并 | 将分支变更合入目标分支 |
| Multimodal | 多模态 | 同时处理文本、图像等多种输入 |
| OAuth | OAuth | 一种常见授权协议（登录与 MCP 远程服务认证场景） |
| Patch | 补丁 | 一组文件的增量改动 |
| Permission | 权限 | 能否执行某类操作的判定 |
| Permission mode | 权限模式 | 决定哪些工具调用免询问的六种配置：`default`（Manual）、`acceptEdits`、`plan`、`auto`、`dontAsk`、`bypassPermissions` |
| Permission evaluation pipeline（seven-step） | 七步评估管道（教学命名） | 本书 7.6 对权限评估流程的教学归纳（规则匹配 → 工具特定检查 → 分类器 → 用户确认等），**不是官方术语**；真实流程以官方 `permission-modes` 为准 |
| Plan mode | 计划模式 | `plan` 权限模式：先探索并给出计划，文件工具编辑在批准前被阻止；shell 命令可经 auto 分类器批准（**不是纯只读**） |
| Plugin | 插件 | 可扩展能力的模块；manifest 位于 `.claude-plugin/plugin.json` |
| PoC | 概念验证 | Proof of Concept，小规模试点 |
| PR | 拉取请求 | Pull Request，代码评审与合并请求 |
| Prompt | 提示词 | 发给模型的指令与上下文片段 |
| Prompt cache | 提示词缓存 | 基于「前缀逐字节一致 + `cache_control` 断点」的服务端缓存；写缓存 5m=1.25×、1h=2×，读缓存按模型约 0.025×–0.1× 输入价 |
| QueryEngine | 查询引擎 | 本书对 `query.ts` 主循环的教学称呼（社区还原口径约 1730 行），**不是官方组件名**；4.2 的「八步」同为教学归纳 |
| RAG | 检索增强生成 | Retrieval-Augmented Generation |
| Rate limit | 限流 | API 调用频率上限 |
| Remote Control | 远程控制 | 官方功能：`claude remote-control` / `/remote-control`，把本地会话接到浏览器或手机；与第 12 篇社区还原的 Bridge 强相关但不等同 |
| Retry | 重试 | 失败后的再次尝试（需幂等配合） |
| Rollback | 回滚 | 恢复到变更前状态 |
| Sandbox | 沙箱 | 隔离执行环境以限制破坏范围；Claude Code 的 Bash 沙箱默认关闭，需 `/sandbox` 开启（macOS Seatbelt / Linux bubblewrap） |
| Schema | 模式 / 结构约束 | 数据或工具输入输出的结构定义 |
| Secret | 密钥 / 秘文 | 密码、令牌等敏感信息 |
| Session | 会话 | 一次连续交互的状态边界；transcript 存于 `~/.claude/projects/<encoded-cwd>/<session-uuid>.jsonl` |
| Skill / Skills | 技能 | `.claude/skills/<name>/SKILL.md` 定义的可复用工作流，渐进披露；旧的 `.claude/commands/*.md` 仍兼容 |
| Slash command | 斜杠命令 | 以 `/` 开头的交互式指令；实现在 `commands/`，与 CLI 子命令不同 |
| SSE | 服务器推送事件 | Server-Sent Events，流式响应常用；Anthropic Messages 流以 `message_stop` 结束，没有 `[DONE]` 哨兵 |
| SSO | 单点登录 | Single Sign-On |
| Streaming | 流式输出 | 分块返回模型生成内容 |
| Subagent | 子智能体 | 被委派子任务的 Agent 实例；官方内置含 `Explore`、`Plan`、`general-purpose` 等，自定义放在 `.claude/agents/*.md` |
| System prompt | 系统提示 | 会话级稳定规则与角色设定 |
| Telemetry | 遥测 | 使用情况与诊断数据的上报（需合规） |
| Token | 词元 / Token | 模型计费与窗口计量的基本单位 |
| Tool | 工具 | Agent 可调用的外部能力单元；官方名如 `Read`、`Edit`、`Write`、`Bash`（旧内部名 `FileRead`/`FileEdit` 仅见于早期口径） |
| Tool search / ToolSearch | 工具搜索 | 按需发现延迟加载工具的机制（含 MCP tool search），避免一次性把所有工具塞进上下文 |
| Tool use | 工具调用 | 模型发起结构化工具请求的能力 |
| TUI | 终端用户界面 | Text-based UI |
| Typecheck | 类型检查 | 静态类型系统验证 |
| Windsurf | Windsurf | 一款 AI IDE 产品名 |
| Worktree | 工作树 | Git 同一仓库多检出目录的机制；官方也提供 `--worktree`/`-w` 与 `/batch` 在隔离工作树中并行改动 |
| Zero trust | 零信任 | 默认不信任、持续验证的安全模型 |

---

## 概念关系简图

```mermaid
flowchart LR
  LLM --> Agent
  Agent --> Tool
  Tool --> MCP
  Agent --> Session
  Session --> Context
  Context --> Token
```

---

## 使用建议

- 写 **中英文混排 PR 描述** 时，可固定一套译名（本表为起点）。
- 对外文档 **首次出现** 可用「中文（English）」格式。
- 引用本书专用说法（QueryEngine、七步评估管道、六模式等）时，建议补一句口径——教学命名还是官方定义——避免读者误当成官方术语。

---

*附录 E · 已按 2026-12-22 官方文档核对 · 共 94 条术语*
