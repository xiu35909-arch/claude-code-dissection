# 附录 C · 自测题（50 题）

> **版本与来源**：本套题按《拆解 Claude Code》2026-12 修订版口径编写——产品行为、权限、记忆、Hooks/Skills/Plugins、模型与定价以 **2026-12-22** 官方文档（https://code.claude.com/docs）为准；标注「社区还原」的细节来自 2026-03 公开流传的 Claude Code v2.1.88 快照的社区分析，未经 Anthropic 官方确认。本书为非官方独立读本。
>
> **说明**：覆盖全书 20 篇核心概念，分 **基础（1–20）**、**进阶（21–40）**、**专家（41–50）** 三级；每题 4 个选项，答案分布均衡（A 13 / B 12 / C 13 / D 12），**答案、解析与回链章节在文末**。每篇至少 2 题，核心章节（QueryEngine / 工具 / 权限 / 上下文 / 记忆 / 多 Agent / Hooks / Lab）各有加强。

---

## 基础（1–20）

**1. 本书所依据的 Claude Code 架构材料，主要来自哪里？**  
A. Anthropic 官方开源的完整 TypeScript 源码仓库  
B. 2026-03 公开流传的 v2.1.88 npm 包 Source Map 及其社区还原与分析（未经官方确认）  
C. 作者向 Anthropic 购买商业授权后拿到的源码  
D. 对官方桌面应用安装包做反编译得到的二进制  

**2. 关于 2026-03 的源码泄露事件与本书的写法，下列哪项最符合本书的立场？**  
A. 泄露源码属于公有领域，本书鼓励读者随意镜像和分发  
B. 本书逐字复制了核心源码文件，以方便读者对照学习  
C. 本书只做独立分析与教学解读，不提供、不引导获取完整泄露源码，也不构成法律意见  
D. 既然未经官方确认，书中就不应使用任何社区还原材料  

**3. 按 2026-12 官方文档，Claude Code 的首选安装方式是？**  
A. Native Install：macOS/Linux/WSL 用 `curl -fsSL https://claude.ai/install.sh | bash`，Windows 用 `install.ps1` / `install.cmd`  
B. 必须先安装 Node.js 再全局 `npm install`，否则无法运行  
C. 只能通过 Homebrew Cask 安装  
D. 只能运行官方 Docker 镜像  

**4. 在交互式会话里，第一次让 Claude 修改工作目录内的文件时，最可能看到什么？**  
A. 只有 y/n 两个按键的确认提示，按 y 后永久放行  
B. Claude 会直接修改，从不询问  
C. 必须退出并加 `--dangerously-skip-permissions` 重新启动  
D. 选项式权限菜单（如 Yes / Yes, and don't ask again… / No…），可用方向键或数字选择、Enter 确认、Esc 取消  

**5. 按本书第 3 篇的社区还原口径，`src/` 下文件数量最多的目录是？**  
A. `tools/`（约 42 个工具实现）  
B. `commands/`（50+ 个斜杠命令实现）  
C. `components/`（约 389 个 Ink/React 终端 UI 组件）  
D. `bridge/`（约 31 个 IDE 通信文件）  

**6. 关于 Claude Code 的两类「入口」，下列哪项最准确？**  
A. CLI 子命令（如 `claude update`、`claude mcp`、`claude doctor`）注册在 `main.tsx`；`/clear`、`/compact` 等斜杠命令实现在 `commands/`  
B. 所有斜杠命令都注册在 `main.tsx`，`commands/` 目录只是文档  
C. `commands/` 存放的是 CLI 子命令，斜杠命令在 `tools/`  
D. `main.tsx` 只负责渲染终端界面，不参与命令分发  

**7. 本书所说的「QueryEngine」指的是？**  
A. Anthropic 官方文档命名的独立服务组件  
B. 本书对 `query.ts` 主循环的教学称呼；4.2 的「八步」是教学归纳，并非源码中编号 1–8 的步骤  
C. 一个可直接 `npm install` 运行的开源包  
D. 终端 UI 的渲染引擎  

**8. 关于 `query.ts`，下列哪项符合本书与社区还原的口径？**  
A. 它是官方开源的独立仓库，约 1730 行，可逐行核对签名  
B. 它不到 100 行，只负责解析命令行参数  
C. 它约 4684 行，是 CLI 入口文件  
D. 社区还原口径约 1730 行（未经官方确认），被视为「主循环」核心，集中了模型往返与工具编排  

**9. 在 4.2「八步循环」的教学总览里，循环结束的关键信号是什么？**  
A. 模型只要返回任何文本就立刻结束  
B. 固定执行 8 轮后强制退出  
C. 模型不再请求工具（如 stop_reason 表明本轮不需要工具执行）；否则继续收集并执行工具调用  
D. 每次都必须由用户手动输入 exit  

**10. 第 5 篇讨论的 prompt cache 前缀命中，其核心前提是？**  
A. 请求前缀（system、tools、messages 等）逐字节一致并配合 `cache_control` 断点；任何前缀改动都会让后续缓存失配  
B. 只要 system prompt 语义相近，哪怕逐字不同也能命中缓存  
C. 缓存只和采样温度参数有关  
D. 缓存由客户端本地内存维护，与服务端无关  

