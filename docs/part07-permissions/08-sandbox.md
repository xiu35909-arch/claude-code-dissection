# 7.8 沙箱执行：macOS Seatbelt 与 Linux bubblewrap

> **本篇定位**：**Bash 沙箱默认关闭**，运行 `/sandbox`（或在设置里 `sandbox.enabled: true`）才开启。它是在权限检查通过之后的 **OS 级叠加防线**：限制 shell 命令能写哪些目录、能连哪些 host；它**不是安全边界**（官方原文：Bash sandboxing isn't a security boundary）。据社区对 v2.1.88 快照的还原与官方排障文档的线索，Linux/WSL2 侧使用 **bubblewrap（bwrap）**（官方排障页提到 bubblewrap 与 Ubuntu 的 AppArmor profile），macOS 侧使用 **Seatbelt（sandbox-exec 系）**。本节事实以 2026-12 官方 `sandboxing` 文档为准。

---

## 学习目标

完成本节学习后，你应该能够：

1. **说明** 沙箱默认关闭、`/sandbox` 开启，以及它**只覆盖**哪些工具：`Bash`、`PowerShell`、`Monitor` 启动的命令及其子进程。  
2. **解释** `Read`/`Edit`/`Write` 等内置文件工具、hooks、本地 MCP servers 都在沙箱之外，由权限规则与模式约束。  
3. **描述** 开启后的默认行为：写入仅限起始目录与临时目录；网络对未允许 host 会询问；**读取大部分文件（包括许多凭据）仍可读**，需另行 deny。  
4. **对比** macOS Seatbelt 与 Linux bubblewrap 的适用 OS 与典型限制维度。  
5. **向团队说明** 沙箱不是「防模型坏」的边界：能做决策的人可以诱导 Claude 在沙箱外重跑命令；真正边界是容器/VM。  
6. **识别** 与权限的交互机制：sandbox auto-allow、unsandboxed retry、strict sandbox mode、每条命令的 host 白名单复核。

---

## 生活类比：生物实验室负压舱

- **沙箱**：你在负压舱里做实验；碎了试管，污染**主要在舱内**，不扩散到整栋楼——但舱门没锁死之前，风险仍在。  
- **无沙箱（默认）**：在食堂操作台做同实验——后果自负。  
- **容器/VM**：整栋独立实验楼，这才是真正的边界。

---

## 核心对照表

| 平台 | 典型技术 | 说明 |
|-----|---------|---------|
| **macOS** | **Seatbelt** / `sandbox-exec` | 用 profile 声明可读写路径与网络；`sandbox-exec` API 已被 Apple 长期标记 deprecated，此处仅作原理说明 |
| **Linux / WSL2** | **bubblewrap（bwrap）** | mount / PID / network 命名空间；官方要求先用包管理器安装两个依赖包（并可能需要 AppArmor profile，见官方排障页） |
| **原生 Windows** | 不支持 | 在 WSL2 中运行 Claude Code 才能使用 Bash 沙箱 |

> 平台映射依据：Linux 侧 bubblewrap 出现在官方排障文档；macOS 侧 Seatbelt 属社区对 v2.1.88 快照与公开实现的还原（未经官方确认）。Claude Code 具体生成的 profile 参数不在官方文档中，不应照搬本节的示意片段。

---

## Mermaid：沙箱在工具执行栈中的位置

```mermaid
flowchart TD
    PERM[权限检查: 规则 + 模式] --> RUN{允许运行?}
    RUN -->|否| STOP[询问 / 拒绝]
    RUN -->|是| TOOL{工具类型}
    TOOL -->|Read / Edit / Write 等内置工具| OUT[沙箱外: 由权限规则与模式决定]
    TOOL -->|Bash / PowerShell / Monitor| SB{启用沙箱?}
    SB -->|否 默认| EXEC2[原生 exec]
    SB -->|是 /sandbox| PROF[Seatbelt profile / bwrap 参数]
    PROF --> EXEC[受限 exec: 写起始目录+临时目录，未允许 host 询问]
    HOOKS[hooks 与本地 MCP servers] -.->|同样在沙箱外| OUT
```

---

