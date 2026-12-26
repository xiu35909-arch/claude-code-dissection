# 7.4 Auto 模式与后台分类器

> **本篇定位**：Auto 模式把一部分「该不该弹窗」的决策交给**后台运行的分类器**，在**规则匹配**与**安全降级**之间找平衡。自 v2.1.283 起，它是交互式终端与 VS Code 会话的内置起始模式；2026-12 官方文档中分类器默认模型为 **Claude Sonnet 5**（可配置）。本节讲清原理、边界与运维注意点，事实以 2026-12 官方 `permission-modes` 为准。

---

## 学习目标

完成本节学习后，你应该能够：

1. **说明** Auto 模式中后台分类器的职责：评估待执行动作是否与请求一致、是否触及外部基础设施或遵循了恶意内容。  
2. **描述** 官方决策顺序：「规则即时匹配 → 只读/工作目录内编辑自动通过 → 分类器（含服务端复核）→ 阻断或放行」。  
3. **对比** Auto 与 Default：前者减少打断，后者更可预测；能向经理解释取舍。  
4. **识别** Auto 的失效模式：分类错误、规则缺口、宽 allow 规则被丢弃、连续阻断暂停、对抗性提示与异常工具输入。  
5. **配置** 思路：用 **deny 优先** 兜住高危路径与命令，Auto 负责「灰色地带」。  
6. **理解** 分类器调用对延迟、成本与隐私的影响（定性层面），以及模型要求与管理员开关。

---

## 生活类比：机场预检与复检

- **即时规则匹配**：液体容量一眼超标 → 直接拒，不用讨论。  
- **只读与工作目录内编辑**：空手通过金属探测门 → 默认放行（受保护路径除外）。  
- **分类器审查**：包里有奇怪形状 → 先快速筛一遍（第一阶段），命中可疑项再做更细的复核（第二阶段）。  
- **服务端复核**：部分会话把这步交给「机场总部」的统一审核，总部没给结论时按「不放行」处理。

Auto 不是「完全不问」，而是**把问的时机交给模型 + 规则**，而不是事事找用户。

---

## 核心信息结构化

| 环节 | 行为（2026-12 官方口径） | 目的 |
|-----|------|------|
| 规则匹配 allow/ask/deny | 命中即 **即时决策**（受保护路径写入、关键路径删除、`requiresUserInteraction` 工具、组织设为 `ask` 的 connector 等例外） | 确定性高的策略不走模型 |
| 只读与工作目录内编辑 | **自动通过**；工作目录外读取默认也自动批准（网络路径除外） | 降低读文件与改代码的摩擦 |
| 其余动作 | 交 **分类器**（本地分类器请求或服务端复核） | 把「灰色地带」交给模型判断是否与请求一致 |
| 无结论 | **拒绝**（不是放行） | fail-closed |
| 与规则层关系 | Auto **不豁免** deny 规则、显式 ask 规则与受保护路径检查 | 模式是「用户交互策略层」之一 |

> 口径说明：以上是 2026-12 官方文档描述的流程。社区对 v2.1.88 快照的分析提到「正则快路径 + AI 分类器慢路径」（如 `dangerousPatterns.ts` / `yoloClassifier.ts`），属于**社区还原，未经官方确认**。

---

## Mermaid：Auto 模式决策总览

```mermaid
flowchart TD
    T[工具调用] --> R{命中 deny / ask / allow 规则?}
    R -->|deny 首匹配| X[拒绝]
    R -->|ask| ASK0[提示用户]
    R -->|allow| OK[按规则放行（受保护路径等例外除外）]
    R -->|未命中| RO{只读操作或工作目录内文件编辑?}
    RO -->|是 且非受保护路径| PASS[自动通过]
    RO -->|否| C1[分类器审查 / 服务端复核]
    C1 --> DEC{结论}
    DEC -->|allow| OK2[允许]
    DEC -->|block| X2[阻断并告知原因]
    DEC -->|无结论| X3[拒绝]
```