**11. 修订版对「行为约束」类内容的要求，更接近下列哪条？**  
A. 把「绝不 force push、绝不提交」写成无论用户怎么要求都绝对禁止  
B. 把社区还原的 `USER_TYPE === 'ant'` 策略写成官方确认的行为  
C. 声称系统提示词里存在一条对所有模型通用的「安全豁免」开关  
D. 写成条件式约束（如不向 main/master force push、未经用户要求不 commit），并标明哪些细节属于社区还原  

**12. 关于 Claude Code 的内置工具数量，下列说法最准确？**  
A. 官方文档从第一版起就固定列出正好 42 个工具  
B. 2026-12 官方 tools-reference 列出 50+ 个；v2.1.88 快照的社区口径约 40+，书中常说的「42」是社区口径，不同版本 40–60 不等  
C. 只有 Read、Edit、Write、Bash 四个内置工具  
D. 工具数量固定为 6 个，且不随版本变化  

**13. 第 6 篇的「治理流水线」在修订版中的口径是？**  
A. 源码里存在一个官方 14 步函数，书中已逐行贴出  
B. 恰好 14 步，既不能多也不能少，每步都有官方文档编号  
C. 教学归纳：核心 11 步 + 3 类可选扩展（重试/限流/裁剪），并明确不是源码里的「14 步」  
D. 只要通过 Zod schema 校验，后续权限、Hook 与错误处理都可以跳过  

**14. 关于 `Agent` 工具（旧称 `Task`）与 `WebFetch`，下列哪项符合 2026-12 官方文档？**  
A. `Agent` 用 `subagent_type`（如 `Explore`、`Plan`、`general-purpose`）与 `prompt` 等入参启动子代理；`WebFetch` 只做 GET 并转为 markdown，不支持自定义 method/headers  
B. `Agent` 的 `subagent_type` 必须写成 `explore`，且支持 `readonly: true` 入参  
C. `Agent` 的 `model` 参数只接受 `fast` 与 `readonly` 两个值  
D. `WebFetch` 支持任意 HTTP 方法、自定义 headers 与 POST body  

**15. 按 2026-12 官方文档，六种权限模式的配置值是哪一组？**  
A. default、acceptEdits、plan、auto、yolo、bypass  
B. default、edits、plan、auto、dontAsk、bypassPermissions  
C. manual、acceptEdits、plan、agent、dontAsk、dangerous  
D. default（Manual）、acceptEdits、plan、auto、dontAsk、bypassPermissions  

**16. 关于 `acceptEdits` 与 `plan` 模式，下列说法正确的是？**  
A. `acceptEdits` 只自动批准 Edit/Write，任何 Bash 命令仍需逐条询问  
B. `acceptEdits` 还会自动批准工作目录内常见文件系统 Bash 命令（如 mkdir/touch/mv/cp/rm）；`plan` 不是纯只读——shell 命令可经 auto 分类器批准，文件工具编辑在批准计划前被阻止  
C. `plan` 模式完全禁止任何 Bash 命令  
D. `acceptEdits` 与 `plan` 等价，只是名字不同  

**17. 关于 `bypassPermissions` 与 deny 规则，下列哪项正确？**  
A. 进入 `bypassPermissions` 后，所有 deny 规则都会失效  
B. 可以在普通会话中用 Shift+Tab 随时中途进入 `bypassPermissions`  
C. deny 规则在所有模式下（包括 `bypassPermissions`）都生效；bypass 跳过的是交互提示而不是安全边界，且需以 `--dangerously-skip-permissions` 或 `--permission-mode bypassPermissions` 启动  
D. `bypassPermissions` 会自动关闭 Bash 沙箱并删除审计日志  

**18. 关于自动压缩（auto-compact）的触发阈值，下列哪项符合官方与本书修订口径？**  
A. 由模型配置决定，常见约 80% 上下；社区还原常引 167K/200K≈83.5%，不是固定 87%  
B. 所有模型固定为 87%（早先书稿的旧说法）  
C. 只在上下文达到 100% 溢出后才触发  
D. 只能由用户手动输入 `/compact`，不存在自动压缩  

**19. 关于上下文压缩的工作方式，下列哪项描述最准确？**  
A. 压缩完全由服务端自动完成，客户端只负责显示结果  
B. 压缩会把 system prompt 与 CLAUDE.md 永久清空，之后不再加载  
C. 公开流传的九节摘要包含「环境 / CoT 剥离」等章节  
D. 压缩由客户端编排：估算窗口 → 调用模型生成结构化摘要（公开流传九节，属社区还原）→ 写回 messages；压缩后 system prompt、CLAUDE.md、auto memory、技能描述等会重新加载  

**20. 关于服务端上下文编辑与压缩 beta，下列哪项正确？**  
A. Claude Code 客户端会发送 `X-Compaction-Profile` 请求头来触发压缩  
B. Anthropic Messages API 的服务端上下文编辑是 `context_management.edits`，压缩 beta 头为 `anthropic-beta: compact-2026-01-12`，`type` 为 `compact_20260112`，默认 trigger 150,000 tokens（最小 50,000）  
C. 服务端压缩会原地修改历史但不改变请求字节，因此不影响缓存  
D. `cache_edits` 是公开文档中的标准字段  