## Mermaid：开启沙箱后的默认访问（示意）

```mermaid
flowchart LR
    subgraph Box["沙箱内 shell 命令"]
      W["写入: 起始目录 + Claude Code 临时目录"]
      R["读取: 大部分文件可读（含许多凭据）"]
      N["网络: 未允许 host 需询问"]
    end
    W -.->|写到别处会失败| HOME["$HOME 其他路径 / 系统路径"]
    R -.->|需另用 deny 保护| CRED["~/.ssh 等凭据文件"]
    N -.->|bypass 下无提示放行| EXT["外部网站/服务器"]
```

> 与原书不同：**不是**「`$HOME` 默认不可见」——官方明确开启后命令仍可读取大部分文件（包括许多凭据），只有对特定文件 deny 才受保护。

---

## 覆盖范围：哪些在沙箱内，哪些在沙箱外

| 在沙箱内 | 在沙箱外 |
|---------|---------|
| `Bash` 工具启动的命令与子进程 | 内置 `Read` / `Edit` / `Write` 等文件工具（由权限规则与模式管） |
| `PowerShell` 工具（启用时） | 命令 hooks（以你的用户权限运行） |
| `Monitor` 工具启动的后台命令 | 本地 MCP servers |
| 子代理通过上述工具发起的命令（共用同一沙箱） | |

> 如果 Claude 用 shell 命令改文件（如 `sed`），该命令**默认在沙箱内**运行；用 `Edit`/`Write` 改同一个文件则走权限规则。

---

## Seatbelt（macOS）要点

| 主题 | 说明 |
|-----|------|
| Profile | 声明式规则：可读路径、可写路径、网络出入 |
| 与签名关系 | 系统级沙箱常与企业 MDM 策略交织；教学聚焦概念 |
| 调试成本 | 权限拒绝日志需 Console / log stream 辅助；`Operation not permitted` 是常见报错 |
|  deprecated 提示 | `sandbox-exec` 自 macOS 10.5 起已不被推荐使用；仅作原理说明，不要在生产脚本中依赖它 |

### 教学示意 profile 片段（概念，非真实语法照搬，且未实测）

```scheme
;; 教学示意：Seatbelt 风格「仅工作目录与临时目录可写」概念
;; 注意：Seatbelt 规则存在顺序/匹配优先级语义，务必用 sandbox-exec -p 实测
(allow file-read*)
(allow file-write-data (subpath "/opt/work/project"))
(allow file-write-data (subpath "/private/tmp"))
(deny file-write-data (subpath "/Users"))
```

> 原书片段先 allow `"/workspace/project"`、后 deny `"/Users"`：而 macOS 上项目通常就在 `/Users` 下，这条 deny 会把刚允许的写入路径也拦掉。上例特意让两个路径**不重叠**；实际 profile 的细节官方未公开，请勿把示意当真值。

---

## bubblewrap（Linux）要点

| 主题 | 说明 |
|-----|------|
| 核心思想 | 新 mount namespace + 最小 rootfs + 可选 `--unshare-net` |
| 常用 flags 概念 | `--ro-bind`、`--bind`、`--die-with-parent`、`--unshare-pid` |
| 与容器关系 | 比 Docker 更轻；适合 CLI 工具封装 |
| 官方依赖 | Linux/WSL2 开启前需安装官方列出的两个软件包（见官方 sandbox-setup 页） |

### 教学示意命令行（教学拼接，未实测）

```bash
# 教学示意：bwrap 仅绑定项目目录为读写，系统路径只读
bwrap \
  --ro-bind / / \
  --bind /home/user/proj /home/user/proj \
  --chdir /home/user/proj \
  --unshare-pid \
  --proc /proc \
  --dev /dev \
  bash -lc "npm test"
```

> 真实生产参数需安全团队评审；上例仅为结构演示。注意 `--ro-bind / /` 仍让整个文件系统可读，与官方「开启后仍可读大部分文件」的默认行为一致。

---

## 网络隔离层级

