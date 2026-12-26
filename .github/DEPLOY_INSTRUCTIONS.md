# 部署与发布说明

站点由 VitePress 构建，通过 GitHub Actions 部署到 GitHub Pages；PDF 作为 GitHub Release 资产分发。

## 首次上线

1. 推送 `main` 分支到 `xiu35909-arch/claude-code-dissection`。
2. 打开仓库 **Settings → Pages**，把 **Source** 设为 **GitHub Actions**（也可以用 API：`gh api -X POST repos/xiu35909-arch/claude-code-dissection/pages -f build_type=workflow`）。
3. 推送或手动触发 `Deploy VitePress to GitHub Pages` workflow。
4. 部署完成后访问 <https://xiu35909-arch.github.io/claude-code-dissection/>。

`base` 默认是 `/claude-code-dissection/`；workflow 会按实际仓库名注入 `BASE_PATH`。如果以后改用自定义域名或用户主页仓库，请把 `BASE_PATH` 设为 `/` 并添加 `CNAME`。

## PDF 发布

本地生成（需要 Chrome / Chromium）：

```bash
npm install
npm run docs:pdf
```

产物位于 `docs/public/claude-code-dissection.pdf`（已在 `.gitignore` 中忽略，不随仓库提交）。发布新版本时：

```bash
gh release create v1.0.0 docs/public/claude-code-dissection.pdf \
  --title "拆解 Claude Code v1.0.0" \
  --notes "首次公开修订版。"
```

CI 的 `pdf` job 也会在每次 PR / 分支推送时生成 PDF 并上传为构建产物（artifact），可直接下载检查。

## 自检

```bash
npm run check   # 断链、侧边栏覆盖、禁用串、围栏、H1、统计口径
npm run stats   # 全书数字（篇/节/图/表/Lab/题）
npm run docs:build
```

`npm run check` 会拦截指向泄露源码仓库的链接、作者残留、`200+ 节`/`187 节` 等口径错误与站内断链。