---

## 进阶（21–40）

**21. 关于 CLAUDE.md 的层级与加载，下列哪项正确？**  
A. 更具体目录的 CLAUDE.md 会完全覆盖上级文件  
B. 项目本地的 `CLAUDE.local.md` 必须放在 `.claude/CLAUDE.local.md`  
C. 各层级是拼接（concatenated）加载而非覆盖；`./CLAUDE.local.md` 与 CLAUDE.md 同层放在项目根，冲突需人工审计  
D. `~/.claude/CLAUDE.md` 只在第一次启动时读取一次，之后不再生效  

**22. Claude Code 的 auto memory 在磁盘上位于哪里？**  
A. `~/.claude/projects/<project>/memory/`，入口为 `MEMORY.md`（前 200 行或 25KB 随会话加载）  
B. `~/.claude/projects/memory/`  
C. `~/.claude/mem/`  
D. 仓库根目录的 `.memory/`  

**23. 第 9 篇提到的「KAIROS」「Auto Dream（Orient→Gather→Consolidate→Prune）」应如何理解？**  
A. 是 2026-12 官方文档明确记载的默认功能  
B. 是 Anthropic 公开宣布的路线图，且已全量发布  
C. 是所有版本都默认开启的夜间任务  
D. 属于社区对快照 / flag 的观察，未经官方确认，必须标注为未证实  

**24. 关于官方内置子代理（2026-12），下列说法正确的是？**  
A. 官方只提供 Coordinator 与 Verification 两个内置子代理  
B. 官方内置包括 Explore、Plan、general-purpose、claude、statusline-setup、claude-code-guide、web-fetch 等；Coordinator 更像快照内部模式（COORDINATOR_MODE），不是官方内建子代理  
C. Explore 与 Plan 的「只读」意味着它们连 Bash 都不能用  
D. 自定义子代理必须写在 `src/agents/*.ts`  

**25. Explore / Plan 子代理的「只读」含义，最接近下列哪项？**  
A. 只能读文件，不能使用任何工具  
B. Bash 白名单只有 `ls` 与 `git status`  
C. 排除 Edit / Write / NotebookEdit 等写工具，但仍可使用 Bash、MCP、搜索与读取工具  
D. 会在运行时临时提升为可写模式  

**26. 关于子代理与 prompt cache，下列哪项符合修订后的正确机制？**  
A. prompt cache 依赖 system/tools/messages 的逐字节一致前缀与 `cache_control`；子代理的 `description` 不会进入子代理模型请求，不能拿它做「字节级前缀匹配」  
B. 只要子代理的 description 前缀相同，就能 100% 命中缓存  
C. 子代理与主会话共享同一个上下文窗口，因此天然共享缓存  
D. 缓存命中率只取决于子代理的数量  

**27. 第 11 篇对自研渲染栈的说法，修订后最恰当的口径是？**  
A. 所有关于 Ink、Yoga、389 组件的说法都已获 Anthropic 官方确认  
B. 官方 npm 上的 `yoga-layout` 是纯 TypeScript 实现，因此可证明 Claude Code 也使用纯 TS 版  
C. 终端 UI 完全由原生 C++ 编写，不含 React / Ink  
D. 应区分「官方可查 / 社区还原 / 教学示意」三类证据：389 组件、定制 Ink、Yoga 实现等多为社区对快照的还原，未获官方确认  

**28. 下列哪项属于第 11 篇讨论的终端能力，且表述较稳妥？**  
A. 所有终端都原生支持 Kitty 键盘协议，无需检测  
B. 终端能力需检测（如键盘协议、超链接支持）；OSC 8 超链接与鼠标事件属于终端侧能力，并非所有终端 / 复用器都支持  
C. OSC 8 是 Claude Code 自定义的专有协议  
D. 终端不支持任何裁剪，必须一次性打印全部内容  

**29. 关于第 12 篇 Bridge 的整体口径，修订版强调什么？**  
A. Bridge 是官方完整开源的 JSON-RPC + JWT 协议规范，读者可直接照此实现  
B. IDE 与 CLI 之间只使用 WebSocket，不使用其他通道  
C. 官方可观察的是 IDE 扩展、Remote Control（`claude remote-control`）与 headless / Agent SDK；书中「IDE ↔ CLI JSON-RPC + JWT 验签」属于教学化设计模型 / 社区还原，不是已证实的官方协议  
D. Bridge 只服务于多 Agent 编排，与 IDE 无关  

**30. 第 12 篇中哪些内容属于通用工程知识，可相对放心地迁移使用？**  
A. 分帧与背压、有界集合（BoundedUUIDSet 一类）防内存泄漏等设计思路属于通用工程知识  
B. JWT 的 worker token 刷新与 epoch 机制已被官方确认  
C. `CLAUDE_BRIDGE_INSECURE` 是官方推荐的生产配置  
D. 传输层只有 stdio 一种，不能切换  