| 级别 | 效果 | 副作用 |
|-----|------|--------|
| 未允许 host 一律询问（默认） | 外连需确认 | 交互会话会多弹窗 |
| 仅 allowlist egress（如 `sandbox.network.allowedDomains`） | 只放行 registry 等已知 host | 配置复杂 |
| 完全断网 / 容器无网络 | 杜绝外连 C2 | `npm i`、`go mod` 失败 |

**实践**：本地开发可较松；**CI** 在容器内运行并配合 `dontAsk` + 断网或白名单（7.5、7.10）。开启沙箱后，Claude 可以在命令里自带 host 列表（per-command allowed domains），由分类器随命令一并复核；若设置了 `strictAllowlist` 或 `allowManagedDomainsOnly`，Claude Code 会直接拒绝命令自带的 host 列表。

---

## 沙箱与权限的交互（替代原书「第 2 步沙箱例外」）

原书把「ask 规则声明在沙箱 profile A 下试跑」写成产品功能；**官方没有「沙箱例外」这一概念，也没有 profile A/B 选择**。真实的交互机制有四个（2026-12 官方）：

| 机制 | 说明 | 备注 |
|-----|------|------|
| **sandbox auto-allow** | `/sandbox` 选择 auto-allow 模式，或设 `sandbox.autoAllowBashIfSandboxed: true`：大多数沙箱化 Bash 命令无需提示即可运行 | 等效于替代整工具的 `Bash` ask 提示；在 `auto` 模式下不适用（v2.1.345+）；`dontAsk` 下仍以该模式「未预批准即拒绝」的语义为准（官方未把 sandbox auto-allow 列为 dontAsk 的批准来源）；plan 模式跳过此替换 |
| **unsandboxed retry（沙箱外重试）** | 命令在沙箱内失败后，Claude 可以请求在沙箱**外**重跑：Manual 下弹窗（标题含 `unsandboxed`）；Auto、`bypassPermissions` 或匹配的 allow 规则可无提示批准 | 这是沙箱的已知逃逸面；在 `/sandbox` 的 **Overrides** 页签开启 **strict sandbox mode** 可关闭重试 |
| **每条命令的 host 白名单** | 开启沙箱时，Claude 可在命令中声明所需 host，分类器与命令一起复核；批准的 host 只对当次命令开放 | `strictAllowlist` / `allowManagedDomainsOnly` 开启时拒绝命令自带列表 |
| **strict sandbox mode** | 关闭 unsandboxed retry，让沙箱限制不可被「重试」绕过 | 与 `permissions.blockReadsOutsideWorkingDirectories` 等目录外阻断搭配 |

---

## 写入限制：权限层 vs 沙箱层

| 层 | 作用对象 | 机制 |
|-----|---------|------|
| **权限规则与模式** | `Read` / `Edit` / `Write` / `Bash` 等工具的调用决策 | 工作目录外写入默认请求批准；`permissions.blockWritesOutsideWorkingDirectories`（v2.1.314+）可硬拒文件工具的目录外写入，但**不限制 shell 命令** |
| **沙箱**（默认关闭） | 仅 `Bash` / `PowerShell` / `Monitor` 启动的进程 | 开启后默认只能写起始目录与 Claude Code 创建的临时目录；写到别处会失败 |

二者 **互补**：权限规则管「能不能跑、跑什么」，沙箱管「跑起来后能碰到哪些路径和网络」。不要把 `Edit` 规则与 bwrap bind 说成同一层的「逻辑检查 + OS 检查」——`Edit` 根本不经过沙箱。

---

## 「命令黑名单」在沙箱内是否仍重要？

**重要，但要换一种说法。** 沙箱不是万能的，且 **没有内置的 curl/wget 全局黑名单**：

- 沙箱开启后**仍可读项目内 `.env` 与许多凭据**：需要在 settings 里用 `Read` deny 规则或沙箱的凭据文件 deny 列表另行保护。  
- 若允许 Unix domain socket 连到宿主服务，可能横向移动。  
- 组织自定义的 `Bash(curl *)` deny 或 Auto 分类器对「下载并执行代码」的阻断，能减少「沙箱内下载 payload」的概率，降低与内核/容器逃逸链组合的风险；真正强制网络边界的还是沙箱网络 allowlist 或容器/VM。

---

## 故障排查表

