# 环境搭建：工欲善其事，必先利其器

> **版本与来源**：本篇是读源码用的环境手册。涉及 Claude Code 安装与命令行行为的内容已按 2026-12 官方文档核对（https://code.claude.com/docs）；源码目录相关描述基于 2026-03 公开流传的 v2.1.88 快照的社区还原，未经 Anthropic 官方确认。本书为非官方独立读本。

> **本节学习目标**
>
> - 分清两种目标：**安装并使用 Claude Code**（官方原生安装器）与 **只读社区还原的源码**（Node、Git、编辑器）。
> - 在 macOS / Linux / Windows（WSL2 推荐）上完成 **Node.js、Bun（可选）、Git** 的安装与版本自检。
> - 能使用 **HTTPS 或 SSH** 克隆你自行核验过的公开仓库，并理解为何可能没有完整 `package.json`。
> - 配置 **VS Code / Cursor** 等编辑器，获得 TypeScript 跳转、搜索、大纲视图的良好体验。

---

## 总览：你的「考古工作台」长什么样？

**生活类比**：读 51 万行源码像 **考古发掘**——Node/Bun 是铲子，Git 是记录坑位的笔记本，编辑器是放大镜和标签盒。

### 先分清两种目标：你是想用，还是想读源码？

| 目标 | 你需要 | 入口 |
|------|--------|------|
| **A. 安装并使用 Claude Code** | 不需要预装 Node。按官方原生安装器操作：macOS/Linux/WSL 用 `curl -fsSL https://claude.ai/install.sh` 的输出交给 bash 执行；Windows PowerShell 用 `irm https://claude.ai/install.ps1` 的输出交给 iex 执行。装完新开终端用 `claude --version` 检查，首次运行 `claude` 按提示用浏览器登录 | 第 2 篇 [2.2 安装全流程](../part02-quickstart/02-installation.md)（以 2026-12 官方文档为准） |
| **B. 只读社区还原的源码** | Node（当前 LTS）、Git、编辑器；Bun 可选。若仓库自带 `package.json` 并想跑脚本，才需要 `npm i` / `bun install` | 本篇第 2～6 节 |

> 两条路线可以并行，互不依赖：不装 Node 也能用 Claude Code 本体；只看源码也无需登录 Claude Code。

---

## 1. 操作系统建议

| 系统 | 建议 | 原因 |
|------|------|------|
| **macOS** | 直接跟本书步骤 | 与多数开发者文档一致 |
| **Linux** | 任选主流发行版 | 路径与权限更透明 |
| **Windows** | **优先 WSL2（Ubuntu）** | 避免路径大小写、脚本换行、符号链接坑 |

```mermaid
flowchart TB
  WIN["Windows用户"]
  WIN --> WSL{"愿意用WSL2?"}
  WSL -->|是| UB["Ubuntu on WSL"]
  WSL -->|否| PS["PowerShell环境需自查路径"]
  UB --> OK["与Linux步骤统一"]
```

---

## 2. 安装 Node.js（推荐 LTS）

### 2.1 为什么需要 Node？

分两种情况看：

- **只为使用 Claude Code**：不需要 Node。官方首选 **原生安装器（Native Install）**，装的是原生二进制；npm 包 `@anthropic-ai/claude-code` 现在只是分发渠道之一，装完同样得到原生二进制，Claude Code 本体不再由 Node 运行。
- **为读源码（路线 B）**：社区还原材料往往仍依赖 Node 生态工具（`npm`、`npx`、语言服务）。把 Node 装好，等于备好「通用螺丝刀」。若你仍想用 npm 方式安装 Claude Code，官方要求 Node.js 18+。

### 2.2 安装方式对比

| 方式 | 优点 | 缺点 |
|------|------|------|
| **官网安装包** | 最简单 | 多版本切换不便 |
| **nvm / fnm** | 多版本共存 | 多一步学习成本 |
| **包管理器**（brew 等） | 与系统集成 | 版本可能滞后 |

### 2.3 自检命令

在终端执行：

```bash
node -v
npm -v
```