**31. 关于第 13 篇「状态管理」与真实会话存储，下列哪项正确？**  
A. 第 13 篇的 createStore 与 Memdir 实现了 v2.1.88 的全部状态管理源码  
B. 会话保存在 `~/.claude/sessions/<id>/meta.json`，并带 `checkpoints/` 子目录  
C. 第 13 篇的 State 就是 Redux，与正文第 4 篇的说法一致  
D. 第 13 篇属于设计方法与教学推演，不是源码还原；真实 transcript 是 `~/.claude/projects/<encoded-cwd>/<session-uuid>.jsonl` 的单文件追加式 JSONL  

**32. 关于恢复会话与 `~/.claude/mem/`，下列哪项符合事实？**  
A. `claude -c` 会恢复任意目录下最近的一次会话  
B. `claude -c` 继续当前目录最近会话，`claude -r` / `--resume` 可按 ID 或名称恢复，`--fork-session` 复制分叉；`claude mem purge` 与 `~/.claude/mem/` 不是真实接口  
C. `~/.claude/mem/` 是 auto memory 的官方目录  
D. `claude -c` 会删除旧会话并新建一个空会话  

**33. 关于 Anthropic Messages API 的流式响应，下列哪项正确？**  
A. 流结束时会发送 OpenAI 风格的 `data: [DONE]` 哨兵  
B. `message_start` 只包含模型名称，不包含任何 usage 字段  
C. 事件包括 `message_start`、`content_block_start`、`content_block_delta`（text_delta / input_json_delta / thinking_delta 等）、`content_block_stop`、`message_delta`（带 stop_reason 与 output usage）、`message_stop`；没有 `[DONE]` 哨兵  
D. 工具调用的参数会在单个 `content_block_delta` 中一次性完整返回，不需要拼接  

**34. 关于 MCP 传输与 LSP 分帧，下列哪项正确？**  
A. MCP 标准传输为 stdio、Streamable HTTP（`http`）与旧式 SSE（已弃用）；LSP base protocol 用 `Content-Length` 头分帧，与 MCP stdio 的换行分帧不同  
B. MCP 的标准传输只有 WebSocket  
C. LSP 与 MCP stdio 都使用换行分隔的 JSON-RPC，没有区别  
D. Claude Code 会在后台自动 spawn 所有语言服务器，无需任何配置  

**35. 关于第 15 篇的「隐藏功能」，修订版要求怎样表述？**  
A. 「九十多个 Feature Flags」是被官方确认的精确数字  
B. Undercover Mode 是为了让 Anthropic 员工在公开仓库提交时「弱化雇主痕迹」，这一指控已证实  
C. 照抄 `export CLAUDE_CODE_UNDERCOVER=1` 即可启用官方功能  
D. 全篇应视为社区对 v2.1.88 快照的观察 / 推测，未经官方确认、不构成使用建议；Feature Flags 数量口径不一（常见报道约 44 个，不能用「90+」）  

**36. 关于 Buddy 反作弊与内部彩蛋（15.4、15.6），下列哪种处理符合本书修订原则？**  
A. 把反作弊算法当成已实现机制，并详细给出可绕过步骤  
B. 明确标为「设计推演 / 社区传闻」；删除 `temperatureBoost`、`INTERNAL_LAB_SUFFIX` 等无出处且带指控的细节，保留章节但把「揭秘」改为「未经证实的社区观察」  
C. 保留「降低拒答阈值 / 安全拦截」作为官方事实  
D. 删除整章，不再讨论 Buddy 与彩蛋  

**37. 关于 Hook 事件的数量，2026-12 官方文档与 v2.1.88 快照的口径分别是？**  
A. 官方只有 6 个 Hook 事件，快照有 35 个  
B. 官方与快照都恰好 6 个  
C. 2026-12 官方文档列出 35 种 Hook 事件；v2.1.88 快照的社区统计约 13 种，书中如讲快照需标版本  
D. Hook 事件数量固定为 42 个  

**38. 关于 PreToolUse Hook 的决策输出，下列哪项符合官方文档？**  
A. 通过 exit code 与 stdout JSON 表达：可修改同一工具入参（`updatedInput`）或给出 `permissionDecision: allow|deny|ask`；不能把工具名替换成另一个工具  
B. Hook 可以直接把 Bash 调用改写为 Read 调用  
C. 没有配置 matcher 的 Hook 会被跳过  
D. Hook 只能返回字符串「yes」或「no」  

**39. 关于 Skills 与 Plugins 的文件结构，下列哪项正确？**  
A. Skill 是单文件 `.claude/skills/name.md`，frontmatter 必须含 `version` 字段  
B. Skill 的 `allowed-tools` 是一个工具白名单，会移除其他工具  
C. 插件 manifest 必须包含 `commands[]` 与 `permissions` 字段  
D. Skill 位于 `.claude/skills/<name>/SKILL.md`（旧 `.claude/commands/<name>.md` 仍兼容），`allowed-tools` 是激活时免询问的预授权；插件 manifest 在 `.claude-plugin/plugin.json`  

**40. 关于成本与定价（2026-12-22 官方 pricing），下列哪项符合本书统一口径？**  
A. Sonnet 5.5 的输入单价是 $15/MTok  
B. 现行示例：Fable 5.2 $8/$40、Opus 5.5 $4/$20、Sonnet 5.5 $2/$10（输入/输出，每百万 token）；旧价 $15/$75 等只能标为历史价  
C. 缓存读永远按输入原价计费，没有折扣  
D. 订阅与 API 都按 token 账单计费，订阅用户没有用量窗口  