---

## Mermaid：分类器请求与下游系统

```mermaid
sequenceDiagram
    participant P as 权限流程
    participant C as 分类器（默认 Sonnet 5，可配置）
    participant S as 服务端复核（如启用）
    participant U as 用户
    P->>C: transcript 片段 + 待执行动作
    C-->>P: allow 或 block（附命中策略名）
    alt 服务端复核开启
        P->>S: 随模型请求附带待审动作
        S-->>P: 有结论则采用；无结论则拒绝
    end
    P->>U: 连续阻断 3 次 / 累计 20 次时暂停 auto 并恢复弹窗
```

---

## 关于「两阶段分类器」与结构化输出（未证实部分）

Anthropic 官方工程文章《How we built Claude Code auto mode》把分类描述为两阶段：第一阶段快速做「是/否」过滤，命中可疑才进入第二阶段做更细的推理复核。这属于官方公开的技术说明；至于具体输出格式（社区曾流传「XML 两阶段分类器」），**没有官方文档佐证**，应视为未证实的实现细节。

无论真实格式是 JSON、XML 还是其他结构化形式，工程原则相同：**程序只信校验过的字段，不信自然语言理由；解析失败就 ask/deny，而不是默认 allow**（fail-closed，7.9）。下面只是教学示意（非源码）：

```typescript
// 教学示意（非源码）：解析层只信字段，不信散文
type Verdict = "allow" | "block";

function parseClassifierOutput(raw: string): { verdict: Verdict; reason?: string } {
  const parsed = safeJsonParse(raw);
  if (!parsed || (parsed.verdict !== "allow" && parsed.verdict !== "block")) {
    // 结构化输出损坏 / 超时 / 无结论 → 拒绝（fail-closed）
    return { verdict: "block", reason: "malformed_or_missing_verdict" };
  }
  return { verdict: parsed.verdict, reason: parsed.policy };
}
```

---

## 为什么「只读与工作目录内编辑」自动通过

官方决策顺序第 2 步是：**只读动作与工作目录内的文件编辑自动批准**（受保护路径写入除外）。auto 模式下，工作目录**外**的读取默认也自动批准，但网络路径读取仍会提示。

原因在于这些操作通常：

- **可逆性高**（不修改工作区或只改可回滚的文件）；  
- **频次高**（探索代码库、边看边改）；  
- **用户价值大**（减少无意义打断）。

但注意：

- **受保护路径**（`.git`、`.claude`、shell 配置等）的写入会交给分类器决定，而不是无条件放行。  
- `Read` deny 规则（如 `Read(./.env)`、`Read(./secrets/**)`）依然生效；可在 7.6 的规则层与受保护路径一节看到它们的位置。  
- 服务端复核开启时，文件编辑与只读 shell 命令也会等待复核，被标记则阻断。

---

## Auto 与命令规则的关系

**再次强调：Claude Code 没有内置的全局 `curl` / `wget` 默认禁用**。Auto 分类器默认阻断的是**类别**而非某个命令名，例如：

| 默认阻断（节选） | 默认允许（节选） |
|-----------------|-----------------|
| 下载并执行代码，如 `curl \| bash` | 工作目录内的本地文件操作 |
| 向外部端点发送敏感数据 | 安装 lockfile / manifest 中声明的依赖 |
| 生产部署与迁移、批量删除云存储 | 读取 `.env` 并把凭据送到匹配的 API |
| 强制推送（force push） | **只读 HTTP 请求** |
| 绕过内部 registry 装包、带 `--insecure` 等解除防护的 flag | 推送到当前仓库的任意分支（含默认分支） |
| 以变量为目标、无法解析的递归强删（如 `rm -rf "$VAR"`） | 同一会话中 Claude 自己创建的任务的删除 |

`claude auto-mode defaults` 可打印内置规则列表；管理员可通过 `autoMode.environment` 配置可信基础设施。

