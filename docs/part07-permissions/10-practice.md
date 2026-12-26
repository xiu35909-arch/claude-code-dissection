# 7.10 实践配置权限：企业级基线、allowlist 与 Prompt Fatigue 缓解

> **本篇定位**：把前几节的理论落到**可复制的真实配置**上。事实基线为 2026-12 官方 `permissions` / `settings` / `sandboxing` 文档：Claude Code 读取的是**严格 JSON 设置文件**，字段为 `permissions.allow` / `ask` / `deny`、`permissions.defaultMode`、`additionalDirectories` 等；规则写法是 `Tool(specifier)`。**不存在** `permission_mode`、`preapproved_commands`、`rules[].pattern`、`mergeRules` 这类 YAML 或建模字段——照原书旧写法抄会直接无效。
>
> 目标：在不牺牲 **fail-closed** 的前提下，用真实的 deny/ask/allow、`dontAsk`、沙箱与容器，让团队「少点鼠标」且可审计。

---

## 学习目标

完成本节学习后，你应该能够：

1. **起草** 一份团队级 `permissions.deny` 基线：密钥路径（`Read(./.env)`、`Read(./secrets/**)`）、受保护路径、危险命令（`Bash(curl *)`、`Bash(git push --force *)`）等。  
2. **设计** `ask` 规则与沙箱机制（auto-allow、unsandboxed retry、host 白名单）的组合，覆盖「想试但怕」的场景。  
3. **编写** `permissions.allow` 缓解 Prompt fatigue：前缀精确、`*` 放在子命令之后、理解复合命令每个子命令都要被允许。  
4. **落地** CI：`dontAsk` + 窄 allow + 容器/网络策略。  
5. **组织** 规则代码评审：谁拥有托管设置、谁改共享项目规则、如何版本化与回滚。  
6. **解释** 规则优先级来自**类别**（deny > ask > allow）与**作用域合并**，与「写在文件第几行」「通配多具体」无关。

---

## 生活类比：公司采购审批流

- **deny**：法律部黑名单供应商——**一票否决**，任何预算额度都盖不过它。  
- **ask**：超过 5 万要 VP 批——额度再大也照样要签字。  
- **allow**：办公文具包月额度内自动过。  
- **allowlist**：常用快递账号，不用每次填表——但**不能**把「任意收款人」加进去。

---

## 核心原则表

| 原则 | 操作要点 |
|-----|---------|
| **deny → ask → allow** | 规则按**类别**顺序评估，首次匹配生效；与规则写在文件第几行、通配得多具体**无关** |
| **跨作用域** | 各设置文件的权限规则**列表合并**；任一作用域的 deny 都压过其他作用域的 allow（user 的 deny 也压过 project 的 allow） |
| **写入边界** | 工作目录外写入默认「请求批准」；要硬边界需 `permissions.blockWritesOutsideWorkingDirectories: true` 或沙箱/容器 |
| **网络** | **没有**内置的 curl/wget 全局 deny；用 `deny` 规则 + `WebFetch(domain:...)` + 沙箱网络 allowlist / hook |
| **fail-closed** | 分类器无结论、无法解析的命令、dontAsk 未命中 → 不执行 |
| **最小授权** | `allow` 只写高频且低风险的确切前缀；高风险动作留在 `ask` 或 `deny` |

---

## Mermaid：设置来源与规则合并

```mermaid
flowchart TB
    M["托管 Managed（MDM / managed-settings.json / server-managed / claude.ai console）"] --> MERGE
    C["命令行（--allowedTools / --disallowedTools / --settings / --permission-mode）"] --> MERGE
    L[".claude/settings.local.json 项目本地"] --> MERGE
    P[".claude/settings.json 共享项目"] --> MERGE
    U["~/.claude/settings.json 用户"] --> MERGE
    P -.->|"allow 与 additionalDirectories 需 workspace trust"| MERGE
    MERGE["合并：权限列表取并集；单值键按 托管 → 命令行 → 本地 → 共享项目 → 用户"] --> EVAL["评估：deny → ask → allow 首次匹配"]
```

---

## Mermaid：Prompt Fatigue 缓解闭环

```mermaid
flowchart LR
    MET["度量: 每会话 ask 次数（hook/代理日志）"] --> TOP[识别 Top 命令]
    TOP --> SAFE{安全评审}
    SAFE -->|通过| AL["加入 permissions.allow"]
    SAFE -->|拒绝| DOC[文档化为何必须 ask]
    AL --> MET
```

