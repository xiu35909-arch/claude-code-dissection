# 7.9 Fail-closed 安全哲学

> **本篇定位**：**Fail-closed**（故障关闭）指：当策略引擎**不确定**、组件**故障**或输入**无法解析**时，默认选择 **拒绝或询问**，而不是 **允许**。这是权限系统与「产品要好用」张力下的安全基石。
>
> 与相邻章节的分工：[6.10 Fail-closed](../part06-tool-system/10-fail-closed.md) 讲**工具元数据**层面的默认值（工具没声明能力时如何保守处理）；本节讲**策略引擎**与运行时：规则、分类器、hook、沙箱、设置加载在不确定时怎么选。本节列出的每条机制都尽量给出官方出处或版本；无出处的内容会明确标为「教学建议」。
>
> 事实基线：2026-12 官方 `permission-modes`、`permissions`、`sandboxing` 文档。

---

## 学习目标

完成本节学习后，你应该能够：

1. **用一句话定义** fail-closed，并对比 fail-open 在 AI 工具场景下的后果。  
2. **列举** 至少六种官方确实按 fail-closed 处理的情形：deny 规则全模式生效、PreToolUse hook exit 2、分类器无结论即拒绝、dontAsk 未预批准即拒绝、无法解析的 shell 命令改为询问、workspace trust 未接受前不启用项目 allow 规则等。  
3. **解释** 为何「deny 无覆盖、任何模式都生效」是 fail-closed 在策略层的体现。  
4. **向非技术同事说明**：为什么「系统坏了宁可停工」比「系统坏了全开」更符合安全合规。  
5. **设计** 日志字段，使 fail-closed 事件可事后审计。  
6. **理解** dontAsk 模式下「会询问的一律拒绝」与 fail-closed 的一致性。

---

## 生活类比：电梯急停 vs 电梯失控

- **Fail-closed**：传感器异常 → **刹车关门停运**——乘客抱怨，但没人坠梯。  
- **Fail-open**：传感器异常 → **忽略限制全速运行**——短期「还能用」，长期「会出人命」。

对能执行 Shell 的 AI 助手来说，**一次 fail-open 的代价**可能是**整个代码库与密钥**。

---

## 核心对照：Fail-closed vs Fail-open

| 维度 | Fail-closed | Fail-open |
|-----|-------------|-----------|
| 默认倾向 | **拒绝 / 询问** | **允许** |
| 用户体验 | 可能「卡住」 | 流畅直到出事 |
| 合规友好度 | 高 | 低 |
| 运维信号 | 明确报错需修 | 静默埋雷 |
| 适用场景 | 高后果工具调用 | 低后果只读展示（仍需谨慎） |

---

## Mermaid：决策不确定时的汇合点

```mermaid
flowchart TD
    E[解析 / 分类 / 沙箱 / 设置加载 任一失败或不确定] --> FC{Fail-closed 策略}
    FC --> DENY[拒绝并记录]
    FC --> ASK[降级为用户确认]
    FC -.->|错误实现| OPEN[允许 ❌ 反例]
    style OPEN fill:#f99,stroke:#900
```

> 说明：`OPEN` 节点是**反例**（错误实现才会走到），不是 fail-closed 的推荐分支。正确做法是让失败导向「拒绝」或「降级为询问」。

---

## Mermaid：与权限判定流程的关系

```mermaid
flowchart LR
    P1[规则 / 分类器 / hook / 沙箱判定] --> U{结论明确?}
    U -->|是 allow| A[allow]
    U -->|是 deny/ask| O[deny 或 ask]
    U -->|否: 无结论 / 解析失败 / 超时| FC[Fail-closed]
    FC --> OUT[deny 或 ask]
```

---

## 官方确实按 Fail-closed 处理的机制（2026-12）

