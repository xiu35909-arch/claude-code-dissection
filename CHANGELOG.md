# 更新记录

## v1.0.0 — 2026-12-22

《拆解 Claude Code》修订版首次发布。

### 内容与事实

- 统一数字口径：**20 篇 · 177 节**（+ 前言 4 节 + 附录 5 节，共 186 个内容页）；删除「200+ 节」「187 节」等互相矛盾的说法。
- 按 2026-12 官方文档校正产品事实：安装与登录（Native Install 优先、订阅登录）、权限模式与规则（六模式语义、deny 优先级、auto 默认起始、真实 `settings.json`）、记忆路径（`~/.claude/projects/<project>/memory/`、`./CLAUDE.local.md`、拼接不覆盖）、Hooks（35 个事件、真实配置结构）、Skills（`SKILL.md` 目录与真实 frontmatter）、Plugins（`.claude-plugin/plugin.json`）、工具官方名、会话存储路径、MCP 传输（stdio / Streamable HTTP）、LSP 分帧、Anthropic SSE 事件、定价表与模型别名（2026-12-22）。
- 无法核实的 v2.1.88 快照内部细节统一加注「社区还原 / 未经官方确认」；删除无出处的占位 PR 号、虚构 API、自相矛盾的「14 步 / 42 工具 / 90+ flags」凑数与生成过程残留（「用户给出的」「需求中的精确 14 步」等）。
- 重写前言与学习路线图，使其与真实目录一致；重写 2.2 安装、8.x 上下文、9.x 记忆、16.x 扩展、19 篇 8 个 Lab 的关键代码与说明。
- 第 15 篇等敏感内容降级为「社区观察、未经证实」，去除对真实公司/员工的失实指控与可操作的绕过指令。
- 重写附录自测题（修复答案分布与表格/答案串矛盾，补充核心章节覆盖与解析）、速查表、术语表、源码索引与延伸阅读。
- 删除指向完整泄露源码仓库的链接；补充来源、非官方与商标声明（`NOTICE.md`、`DISCLAIMER.md`）。

### 站点与工程

- 新建站点主题：暖纸底 + 陶土红强调；自定义首页（拉片式 Hero、四幕拆解地图、三条阅读路径、来源与边界说明）、阅读进度条、新 logo / favicon / OG 图。
- 配置：站点标题与品牌更新为《拆解 Claude Code》；`base` 支持 `BASE_PATH` 环境变量；补全导航与侧边栏、404、搜索本地化、sitemap、Open Graph / Twitter Card、canonical、editLink、社交链接。
- 新增 `book-meta.mjs` 作为站点 / PDF / 统计的单一数据源；新增 `npm run stats`、`npm run check`（断链、禁用串、围栏、侧栏覆盖、统计口径）。
- 重写 `scripts/build-pdf.mjs`：修复目录锚点 100% 失效、缺少 `puppeteer-core` 声明、硬编码 Chrome 路径、站内链接变成死链等问题；PDF 文件名统一为 `claude-code-dissection.pdf`。
- 新增 CI（检查 + 构建 + PDF 产物）与更新后的 Pages 部署 workflow；重写部署说明。
- 新增 `LICENSE`（MIT）、`NOTICE.md`、`DISCLAIMER.md`、`CONTRIBUTING.md`、Issue 模板。

### 已知边界

- 架构章节仍是对 v2.1.88 快照社区还原材料的整理，无法逐条对照原始源码核实；未证实处已标注，但可能仍有错误。
- 第 11、12、13、15、18 篇的部分内部机制属社区观察或教学推演，请配合「社区还原 / 设计推演」标注阅读。
- Lab 需要自备 Anthropic API Key 与当前模型 ID；未在 CI 中实际调用模型。