---

## 真实的设置文件与作用域

Claude Code 从四类文件读取设置，组织还可以通过托管渠道下发；**设置优先级（高 → 低）**为：**托管设置 > 命令行参数 > `.claude/settings.local.json` > `.claude/settings.json` > `~/.claude/settings.json`**。

| 作用域 | 文件 / 渠道 | 谁能改 | 说明 |
|-----|-----------|-------|------|
| **托管 Managed** | `managed-settings.json`、MDM/OS 策略、server-managed settings（claude.ai admin console）、Claude apps gateway 等 | 组织管理员 | 最高优先级；`disableBypassPermissionsMode`、`disableAutoMode` 通常放这里；`allowManagedPermissionRulesOnly` 可让托管成为唯一规则来源 |
| **命令行** | `--allowedTools`、`--disallowedTools`、`--permission-mode`、`--settings` | 启动者 | 位于托管之下、各文件之上；`--disallowedTools` 可在托管规则之外追加限制 |
| **项目本地** | `.claude/settings.local.json` | 个人 | 个人覆盖；回答「Yes, and don't ask again」时官方会把规则写到这里（git 仓库根）。通常无需信任即可生效；若被 git 跟踪则按仓库提供处理，等待信任 |
| **共享项目** | `.claude/settings.json`（入 git） | 团队 | 其 `allow` 规则与 `additionalDirectories` **必须接受 workspace trust 对话框后才生效**；`deny`/`ask` 不受影响 |
| **用户** | `~/.claude/settings.json` | 个人 | 全局；可设 `defaultMode` 为任意合法值 |

**关键规则**：

- **单值键**（如 `defaultMode`、`model`）按上面的优先级覆盖；**权限规则列表**（`allow` / `ask` / `deny`）是**合并**的，不是高层覆盖低层。
- `"auto"` 与 `"bypassPermissions"` 写在项目 `.claude/settings.json` 或 `.claude/settings.local.json` 里**不生效**（写入 `bypassPermissions` 且无其他文件设 `defaultMode` 时，会话按 Manual 启动）；需用户级、托管设置或 `--permission-mode`。
- 合并完成后再做评估：**deny → ask → allow，首次匹配**。「高层 allow 压制低层 deny」不存在。
- 托管设置的交付渠道是组织流程：MDM / OS 策略、系统目录下的 `managed-settings.json`、claude.ai admin console 的 server-managed settings、嵌入宿主（如 Desktop 的 SDK `managedSettings`）。项目 `.claude/settings.json` 是团队共享渠道，`.claude/settings.local.json` 是个人渠道。

---

## 一份可粘贴的团队基线（`.claude/settings.json`）

```json
{
  "permissions": {
    "defaultMode": "default",
    "deny": [
      "Read(./.env)",
      "Read(./.env.*)",
      "Read(./secrets/**)",
      "Bash(rm -rf *)",
      "Bash(curl *)",
      "Bash(wget *)",
      "Bash(git push --force *)"
    ],
    "ask": [
      "Bash(git push *)",
      "Bash(npm install *)",
      "Bash(npm publish *)"
    ],
    "allow": [
      "Bash(npm run test *)",
      "Bash(npm run lint *)",
      "Bash(git status)",
      "Bash(git diff *)",
      "WebFetch(domain:docs.example.com)"
    ],
    "additionalDirectories": ["../shared-lib"]
  }
}
```

使用前请对照官方语法核对每一条（详见下方速查）：

