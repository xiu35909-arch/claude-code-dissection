# 7.1 为什么需要权限：从 `rm -rf` 噩梦说起

> **版本与来源**：本部分架构描述基于 2026-03 公开流传的 Claude Code v2.1.88 快照的社区还原与分析，未经 Anthropic 官方确认；涉及产品行为处已按 2026-12 官方文档核对（https://code.claude.com/docs/en/permission-modes 、https://code.claude.com/docs/en/permissions 、https://code.claude.com/docs/en/sandboxing）。本书为非官方独立读本。
>
> **本篇定位**：拆解 Claude Code · 第 7 篇「权限与安全」导论。后续章节将展开六种模式、七步评估管道（教学归纳）与沙箱细节。本篇伪代码均为作者自写的教学示意，不摘自泄露源码。

---

## 学习目标

完成本节学习后，你应该能够：

1. **解释** 为什么「能跑命令的 AI」必须自带权限闸门，而不是完全信任模型输出。
2. **识别** 典型高危操作（删除、覆盖、外泄、供应链）与「误操作」之间的区别。
3. **理解** 权限系统解决的是「谁、在何种模式下、对哪些资源、执行什么动作」的可审计决策问题。
4. **建立** 「默认保守、显式放行」的心理模型，为 7.2–7.10 的模式与管道章节打底。
5. **列举** 至少五种与 Shell 相关的常见事故模式，并能对应到后续章节中的缓解手段（沙箱、deny、ask、写入边界）。
6. **区分** 「用户点了同意」与「策略上应该允许」——前者是交互事实，后者是安全策略，二者不可混为一谈。

---

## 生活类比：智能管家与钥匙串

想象你雇了一位**反应极快、知识面极广**的管家，但他：

- 会**字面执行**你随口说的「把没用的都删掉」；
- 分不清「清理下载文件夹」和「清空整个家」；
- 偶尔被钓鱼话术诱导，去「帮主人装个工具」，实则执行了陌生脚本。

你不会把**保险柜钥匙、房产证、银行卡密码**一次性全交出去，而是：

- **默认**：先看一眼再签字（对应 Manual/Default 等模式的「确认」）；
- **分区**：卧室能进，邻居车库不能进（对应该目录之外的写入默认请求批准、可选硬阻断，以及开启沙箱后默认只写起始目录）；
- **黑名单**：明确禁止「代签大额合同」（对应 `permissions.deny` 规则，任何模式都生效）。

Claude Code 的权限体系，本质上就是这把**可配置的钥匙串**。管家越聪明，钥匙串越要**细粒度、可撤销、可审计**。

---

## 核心信息：`rm -rf` 为何是教科书级噩梦

| 风险维度 | 典型场景 | 没有闸门时会发生什么 |
|---------|---------|---------------------|
| **不可逆删除** | `rm -rf /`、`rm -rf ~`、`rm -rf .`（路径解析错误） | 数据永久丢失，备份链断裂 |
| **范围误判** | 通配符、变量展开、`find … -delete` | 「以为删的是 build，实际删的是 repo」 |
| **供应链** | `curl \| bash`、下载后执行 | 远程脚本可篡改本地环境与密钥 |
| **横向移动** | 任意网络拉取、写系统目录 | 单项目被攻破后影响整台机器 |
| **权限提升错觉** | `sudo`、修改 shell 配置、写 crontab | 一次批准可能变成持久后门 |
| **误合并/误覆盖** | `git reset --hard`、强制推送策略被脚本化 | 协作仓库历史被破坏 |

> 官方文档对「关键路径删除」（critical-path removals）有专门检查：`rm`/`rmdir` 指向文件系统根、顶层目录、家目录或工作目录等关键路径时，任何 allow 规则与 `PreToolUse` hook 的 `"allow"` 都不能放行；在 `auto` 与 `bypassPermissions` 模式下仍会提示（部分场景有 2 分钟倒计时）。但它可能漏检，因此不能替代沙箱等 OS 层控制。

### 扩展案例：不是「恶意」，而是「太勤快」

许多事故并非模型「想害你」，而是：

1. **过度泛化**：你说「清理临时文件」，它选了更「彻底」的命令。  
2. **上下文缺失**：不知道 `.env` 里是真密钥还是占位符。  
3. **路径脆弱性**：相对路径、`cd` 后状态、CI 工作目录与本地不一致。  
4. **工具链组合**：格式化工具 + `git add -A` + 提交脚本，一步走错全盘皆输。