---

## 专家（41–50）

**41. 关于第 17 篇的性能与缓存优化，下列哪项说法正确？**  
A. 子代理缓存命中是因为 description 进入了请求前缀  
B. React DOM 的虚拟滚动决定了 Claude Code 的终端渲染性能  
C. 并行预取、懒加载等思路有价值，但子代理并不与主会话共享前缀；prompt cache 依赖逐字节一致的前缀与 `cache_control`，终端渲染应讨论 Fiber/Yoga、脏行合并、合批等终端渲染栈  
D. 缓存写入永远免费，读取按 1× 输入价计费  

**42. 关于第 18 篇的进程 / 资源清理，下列哪种做法符合修订后的工程建议？**  
A. 清理子进程树时可用 `detached: true` 配合负 pid 或 `tree-kill` 一类方案，并等待 exit；先优雅终止再升级到 SIGKILL；不要编造 `background.detachOnCancel` 之类不存在的设置项  
B. 只要调用一次 `kill(pid)`，子进程树一定会立即全部退出，无需等待  
C. 必须用 `registerPerfettoAgent()` 才能清理进程  
D. 进程清理属于纯前端问题，与操作系统无关  

**43. 2026-12 官方可观察的本地排障与可观测性入口，下列哪组最可靠？**  
A. Perfetto、Grafana 值班面板与 SLO 告警是 Claude Code 内置功能  
B. `TRANSCRIPT_OFF` 环境变量可关闭 transcript 写入  
C. `~/.claude/S3/` 保存冷备份  
D. `--debug` / `/debug`、`/status`、`/doctor`、`/usage`（`/cost`）、本地 transcript（`~/.claude/projects/.../*.jsonl`）与 `cleanupPeriodDays` / `--no-session-persistence`  

**44. 在 Lab 1「最简 Agent Loop」中，把工具结果回传给模型时最需要小心的是什么？**  
A. 工具结果必须是纯文本字符串，不能是对象数组  
B. `tool_result` 的 `tool_use_id` 必须与上一条 assistant 消息里的 `tool_use` id 一一配对，同一轮里每个 `tool_use` 都要有对应结果  
C. 可以在没有工具请求时随意插入 `tool_result`  
D. 只要把结果拼进 system prompt 即可，无需专门的 tool_result  

**45. Lab 3 实现权限控制与命令执行时，下列哪种做法更安全、也符合修订意见？**  
A. 用 `child_process.exec(cmd)` 拼接用户输入，并对字符串 `split(/\s+/)` 后执行  
B. 用 `startsWith` 判断路径是否在工作目录内  
C. 用 `execFile` / `spawn` + 数组参数避免 shell 注入，用 `path.relative` + realpath 校验路径边界，并统一权限守卫接口  
D. 只要加上 `--dangerously-skip-permissions` 就能确保安全  

**46. Lab 4 处理流式工具调用时，正确做法是？**  
A. 按 `content_block` 的 index 用 `Map<index, parts>` 累积 `input_json_delta`，在 block stop 后拼成完整 JSON；或直接使用 SDK 的 `messages.stream().finalMessage()`  
B. 把每个 `input_json_delta` 单独 `JSON.parse` 成一次工具调用  
C. 只保留最后一个 delta，丢弃之前的片段  
D. 等流结束后再从网络重放一次请求  

**47. 对 `Tool.ts` 抽象层最应强调的契约是？**  
A. 它只有一个字符串 `name` 字段，执行逻辑就是字符串拼接  
B. 它把权限判断完全交给模型自行决定  
C. 它的 schema 只用于文档展示，运行时不校验输入  
D. schema 校验、错误语义（如 `is_error`）、风险 / 权限声明与结果封装，是工具抽象需要统一承载的契约  

**48. 第 20 篇在总结全书与做产品对比时，修订版主张什么写法？**  
A. 继续把「九成工作量在模型之外」当作精确统计引用  
B. 用本书真实内容（QueryEngine 循环、工具、权限、上下文、记忆、多 Agent、Lab）收束；产品对比加「截至 2026-12」与版本日期，评分标主观  
C. 预测类内容不加日期与出处，直接写成已发生事实  
D. 全书规模继续写成旧稿的夸大数字，而不是 20 篇 · 177 节  

**49. 关于第 20 篇给出的学习路径与架构启示，下列哪项最符合本书修订后的表述？**  
A. 所有读者都必须先通读 51.2 万行源码  
B. 学习路径只有一条，且不区分角色  
C. 按角色给出进阶路线，并强调把不确定性关进系统：权限边界、可验证的测试与回归集、Token 预算与成本意识  
D. 只要掌握 Prompt 技巧，无需工程化护栏  

**50. 关于本书的性质和资料来源，下列哪项正确？**\
A. 本书为非官方独立读本，架构章节引用的社区还原材料未经 Anthropic 官方确认。\
B. 本书是 Anthropic 官方出版物  
C. Claude / Claude Code 是本书作者拥有的商标  
D. 书中建议通过克隆泄露源码仓库来学习  

---

## 答案