| 写法 | 含义 | 容易踩的坑 |
|-----|------|-----------|
| `Tool` 或 `Tool(*)` | 匹配该工具的所有调用 | 作为 **deny** 时会把工具从 Claude 的上下文**移除**（如 `"Bash"`） |
| `Bash(git push *)` | 以 `git push` 开头的命令 | `*` 要放在**子命令之后**；`Bash(git * main)` 会匹配所有 git 子命令并在启动时警告；`Bash(git push *)` 不匹配 `git -C . push`、`git -c … push` |
| `Bash(npm run test *)` | 尾部带空格的 `*` 也匹配裸命令 `npm run test` | 尾部空格是规则的一部分：`Bash(ls *)` 不匹配 `lsof`；`:*` 后缀等价（`Bash(ls:*)`） |
| `Read(./.env)` | gitignore 语义；裸文件名在锚点目录下**任意深度**匹配 | `Read(./.env)` 的 deny 也会阻止 Edit/Write 写同名路径（但不覆盖 NotebookEdit）；`Write(...)`、`Grep(...)`、`Glob(...)` 的路径规则**不生效**，请改写 `Edit(...)` / `Read(...)` |
| `Read(./secrets/**)` | deny/ask 规则里的相对 `目录/**` 模式会比 allow 规则匹配得更深（官方例子：`Read(secrets/**)` 同时匹配嵌套的 `secrets` 目录） | 要允许某条 `.env` 例外，可在**同一列表、同一来源**里用 `!` 取反：`Read(*.env)` 后跟 `Read(!sample.env)`；不能跨来源挖例外，也不能重开被整目录封禁的文件 |
| `WebFetch(domain:docs.example.com)` | 只匹配该域名；子域写 `WebFetch(domain:*.example.com)` | `domain:` 形式同时把域名加入沙箱网络 allowlist（deny 则加入拒绝列表）；裸 `WebFetch` 不改变沙箱列表 |
| `Edit(/src/**)` | `/` 锚定在**定义该规则的设置来源** | 在 `~/.claude/settings.json` 里 `/path` 解析为 `~/.claude/path`；绝对路径要写 `//Users/...`（单斜杠不是绝对路径） |

> 记忆点：`Read`/`Edit` 路径规则用 gitignore 语法；Bash 规则是**字面前缀 + 通配**，不是正则，也不是安全边界。

---

## CI 配置清单（dontAsk）

| 检查项 | 说明 |
|--------|------|
| 预批准字符串 | 与脚本**完全一致**（含 `-s`、空格与参数顺序） |
| 禁止 `bash -c` / `sh -c` 通配 | 不写 `Bash(bash -c *)`——等于放行任意代码 |
| 不用项目 settings 承载 dontAsk | 云会话（claude.ai/code）忽略设置文件里的 `defaultMode: "dontAsk"`；用 `--permission-mode dontAsk` |
| 镜像预装依赖 | 减少安装类 ask/deny 噪声 |
| egress | 仅 registry；容器断网或白名单 |
| 密钥 | 最小 scope；不写回仓库 |
| 边界 | 需要真正隔离时放进容器/VM；`dontAsk` 只是不弹窗，不是沙箱 |

真实的 CI 设置片段（放在你的 CI 检出目录的 `.claude/settings.local.json`，或用 `--settings` 传文件）：

```json
{
  "permissions": {
    "allow": [
      "Bash(pnpm -s test)",
      "Bash(pnpm -s lint)",
      "Bash(git diff --stat)",
      "Read"
    ],
    "deny": [
      "Bash(curl *)",
      "Bash(wget *)"
    ]
  }
}
```

配合非交互运行（官方示例形式）：

```bash
claude -p "run the test suite" \
  --permission-mode dontAsk \
  --allowedTools "Bash(pnpm -s test)" "Bash(pnpm -s lint)" "Read" \
  --disallowedTools "Bash(curl *)" "Bash(wget *)"
```

> 注意 `--allowedTools "Bash(npm test)"` 这类字符串必须与命令**字面一致**；`Bash(pnpm -s test)` 不会匹配 `pnpm test`。另外 `dontAsk` 下 `AskUserQuestion`、关键路径 `rm`、网络路径读取、connector 首次传输、MCP 事件订阅一律拒绝，allow 规则也批不了。

---

## 沙箱基线建议（与 7.8 对齐）

> 前提：Bash 沙箱**默认关闭**，`/sandbox` 开启后只覆盖 `Bash`/`PowerShell`/`Monitor`；它**不是安全边界**。下表的「文件系统」「网络」两列在**未开启沙箱或未用容器**时不成立。

| 环境 | 文件系统 | 网络 | 真正的边界 |
|-----|---------|------|-----------|
| 本地开发 | 默认无沙箱；可选 `/sandbox` 的 auto-allow 减少提示 | 默认询问未允许 host；可配 allowlist | 无——凭据要靠 `Read` deny 与最小权限 |
| 共享跳板机 | 容器或严格 sandbox；工作目录外写入硬拒 | 白名单 | 容器/VM |
| CI | 容器最小 rootfs（推荐）或 `sandbox.enabled: true` + 预装依赖 | 仅 registry 或离线缓存 | 容器/VM + egress 策略 |

要点：