| 条件 / 机制 | 官方行为 | 出处 / 版本 |
|-----|------|------|
| deny 规则与 allow 冲突 | 规则按 deny → ask → allow 评估，首次匹配；任何作用域的 deny 都压过其他作用域的 allow，包括 `bypassPermissions` | `permissions` |
| PreToolUse hook 以 exit code 2 退出 | 在权限规则求值**前**停止工具调用，可压过 allow 规则 | `permissions` |
| PreToolUse hook 返回 `"allow"` | 不能绕过 deny/ask 规则：命中的 deny 仍阻断，命中的 ask 仍询问 | `permissions` |
| 分类器无结论（输出无法解析、超时、安全过滤拒绝） | **拒绝**动作（不是放行） | `permission-modes` |
| 服务端复核无结论 | **拒绝**动作；连续 10 次无结论可停止本轮 | `permission-modes` |
| `dontAsk` 模式下任何会提示的调用 | 一律**拒绝**（含显式 ask、`AskUserQuestion`） | `permission-modes` |
| 无法完整解析的 shell 命令 / 超过 10,000 字符的命令 | 不当作只读，改为**询问** | `permissions` |
| PowerShell 命令「could not fully check your permission rules」 | 任何模式都不自动批准（含 `bypassPermissions`），需要确认 | `permission-modes` |
| 关键路径 `rm`/`rmdir`（可识别） | 没有任何 allow 规则或 PreToolUse hook `"allow"` 能批准；default/acceptEdits 询问，dontAsk 拒绝，auto/bypass 在终端询问或拒绝 | `permission-modes` |
| 项目的 `permissions.allow` 与 `additionalDirectories` | 在你接受 workspace trust 对话框前**不生效**；`claude -p`/SDK 无法信任时不使用并给出警告 | `permissions` |
| 受保护路径写入 | `permissions.allow` **不能**预批准；按模式：default/acceptEdits 询问、auto 分类器、dontAsk 拒绝、bypass 允许 | `permission-modes` |
| 符号链接无法解析 / 解析后越界 | Read/Edit/Write **拒绝**操作，或按越界/受保护规则处理，不会自动批准 | `permissions` |
| `blockReadsOutsideWorkingDirectories` / `blockWritesOutsideWorkingDirectories`（v2.1.257+ / v2.1.314+） | 在所有模式（含 `bypassPermissions`）**拒绝**文件工具越界读写 | `permissions` |
| 托管设置中无效条目 | 官方文档说明：托管设置会继续执行其余有效部分，部分键回退到更严格值 | `settings` |
| `permissions.disableBypassPermissionsMode: "disable"` | 管理员可封禁整个 bypass 模式（任意作用域生效） | `permissions` |
| `permissions.denyInsteadOfPrompting: true` | 与模式正交：任何会等待提示的调用自动**拒绝** | `permissions` |

> 以上为产品或实现层**已定义**的行为。注意其中也有例外：例如 `bypassPermissions` 会放行受保护路径写入；分类器阻断的某些删除可以由用户在 `/permissions` 的 Recently blocked 中批准重试。fail-closed 是「不确定时的默认方向」，不是「所有路径都拒绝」。

---

## 教学建议（非官方承诺）：理想实现还应这样 fail-closed

| 条件 | 教学建议 | 说明 |
|-----|---------|------|
| 设置文件 JSON 无法解析 | 报错并跳过损坏项，而不是当成「无规则」放宽 | 官方行为：交互会话弹出设置错误、`-p` 跳过损坏的用户/项目/本地文件并继续；托管文件无法解析时见官方错误页 |
| 沙箱启动失败（如 bwrap 参数不兼容） | 不要静默裸执行全权限，应报错或降级为询问 | 官方未承诺此行为；且默认开启的 unsandboxed retry 是**刻意**的逃逸阀（7.8）。生产上应开启 strict sandbox mode 并用容器兜底 |
| 模式值写错 / 枚举越界 | 加载期校验并报错，不要静默采用更宽松模式 | 官方是加载期校验与警告/报错（如 `defaultMode` 非法值），没有「回退到 Plan」的产品语义 |
| 路径规范化异常（`realpath` 失败） | 禁止写入 | 官方对无法解析的符号链接已是拒绝读写；此处作为组织自建 hook 的补充建议 |
| 规则文件里出现不认识的键 | 报错或忽略该键，而不是整体信任 | 官方对无效条目会提示并从有效设置中丢弃；`claude doctor` 可查 |

