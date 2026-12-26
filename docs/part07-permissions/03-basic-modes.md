# 7.3 Default、acceptEdits、Plan 详解

> **本篇定位**：三种最常用、语义最清晰的模式——**逐次确认**、**编辑加速**、**先规划再动手**。掌握它们后，再读 Auto / dontAsk 会轻松很多。本节以 2026-12 官方文档 `permission-modes` 为事实基线。

---

## 学习目标

完成本节学习后，你应该能够：

1. **准确描述** Default 模式下「只读免批、编辑与多数命令要确认」的产品语义，并列举内置只读 Bash 命令集与仍会询问的例外。  
2. **对比** acceptEdits 与 Default：它除了文件编辑，还自动批准哪些常见文件系统命令；什么情况下换用会放大错误。  
3. **说明** Plan 模式的边界：文件编辑被阻断，但 shell 命令可由分类器批准并**可能改动文件**；适合架构梳理、风险评审、onboarding。  
4. **绘制** 三者在「读写执行」三维空间中的位置关系（可对照本节 Mermaid）。  
5. **结合** 七步评估管道（7.6）理解：模式**不替代**工具级 deny/ask。  
6. **制定** 个人/团队默认策略：例如新人首周 Plan、核心库分支 Default、大规模格式化分支 acceptEdits。

---

## 生活类比：图书馆、编辑部、施工队

| 模式 | 类比 | 你能做什么 |
|-----|------|-----------|
| **Plan** | **图书馆阅览室** | 看书、做笔记、画思维导图；可以请管理员帮查资料（经审核的 shell），但不能自己撕书重写（文件编辑被阻断） |
| **Default** | **杂志社编辑部** | 随便读；改稿、发稿要主编签字（逐次确认，只读命令免批） |
| **acceptEdits** | **排版车间** | 批量改样式、统一术语、整理版面（mkdir/mv/cp 等）也免签；但叫「外包印刷」（其他命令）仍要签字 |

---

## 核心对照表

| 维度 | Default | acceptEdits | Plan |
|-----|---------|-------------|------|
| 读文件 / 分析 | 工作目录内 **免批** | 同左 | 同左（核心用途） |
| 编辑工作区 | **需确认** | 工作目录内 **免批** | 批准计划前 **被阻断** |
| Bash / 外部命令 | 内置只读命令集免批，其余 **需确认** | 常见文件系统命令（`mkdir`/`touch`/`rm`/`rmdir`/`mv`/`cp`/`sed`）在工作目录内免批，其余 **需确认** | 由 **auto 分类器**审核批准（`useAutoModeDuringPlan` 默认开）；无 auto 时逐条询问 |
| 典型心智负担 | 中等（弹窗频率适中） | 低（改文件与整理目录快） | 较低（但文件编辑仍要批准计划） |
| 误操作后果 | 可控（编辑前有闸） | **编辑/整理错误可快速扩散** | 中（shell 命令在规划期也可能改文件） |

---

## Mermaid：三种模式下的请求路径（简化）

```mermaid
flowchart TD
    REQ[工具调用请求] --> MODE{当前模式}
    MODE -->|Plan| PCHK{文件工具编辑?}
    PCHK -->|是| BLOCK[批准计划前阻断]
    PCHK -->|否| PSH[只读免批 / shell 交分类器审核]
    MODE -->|Default| PIPE[规则层 deny→ask→allow]
    MODE -->|acceptEdits| PIPE
    PIPE --> ECHK{工具类型}
    ECHK -->|Edit 类| DASK{Default?}
    DASK -->|是| ASK1[用户确认]
    DASK -->|否 acceptEdits| ALLOW2[工作目录内编辑免批]
    ECHK -->|常见 FS 命令| FSCHK{在工作目录内且非受保护路径?}
    FSCHK -->|是| ALLOW3[acceptEdits 免批]
    FSCHK -->|否| ASK2[用户确认]
    ECHK -->|其他 Bash| ASK3[用户确认]
```

---

## Mermaid：何时从 Plan 切到 Default（决策树）

```mermaid
flowchart LR
    A[任务需要改代码?] -->|否| P[保持 Plan]
    A -->|是| B[是否高危目录]
    B -->|是| D[Default + 严格 deny]
    B -->|否| D2[Default]
```

---