- 权限层的 `blockWritesOutsideWorkingDirectories` 只管 `Write`/`Edit`/`NotebookEdit`，**不限制 shell 命令**；要限制 shell 写入需开启沙箱或使用容器。
- 开启沙箱后默认只能写起始目录与临时目录，但**仍可读大部分文件（含许多凭据）**，需要另用 `Read` deny 或沙箱凭据 deny 名单保护。
- 默认允许 unsandboxed retry；无人值守环境应开启 **strict sandbox mode**。

---

## 托管设置交付与角色分工（替代旧「RBAC 类比」）

| 角色 | 拥有的设置来源 | 能做什么 | 不能做什么 |
|-----|--------------|---------|-----------|
| 安全 / 平台团队 | Managed（MDM、`managed-settings.json`、server-managed settings、claude.ai console） | 设组织 deny/allow；`disableBypassPermissionsMode: "disable"`、`disableAutoMode: "disable"`、`denyInsteadOfPrompting: true`；必要时 `allowManagedPermissionRulesOnly: true` | 不能替开发者回答运行时提示；托管设置改动按渠道计划下发，不一定即时到达 |
| 团队 Tech Lead | 共享项目 `.claude/settings.json`（入 git） | 设规则、`additionalDirectories`、`defaultMode`（`auto`/`bypassPermissions` 除外） | 成员未接受 workspace trust 前其 allow 不生效；不能覆盖托管设置 |
| 个人开发者 | `.claude/settings.local.json`、`~/.claude/settings.json` | 个人覆盖、调整 `defaultMode`、加/删个人规则 | 不能压过托管；`/permissions` 显示每条规则来自哪个文件，便于核对 |

> 用 `/permissions` 查看规则及其来源文件；用 `claude doctor` 检查解析后的设置与无效规则。

---

## 审计与复盘

1. **每周**导出 Top deny / ask 原因（通过 PreToolUse / PermissionRequest hook 或代理日志编写；Claude Code 没有内置的导出报表）。  
2. **每月**复盘：有无误杀；`/permissions` 的 **Auto mode** 与 **Recently blocked** 页签里是否有应加入 `autoMode.environment` 的受信基础设施；是否应把某些 ask 升格为 deny。  
3. **事件响应**：若发现绕过 Bash 规则的形式（官方 *What a Bash rule doesn't match*：绝对路径、`sh -c`、`git -C`），不要只加宽规则，改用沙箱网络 allowlist、deny 规则与 PreToolUse hook 组合（7.7、16.2）。

---

## 与六种模式的落地建议

| 场景 | 推荐模式 | 备注 |
|-----|---------|------|
| 逐次确认、陌生代码 | Default（Manual） | 只读集免批；敏感任务 |
| 日常交互、长任务 | Auto | 2026-12（v2.1.283+）交互终端与 VS Code 的内置起始模式；配合 deny 与窄规则 |
| codemod 周 | acceptEdits + 特性分支 | 编辑与常见 FS 命令免批，其余 Bash 仍确认 |
| 架构评审会 | Plan | 注意：规划期 shell 命令可能经分类器批准并改文件 |
| CI | dontAsk | 窄 allow + 容器/网络策略 |
| 隔离排障 | bypassPermissions | 仅隔离容器；短时 + 审批；deny 仍生效 |

---

## 网络命令治理

| 动作 | 负责人 | 说明 |
|-----|--------|------|
| 申请开放 `curl` | 安全例外流程 + 替代方案评估 | 官方**没有**内置的 curl/wget 全局 deny；若组织写了 `Bash(curl *)` deny，例外即意味着修改该规则 |
| 引入新下载工具（`aria2c`、`httpie` 等） | 安全评审 | 同样不在内置黑名单；可用 `Bash(...)` deny，但记住它不是安全边界（绝对路径、`sh -c` 可绕开） |
| 受控抓取 | `WebFetch(domain:...)` 放 allow | WebFetch 只做 GET 并转 markdown，不支持自定义 method/headers；WebFetch 放行**不会**阻止 Bash 访问网络 |
| 强制网络边界 | 沙箱网络 allowlist / 容器 egress / PreToolUse hook 校验 URL | 这才是强制层 |

---

## 规则合并与优先级（替代旧「mergeRules 源码片段」）

原书的 `mergeRules` 排序伪代码是把「文件内严格排序」当成实现，**与官方语义不符**；这里改为文字说明（无代码）：