---

## 教学示意（非源码）：统一「安全降级」

```typescript
// 教学示意（非源码）：把不确定统一导向 deny/ask
type SafeOutcome = { kind: "allow" } | { kind: "ask"; reason: string } | { kind: "deny"; reason: string };

function failClosed(reason: string): SafeOutcome {
  return { kind: "deny", reason };
}

function ambiguousClassifierOutput(raw: string): SafeOutcome {
  // 解析失败 / 无结论 → 绝不默认 allow；官方 auto 模式下是直接拒绝
  return failClosed(`classifier_malformed:${hash(raw)}`);
}

function bashParseError(detail: string): SafeOutcome {
  // 官方行为：无法完整解析的 shell 命令改为询问
  return { kind: "ask", reason: `bash_parse_error:${detail}` };
}
```

---

## 「Deny 无覆盖」= 策略层 Fail-closed

当 **deny** 与 **allow** 冲突时，以 **deny 优先** 为准（7.6）。这等价于：

> **黑名单的语义强度高于白名单** —— 在高后果域，这是 fail-closed 的自然实现。

官方表述补充两个边界：

- **范围**：deny 在**所有模式**（包括 `bypassPermissions`）都生效；跨设置作用域同理（user 的 deny 压过 project 的 allow）。  
- **例外**：安装的 mod（插件扩展）在缺少托管设置等条件下可能批准部分本被规则拒绝的调用；这不是普通用户日常应依赖的路径。

---

## dontAsk 与 Fail-closed 的一致性

**dontAsk**：会询问的调用一律拒绝；**无需批准的动作仍会运行**（工作目录内读取、只读 Bash 命令），`permissions.allow` 规则、PreToolUse hook 批准与已安装 mod 的批准也可能放行。这不是「openness」，而是**清单驱动的 closed world**：

| 事件 | 行为 |
|-----|------|
| 工作目录内读取、只读命令 | **执行**（Manual 下也不需要批准） |
| 命中 `permissions.allow` 或 PreToolUse hook 批准 | **执行**（未被 deny/ask 覆盖时） |
| 命中显式 `ask` 规则、`AskUserQuestion`、组织设为 ask 的 connector、`requiresUserInteraction` MCP 工具 | **拒绝** |
| 关键路径 `rm`/`rmdir`、网络路径读取、connector 首次文件传输、MCP 事件订阅 | **拒绝**（allow 规则与 hook 也批不了） |
| 命令不在清单 | **拒绝**（fail-closed） |
| 清单含歧义项（如 `Bash(bash -c *)`） | 应在 code review **拒绝合并**（组织层 fail-closed） |

> 另有与模式正交的 `permissions.denyInsteadOfPrompting: true`：不切到 dontAsk，也能把任何会等待提示的调用自动拒绝，适合无人值守会话。

---

## 与 Prompt Fatigue 的张力

用户讨厌反复点「允许」，但 **fail-closed** 要求 **不能** 因疲劳改成默认 allow。**正确缓解**是：

- **allowlist 常用安全命令**（7.10）  
- **更细的 deny** 减少误 ask  
- **模式选择**（Default vs acceptEdits vs Auto）减少无关弹窗  
- **沙箱 auto-allow**：用 OS 限制换取少弹窗（7.8）

**错误缓解**：「关闭权限」——fail-open。

---

## 审计日志建议字段

> 以下为组织自建观测（hook / 代理日志）的建议字段，不是 Claude Code 内置导出格式。