## Default 模式：日常确认的「主档位」

> 注：自 v2.1.283 起，交互式终端与 VS Code 会话的内置起始模式是 `auto`；`default`（界面标签 Manual）适合敏感任务与陌生代码，也可通过设置或 `--permission-mode default` 显式选定。

### 语义（牢记）

- **只读类**：工作目录内读取常 **自动通过**，减少「读个文件也问一遍」的疲劳。  
- **编辑类**：**需要确认**——防止模型一次性改坏大量文件（Claude Code 自己的计划文件、auto memory 文件等少数例外）。  
- **命令类**：内置**只读命令集**在工作目录内自动通过；其余（`rm`、`git push --force`、包管理器等）**需要确认**，应可见、可取消。

### 免批的只读 Bash 命令集

官方内置集合：`ls`、`cat`、`echo`、`pwd`、`head`、`tail`、`grep`、`find`、`wc`、`which`、`diff`、`stat`、`du`、`cd`（进入工作目录或 additionalDirectories 内），以及只读形式的 `git`。

### 仍会询问的例外（节选）

| 情形 | 为什么 |
|-----|-------|
| 路径在工作目录之外 | 只读集只对工作目录内路径生效 |
| `find`/`sort`/`sed`/`git` 带未加引号的通配 | 可能展开成 `-delete` 之类的危险 flag（`ls *.ts`、`head src/*.py` 不受限） |
| 参数含网络（UNC）路径（Windows） | 访问网络路径可能泄露凭据 |
| `ps` 可能打印环境变量（如 `ps auxe`） | 环境变量可能含密钥 |
| `which` 带 `-i`/`--read-alias` 等额外 flag | 会读取别名/函数 |
| 写入特殊 shell 变量（`PATH`、`IFS` 等） | 可改变后续命令行为 |
| 命令无法被完整解析，或长度超过 10,000 字符 | 看不清就询问 |
| `cd` 后再跑 `git` 或带重定向 | 新目录可能执行其 hooks；重定向目标依赖目录 |

### 适用场景

- 敏感任务、陌生代码库、功能开发与修 bug 的小步提交。  
- 与 Code Review 流程配合：本地改动有闸，远程评审有第二道眼。  
- 对接 **allow 规则**：把 `git status`、`npm test` 等**高频且低风险**命令放进 `permissions.allow`，缓解 Prompt fatigue（7.10）。

### 教学示意：Default 下的「编辑闸门」（非源码）

```typescript
// 示意（非源码）：Default — 编辑工具需显式批准
function shouldPromptForEdit(mode: PermissionMode, tool: string): boolean {
  if (mode === "plan") return true; // Plan 下文件编辑在批准计划前被阻断
  if (tool === "Edit" && mode === "default") return true;
  if (tool === "Edit" && mode === "acceptEdits") return false;
  return true; // 默认保守
}
```

---

## acceptEdits 模式：批量编辑的加速器

### 语义（牢记）

- **编辑 + 常见文件系统命令免批**：不只文件编辑，还包括 `mkdir`、`touch`、`rm`、`rmdir`、`mv`、`cp`、`sed`。除 `touch` 外，这些命令带安全环境变量前缀（如 `LANG=C`）或进程包装器（`timeout`、`nice`、`nohup`）时同样免批。  
- **范围仅限工作目录与 `additionalDirectories`**：工作目录外路径、受保护路径、关键路径 `rm`/`rmdir`、带选项/通配/前缀的 `touch`，以及**其余所有 Bash** 仍会询问。  
- 启用 PowerShell 工具时，还会自动批准作用域内的 `Set-Content`、`Add-Content`、`Clear-Content`、`Remove-Item` 及其常见别名。

### 仍会询问的清单

| 情形 | 结果 |
|-----|------|
| 工作目录 / `additionalDirectories` 之外路径 | 询问 |
| 写入受保护路径（`.git`、`.claude`、shell 配置等） | 询问 |
| 可识别的关键路径 `rm`/`rmdir`（如 `rm -rf ~`） | 询问（任何 allow 都不能批准） |
| `touch` 带选项、通配或 `timeout 5` 之类前缀 | 询问 |
| 除内置只读集与上述 FS 命令外的所有 Bash | 询问 |
| 经符号链接解析后落到范围外的写入 | 不自动批准 |