1. **列表合并**：各设置作用域与命令行参数的 `allow`/`ask`/`deny` 规则合并后统一评估（`allow` 中的项目级规则受 workspace trust 约束）。  
2. **类别优先**：评估顺序固定为 deny → ask → allow，首次匹配即停；规则的具体程度不改变顺序，`deny` 不能靠更具体的 `allow` 挖例外。  
3. **跨作用域同理**：user 的 deny 压过 project 的 allow，managed 的 deny 压过 `--allowedTools`；`--disallowedTools` 只是追加限制。  
4. **没有「排序」步骤**：规则写在哪个文件、文件里第几行，都不参与判定；`/permissions` 展示的是规则及其来源，顺序不是优先级。

---

## 小结

- **企业级权限** = 托管设置（组织基线）+ 共享项目规则 + 个人本地覆盖 + 沙箱/容器 + CI 模式 + 审计。  
- **Prompt fatigue** 用窄 `permissions.allow`、`ask` 规则、沙箱 auto-allow 与镜像缓存解决，不用 fail-open。  
- **deny → ask → allow 首次匹配**与「跨作用域 deny 优先」是维护时的「防呆设计」；与书写顺序无关。  
- 配置只认 `settings.json` 的 `permissions.*` 字段与 `Tool(specifier)` 语法——没有 YAML 规则文件，也没有 `mergeRules`。

---

## 交付物模板（可直接复制为工单）

```text
标题：新增 permissions.allow 条目申请
文件：.claude/settings.json 的 permissions.allow
条目：Bash(pnpm -s test)
理由：每日 200+ 次 ask，已审查无 install 生命周期脚本
风险：低（只读测试，无网络 fetch）
验证：/permissions 确认规则来源；claude doctor 检查无无效规则；
     确认字符串与 CI 脚本完全一致（含 -s）
评审：@security @tl
回滚：revert 对应规则提交（或从 /permissions 删除）
```

---

## 自测

1. 为什么更具体的 allow 规则（如 `Bash(aws s3 ls)`）也覆盖不了更宽的 deny 规则（如 `Bash(aws *)`）？这与规则在文件中的先后有关吗？  
2. 用户在 `~/.claude/settings.json` 允许了某命令，而项目 `.claude/settings.json` 拒绝了它；在已信任该工作区的前提下结果如何？反过来（user deny、project allow）呢？  
3. 如何在度量上区分「烦人的 ask」与「必要的 ask」？  
4. 项目 `.claude/settings.json` 里写 `"defaultMode": "bypassPermissions"` 会生效吗？为什么？

（提示：1 看类别顺序与具体度无关；2 看「任一作用域 deny 压过其他作用域 allow」且列表合并；4 看项目/本地 settings 对 `auto`/`bypassPermissions` 的限制。）

---

## 第 7 篇回顾

| 节 | 关键词 |
|----|--------|
| 7.1 | rm -rf、为什么需要闸门 |
| 7.2 | 六种模式总表、切换方式 |
| 7.3 | Default / acceptEdits / Plan、工作目录边界 |
| 7.4 | Auto、Sonnet 5 分类器、服务端复核、运行约束 |
| 7.5 | dontAsk、bypassPermissions + 容器 |
| 7.6 | 七步评估管道（教学归纳）、deny → ask → allow |
| 7.7 | Bash 与 shell 解析、重定向、allowlist |
| 7.8 | 沙箱（默认关闭）、Seatbelt、bubblewrap |
| 7.9 | Fail-closed 哲学 |
| 7.10 | 真实 settings.json、企业基线、allowlist |

---

## 相关章节

- 官方文档：[Configure permissions](https://code.claude.com/docs/en/permissions) · [Settings](https://code.claude.com/docs/en/settings) · [Permission modes](https://code.claude.com/docs/en/permission-modes)  
- 七步管道：[7.6](./06-evaluation-pipeline.md)  
- Bash 与 shell 解析：[7.7](./07-bash-ast.md)  
- 沙箱：[7.8](./08-sandbox.md)  
- Hooks 与权限：[16.2 PreToolUse](../part16-hooks-skills-plugins/02-pre-tool-use.md)  
- 动手实现：[Lab 3 权限守卫](../part19-labs/03-permissions.md)

---

*上一篇：[7.9 Fail-closed](./09-fail-closed.md) · 返回：[7.1 导论](./index.md)*
