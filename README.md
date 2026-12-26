<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/public/images/logo-dark.svg">
  <img src="docs/public/images/logo.svg" width="104" alt="拆解 Claude Code 的 logo：一枚播放头与三行代码，最后一行是陶土红">
</picture>

# 拆解 Claude Code

**像拉片一样，读懂一个 AI Agent 的操作系统**

《拆解 Claude Code》是一本从用法、架构写到产品设计的 Claude Code 读本：20 篇 · 177 节，外加前言与附录共 186 页。它不满足于告诉你怎么用，而是逐层拆开循环、工具、权限、上下文、记忆、协作与扩展，再用 8 个可以动手的 Lab 把它们写一遍。

[![Deploy to GitHub Pages](https://github.com/xiu35909-arch/claude-code-dissection/actions/workflows/deploy.yml/badge.svg)](https://github.com/xiu35909-arch/claude-code-dissection/actions/workflows/deploy.yml)
[![CI](https://github.com/xiu35909-arch/claude-code-dissection/actions/workflows/ci.yml/badge.svg)](https://github.com/xiu35909-arch/claude-code-dissection/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-b9542f.svg)](LICENSE)
[![Made with VitePress](https://img.shields.io/badge/Made%20with-VitePress-1F6FEB.svg)](https://vitepress.dev)

[在线阅读](https://xiu35909-arch.github.io/claude-code-dissection/) · [它能帮你做什么](#它能帮你做什么) · [怎么读](#怎么读) · [内容地图](#内容地图) · [下载 PDF](https://github.com/xiu35909-arch/claude-code-dissection/releases/tag/v1.0.0) · [修订说明](#修订说明) · [常见问题](#常见问题)

</div>

---

## 它能帮你做什么

<table>
<tr><th align="left" width="24%"><img src="docs/public/images/spacer.png" width="2000" height="1" align="left" alt="">你手上</th><th align="left" width="24%">你的动作</th><th align="left" width="52%">你会拿到</th></tr>
<tr><td>💻 每天都在用 Claude Code，但只停在「会用」</td><td>按第 3 → 8 篇拆一遍</td><td>入口、循环、工具、权限、上下文各自负责什么、为什么这样切；再遇到权限提示、上下文压缩、工具失败时，知道系统里发生了什么</td></tr>
<tr><td>🧩 被一个 Agent 行为卡住：越权、忘事、乱压缩、反复读同一个文件</td><td>翻对应篇章 + 「设计权衡」</td><td>一套「约束 → 方案 → 代价 → 可复用原则」的判断方式，以及官方文档里对应的真实配置项</td></tr>
<tr><td>🛠️ 想动手写自己的 Agent</td><td>第 19 篇 8 个 Lab，配合第 4 / 6 / 7 / 8 篇</td><td>从零实现循环、工具注册、权限守卫、流式响应、stdio MCP、多 Agent、上下文压缩与整合，代码可读、可改、可跑</td></tr>
<tr><td>📐 在做产品判断，想知道 Claude Code 的设计取舍</td><td>30 分钟速览 + 第 20 篇</td><td>为什么权限要分级、为什么默认 fail-closed、为什么提示词要为缓存让路、为什么多 Agent 要防递归——可以直接迁移到你自己产品的设计原则</td></tr>
</table>

## 核心：从一次对话到一套系统

这本书按「拉片」的顺序组织：先看全景，再逐帧暂停。一次请求在 Claude Code 里大致会经过下面这条链路，每一环都有自己的篇章：

```mermaid
flowchart LR
    A["⌨️ 你的输入"] --> B["④ 核心循环<br/>组装消息 · 调模型"]
    B --> C["⑤ 提示词<br/>静态宪法 + 动态政策"]
    B --> D["⑥ 工具系统<br/>接口 · 治理 · 执行"]
    D --> E["⑦ 权限与安全<br/>模式 · 规则 · 沙箱"]
    E --> F["⑧ 上下文<br/>窗口 · 压缩 · 缓存"]
    F --> G["⑨ 记忆<br/>CLAUDE.md · 自动记忆"]
    D --> H["⑩ 多 Agent<br/>子代理 · 协调 · 验证"]
    D --> I["⑯ 扩展<br/>Hooks · Skills · Plugins · MCP"]
    G --> B
    F --> B
```

四个层次，各有各的问题：

- **用法层（第 1–2 篇）**：2026-03 的 Source Map 事件与边界；怎么在 2026-12 的官方版本里装好、登好、开始第一次对话。
- **机制层（第 3–8 篇）**：它怎么运转——架构、循环、提示词、工具、权限、上下文。这是全书的心脏。
- **系统层（第 9–18 篇）**：它怎么长成一个平台——记忆、多 Agent、终端 UI、Bridge、状态、服务、实验功能、扩展、性能与生命周期。
- **动手层（第 19–20 篇 + 附录）**：8 个 Lab 从零实现一个简化版 Agent；50 题自测、命令速查、术语与源码地图帮你回查。

## 先看效果

<table>
<tr>
<td width="50%"><img src="docs/public/images/readme-home.png" alt="《拆解 Claude Code》首页：拆解台与四幕地图"></td>
<td width="50%"><img src="docs/public/images/readme-reading.png" alt="正文阅读页：交互式 Mermaid 图、提示框与右侧本页目录"></td>
</tr>
<tr>
<td align="center">首页：像拉片台一样，八个镜头对应八个核心系统</td>
<td align="center">正文：交互式 Mermaid 图、提示框与右侧本页目录</td>
</tr>
</table>

> 截图可能随站点更新略有差异；以[在线阅读](https://xiu35909-arch.github.io/claude-code-dissection/)为准。

---

## 怎么读

不必从第一页啃到最后一页。先选一条和你当下问题最近的路线，其余章节当字典查。

<table>
<tr><th align="left" width="20%"><img src="docs/public/images/spacer.png" width="2000" height="1" align="left" alt="">路径</th><th align="left" width="24%">适合谁</th><th align="left" width="34%">怎么走</th><th align="left" width="22%">时间（紧凑 / 宽松）</th></tr>
<tr><td><strong>零基础入场</strong></td><td>刚开始用 Claude Code，或第一次认真理解 Agent</td><td>前言 → 第 1–4 篇（侧重 1、2 篇，第 4 篇选读）</td><td>约 10–14h / 18–28h</td></tr>
<tr><td><strong>开发者进阶</strong></td><td>写代码，想看懂机制并亲手实现一遍</td><td>第 3、4、6–10 篇 → 第 16 篇 → 第 19 篇 Lab 1–8</td><td>约 22–30h / 35–50h</td></tr>
<tr><td><strong>产品与架构</strong></td><td>做产品、做架构，关心取舍而不只是 API</td><td>第 1–20 篇 + 附录；重点第 4、5、7、8、9、10、16、17、20 篇</td><td>约 50–70h / 80–120h</td></tr>
</table>

完整路线、章节清单与每周节奏见[学习路线图](docs/part00-preface/roadmap.md)。

**只有一杯咖啡的时间？** 30 分钟速览：[4.1 QueryEngine](https://xiu35909-arch.github.io/claude-code-dissection/part04-queryengine/) → [4.2 八步循环](https://xiu35909-arch.github.io/claude-code-dissection/part04-queryengine/02-eight-steps) → [5.4 缓存边界](https://xiu35909-arch.github.io/claude-code-dissection/part05-prompt-engineering/04-cache-boundary) → [7.2 六种模式](https://xiu35909-arch.github.io/claude-code-dissection/part07-permissions/02-six-modes) → [8.2 三层压缩](https://xiu35909-arch.github.io/claude-code-dissection/part08-context-management/02-three-tiers) → [10.1 多 Agent](https://xiu35909-arch.github.io/claude-code-dissection/part10-multi-agent/) → [20.1 壁垒](https://xiu35909-arch.github.io/claude-code-dissection/part20-summary/)。

## 内容地图

<table>
<tr><th align="left" width="14%"><img src="docs/public/images/spacer.png" width="2000" height="1" align="left" alt="">篇章</th><th align="left" width="22%">主题</th><th align="left" width="64%">你会读到什么</th></tr>
<tr><td><strong>前言</strong></td><td>怎么读这本书</td><td>导读、路线图、术语表、环境准备</td></tr>
<tr><td><strong>第 1 篇</strong></td><td>背景故事</td><td>2026-03 的 Source Map 事件、源码规模、社区重建、法律与伦理边界</td></tr>
<tr><td><strong>第 2 篇</strong></td><td>小白快速上手</td><td>安装与登录（2026-12 官方口径）、第一次对话、编辑文件、运行命令、Git 工作流、速查表、费用与省钱</td></tr>
<tr><td><strong>第 3 篇</strong></td><td>架构全景</td><td>不是 CLI 而是一套系统：四个入口、目录结构、数据流、技术栈、设计哲学</td></tr>
<tr><td><strong>第 4 篇</strong></td><td>核心循环</td><td>从输入到工具再回到模型：八步循环（教学归纳）、消息准备、流式响应、工具收集、错误修复、预算、终止、Thinking、并行执行</td></tr>
<tr><td><strong>第 5 篇</strong></td><td>提示词工程</td><td>静态宪法与动态政策、缓存边界、Token 经济学、缓存失效陷阱、行为约束、工具使用手册、实践工作坊</td></tr>
<tr><td><strong>第 6 篇</strong></td><td>工具系统</td><td>工具接口、治理流水线、Bash / 文件 / 搜索 / Agent / 外部 / MCP、fail-closed、懒加载、自定义工具实践</td></tr>
<tr><td><strong>第 7 篇</strong></td><td>权限与安全</td><td>六种权限模式、基础与高级模式、Auto 分类器、评估管道（教学归纳）、Bash AST、沙箱、Fail-closed、企业配置</td></tr>
<tr><td><strong>第 8 篇</strong></td><td>上下文管理</td><td>窗口预算、三层压缩、微压缩 / 自动压缩 / 完全压缩、缓存感知、API compaction、`/compact`、成本分析与最佳实践</td></tr>
<tr><td><strong>第 9 篇</strong></td><td>记忆系统</td><td>CLAUDE.md 层级、自动记忆、检索与精确度、Auto Dream（社区观察）、记忆与上下文、跨会话持久化</td></tr>
<tr><td><strong>第 10 篇</strong></td><td>多 Agent 系统</td><td>角色与子代理、Explore / Plan、Coordinator、反偷懒、验证角色、缓存、防递归、消息路由、Swarm vs Coordinator</td></tr>
<tr><td><strong>第 11 篇</strong></td><td>终端 UI</td><td>渲染栈、Yoga 布局、React Fiber、流式渲染、输入处理、虚拟滚动、Vim 模式、Diff、鼠标与超链接、设计系统</td></tr>
<tr><td><strong>第 12 篇</strong></td><td>Bridge 桥接</td><td>从 IDE 集成到 Remote Control：stream-json IPC、bridgeMain、消息协议、worker JWT、会话与传输、BoundedUUIDSet</td></tr>
<tr><td><strong>第 13 篇</strong></td><td>状态管理</td><td>createStore、AppState、副作用同步、记忆目录、会话历史、版本迁移、持久化（含设计推演标注）</td></tr>
<tr><td><strong>第 14 篇</strong></td><td>服务与集成</td><td>Messages API 与流式、错误与降级、MCP 协议与传输、LSP、认证、Feature Flags、遥测</td></tr>
<tr><td><strong>第 15 篇</strong></td><td>隐藏功能</td><td>Feature Flags 检索方法论、Undercover、Buddy、外观一致性（设计推演）、深度规划、内部测试开关传闻——多为社区观察，未经官方证实</td></tr>
<tr><td><strong>第 16 篇</strong></td><td>Hooks / Skills / Plugins</td><td>Hook 事件与 PreToolUse、Skills、Plugins、MCP 指令注入、自定义命令、延迟加载、端到端配置</td></tr>
<tr><td><strong>第 17 篇</strong></td><td>性能与成本</td><td>Prompt 缓存、并行预取、懒加载、子 Agent 缓存、渲染性能、流式管道、省钱速查表</td></tr>
<tr><td><strong>第 18 篇</strong></td><td>遥测与生命周期</td><td>性能追踪、会话记录与延迟遥测、资源清理、错误恢复、本地排障与可观测性</td></tr>
<tr><td><strong>第 19 篇</strong></td><td>实战 Lab</td><td>8 个递进 Lab：最简循环 → 工具注册 → 权限控制 → 流式响应 → MCP 服务器 → 多 Agent → 上下文压缩 → 完整整合</td></tr>
<tr><td><strong>第 20 篇</strong></td><td>总结与展望</td><td>壁垒在哪里、深度对比、未来趋势、开发者启示、学习路径、结语</td></tr>
<tr><td><strong>附录</strong></td><td>工具房</td><td>源码文件索引、命令速查表、50 题三级自测（带解析）、推荐阅读、中英术语对照</td></tr>
</table>

## 数字与口径

全书数字由 `npm run stats` 从文档实际统计得出，站点、PDF 与 README 共用同一口径：

<table>
<tr><th align="left" width="25%"><img src="docs/public/images/spacer.png" width="2000" height="1" align="left" alt="">项目</th><th align="left" width="25%">数字</th><th align="left" width="50%">说明</th></tr>
<tr><td>篇章</td><td><strong>20 篇 · 177 节</strong></td><td>另有前言 4 节、附录 5 节，共 186 个内容页</td></tr>
<tr><td>图表</td><td><strong>540+ Mermaid 图 · 1200+ 表格</strong></td><td>随修订变动，以 <code>npm run stats</code> 为准</td></tr>
<tr><td>Lab</td><td><strong>8 个</strong></td><td>第 19 篇，每个 Lab 独立成节</td></tr>
<tr><td>自测</td><td><strong>50 题</strong></td><td>基础 20 / 进阶 20 / 专家 10，附解析与回链</td></tr>
<tr><td>修订</td><td><strong>2026-12-22</strong></td><td>基于 v2.1.88 快照的社区还原 + 2026-12 官方文档核对</td></tr>
</table>

> **注意**：架构章节描述的 v2.1.88 源码「约 51.2 万行 / 1903 个文件」是社区统计口径，**未经 Anthropic 官方确认**；产品行为以 [code.claude.com/docs](https://code.claude.com/docs) 为准。

---

## 快速开始

### 在线阅读

直接访问：**[xiu35909-arch.github.io/claude-code-dissection](https://xiu35909-arch.github.io/claude-code-dissection/)**

### 下载 PDF

**[前往 GitHub Releases 下载 PDF](https://github.com/xiu35909-arch/claude-code-dissection/releases/tag/v1.0.0)** — 带书签目录、页眉页脚与页码，适合离线通读。PDF 中的 Mermaid 图以占位提示显示，完整图表请在线阅读。

### 本地运行

<table>
<tr><th align="left" width="22%"><img src="docs/public/images/spacer.png" width="2000" height="1" align="left" alt="">准备</th><th align="left" width="30%">用来做什么</th><th align="left" width="48%">说明</th></tr>
<tr><td>Node.js 20+</td><td>安装依赖、构建站点、生成 PDF</td><td>与本机是否安装 Claude Code 无关；读这本书不需要先买订阅</td></tr>
<tr><td>Chrome / Chromium</td><td>仅本地生成 PDF 时需要</td><td>不在默认路径时用 <code>CHROME_PATH</code> 指定</td></tr>
</table>

```bash
git clone https://github.com/xiu35909-arch/claude-code-dissection.git
cd claude-code-dissection
npm install
npm run docs:dev
# 浏览器打开 http://localhost:5173/claude-code-dissection/
```

构建、预览、校验与 PDF：

```bash
npm run docs:build      # 构建静态站点到 docs/.vitepress/dist
npm run docs:preview    # 预览构建产物（不要用 file:// 直接打开 index.html）
npm run check           # 断链 / 侧栏覆盖 / 禁用串 / 围栏 / 统计口径
npm run stats           # 全书数字
npm run docs:pdf        # 生成 docs/public/claude-code-dissection.pdf
```

### 用 30 分钟判断值不值得读

先看[首页的拆解地图](https://xiu35909-arch.github.io/claude-code-dissection/#part-map)，再读[第 4.1 节](https://xiu35909-arch.github.io/claude-code-dissection/part04-queryengine/)与[第 7.2 节](https://xiu35909-arch.github.io/claude-code-dissection/part07-permissions/02-six-modes)。如果这两节能让你对 Claude Code 多一层「原来如此」，这本书就是写给你的。

---

## 修订说明

本版由 [小貅（xiu35909-arch）](https://github.com/xiu35909-arch) 于 2026 年 12 月修订。完整记录见 [CHANGELOG.md](CHANGELOG.md)。

- 统一数字口径：20 篇 · 177 节（全书 186 页）；删除互相矛盾的节数说法。
- 按 2026-12 官方文档校正安装登录、权限模式、记忆路径、Hooks / Skills / Plugins、工具名、会话存储、MCP 传输、LSP 分帧、Anthropic SSE、模型与定价。
- 给无法核实的 v2.1.88 内部细节加上「社区还原 / 未经官方确认」标注；删除占位 PR 号、虚构 API、编造的「14 步 / 42 工具 / 90+ flags」凑数与生成过程残留。
- 第 15 篇等敏感内容降级为社区观察，去掉对真实公司/员工的失实指控与可操作的绕过指令。
- 重写前言、路线图、自测题、附录；删除指向完整泄露源码仓库的链接。
- 补上 `LICENSE`（MIT）、`NOTICE.md`、`DISCLAIMER.md`、`CONTRIBUTING.md`；重做站点主题、首页、logo、部署与 PDF 脚本。

**声明**

- **非官方**：本书与 Anthropic, PBC 没有隶属、合作或授权关系；**Claude** / **Claude Code** 是其商标。详见 [DISCLAIMER.md](DISCLAIMER.md)。
- **不提供泄露源码**：本仓库不包含、不分发、不链接 Claude Code 完整泄露源码。正文除少量工具名、命令与协议示意为说明用途外，代码均为作者自写示例。
- 原创文字、图表与示例代码采用 [MIT License](LICENSE)。许可范围不包括 Anthropic 的源码、文档与商标，详见 [NOTICE.md](NOTICE.md)。
- **事实与时效**：架构章节基于 2026-03 公开流传的 v2.1.88 快照的社区还原材料；产品行为已按 2026-12 官方文档核对，但变化很快，请以官方为准。

---

## 项目结构

<table>
<tr><th align="left" width="26%"><img src="docs/public/images/spacer.png" width="2000" height="1" align="left" alt="">位置</th><th align="left" width="74%">用途</th></tr>
<tr><td><a href="docs/">docs/</a></td><td>全部书稿：前言、第 1–20 篇、附录；<code>docs/index.md</code> 为站点首页</td></tr>
<tr><td><a href="docs/.vitepress/book-meta.mjs">docs/.vitepress/book-meta.mjs</a></td><td>全书单一数据源：书名、链接、数字、侧边栏（站点 / PDF / 统计共用）</td></tr>
<tr><td><a href="docs/.vitepress/config.ts">docs/.vitepress/config.ts</a></td><td>VitePress 配置：导航、搜索、SEO、sitemap、Mermaid 主题</td></tr>
<tr><td><a href="docs/.vitepress/theme/">docs/.vitepress/theme/</a></td><td>自定义主题：首页 Hero 与四幕地图、阅读进度条、暖纸底 / 陶土红样式</td></tr>
<tr><td><a href="scripts/build-pdf.mjs">scripts/build-pdf.mjs</a></td><td>PDF 生成：合并 Markdown、改写站内链接、断言目录锚点、无头 Chrome 打印</td></tr>
<tr><td><a href="scripts/check.mjs">scripts/check.mjs</a> · <a href="scripts/stats.mjs">scripts/stats.mjs</a></td><td>发布前自检（断链 / 禁用串 / 统计）与全书数字统计</td></tr>
<tr><td><a href=".github/workflows/">.github/workflows/</a></td><td><code>deploy.yml</code> 部署 GitHub Pages；<code>ci.yml</code> 检查、构建与 PDF 产物</td></tr>
<tr><td><a href="LICENSE">LICENSE</a> · <a href="NOTICE.md">NOTICE.md</a> · <a href="DISCLAIMER.md">DISCLAIMER.md</a></td><td>MIT 许可、修订说明、免责声明</td></tr>
<tr><td><a href="CONTRIBUTING.md">CONTRIBUTING.md</a> · <a href="CHANGELOG.md">CHANGELOG.md</a></td><td>修订规范与更新记录</td></tr>
</table>

## 开发与验证

```bash
npm install
npm run check           # 发布前自检：断链、侧栏、禁用串、围栏、H1、统计口径
npm run stats           # 全书数字（--json 可输出 JSON）
npm run docs:build      # VitePress 构建
npm run docs:preview    # 本地预览构建产物
npm run docs:pdf        # 生成 PDF（需要本机 Chrome；会断言目录锚点）
```

CI 在每次 PR / 分支推送时运行检查、构建与 PDF 生成；推送到 `main` 后由 `deploy.yml` 自动部署到 GitHub Pages。部署细节见 [.github/DEPLOY_INSTRUCTIONS.md](.github/DEPLOY_INSTRUCTIONS.md)。

## 常见问题

**这是 Anthropic 官方出的吗？**
不是。这是独立编写的学习读本，与 Anthropic 没有隶属或授权关系。Claude / Claude Code 是其商标。

**为什么书里很多地方写「社区还原 / 未经官方确认」？**
架构章节所依据的 v2.1.88 快照来自 2026-03 的 npm Source Map 事件及社区还原，Anthropic 从未官方确认其中每个细节。与其把推测包装成事实，我们选择把证据等级写清楚；涉及「现在怎么用」的内容则按 2026-12 官方文档校正。

**第 15 篇「隐藏功能」还能信吗？**
请当作「社区观察 + 设计推演」来读，而不是产品文档。本版已删去对真实公司/员工的失实指控和可操作的绕过步骤，未证实内容都做了标注。

**书里有完整源码吗？为什么找不到源码仓库链接？**
没有。本书是架构与设计解读，不包含、不分发、不链接完整泄露源码——这既尊重版权，也和第 1 篇自己写的合规立场一致。你可以在本地终端里用 `rg`、`--debug`、`/context` 等官方能力观察真实行为。

**Lab 能直接跑吗？需要 API Key 吗？**
需要自备 Anthropic API Key（或兼容的 Anthropic API 入口）与当前可用的模型 ID。Lab 代码已按 2026-12 官方 SDK 与 API 校正，但 CI 不调用真实模型；模型 ID 会过期，运行前请查官方文档。

**PDF 里的 Mermaid 图为什么是占位？**
PDF 打印管线不执行 Mermaid 渲染；完整交互图请到在线版本查看。PDF 适合离线通读与打印。

**发现错误怎么办？**
欢迎开 [Issue](https://github.com/xiu35909-arch/claude-code-dissection/issues/new/choose)（有勘误模板）或直接提 PR。修订规范见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 文档导航

<table>
<tr><th align="left" width="46%"><img src="docs/public/images/spacer.png" width="2000" height="1" align="left" alt="">我想…</th><th align="left" width="54%">看这里</th></tr>
<tr><td>第一次用，先学会用 Claude Code</td><td><a href="https://xiu35909-arch.github.io/claude-code-dissection/part02-quickstart/">第 2 篇 · 小白快速上手</a></td></tr>
<tr><td>搞懂一个 Agent 的循环与工具</td><td><a href="https://xiu35909-arch.github.io/claude-code-dissection/part04-queryengine/">第 4 篇 · 核心循环</a> · <a href="https://xiu35909-arch.github.io/claude-code-dissection/part06-tool-system/">第 6 篇 · 工具系统</a></td></tr>
<tr><td>理解权限、沙箱与安全边界</td><td><a href="https://xiu35909-arch.github.io/claude-code-dissection/part07-permissions/">第 7 篇 · 权限与安全</a></td></tr>
<tr><td>理解上下文窗口、压缩与缓存</td><td><a href="https://xiu35909-arch.github.io/claude-code-dissection/part08-context-management/">第 8 篇 · 上下文管理</a></td></tr>
<tr><td>从零写一个简化版 Agent</td><td><a href="https://xiu35909-arch.github.io/claude-code-dissection/part19-labs/">第 19 篇 · 实战 Lab</a></td></tr>
<tr><td>自测一下读懂了没有</td><td><a href="https://xiu35909-arch.github.io/claude-code-dissection/appendix/quiz">附录 C · 50 题自测</a></td></tr>
<tr><td>查命令、术语与源码地图</td><td><a href="https://xiu35909-arch.github.io/claude-code-dissection/appendix/cheatsheet">速查表</a> · <a href="https://xiu35909-arch.github.io/claude-code-dissection/appendix/glossary-en-zh">中英术语</a> · <a href="https://xiu35909-arch.github.io/claude-code-dissection/appendix/source-index">源码索引</a></td></tr>
<tr><td>看修订范围与更新记录</td><td><a href="CHANGELOG.md">CHANGELOG.md</a> · <a href="NOTICE.md">NOTICE.md</a></td></tr>
</table>

---

<div align="center">

修订与维护 **小貅** · [MIT 许可证](LICENSE) · [GitHub 主页](https://github.com/xiu35909-arch) · [个人网站](https://xiu35909-arch.github.io/)

</div>