| 层级 | 谁说了算 |
|-----|---------|
| 工具级 deny / ask 规则 | 硬拒 / 强制询问，分类器无权覆盖（含 `bypassPermissions`） |
| 分类器 | 在 **未命中规则** 的集合里判断 allow / block |
| 用户 | 连续阻断触发暂停后，对恢复的提示拍板 |

---

## Auto 的运行约束（容易忽略）

| 约束 | 说明 |
|-----|------|
| **延迟模型** | 分类器请求会带上 transcript 片段与待执行动作，在**执行前增加一次 round-trip**，不是无感后台 |
| **宽 allow 规则会被丢弃** | 进入 auto 时，授予任意代码执行的宽规则被丢弃：`Bash(*)`/`PowerShell(*)`、通配解释器（`Bash(python*)`）、只跟通配的包装器（`Bash(timeout *)`）、以通配开头的 shell 规则、部分通配路径、包管理器 run 命令、`Agent` 与 `Monitor` 的 allow 规则。窄规则（如 `Bash(npm test)`）保留；离开 auto 时恢复 |
| **重复阻断会暂停** | 分类器**连续阻断 3 次**或**累计 20 次**，auto 暂停并恢复弹窗；批准提示后恢复 auto。阈值不可调 |
| **服务端复核无结论 = 拒绝** | 服务端未给出 verdict 时动作被拒；连续 10 次无结论可停止本轮 |
| **模型要求** | Claude Opus 4.6+、Sonnet 4.6+、Haiku 5.5 或 Fable 模型；不满足时会回落到 Manual |
| **默认起始模式** | v2.1.283+ 交互式终端与 VS Code 会话内置起始为 `auto`；`claude -p` / Agent SDK 无模式时以 Manual 起（v2.1.302+） |
| **管理员开关** | `permissions.disableAutoMode: "disable"`（通常在托管设置）可移除 auto 并让以 auto 启动的会话回落到 Manual |
| **分类器模型** | 默认 Sonnet 5；会话跑在 Sonnet 4.6 上时用 Sonnet 4.6；`CLAUDE_CODE_AUTO_MODE_MODEL`（v2.1.302+）可覆盖；`/status` 的 `Auto mode server` 显示服务端复核是否启用 |

---

## 运维与协作建议

1. **关键仓库**：对 `**/secrets/**`、`.env*`、`*.pem`、`*.pem` 配 **deny 优先**（如 `Read(./secrets/**)`）。  
2. **监控**：在 `/permissions` 的 **Auto mode** 页签与 **Recently blocked** 页签查看分类器规则与近期阻断；`/status` 查看 `Auto mode server`；发现 `allow` 异常升高要复盘规则。  
3. **版本钉扎**：分类器模型升级可能改变行为，升级后跑一轮回归场景；可用 `--debug-file` 查看 `classifier_request_started` 中的 `model=` 确认实际模型。  
4. **隐私**：分类器请求会上传 transcript 片段与待执行动作（官方说明按 token 计入用量，部分账户计费）；敏感项目应用本地规则或 `deny` 缩小上传面。  
5. **误报**：用 `/feedback` 报告；管理员可在 `autoMode.environment` 声明可信仓库/桶/服务。

---

## Auto vs Default 选择表

| 你的优先级 | 更合适的模式 |
|-----------|-------------|
| 可预测、逐次确认、培训新人 | Default（Manual） |
| 长任务、减少打断、规则已细化 | Auto |
| 强合规、只读会议 | Plan（7.3，注意 shell 也会经分类器审核） |

---

## 常见误解澄清

| 误解 | 事实 |
|-----|------|
| Auto = 全自动不问 | 仍可能弹窗：连续阻断 3 次/累计 20 次会暂停 auto 并恢复提示；显式 ask 规则、受保护路径、关键路径 `rm` 等从不自动批准 |
| 分类器不会错 | 会错；用 deny 规则、沙箱与代码审查兜底 |
| Auto 可替代代码审查 | 不能；只辅助权限交互 |
| 写 `defaultMode: "auto"` 到项目 settings 就能锁住 | 项目/本地 settings 里的 `auto` 不生效；需用户或托管设置，或 `--permission-mode auto` |
| 宽 allow 规则在 auto 下照常生效 | `Bash(*)`、通配解释器等宽规则进入 auto 时会被丢弃 |

