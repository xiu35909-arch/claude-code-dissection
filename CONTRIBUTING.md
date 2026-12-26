# 参与修订

感谢你愿意帮忙让这本书更准确。本书采用「保守修订」原则：保留原有 20 篇结构与大部分行文，只修正事实错误、矛盾、过时信息、断链与排版问题。

## 本地运行

```bash
npm install
npm run docs:dev      # 本地预览：http://localhost:5173/claude-code-dissection/
npm run check         # 断链、侧栏覆盖、禁用串、围栏、H1、统计口径
npm run stats         # 全书数字
npm run docs:build    # 构建
npm run docs:pdf      # 生成 PDF（需要本机 Chrome；CHROME_PATH 可指定）
```

Node.js 20+。首次运行 `docs:pdf` 前请确保已安装 Chrome / Chromium。

## 提 Issue

- 用 Issue 模板「勘误 / 事实错误」，写明：文件路径、原文、问题、你的依据（官方文档链接 + 访问日期更佳）、建议改法。
- 涉及价格、模型、权限默认值等时效内容，请附上日期与官方来源。
- 涉及版权/商标/下架请求，请直接开 Issue 并说明权利人身份。

## 提 Pull Request

1. 一个 PR 尽量只解决一类问题（事实错误 / 断链 / 排版）。
2. 遵循以下几点：
   - **不删节、不改篇号与文件名**（除非问题本身要求）；新增内容请控制在必要范围。
   - **事实要有出处**：官方行为以 <https://code.claude.com/docs> 为准，标注核对日期；社区还原的 v2.1.88 细节必须标注「未经官方确认」或「教学示意」，不得写成官方事实。
   - **不引入泄露源码**：不要粘贴 Claude Code 源码片段、完整源码链接或镜像；示例代码请用自写的最小示意。
   - **数字口径**：统一为 20 篇 · 177 节（+ 前言 4 + 附录 5，共 186 页）；Mermaid 图 600+、表格 1000+（以 `npm run stats` 为准）。
   - **工具名**：用官方名 `Read` / `Edit` / `Write` / `Bash` / `Agent` 等；旧内部名（`FileRead` / `FileEdit`）首次出现时可注明对照。
   - **权限模式**：`default`（`manual`）/ `acceptEdits` / `plan` / `auto` / `dontAsk` / `bypassPermissions`；deny 规则在包括 bypass 在内的所有模式生效。
   - **链接**：站内链接用 `/path` 或相对 `.md` 链接；外链优先官方文档。
   - **代码**：需能通过语法检查；Lab 代码请保持自洽。
3. 提交前运行 `npm run check && npm run docs:build`，确保通过。
4. PR 描述里列出改动文件与对应 Issue。

## 语言与文风

- 简体中文，技术名词首次出现给出英文原词。
- 保留原书的图表与类比风格；不要新增模板化的「生活类比 / 学习目标 / 小结」小节。
- 避免绝对化营销文案（「全网最详细」「100%」），避免没有出处的精确数字。

## 许可

提交贡献即表示你同意以 [MIT License](LICENSE) 授权你的贡献。请勿提交来自第三方的未授权内容。