### 风险与缓解

| 风险 | 缓解 |
|-----|------|
| 模型改错 100 个文件 | 先开分支；小步 commit；用测试守护 |
| `rm`/`mv` 等常见 FS 命令也被自动批准 | 受保护路径与关键路径检查仍在；CI 用 `deny` 规则加锁 |
| 与业务逻辑无关的「智能重排」 | Code review；关键路径加 deny |
| 误以为「所有命令都免批」 | 团队文档醒目标注「**编辑 + 常见 FS 命令免批，其余 Bash 仍确认**」 |

### 何时切换

- **切换前**：`git status` 干净或已提交检查点。  
- **切换后**：完成大批量任务后**切回 Default**，避免「长期免批编辑」成为习惯。  
- 进入方式：Default 下按一次 `Shift+Tab`，或 `claude --permission-mode acceptEdits`。

---

## Plan 模式：先探索、再批准计划

### 语义（牢记）

- **文件编辑被阻断**：通过 Claude 的文件工具（`Edit`/`Write`）的编辑，在批准编辑或计划前通常被阻止。  
- **shell 命令不一定是只读**：规划期间的命令会按会话情况处理——交互终端且可用 bypass 权限时可无提示执行；**auto 模式可用且 `useAutoModeDuringPlan` 开启（默认开启）时，由分类器审核 shell 命令**（部分关键路径删除除外）；两者都不满足时，内置只读集之外的命令逐条询问。规划期间 shell 命令**可以改动你的文件**。  
- 进入方式：`claude --permission-mode plan`、`Shift+Tab` 或 `/plan`（在 `/plan` 打开侧栏的会话里行为不同）。

### 批准计划时的选项

计划就绪后通常给出三类选择：**Yes, and use auto mode**（批准并切到 auto；不可用时显示 Yes, auto-accept edits）、**Yes, manually approve edits**（逐条审阅编辑）、**No, keep planning**。`Ctrl+G` 可在默认编辑器中直接修改计划文本。

### 适用场景

- 新人阅读巨型单体仓库。  
- 安全评审、合规预审（「这段代码会访问哪些外部系统？」）。  
- 客户环境只允许「看」不允许「动」的演示。

### 与 Auto 的区分

- **Plan**：文件工具编辑在批准计划前被阻断，但 **shell 命令可经 auto 分类器审核批准**，因此不是「纯只读」。  
- **Auto**：所有操作（读取、工作目录内编辑自动通过，其余交分类器）都可执行；信任模型不同（7.4）。

---

## 工作目录边界：默认询问、可升级为硬阻断

把「写入边界」拆成三层，就不会把「默认询问」误当成「绝对禁止」：

| 层 | 默认行为 | 可选升级 |
|----|---------|---------|
| **权限层** | 写入工作目录之外**默认请求批准**（不是禁止）；`additionalDirectories` 可扩展范围 | `permissions.blockWritesOutsideWorkingDirectories: true`（v2.1.314+）让 `Write`/`Edit`/`NotebookEdit` 在所有模式下硬拒目录外写入；`blockReadsOutsideWorkingDirectories`（v2.1.257+）同理管读取。两者都不限制 shell 命令、MCP 工具或 hooks 启动的程序 |
| **沙箱层** | **默认关闭**；运行 `/sandbox` 开启后，shell 命令默认只能写起始目录与临时目录 | 网络对未允许 host 会询问；详见 7.8 |
| **bypassPermissions** | 跳过交互提示，连受保护路径写入也放行 | 不是安全边界，仅限隔离容器 |

因此：

- **acceptEdits** 加速的是「项目内批量改与常见 FS 命令」，不是「写到 `$HOME/.ssh`」；  
- **Plan** 若尝试经文件工具写项目外路径，会在路径检查/用户确认环节被拦住；但规划期经分类器批准的 shell 命令仍可能写文件；  
- 想在**所有模式**（含 `bypassPermissions`）下获得硬边界，需要显式开启 `block*OutsideWorkingDirectories` 或使用沙箱/容器。

---

## 团队规范模板（组织流程，非产品功能）