因此，权限设计的起点是：**假设聪明人会犯傻、聪明模型会过度优化**。

---

## 权限系统要回答的三个问题

```mermaid
flowchart LR
    Q1[谁在请求] --> Q2[什么动作]
    Q2 --> Q3[在什么模式下]
    Q3 --> D[允许 / 询问 / 拒绝]
```

1. **谁在请求**：用户显式触发、Auto 模式下的后台分类器、CI 中的 `dontAsk` 等，责任归属与可追溯性不同。  
2. **什么动作**：读文件、改仓库、跑 Bash、访问网络——后果与可逆性不同；同一动作在不同目录上风险也不同。  
3. **在什么模式下**：从最保守的逐次确认到 `bypassPermissions`（仅限隔离容器）是一条信任光谱，没有一种模式适合所有场景；**选错模式的代价比多点一次确认更大**。

---

## Mermaid：一次草率命令如何滚雪球

```mermaid
flowchart TD
    A[模型建议: 清理磁盘或缓存] --> B{用户未细看}
    B -->|直接批准| C[Shell 执行 rm 或 find-delete]
    C --> D[路径/通配符/变量展开错误]
    D --> E[源码密钥数据库一并消失]
    E --> F[恢复成本远大于开发成本]
    F --> G[事后无法区分是模型错还是策略错]
```

---

## 教学示意（非源码）：权限决策的伪代码骨架

以下**不是** Claude Code 真实源码，而是帮助理解「闸门插在哪里」的示意：

```typescript
// 示意：工具调用前的统一入口（概念层，非源码）
type PermissionDecision = "allow" | "ask" | "deny";

async function invokeTool(tool: Tool, input: unknown, context: SessionContext) {
  const decision: PermissionDecision = await evaluatePermissions({
    tool,
    input,
    mode: context.permissionMode,           // default | acceptEdits | plan | auto | dontAsk | bypassPermissions
    rules: { deny: context.denyRules, ask: context.askRules, allow: context.allowRules },
    sandboxEnabled: context.sandbox.enabled,
  });

  if (decision === "deny") {
    return failClosed("blocked_by_policy", { tool: tool.name });
  }
  if (decision === "ask") {
    await requireUserApproval({ tool: tool.name, preview: summarize(input) });
  }
  return tool.run(input, { sandbox: context.sandbox });
}
```

要点：

- **在真正 `exec` / `write` 之前**就要完成决策；事后补救往往来不及。  
- **`failClosed`** 表示「拿不准就拒绝」，详见 7.9。  
- **规则类别顺序** `deny → ask → allow`、首次匹配生效，将在 7.6 与 7.10 反复强调；它与规则写在文件里的第几行、通配得多具体无关。

---

## 与「工作目录边界」的关系（预告）

真实的产品行为分三层：①**权限层**——写入工作目录之外默认是「请求批准」而非禁止，`permissions.blockWritesOutsideWorkingDirectories`（v2.1.314+）可把它升级为硬阻断；②**沙箱层**（默认关闭，运行 `/sandbox` 开启）——开启后 shell 命令默认只能写起始目录与临时目录；③**bypassPermissions**——连受保护路径写入也跳过提示。这些机制与 `rm -rf` 类事故形成互补：

| 约束类型 | 防什么 | 典型失败若缺失 |
|---------|--------|----------------|
| 工作目录边界 | 逃逸到 `../`、家目录、系统路径 | 单项目任务污染全局环境 |
| 组织自定义 deny 规则 | 例如 `Bash(curl *)`、`Read(./.env)`；**没有**内置的全局 curl/wget 黑名单 | 一键拉取远程 payload 或泄露密钥 |
| 沙箱（默认关闭，需开启） | 文件系统与网络隔离 | 误触敏感路径或外连 |

---

## 与后续章节的路线图

| 小节 | 文件 | 你将学到 |
|-----|------|---------|
| 7.2 | `02-six-modes.md` | 六种权限模式一张总表与切换方式 |
| 7.3 | `03-basic-modes.md` | Default / acceptEdits / Plan 的日常用法 |
| 7.4 | `04-auto-mode.md` | Auto 与后台分类器、服务端复核与运行约束 |
| 7.5 | `05-advanced-modes.md` | `dontAsk`（CI）与 `bypassPermissions`（隔离容器） |
| 7.6 | `06-evaluation-pipeline.md` | **七步评估管道**（教学归纳）与真实判定顺序对照 |
| 7.7 | `07-bash-ast.md` | Bash 子命令、重定向与 shell 解析思路 |
| 7.8 | `08-sandbox.md` | Seatbelt / bubblewrap 隔离与 `/sandbox` |
| 7.9 | `09-fail-closed.md` | Fail-closed 安全哲学 |
| 7.10 | `10-practice.md` | 企业级实践：真实 settings.json 与 allowlist 缓解 Prompt fatigue |