| 现象 | 可能原因 |
|-----|---------|
| 写入失败 `Read-only file system`（Linux）/ `Operation not permitted`（macOS） | 命令试图写起始目录与临时目录之外的路径；把该目录加入沙箱可写路径或改用权限规则 |
| 构建失败 EACCES | 沙箱可写路径未包含缓存目录（如 `node_modules` 缓存） |
| git clone 失败 | 网络未允许该 host，或容器断网 |
| 仅 macOS 复现 | Seatbelt profile 与 Linux bwrap 行为不一致 |
| 弹出 `unsandboxed` 提示 | 命令请求在沙箱外重跑；确认后再批准，或开启 strict sandbox mode |

---

## 与 bypassPermissions 的再次强调

在 `bypassPermissions` 下，权限提示被跳过（包括受保护路径写入），**沙箱若已开启仍然生效**（它属于 OS 层）；但沙箱**不是安全边界**，自动模式下重试也可能在沙箱外无提示放行。**绝对不应**把 bypass 理解为「宿主机裸奔合理」，也不应把沙箱当作可以在主机上使用 bypass 的理由——bypass 只配待在容器/VM 里。

---

## 小结

- **Bash 沙箱默认关闭**，需 `/sandbox` 或 `sandbox.enabled: true` 开启；只覆盖 `Bash`/`PowerShell`/`Monitor` 的命令，`Read`/`Edit`/`Write`、hooks、本地 MCP 在沙箱外。  
- 开启后：写入限起始目录 + 临时目录；网络对未允许 host 询问；**读取大部分文件仍可读**。  
- **macOS Seatbelt**（deprecated API，仅原理说明）与 **Linux bubblewrap** 提供 FS + 网络维度的隔离；**它不是安全边界**，边界是容器/VM。  
- 与权限的交互是 sandbox auto-allow、unsandboxed retry、host 白名单复核与 strict sandbox mode，而不是「ask 的沙箱例外」。  
- 沙箱配置是**运维 + 安全**共有资产，应与仓库 README 同步变更。

---

## 自测

1. 沙箱能防住「模型读了 `.env` 并通过聊天外泄」吗？  
2. 为什么 `Read`/`Edit` 的路径规则与 Bash 沙箱要分两层讲？`blockWritesOutsideWorkingDirectories` 能限制 shell 写入吗？  
3. bubblewrap 的 `--ro-bind / /` 与最小 rootfs 方案各有什么权衡？  
4. 什么是 unsandboxed retry？它为什么会削弱沙箱，如何关闭？

---

## 延伸阅读线索

- 官方：[Bash sandboxing overview](https://code.claude.com/docs/en/sandboxing)、[Set up Bash sandboxing](https://code.claude.com/docs/en/sandbox-setup)、[Bash sandboxing reference](https://code.claude.com/docs/en/sandbox-reference)（含各权限模式对未允许 host 的处理）  
- Fail-closed 哲学：[7.9](./09-fail-closed.md)  
- 企业实践：[7.10](./10-practice.md)  
- 相关章节：[7.6 七步管道](./06-evaluation-pipeline.md)、[7.7 Bash 与 shell 解析](./07-bash-ast.md)

---

## 跨平台一致性检查表（开启沙箱后）

团队同时有 **macOS 与 Linux** 开发者时，建议维护一张对齐表：

| 能力 | macOS Seatbelt | Linux bwrap |
|-----|----------------|-------------|
| 起始目录读写 | profile 允许项目路径 | `--bind` rw |
| 其他路径写入 | 默认失败（可另加 deny） | 默认失败（只读 bind） |
| 网络 | profile / 询问未允许 host | `--unshare-net` 或 allowlist |
| 临时目录 | Claude Code 临时目录可写 | `--tmpfs /tmp` 或临时目录可写 |

**目标**：同一仓库在两种 OS 上「能跑同一套测试」且「都写不到起始目录之外」。同时记住：**读取不在默认限制内**，敏感凭据要靠 `Read`/沙箱 deny 名单另行保护。

---

*上一篇：[7.7 Bash AST](./07-bash-ast.md) · 下一篇：[7.9 Fail-closed](./09-fail-closed.md)*