**期望**：`node` 为 **当前 LTS 主版本线**（2026 年底为 Node 24 / 26 一系，以 nodejs.org 为准）；`npm` 能正常输出版本号。

### 2.4 常见故障

| 现象 | 可能原因 | 处理方向 |
|------|----------|----------|
| `command not found: node` | 未安装或未加入 PATH | 重装或检查 shell 配置 |
| 权限错误 | 全局目录不可写 | 用 nvm/fnm 或修复目录权限 |
| 公司代理 | 证书拦截 | 配置 `npm config set proxy` 或信任证书 |

---

## 3. 安装 Bun（可选但推荐）

### 3.1 Bun 与本次泄露新闻的关系

公开讨论中有一种猜测：**Bun（或构建链的默认项）可能与 Source Map 进入 npm tarball 有关**。需要说清楚：`bun build` 默认并不输出 sourcemap，需要显式加 `--sourcemap`；因此「Bun 默认生成 map」只是 **社区猜测，未经官方确认**。更稳妥、也更可验证的教训是：**构建工具的 sourcemap 开关与发布白名单（`files` / `.npmignore`）任一失效，都可能把 `.map` 打进包里**——学习 Bun 有助于你理解「构建链默认值 = 安全与合规的盲区」。

### 3.2 安装

官方一键脚本会随时间更新，请以 [https://bun.sh](https://bun.sh) 为准。装好后自检：

```bash
bun -v
```

### 3.3 Node vs Bun：并存策略

```mermaid
flowchart LR
  N["Node LTS"]
  B["Bun"]
  N --> TOOLS["npm生态工具"]
  B --> FAST["快速跑脚本"]
  N -.-> SAME["都可执行TS/JS生态"]
  B -.-> SAME
```

**生活类比**：Node 像 **国标电源**；Bun 像 **快充头**——很多设备两个都能充，但别混用不认识的线。

---

## 4. 安装 Git

### 4.1 为什么必须会 Git？

社区还原材料频繁更新；你要 **diff、blame、checkout 到某提交** 对照本书例子。不会 Git，就像考古不用分层记录。

### 4.2 安装与配置

```bash
git --version
git config --global user.name "Your Name"
git config --global user.email "you@example.com"
```

### 4.3 SSH vs HTTPS

| 方式 | 适合 | 备注 |
|------|------|------|
| **HTTPS** | 新手最快 | 可能需要 token |
| **SSH** | 长期开发 | 需生成 `~/.ssh/id_ed25519` 并加到 GitHub |

---

## 5. 克隆「社区重建」源码的方法

### 5.1 关于「社区还原仓库」的立场

本书 **不提供、也不推荐** 任何指向未授权完整源码分发物的链接，并 **不评价** 第三方仓库的内容与版权状态。若你希望对照阅读社区还原的目录，请自行在 GitHub 或你信任的公开渠道核验三件事：

1. 仓库是否仍公开可访问、是否附有许可证或授权说明；
2. 是否符合你所在组织与所在地的合规要求；
3. 在笔记里记录 **检索日期** 与仓库地址，方便日后复核。

只克隆 **你确认合法** 的公开仓库，并遵守其许可证与 GitHub 政策。

### 5.2 克隆命令模板

```bash
mkdir -p ~/src && cd ~/src
git clone https://github.com/OWNER/REPO.git claude-code-study
cd claude-code-study
git log -1 --oneline
```

### 5.3 你可能遇到的「不完整仓库」

| 情况 | 说明 | 应对 |
|------|------|------|
| 缺 `package.json` | 重建者只提供源码树 | 用编辑器只读浏览，不强求 `npm i` |
| 大量 **stub** | 为通过类型检查填占位实现 | 阅读接口签名，理解意图 |
| 依赖需逆向 | 私有包名未公开 | 把 import 当「购物清单」，逐项查公开替代品 |

```mermaid
flowchart TB
  CLONE["git clone"]
  CLONE --> CHECK{"有package.json?"}
  CHECK -->|有| NPM["npm i 或 bun i"]
  CHECK -->|无| RO["只读浏览+搜索"]
  NPM --> RUN["尝试脚本"]
  RO --> MAP["画模块依赖图"]
```

---

## 6. 推荐编辑器配置（VS Code / Cursor）

### 6.1 必装扩展（建议）

| 扩展 | 作用 |
|------|------|
| **TypeScript / JavaScript**（内置） | 类型提示与跳转 |
| **ESLint**（如项目有配置） | 风格与常见错误 |
| **Markdown All in One** | 读本书配套笔记 |
| **Mermaid** 预览类扩展 | 预览本文图表 |

### 6.2 `settings.json` 片段（可选）

下列设置提升大仓库体验（路径与键名以编辑器版本为准）：

```json
{
  "editor.tabSize": 2,
  "editor.wordWrap": "on",
  "typescript.tsserver.maxTsServerMemory": 8192,
  "search.exclude": {
    "**/node_modules": true,
    "**/dist": true
  }
}
```

### 6.3 大文件阅读技巧

| 技巧 | 快捷键 / 操作（常见绑定） |
|------|---------------------------|
| 按符号跳转 | Command Palette → Go to Symbol |
| 全局搜索 | `rg` 或编辑器搜索（尊重 `.gitignore`） |
| 折叠无关区域 | Fold All / 手动折叠 |
| 书签 | 扩展或 TODO 注释 |

```mermaid
flowchart LR
  OPEN["打开main或query大文件"]
  OPEN --> SYM["先GoToSymbol"]
  SYM --> RG["再全局搜关键词"]
  RG --> NOTE["笔记本画调用链"]
```

**生活类比**：读 4000 行文件像读 **字典**：没人从第一页背到最后一页，都是先查索引。

---

## 7. 可选：终端增强

| 工具 | 用途 |
|------|------|
| **tmux** | 分屏：一边 `git`，一边 `rg` |
| **fd / ripgrep** | 比默认搜索更快（可选） |

示例 ripgrep。注意 **QueryEngine 是本书对 `query()` 管线的教学称呼**，社区还原里并没有同名的类（见 4.1、4.3），所以按函数名来搜更靠谱：

```bash
rg "async function\* query" -n .
rg "queryLoop" -n .
rg "export (interface|type|class) Tool" -n .
```

---

## 8. 网络与磁盘

| 资源 | 粗估 | 建议 |
|------|------|------|
| 磁盘 | 源码与 `.git` 约 **数百 MB** 量级；若执行 `npm i` / `bun install`，`node_modules` 可能再占数百 MB 至数 GB | 先 `git clone --depth 1` 可省历史体积 |
| 网络 | clone 可能较慢 | 镜像或浅克隆 `git clone --depth 1` |

---

## 9. 验证清单（打勾即用）

| 检查项 | 命令 / 结果 |
|--------|-------------|
| Node 可用 | `node -v` |
| Git 可用 | `git --version` |
| 能克隆公开仓库 | `git clone ...` 成功 |
| 编辑器能打开 `.ts` | 有语法高亮 |
| 能全局搜索字符串 | `rg` 或 IDE 搜索成功 |
| （可选）Claude Code 可运行 | `claude --version`；排障用 `claude doctor` |

---

## 10. 下一步

环境就绪后，请回到 **第 1 篇**：

- [`../part01-background/index.md`](../part01-background/index.md) 了解事件时间线  
- [`glossary.md`](./glossary.md) 随时查词  

---

## 附录 A：WSL2 快速备忘（Windows）

1. 启用 WSL2 与虚拟机平台（微软文档为准）。  
2. 安装 Ubuntu。  
3. 在 Ubuntu 内安装 Node、Git。  
4. **项目文件放在 Linux 文件系统**（`/home/...`），不要放在 `/mnt/c/...` 以避免 I/O 与权限问题。

---

## 附录 B：公司电脑合规提示

若你在企业设备上操作：

- 先问清 **是否允许** 克隆第三方重建仓库。  
- 勿将 **内部代码** 与外部仓库混在同一工作区。  
- 遥测、上传、云同步策略以公司安全规范为准。

---

当你的编辑器第一次成功跳转到某个 `export function` 的定义时，你会感到：51 万行不再是洪水，而是一条 **可以溯流而上** 的河。装备齐了吗？我们进背景篇。