| 字段 | 用途 |
|-----|------|
| `event` | `permission_denied` / `permission_prompted` / `classifier_no_verdict` / `hook_blocked` / `sandbox_denied` |
| `stage` | 判定阶段：规则 / 模式 / 分类器 / hook / 护栏（对应 7.6 的教学七步） |
| `tool` | 官方工具名：`Bash` / `Edit` / `Read` / `WebFetch` … |
| `reason_code` | 稳定枚举，便于 SIEM |
| `hash_redacted_input` | 隐私友好指纹 |
| `mode` | `default` / `acceptEdits` / `plan` / `auto` / `dontAsk` / `bypassPermissions` |

---

## 合规叙事模板（对内）

```text
我们采用 fail-closed：当权限子系统无法证明某动作安全时，不会默认执行。
这会导致偶尔的自动化失败，需要修正规则或预批准清单——这是预期成本。
```

---

## 反模式清单

| 反模式 | 后果 |
|--------|------|
| 解析失败 → allow | 直接打开攻击面 |
| 日志仅 debug 级别 | 事故后无迹可循 |
| 用 bypass 解决 fail-closed 噪声 | 饮鸩止渴 |
| CI 失败就改宽 dontAsk | 流水线变 RCE 入口 |
| 把「沙箱开启」当作安全边界 | 官方明确它不是；unsandboxed retry 可绕过 |
| 用 `meta` 里的「YAML 规则」思维配置 | Claude Code 只读 `settings.json`；写错键不会生效（7.10） |

---

## 小结

- **Fail-closed** 是 AI 代码助手权限设计的**道德与工程底线**。  
- 官方已定义的多条机制在不确定时导向 **deny/ask**：deny 优先且全模式生效、hook exit 2、分类器/服务端无结论即拒绝、dontAsk、无法解析即询问、workspace trust、目录外硬阻断。  
- 与 **deny 优先、首次匹配**、**dontAsk 清单世界** 同一哲学。

---

## 自测

1. 若企业 KPI 推动「降低弹窗率」，如何在不违背 fail-closed 前提下优化？  
2. fail-closed 是否意味着「永远 deny」？与 **ask** 的关系？  
3. 举一个你所在技术栈中「解析失败」的真实案例（如 `settings.json` JSON 语法错），并说明官方行为与你的补强建议。  
4. 分类器无结论时，官方在 auto 模式下是放行还是拒绝？与第 6 步「内容特定 ask」有何不同？

---

## 相关章节

- 相邻篇：[6.10 Fail-closed（工具元数据）](../part06-tool-system/10-fail-closed.md)  
- 七步管道：[7.6](./06-evaluation-pipeline.md)  
- Auto 模式与分类器：[7.4](./04-auto-mode.md)  
- 沙箱与 unsandboxed retry：[7.8](./08-sandbox.md)  
- Hooks 决策：[16.2 PreToolUse](../part16-hooks-skills-plugins/02-pre-tool-use.md)  
- 企业实践：[7.10](./10-practice.md)  
- 动手实现：[Lab 3 权限守卫](../part19-labs/03-permissions.md)

---

## 与 GDPR / 等保叙述的衔接（高层）

审计人员常问：「系统故障时会不会误执行？」**Fail-closed** 的回答模板：

> 在策略或解析子系统故障时，本助手默认不执行高后果操作；必要时降级为人工确认。默认不允许执行优于错误执行。

这与数据处理「最小必要原则」叙事一致：**无把握则不处理**。

---

## 灰度发布中的 Fail-closed

新规则上线建议 **灰度**（组织流程，不是产品内建功能）：

```text
阶段1：仅日志记录「would_deny」不真拒
阶段2：对 10% 会话真拒
阶段3：全量
```

若阶段1发现误杀率过高，**修规则**而不是跳至 allow。灰度是**观测手段**，不是放宽安全理由。

---

*上一篇：[7.8 沙箱](./08-sandbox.md) · 下一篇：[7.10 实践](./10-practice.md)*