```markdown
## Claude Code 模式使用规范

1. 起始模式：团队在 ~/.claude/settings.json 或托管设置中显式设置 permissions.defaultMode
   （2026-12 交互会话的内置起始为 auto；写 auto / bypassPermissions 在项目 settings 中不生效）。
2. release 分支：禁止 acceptEdits；仅 hotfix owner 可申请临时切换并在当日手动切回。
3. 架构评审会议：共享屏幕使用 Plan（注意：规划期 shell 命令可能经分类器批准并改文件）。
4. 大规模 codemod：专用分支 + acceptEdits + CI 必须通过。
5. 任何 bypassPermissions 必须 ticket + 安全审批（见 7.5）；管理员可在托管设置中
   用 permissions.disableBypassPermissionsMode: "disable" 全局封禁。
```

---

## 小结

| 模式 | 一句话 |
|-----|--------|
| Default | 读省事；改文件与多数命令要你说「行」（只读命令集免批） |
| acceptEdits | 改文件 + 常见 FS 命令一路畅通；其余命令仍要你说「行」 |
| Plan | 先分析出方案；文件编辑要批准计划，shell 可经分类器审核 |

---

## 自测

1. Default 下，为什么「只读免批」不等于「任何读取都免批」？（提示：工作目录外、网络路径、`Read` deny 规则与 `blockReadsOutsideWorkingDirectories`）  
2. acceptEdits 最适合与哪三种 Git 工作流习惯搭配？  
3. Plan 模式能否替代代码静态分析工具？为什么？

---

## 故障排查速查

| 现象 | 可能原因 | 建议 |
|-----|---------|------|
| 只读也总弹窗 | 路径在工作目录外、带未加引号的通配、或有 ask 规则 | 检查 `permissions.ask` 与工作目录（7.6） |
| Plan 下仍能写 | 正常：规划期 shell 命令经分类器批准后可能改文件；交互终端可用 bypass 权限时也会放行 | 需要严格只读时勿启用 bypass，或用沙箱 |
| acceptEdits 不生效 | 路径在工作目录外 / 受保护路径 / 命令不是常见 FS 集合 | 查 `additionalDirectories` 与工具级规则 |
| 设置 `defaultMode: "auto"` 不生效 | 写在项目 `.claude/settings.json` 或 `.claude/settings.local.json` 里会被忽略 | 改用 `~/.claude/settings.json`、托管设置或 `--permission-mode` |

---

## 场景演练（对照三种模式）

| 任务描述 | 推荐模式 | 理由 |
|---------|---------|------|
| 「用自然语言解释 `auth` 模块调用链」 | Plan | 不需要写盘，shell 探索有分类器把关 |
| 「修复登录 bug 并跑单测」 | Default | 小步编辑与命令均需可见 |
| 「全仓库把 `legacy_api` 重命名为 `v2_api`」 | acceptEdits | 编辑量大；其他命令仍单独确认 |
| 「评估是否引入新依赖」 | Plan → Default | 先只读查现有依赖图，再切换执行 `pnpm why` |

---

## 与网络命令的日常配合

`curl` / `wget` **不是**内置全局黑名单：在 Default 与 acceptEdits 下会作为普通 Bash 命令弹窗询问，在 Auto 下「下载并执行」类（如 `curl | bash`）会被分类器默认阻断。若团队想硬禁，需自行配置 `deny` 规则（并知道 `Bash(curl *)` 不是安全边界）：

| 用户意图 | 更安全替代 |
|---------|-----------|
| 拉安装脚本 | 用镜像内已缓存包或内部 Artifactory |
| 下载开源 release | 浏览器下载到 `~/Downloads` 后 **手动** `cp` 进项目（受权限层与写入边界约束） |
| API 调试 | Plan 分析 + 专用 Postman/Insomnia，不把密钥塞进 Shell 历史 |
| 受限网络抓取 | `WebFetch(domain:...)` 配合 allow 规则，而非放开任意 Bash 下载 |

---

## 相关章节

- 官方文档：[Choose a permission mode](https://code.claude.com/docs/en/permission-modes)  
- 规则语法：[Configure permissions](https://code.claude.com/docs/en/permissions)  
- Hooks 与权限：[16.2 PreToolUse](../part16-hooks-skills-plugins/02-pre-tool-use.md)

---

*上一篇：[7.2 六种模式](./02-six-modes.md) · 下一篇：[7.4 Auto 模式](./04-auto-mode.md)*