| 题号 | 答案 | 题号 | 答案 | 题号 | 答案 | 题号 | 答案 |
|------|------|------|------|------|------|------|------|
| 1 | B | 14 | A | 27 | D | 40 | B |
| 2 | C | 15 | D | 28 | B | 41 | C |
| 3 | A | 16 | B | 29 | C | 42 | A |
| 4 | D | 17 | C | 30 | A | 43 | D |
| 5 | C | 18 | A | 31 | D | 44 | B |
| 6 | A | 19 | D | 32 | B | 45 | C |
| 7 | B | 20 | B | 33 | C | 46 | A |
| 8 | D | 21 | C | 34 | A | 47 | D |
| 9 | C | 22 | A | 35 | D | 48 | B |
| 10 | A | 23 | D | 36 | B | 49 | C |
| 11 | D | 24 | B | 37 | C | 50 | A |
| 12 | B | 25 | C | 38 | A | | |
| 13 | C | 26 | A | 39 | D | | |

**答案分布**：A 13 题、B 12 题、C 13 题、D 12 题。

**单行答案串（便于批量核对，与上表逐题一致）：**  
1–10: `BCADCABDCA`  
11–20: `DBCADBCADB`  
21–30: `CADBCADBCA`  
31–40: `DBCADBCADB`  
41–50: `CADBCADBCA`  

---

## 答案解析（含回链章节）

### 基础（1–20）

1. **B** — 本书架构章节基于 2026-03 公开流传的 v2.1.88 Source Map 及其社区还原，未经官方确认；Claude Code 闭源，不存在官方源码仓库。（[1.1 泄露事件始末](../part01-background/index.md)）
2. **C** — 本书只做独立分析与教学解读，不提供、不引导获取完整泄露源码，也不构成法律意见。（[1.5 法律与伦理](../part01-background/05-legal-ethics.md)）
3. **A** — 2026-12 官方首选 Native Install；npm 仍可用但非首选，且 Claude Code 本身不再由 Node 运行。（[2.2 安装全流程](../part02-quickstart/02-installation.md)）
4. **D** — 权限提示是选项菜单（Yes / Yes, and don't ask again… / No…），可用方向键或数字选择、Enter 确认、Esc 取消。（[2.3 第一次对话](../part02-quickstart/03-first-chat.md)）
5. **C** — 社区还原口径中 `components/` 约 389 个文件，是数量最多的目录；`tools/` 约 42，`commands/` 50+，`bridge/` 约 31。（[3.3 目录结构全景](../part03-architecture/03-directory-structure.md)）
6. **A** — CLI 子命令注册在 `main.tsx`；斜杠命令实现放在 `commands/`，两者不要混淆。（[3.8 main.tsx 入口分析](../part03-architecture/08-main-entry.md)）
7. **B** — QueryEngine 是本书对 query 循环的教学称呼，八步是教学归纳，不是源码里编号 1–8 的步骤。（[4.1 QueryEngine 是什么](../part04-queryengine/index.md)）
8. **D** — 社区还原口径 `query.ts` 约 1730 行（未经官方确认），被视为主循环核心；约 4684 行的是 `main.tsx`。（[4.3 query.ts 逐段走读](../part04-queryengine/03-source-walkthrough.md)）
9. **C** — 循环在模型不再请求工具时结束；否则收集工具请求、执行并把结果回填给模型。（[4.2 八步循环](../part04-queryengine/02-eight-steps.md)）
10. **A** — prompt cache 是前缀匹配：前缀逐字节一致并设 `cache_control` 断点，任何前缀改动都会让后续缓存失配。（[5.4 缓存边界设计](../part05-prompt-engineering/04-cache-boundary.md)）
11. **D** — 行为约束应写成条件式（不向 main/master force push、未经要求不 commit 等），并把 `USER_TYPE === 'ant'` 之类标为社区还原。（[5.7 行为约束](../part05-prompt-engineering/07-behavior-constraints.md)）
12. **B** — 2026-12 官方 tools-reference 列 50+；v2.1.88 快照社区口径约 40+，书中的「42」是社区口径、不同版本 40–60 不等。（[6.1 内置工具全景](../part06-tool-system/index.md)）
13. **C** — 修订版统一为「核心 11 步 + 3 类可选扩展（重试/限流/裁剪）」的教学归纳，并说明不是源码 14 步。（[6.3 治理流水线](../part06-tool-system/03-governance-pipeline.md)）
14. **A** — `Agent` 旧称 `Task`，用 `subagent_type`（`Explore`/`Plan`/`general-purpose` 等）与 `prompt` 等入参；`WebFetch` 只做 GET 转 markdown。（[6.7 Agent 工具](../part06-tool-system/07-agent-tool.md)）
15. **D** — 六种配置值：`default`（CLI 中 `manual` 是别名）、`acceptEdits`、`plan`、`auto`、`dontAsk`、`bypassPermissions`。（[7.2 六种权限模式](../part07-permissions/02-six-modes.md)）
16. **B** — `acceptEdits` 还自动批准常见文件系统 Bash 命令；`plan` 不是纯只读，文件工具编辑在批准计划前被阻止。（[7.3 Default、acceptEdits、Plan 详解](../part07-permissions/03-basic-modes.md)）
17. **C** — deny 规则在所有模式下生效；bypass 跳过交互提示而非安全边界，且不能从非 bypass 会话中途进入。（[7.5 dontAsk 与 bypassPermissions](../part07-permissions/05-advanced-modes.md)）
18. **A** — 自动压缩阈值按模型配置、常见约 80%；社区还原常引 167K/200K≈83.5%，不是固定 87%。（[8.4 自动压缩](../part08-context-management/04-auto-compaction.md)）
19. **D** — 压缩由客户端编排：估算 → 调模型生成摘要（公开流传九节，社区还原）→ 写回 messages；压缩后 system prompt、CLAUDE.md、auto memory 等会重载。（[8.5 完全压缩](../part08-context-management/05-full-compaction.md)）
20. **B** — 服务端上下文编辑是 `context_management.edits`，压缩 beta 为 `compact-2026-01-12`、`type: compact_20260112`，默认 trigger 150k（最小 50k）；不存在 `X-Compaction-Profile` 或 `cache_edits` 这类客户端字段。（[8.7 API 层 compaction](../part08-context-management/07-api-compaction.md)）

