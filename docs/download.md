---
title: 下载与离线阅读
description: 下载《拆解 Claude Code》PDF，或在本地预览、构建整本站点。
---

# 下载与离线阅读

## PDF 版本

[**前往 GitHub Releases 下载 PDF →**](https://github.com/xiu35909-arch/claude-code-dissection/releases/tag/v1.0.0)

PDF 适合打印与离线通读：包含前言、20 篇与附录，带书签目录、页眉页脚与页码。

::: tip 推荐在线阅读
在线版本保留可交互的 Mermaid 架构图、全文搜索与深浅色模式，体验更完整：

[在线阅读《拆解 Claude Code》](https://xiu35909-arch.github.io/claude-code-dissection/)
:::

### 说明

- PDF 中的 Mermaid 图会显示为占位提示，请到在线版本查看原图。
- PDF 内容与在线版本同源，但站点会随后续修订更新；以在线版本为准。
- 本书基于 2026-03 公开流传的 v2.1.88 快照的社区还原材料与 2026-12 官方文档整理，**非 Anthropic 官方出版物**。模型、价格、安装方式等以[官方文档](https://code.claude.com/docs)为准。

## 在本地生成 PDF

需要本机安装 [Google Chrome](https://www.google.com/chrome/)（或 Chromium）与 Node.js 20+。

```bash
npm install
npm run docs:pdf
```

生成结果位于 `docs/public/claude-code-dissection.pdf`。如果 Chrome 不在默认位置，可以用环境变量指定：

```bash
CHROME_PATH="/path/to/chrome" npm run docs:pdf
```

> PDF 由 `scripts/build-pdf.mjs` 生成：先把全书 Markdown 合并成 HTML，再用无头 Chrome 打印。目录锚点在生成时会做一致性断言，缺失会直接报错。

## 本地预览整本站点

```bash
npm install
npm run docs:dev
# 浏览器打开 http://localhost:5173/claude-code-dissection/
```

构建与本地预览静态产物：

```bash
npm run docs:build
npm run docs:preview
```

> 构建产物使用 ES Module 与绝对资源路径，**不能**直接双击 `dist/index.html` 用 `file://` 打开；请使用 `docs:preview` 或其他静态服务器。本项目不提供「HTML 离线单文件包」。

## 仓库与来源

| 资源 | 链接 |
| --- | --- |
| 本版仓库 | [xiu35909-arch/claude-code-dissection](https://github.com/xiu35909-arch/claude-code-dissection) |
| Claude Code 官方文档 | [code.claude.com/docs](https://code.claude.com/docs) |
| Claude Code 官方仓库 | [anthropics/claude-code](https://github.com/anthropics/claude-code) |

发现错误或过时内容？欢迎到 [GitHub Issues](https://github.com/xiu35909-arch/claude-code-dissection/issues) 指出。