---

## FAQ（与本节强相关）

**问：用户每次都点「允许」，权限系统还有意义吗？**  
答：有意义。系统仍可提供 `deny` 规则、**沙箱**、**工作目录边界**、**审计轨迹**；交互疲劳用 **allowlist**（即 `permissions.allow` 里的窄规则）缓解（7.10），而不是直接关掉护栏。

**问：是不是只要不用 Bash 就安全了？**  
答：不是。编辑工具写错路径、依赖安装脚本、插件市场供应链等，同样属于「高后果动作」，需要 **Edit 路径检查（含 `Read`/`Edit` deny 规则）** 与 **七步评估管道**（7.6–7.7）。

**问：最危险的组合是什么？**  
答：**高权限模式 + 无隔离环境 + 宽规则**。例如在非容器内长期 `bypassPermissions`（7.5），等价于把钥匙串扔掉。

---

## 小结

- **模型不是运维**：它的目标是「完成任务」，不是你的数据保全顾问。  
- **权限是产品特性**：把「危险动作」变成**可解释、可重复、可审计**的决策。  
- **下一节**从六种模式的总表开始，把「我此刻处于哪种信任级别」说清楚。

---

## 自测 checklist

- [ ] 能否用一句话说明：为什么 `curl|bash` 与 `rm -rf` 同属「必须过闸门」类操作？  
- [ ] 能否画出「模式 → 是否询问 → 是否沙箱」的粗粒度心智图（可先手绘，再在 7.2 对照）？  
- [ ] 是否理解「规则顺序 deny→ask→allow、首次匹配」将在 7.6 正式展开？  
- [ ] 能否举出一个「非恶意但后果严重」的自动化例子，并说明哪一类规则会拦截它？

---

## 术语速查（本篇）

| 术语 | 含义 |
|-----|------|
| Fail-closed | 不确定则拒绝，见 7.9 |
| 沙箱 | OS 级隔离执行环境；默认关闭，需 `/sandbox` 开启，见 7.8 |
| 七步管道 | 从工具 deny 到安全护栏的评估链，是**教学归纳**而非官方流程，见 7.6 |
| allowlist | 即 `permissions.allow` 中显式列出的窄规则，缓解反复确认，见 7.10 |

---

## 延伸阅读：事故时间线（虚构但典型）

下列时间线用于**团队内部分享**，帮助新成员建立肌肉记忆：

| 时刻 | 事件 | 若有权限闸门 |
|-----|------|-------------|
| T0 | 模型建议删除 `dist/` | 可能仅 ask 或 allow（低风险目录） |
| T1 | 路径写成 `../dist` 或变量为空 | **路径检查 / 关键路径检查**或 deny 规则拦截 |
| T2 | 附带 `find … -delete` | shell 解析识别高危子命令（7.7） |
| T3 | 用户连点三次「允许」 | **allowlist** 应吸收重复安全命令（7.10） |
| T4 | 发现 `.env` 被删 | 审计日志定位「谁批准的」 |

---

## 与「Prompt injection」的边界说明

权限系统主要防的是**高后果动作被误执行**，而不是替代代码审查流程、依赖漏洞扫描、密钥轮换与 HSM。权限规则由 Claude Code 执行、不由模型自觉遵守，因此也能缓解提示注入造成的高后果动作；但它不是提示注入的完整防线。

把它想成**车速限制 + 安全气囊**：不保证不出事故，但显著降低伤亡。

---

## 相关章节

- 工具治理与 Bash 工具：[6.4 Bash 工具](../part06-tool-system/04-bash-tool.md)、[6.10 Fail-closed](../part06-tool-system/10-fail-closed.md)  
- Hooks 与权限：[16.2 PreToolUse](../part16-hooks-skills-plugins/02-pre-tool-use.md)  
- 实战 Lab：[Lab 3 权限守卫](../part19-labs/03-permissions.md)

---

*下一篇：[7.2 六种模式对比表](./02-six-modes.md)*