### 进阶（21–40）

21. **C** — CLAUDE.md 各层级是拼接加载而非覆盖；`./CLAUDE.local.md` 与 CLAUDE.md 同层在项目根，冲突需人工审计。（[9.2 CLAUDE.md](../part09-memory-system/02-claude-md.md)）
22. **A** — auto memory 位于 `~/.claude/projects/<project>/memory/`，入口 `MEMORY.md` 的前 200 行或 25KB 随会话加载；不是 `~/.claude/projects/memory/`。（[9.3 自动记忆提取](../part09-memory-system/03-auto-extraction.md)）
23. **D** — KAIROS 与 Auto Dream 属于社区对快照 / flag 的观察，未经官方确认，必须标注为未证实。（[9.6 Auto Dream（社区观察）](../part09-memory-system/06-kairos-dreaming.md)）
24. **B** — 官方内置子代理包括 Explore、Plan、general-purpose、claude、statusline-setup、claude-code-guide、web-fetch；Coordinator 是快照内部模式，不是官方内建。（[10.2 六个内建 Agent 角色](../part10-multi-agent/02-six-agents.md)）
25. **C** — 只读 = 排除 Edit/Write/NotebookEdit，仍可用 Bash、MCP、搜索与读取工具。（[10.3 Explore 探索专家](../part10-multi-agent/03-explore-agent.md)）
26. **A** — 子代理的 description 不进入其模型请求；缓存取决于逐字节一致的前缀与 `cache_control`，子代理与主会话上下文独立。（[10.8 子 Agent 缓存优化](../part10-multi-agent/08-cache-optimization.md)）
27. **D** — 第 11 篇证据较弱，需区分官方可查 / 社区还原 / 教学示意；389 组件、定制 Ink、Yoga 实现等多属社区还原。（[11.1 架构总览](../part11-terminal-ui/index.md)）
28. **B** — 终端能力需检测（键盘协议、超链接、鼠标等），OSC 8 是终端标准而非 Claude Code 专有，且并非所有终端/复用器支持。（[11.5 输入处理](../part11-terminal-ui/05-input-handling.md)）
29. **C** — 官方可观察的是 IDE 扩展、Remote Control 与 headless/SDK；JSON-RPC + JWT 验签属于教学化设计模型 / 社区还原。（[12.1 总览](../part12-bridge/index.md)）
30. **A** — 分帧与背压、有界集合防内存泄漏等是通用工程知识；JWT 细节、`CLAUDE_BRIDGE_INSECURE` 等属社区还原或需谨慎对待。（[12.2 跨进程通信基础](../part12-bridge/02-ipc.md)）
31. **D** — 第 13 篇是设计方法 / 教学推演；真实 transcript 是 `~/.claude/projects/<encoded-cwd>/<session-uuid>.jsonl` 的单文件追加式 JSONL，没有 `sessions/<id>/meta.json` 或 `checkpoints/` 子目录。（[13.1 createStore](../part13-state-management/index.md)）
32. **B** — `claude -c` 继续当前目录最近会话，`-r`/`--resume` 按 ID 或名称恢复，`--fork-session` 复制分叉；`claude mem purge` 与 `~/.claude/mem/` 是虚构接口（真实清理命令是 `claude purge`）。（[13.5 History](../part13-state-management/05-history.md)）
33. **C** — Anthropic 流式事件以 `message_stop` 结束、没有 `[DONE]`；output usage 与 stop_reason 在 `message_delta` 中；工具参数由 `input_json_delta` 分片拼接。（[14.1 API 客户端与流式 SSE](../part14-services/index.md)）
34. **A** — MCP 标准传输为 stdio、Streamable HTTP（`http`）与已弃用的 SSE；LSP 用 `Content-Length` 分帧，与 MCP stdio 的换行分帧不同。（[14.4 MCP 传输](../part14-services/04-mcp-transport.md)）
35. **D** — 第 15 篇整体是社区对 v2.1.88 快照的观察/推测，不构成使用建议；Feature Flags 数量口径不一（常见报道约 44 个），不能用「90+」。（[15.1 Feature Flags 全景](../part15-hidden-features/index.md)）
36. **B** — 反作弊与彩蛋应标为设计推演 / 社区传闻；删除 `temperatureBoost`、`INTERNAL_LAB_SUFFIX` 等无出处细节，不删除章节但改「揭秘」为「未经证实的社区观察」。（[15.4 Buddy 外观反作弊](../part15-hidden-features/04-anti-cheat.md)）
37. **C** — 2026-12 官方列出 35 种 Hook 事件；v2.1.88 快照社区统计约 13 种，讲快照时要标版本。（[16.1 扩展点总览](../part16-hooks-skills-plugins/index.md)）
38. **A** — Hook 通过 exit code 与 stdout JSON 表达决策：可改同一工具入参（`updatedInput`）或给 `permissionDecision: allow|deny|ask`，不能替换工具名；省略 matcher 匹配全部。（[16.2 PreToolUse](../part16-hooks-skills-plugins/02-pre-tool-use.md)）
39. **D** — Skill 是 `.claude/skills/<name>/SKILL.md` 目录（旧 `.claude/commands/<name>.md` 兼容），`allowed-tools` 是免询问预授权而非白名单；插件 manifest 在 `.claude-plugin/plugin.json`。（[16.3 Skills](../part16-hooks-skills-plugins/03-skills.md)）
40. **B** — 2026-12-22 官方现行价：Fable 5.2 $8/$40、Opus 5.5 $4/$20、Sonnet 5.5 $2/$10（输入/输出 $/MTok）；$15/$75 等只能标为历史价；订阅与 API 是两套计费。（[17.8 省钱速查表](../part17-performance-cost/08-cost-cheatsheet.md)）

