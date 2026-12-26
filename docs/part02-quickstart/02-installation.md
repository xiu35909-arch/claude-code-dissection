# 2.2 安装全流程

> **本节目标**：在 macOS、Linux 或 Windows 上装好 Claude Code，完成登录（订阅账号或 API Key），并用 `claude` 命令完成首次验证。  
> **预计时间**：首次约 5–10 分钟（不含下载与浏览器登录的网络等待）。  
> **核对日期**：2026-12-22（安装方式、登录与升级以 [官方 setup / authentication 文档](https://code.claude.com/docs/en/setup) 为准）。

---

## 学习目标

- 能说明：为什么 **Native Install（官方安装脚本）** 是首选，以及 Node.js 何时才需要。
- 能独立完成：按平台执行安装命令，并用 `claude --version` 验证。
- 能完成登录：新手的 **Claude 订阅 / Console 浏览器登录**，以及可选的 `ANTHROPIC_API_KEY`。
- 会用 `claude doctor`、`claude update` 排障与升级，并能在项目目录启动 `claude`。

---

## 安装前的直觉：Claude Code 住在哪里？

把 Claude Code 想成「装在系统里的一个全局命令」：

```mermaid
flowchart TB
  subgraph 你的电脑
    INST[官方安装脚本 / 包管理器]
    BIN["原生二进制（macOS/Linux：~/.local/bin/claude）"]
    CLI[终端命令 claude]
    INST --> BIN
    BIN --> CLI
  end
  subgraph 云端
    API[Claude 账号 / API]
  end
  CLI -->|HTTPS + 登录凭证| API
```

- **原生二进制**：Claude Code 以原生可执行文件分发，自带运行时，**不需要你先装 Node.js**。
- **Native Install**：官方安装脚本把 `claude` 放到用户目录下的 `~/.local/bin`，并**自动后台更新**。
- **登录凭证**：证明「这是你付费/配额内的调用」；订阅用户走浏览器登录，API Key 是可选的另一条路。别泄露、别提交到 Git。

---

## 第一步：安装 Claude Code（首选 Native Install）

### 方式 A：官方推荐的 Native Install

| 平台 | 命令 |
|------|------|
| macOS / Linux / WSL | `curl -fsSL https://claude.ai/install.sh \| bash` |
| Windows PowerShell | `irm https://claude.ai/install.ps1 \| iex` |
| Windows CMD | `curl -fsSL https://claude.ai/install.cmd -o install.cmd && install.cmd && del install.cmd` |

- 安装过程没有进度条，属于正常现象；装完后**新开一个终端**，运行 `claude --version`。
- 在 Windows 上，PowerShell 的提示符是 `PS C:\...`，CMD 是 `C:\...`；如果看到 `The token '&&' is not a valid statement separator`，说明你在 PowerShell 而不是 CMD。
- Native Install 默认**自动在后台更新**；想手动立即更新可运行 `claude update`。
- 官方安装脚本本身也是 `curl | bash` 形态——它是官方文档给出的首选路径；**其他来源**的远程管道脚本仍应警惕（见 [2.5 红名单](./05-run-commands.md)）。

### 方式 B：备选——包管理器与 npm

| 方式 | 平台 | 命令 | 更新 |
|------|------|------|------|
| Homebrew | macOS | `brew install --cask claude-code`（稳定通道）或 `claude-code@latest` | 不自动更新，`brew upgrade claude-code` |
| WinGet | Windows | `winget install Anthropic.ClaudeCode` | 不自动更新，`winget upgrade Anthropic.ClaudeCode` |
| apt / dnf / apk | Debian/Fedora/RHEL/Alpine | 见官方 [Install with Linux package managers](https://code.claude.com/docs/en/setup#install-with-linux-package-managers)（签名仓库） | 走系统升级，如 `sudo apt upgrade claude-code` |
| npm | 全平台 | `npm install -g @anthropic-ai/claude-code@latest` | 重新执行 `npm install -g ...@latest` |

> **关于 npm 路径**：npm 仍可用但**不是首选**，需要 **Node.js 18+**。npm 包装的其实是同一份原生二进制（由各平台可选依赖提供），装好的 `claude` **本身不再由 Node 运行**；**不要**用 `sudo npm install -g`，否则自动更新可能失败。

### Windows：原生为默认，WSL2 按需

- **原生 Windows** 已完整支持：直接在 PowerShell 或 CMD 里运行安装命令即可，不需要管理员权限。
- **Git for Windows 可选**：装了它，Claude Code 用 Git Bash 运行 `Bash` 工具；没装则改用 `PowerShell` 工具。
- **WSL2**：适合需要 Linux 工具链或沙箱（sandboxing）的场景；在 WSL 里按 Linux 命令安装并启动 `claude`，而不是在 PowerShell 里调用。

```mermaid
flowchart LR
  W[Windows 用户] --> A{项目需要 Linux 工具链或沙箱?}
  A -->|是| L[在 WSL2 里安装 claude]
  A -->|否| N[原生 Windows：PowerShell 或 CMD 安装]
  L --> CLI[得到 claude 命令]
  N --> CLI
```

### 可选：什么时候才需要装 Node.js

- 走 **npm 备选路径** 时需要 Node.js 18+；可用当前 LTS 版（以 [nodejs.org](https://nodejs.org/) 为准），装完用 `node -v` 验证。
- 为其他 JS 项目开发时按需安装；**只装 Claude Code 本身不需要 Node**。

### 验证安装

```bash
claude --version
# 正常输出类似：2.1.x (Claude Code)

claude doctor
# 只读诊断：安装健康度、settings 校验、最近一次自动更新结果
```

`claude doctor` 不会启动会话，是排查安装与配置问题的第一站。

### 升级与卸载

```bash
claude update          # 立即升级（Native Install / npm）
claude install stable  # 重新安装或切换版本通道

# 卸载（按安装方式选其一）
rm -f ~/.local/bin/claude && rm -rf ~/.local/share/claude      # Native Install（macOS/Linux/WSL）
brew uninstall --cask claude-code                               # Homebrew
winget uninstall Anthropic.ClaudeCode                           # WinGet
npm uninstall -g @anthropic-ai/claude-code                      # npm
```

---

## 第二步：登录与鉴权（二选一）

### 路径 A：浏览器登录（推荐新手）

Claude Code 需要 **Claude Pro / Max / Ultra、Claude for Teams / Enterprise，或 Claude Console** 账号（免费版 claude.ai 不含 Claude Code）。也支持 **Amazon Bedrock、Google Cloud Agent Platform、Microsoft Foundry** 等云平台，以及组织自建的网关 SSO。

1. 在项目目录运行 `claude`，首次启动会**自动打开浏览器**让你登录。
2. 按提示完成登录；终端显示 `Login successful` 后按 `Enter` 继续。
3. 浏览器没自动弹出时，在提示处按 `c` 复制登录 URL；若浏览器只显示一串 code，把它粘回终端。
4. 之后可用 `/login` 重新登录、`/logout` 退出登录；也可在 shell 里运行 `claude auth login`。

### 路径 B：可选——API Key 或长时 token（Console 按量计费 / 脚本）

如果你的团队用 **Claude Console（按 Token 计费）**，或要在 CI、脚本里无人值守运行：

- **API Key**：在 [Claude Console](https://platform.claude.com/)（`platform.claude.com`）创建 Key，通过环境变量 `ANTHROPIC_API_KEY` 提供。交互模式下 Claude Code 会询问一次是否使用该 Key；批准后跳过登录。
- **长时 OAuth token**：运行 `claude setup-token` 生成（有效期约一年，需要 Pro/Max/Ultra/Team/Enterprise 订阅），把输出设为 `CLAUDE_CODE_OAUTH_TOKEN`。适合 CI 与脚本。

**macOS / Linux（当前终端会话临时生效）：**

```bash
read -s ANTHROPIC_API_KEY && export ANTHROPIC_API_KEY   # 输入不回显，也不会进 shell 历史
```

**Windows（PowerShell 当前会话）：**

```powershell
$env:ANTHROPIC_API_KEY = Read-Host -AsSecureString | ConvertFrom-SecureString -AsPlainText
```

（`ConvertFrom-SecureString -AsPlainText` 需 PowerShell 7 及以上；旧版 Windows PowerShell 5.1 不支持该参数，可改用系统凭据管理器或用户级环境变量保存密钥，别让明文进入仓库或会被同步/备份的配置文件。若你是订阅账号，也可以走 `claude setup-token` 获取长时 OAuth token 而不是 API Key。）

> **不要把密钥用 `echo ... >> ~/.zshrc` 写进 shell 配置**：明文会同时落在 shell 历史与可能被同步/备份的 dotfile 里。长期使用请放进密码管理器或用 `apiKeyHelper` 从密钥库动态取；若必须写入配置，用编辑器手工添加并限制文件权限，且**不提交、定期轮换**。
>
> **优先级提醒**：如果环境里同时有 `ANTHROPIC_API_KEY` 且你批准了它，Claude Code 会优先用 API Key 而不是订阅登录；想回到订阅，运行 `unset ANTHROPIC_API_KEY`，并用 `/status` 确认当前用的是哪种凭证。

```mermaid
sequenceDiagram
  participant U as 你
  participant T as 终端 claude
  participant A as Claude 账号 / API
  U->>T: 启动 claude
  T->>U: 首次：浏览器登录（或询问是否使用 ANTHROPIC_API_KEY）
  U-->>T: 完成授权
  T->>A: 携带登录凭证发起请求
  A-->>T: 返回模型输出
  T-->>U: 在终端展示结果
```

---

## 第三步：首次运行 `claude` 验证

1. 进入一个**测试用**目录（避免误改重要项目）：

```bash
mkdir -p ~/sandbox-cc-test
cd ~/sandbox-cc-test
git init   # 可选：许多工作流假设在仓库内
```

2. 启动：

```bash
claude
```

3. **期望**：首次会先询问是否**信任此工作目录**（工作区信任对话框），接受后进入交互界面；提示框上方显示版本号、当前模型与工作目录。
4. 进会话后先试三件事：
   - `/help` 查看可用命令；
   - `/init` 生成一份起始 `CLAUDE.md`（项目说明）；
   - `/status` 查看版本、模型、账号与连通性。

### 故障排查速查

| 报错线索 | 检查项 |
|----------|--------|
| `command not found: claude` | 重新打开终端；Native Install 检查 `~/.local/bin` 是否在 `PATH`；npm 路径用 `npm config get prefix`（或 `npm prefix -g`）看其下 `bin/` 是否在 `PATH` |
| API key / authentication | 先跑 `claude doctor`；`/status` 看当前凭证；`echo $ANTHROPIC_API_KEY` 是否为空；Windows 检查对应 env |
| network / timeout | 代理、防火墙、公司 MITM 证书 |
| rate limit | 配额、账单、组织策略；订阅用户看 `/usage` |

---

## 与「工具 / 权限模式」的关系（预告）

安装本身不展示全部工具。进入交互后，当代理需要 **读文件、改文件、执行 bash** 时，你会看到**权限提示或自动审批**——这正是多工具 + 权限模式的外在表现。详情见 [2.4 编辑文件实操](./04-edit-files.md) 与 [2.5 运行命令实操](./05-run-commands.md)，模式全表见 [2.7 命令速查表](./07-cheatsheet.md)。

---

## 本节命令清单（可复制）

```bash
# 1) 安装（macOS / Linux / WSL，首选 Native Install）
curl -fsSL https://claude.ai/install.sh | bash

# 2) 新开终端后验证
claude --version
claude doctor

# 3) 进入项目目录，启动并按浏览器提示登录
cd ~/sandbox-cc-test
claude

# 4)（可选，仅 Console API / 脚本路径）设置密钥
read -s ANTHROPIC_API_KEY && export ANTHROPIC_API_KEY

# 5) 升级
claude update
```

---

## 小结

- **首选 Native Install**（官方安装脚本）；Homebrew、WinGet、apt/dnf/apk 与 npm 是备选，**Claude Code 不再需要先装 Node.js**。
- **登录以订阅账号浏览器登录为主**；API Key 或 `claude setup-token` 是可选路径，注意别把密钥写进 shell 历史与公开仓库。
- **首次验证** = 在测试目录运行 `claude`、接受工作区信任、用 `/help`、`/init`、`/status` 熟悉界面；出问题先跑 `claude doctor`。

上一章：[2.1 总览 ←](./index.md) · 下一章：[2.3 第一次对话 →](./03-first-chat.md)