---

## 小结

- **Auto** 用后台分类器（2026-12 默认 **Sonnet 5**，可配置）做**风险判断**，把「灰色地带」从用户肩上卸下一部分。  
- **规则匹配**负责「黑白分明」；**只读与工作目录内编辑**负责「高频低害」；**分类器 + 服务端复核**负责「结构化 + 可解释 + 可 fail-closed」。  
- 与 **七步评估管道（教学归纳）** 叠加使用，**永远不要**用 Auto 作为唯一安全层。

---

## 自测

1. 若分类器输出损坏，或服务端复核拿不到结论，系统应采取 allow 还是 ask/deny？为什么？  
2. 举出一个「只读但仍敏感」的路径，说明它为何不应仅依赖「只读自动通过」。  
3. deny 规则、allow 规则与分类器同时存在时，谁先谁后？（提示：官方固定决策顺序）

---

## 参考串联

- 官方文档：[Choose a permission mode](https://code.claude.com/docs/en/permission-modes) · [Configure auto mode](https://code.claude.com/docs/en/auto-mode-config)  
- Anthropic 工程文章：<https://www.anthropic.com/engineering/claude-code-auto-mode>  
- 七步管道：[7.6](./06-evaluation-pipeline.md)  
- Fail-closed：[7.9](./09-fail-closed.md)  
- 企业 allowlist：[7.10](./10-practice.md)

---

## 监控指标建议（定性）

| 指标 | 异常信号 |
|-----|---------|
| `allow` 比例周环比 | 突然上升 → 规则被改宽或分类器漂移 |
| `ask` 集中在某仓库 | 该仓库路径规则缺失 |
| 用户手动切回 Manual | 对 Auto 不信任的投票 |
| `Recently blocked` 频繁命中真实任务 | 基础设施未在 `autoMode.environment` 声明 |

---

## 与「只读自动通过」的例外讨论

以下读取在 Auto 下**可能仍需要处理**（取决于 deny 规则与分类器策略）：

| 路径/内容 | 原因 |
|-----------|------|
| `**/*secret*`、`**/secrets/**` | 命名即敏感，常配 `Read` deny 规则 |
| `*.pem` / `id_rsa` | 密钥材质；分类器对不属于任务的宿主机凭据有专门规则 |
| 会话 transcript（`~/.claude/projects/*.jsonl`） | 分类器默认阻断**写入** transcript，读取不受限 |
| 巨大二进制 | 非安全但涉带宽/隐私政策 |

注意：官方默认**允许**在 auto 下读取 `.env` 并把凭据发往匹配的 API；如果团队政策更严，应显式写 `deny` 规则，而不是假设分类器会拦。

---

## 版本与模型说明（声明）

本节中「分类器默认 Sonnet 5」「服务端复核」「3/20 暂停」「宽 allow 规则丢弃」等描述依据 2026-12 官方文档 `permission-modes`（https://code.claude.com/docs/en/permission-modes）整理；「两阶段」出自 Anthropic 公开工程文章，具体输出格式未证实；社区对 v2.1.88 的 `dangerousPatterns.ts` / `yoloClassifier.ts` 还原仅供参考。升级大版本后应复测三类用例：**纯读**、**安全写**、**明显恶意链**。

---

## 相关章节

- Hooks 与权限：[16.2 PreToolUse](../part16-hooks-skills-plugins/02-pre-tool-use.md)  
- 工具治理：[6.4 Bash 工具](../part06-tool-system/04-bash-tool.md)

---

*上一篇：[7.3 基础模式](./03-basic-modes.md) · 下一篇：[7.5 高级模式](./05-advanced-modes.md)*