### 专家（41–50）

41. **C** — 子代理不与主会话共享前缀，description 不进请求；prompt cache 依赖逐字节前缀与 `cache_control`，第 17 篇的渲染性能讨论已转向终端渲染栈。（[17.2 Prompt 缓存](../part17-performance-cost/02-prompt-caching.md)）
42. **A** — 清理进程树可用 `detached: true` + 负 pid 或 `tree-kill`，等待 exit，先优雅终止再升级到 SIGKILL；`background.detachOnCancel` 是不存在的设置项。（[18.4 资源清理](../part18-telemetry-lifecycle/04-resource-cleanup.md)）
43. **D** — 可靠入口是本地可观察机制：`--debug`/`/debug`、`/status`、`/doctor`、`/usage`（`/cost`）、transcript 与 `cleanupPeriodDays`/`--no-session-persistence`；Perfetto、Grafana/SLO 等是设计推演或外部系统。（[18.3 全链路遥测](../part18-telemetry-lifecycle/03-telemetry.md)）
44. **B** — Lab 1 的关键是 `tool_result.tool_use_id` 与上一条 assistant 消息的 `tool_use.id` 严格配对，每个 `tool_use` 都要有结果。（[Lab 1](../part19-labs/index.md)）
45. **C** — 用 `execFile`/`spawn` + 数组参数避免 shell 注入，用 `path.relative` + realpath 校验路径边界，并统一权限守卫接口；不要用 `split(/\s+/)` 或 `startsWith`。（[Lab 3 权限控制](../part19-labs/03-permissions.md)）
46. **A** — 按 `content_block` 的 index 累积 `input_json_delta` 再拼 JSON，或用 SDK `messages.stream().finalMessage()`；不能对单个 delta 做 `JSON.parse`。（[Lab 4 流式响应](../part19-labs/04-streaming.md)）
47. **D** — 工具抽象要统一承载 schema 校验、错误语义（`is_error`）、风险/权限声明与结果封装；`Tool.ts` 约 793 行是社区还原口径，此处为教学归纳的契约视角。（[6.2 Tool 接口设计](../part06-tool-system/02-tool-interface.md)）
48. **B** — 第 20 篇用本书真实内容收束；产品对比标注「截至 2026-12」与版本日期、评分标主观；「90% 工作量在模型之外」只作作者观点，全书规模是 20 篇 · 177 节（全书 186 页）。（[20.1 AI Agent 的壁垒](../part20-summary/index.md)）
49. **C** — 第 20 篇按角色给出进阶路线，并强调把不确定性关进系统：权限边界、可验证的测试与回归集、Token 预算与成本意识。（[20.5 推荐学习路径](../part20-summary/05-learning-path.md)）
50. **A** — 本书与 Anthropic 无隶属或授权关系。查证命令与配置时请以官方文档为准，社区还原材料仅供理解架构。（[20.6 结语与致谢](../part20-summary/06-conclusion.md)）

---

## 评分建议

| 得分率 | 建议 |
|--------|------|
| 80%+ | 可进入平台化/治理阅读，重点复看错题回链的章节 |
| 60–80% | 重读第 6–8 篇（工具 / 权限 / 上下文）与第 20 篇 |
| <60% | 从第 2 篇的基础工作流与第 17 篇的成本心智模型系统重学 |

```mermaid
flowchart LR
  Q[50题自测] --> R[错题归桶]
  R --> T[回到对应篇节]
  T --> Q2[二周后再测]
```

---

*附录 C · 已按 2026-12-22 官方文档与修订版口径更新 · 答案分布 A13 / B12 / C13 / D12*
