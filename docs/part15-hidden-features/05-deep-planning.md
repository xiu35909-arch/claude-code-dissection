# 15.5 深度规划（Deep Planning）— 长任务规划的设计推演与社区观察

> **版本与来源**：本节是**设计推演（教学模型）**，**不是**对 2026-03 Claude Code v2.1.88 快照的源码还原。截至 2026-12，官方文档（https://code.claude.com/docs）**没有**名为「Deep Planning Mode」的功能，也没有「单任务约 30 分钟」的公开说明；社区对快照的规划/任务模块有零星讨论，但本节中的 `DEEP_PLANNING`、3/30 分钟预算、checkpoint 阈值、状态机与指标名均为**作者的教学示意（非源码事实）**。本书为非官方独立读本。
>
> **口径说明**：请先把本节与官方已有的 **Plan Mode** 区分开——官方计划模式通过 `/plan`、`Shift+Tab` 或 `EnterPlanMode`/`ExitPlanMode` 工具进入，`plan` 权限模式下文件编辑会被阻断而 shell 命令可经规则/分类器批准（见 https://code.claude.com/docs/en/permission-modes）；另有 **扩展思考**（effort 档位与 thinking，见 https://code.claude.com/docs/en/model-config）。本节讨论的「长任务规划预算」是一个**假想的设计问题**，两者不是同一件事。
>
> **导航**：[← 15.4 外观一致性](./04-anti-cheat.md) · [15.6 内部开关传闻 →](./06-internal-easter-eggs.md)

---

## 学习目标

完成本节学习后，你应该能够：

1. **定义** 「深度规划」作为一种**设计概念**：在**单一规划任务**上允许显著延长的思考/工具/子步骤预算（教学口径：**约 30 分钟**，示例值而非官方参数），用于复杂重构、迁移或跨模块设计。
2. **区分** 这一设计概念与官方 **Plan Mode**、扩展思考（effort/thinking）以及上下文压缩在**超时、心跳、取消语义**上的差异。
3. **识别** 若要实现这类模式，可能需要与哪些 Flag、调度器、任务队列、checkpoint 共同设计（均为示意）。
4. **评估** 成本与风险：Token、API 账单、用户等待体验、长时间占用的并发槽位。

---

## 生活类比：快餐套餐 versus 私房慢炖

- **普通模式**像写字楼下的**快餐套餐**：15 分钟内上菜，适合「改一个函数签名」。
- **Deep Planning（设计概念）**像周末预约的**慢炖私房菜**：厨师（规划器）可以在厨房连续工作**半小时**，中间多道**备料步骤**（读文件、画依赖图、列风险清单），最后一次性呈上「完整菜单」（里程碑计划）。

关键不是「聊天更久」，而是**同一个规划任务**被系统识别为**允许长跑**的工作类型。这只是一个设计思路——官方现有的 Plan Mode 是「先出计划、批准后再动手」，并不承诺半小时的规划预算。

---

## 能力边界（概念表）

| 维度 | 普通规划 / 官方 Plan Mode | Deep Planning（教学口径，非官方） |
|------|----------|---------------------------|
| 单任务时间上限 | 一个对话回合内完成计划 | **约 30 分钟**（示例值） |
| 中断与恢复 | 计划在会话内产出，可配合会话恢复（`claude -r` / `--resume`） | 教学示例：每 5 分钟落盘一次 checkpoint |
| 工具调用深度 | 受默认轮次/预算约束 | 放宽迭代轮次（假设） |
| 适用输入 | 大多数需要先计划的用户提示 | 明确「规划类」意图或假设的 Flag |
| 并发 | 与常规任务共用池 | 可能占用更长槽位（产品级问题） |

---

## Mermaid：深度规划作业生命周期（设计推演）

> 下面两张图均为**教学示意（非源码）**，状态名与超时数值都可自行替换。

```mermaid
stateDiagram-v2
  [*] --> Queued
  Queued --> Running: 分配规划槽
  Running --> Tooling: 模型选择分析工具
  Tooling --> Running: 结构化中间结果
  Running --> Checkpoint: 每 5 分钟示例落盘
  Checkpoint --> Running: 未超时
  Checkpoint --> Completed: 达到完成条件
  Running --> Cancelled: 用户取消 / 全局超时
  Cancelled --> [*]
  Completed --> [*]
```

---

## Mermaid：调度与超时层级（设计推演）

```mermaid
flowchart TD
  T["用户提交规划任务"]
  F{"假设的 DeepPlanning Flag?"}
  B["绑定长超时策略"]
  S["启动子调度器 / worker"]
  L["长周期心跳"]
  W["工具沙箱与配额"]
  T --> F
  F -->|是| B
  F -->|否| N["默认短超时"]
  B --> S
  S --> L
  L --> W
  W --> R["产出规划文档 / 步骤图"]
  N --> R2["快速答复"]
```

---

## 教学伪代码：超时策略（非源码）

> 以下三段均为**教学伪代码（非源码）**：文件名、常量名与数值都是示例，**不对应任何真实源码**；各段用到的 `PlanningJob`、`PlannerState` 等类型已在段内给出最小定义，可按需替换。数值与上文表格保持一致（30 分钟总预算、5 分钟 checkpoint 间隔）。

```typescript
// planning-timeouts.ts（教学伪代码，非源码；数值均为示例）
export const DEFAULT_PLANNING_BUDGET_MS = 3 * 60 * 1000; // 3 分钟（示例）
export const DEEP_PLANNING_BUDGET_MS = 30 * 60 * 1000; // 30 分钟（示例）
export const CHECKPOINT_INTERVAL_MS = 5 * 60 * 1000; // 5 分钟（示例）

export function resolvePlanningBudget(
  flags: { deepPlanning?: boolean }, // 示例形状
  taskKind: 'quick' | 'plan' | 'deep_plan'
): number {
  if (taskKind === 'deep_plan' && flags.deepPlanning) {
    return DEEP_PLANNING_BUDGET_MS;
  }
  if (taskKind === 'plan') {
    return DEFAULT_PLANNING_BUDGET_MS;
  }
  return 60 * 1000; // quick：1 分钟（示例）
}
```

```typescript
// planning-runner.ts（教学伪代码，非源码）
type PlanningJob = {
  goal: string;
  runTools: (signal: AbortSignal) => Promise<void>; // 示意：实际由工具编排器承担
};

export async function runPlanningJob(job: PlanningJob, budgetMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), budgetMs);
  try {
    await job.runTools(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}
```

```typescript
// checkpoint.ts（教学伪代码，非源码）
import { CHECKPOINT_INTERVAL_MS } from './planning-timeouts';

type PlannerState = {
  elapsedMs: number;
  persist: () => Promise<void>; // 示意：真实的持久化方式未知
};

export async function maybeCheckpoint(state: PlannerState) {
  if (state.elapsedMs >= CHECKPOINT_INTERVAL_MS) {
    await state.persist();
  }
}
```

---

## 何时应开启？（实践建议，针对假设的长预算作业）

| 场景 | 建议 | 原因 |
|------|------|------|
| 单体仓库跨 50+ 文件迁移 | 适合 | 需要广泛只读扫描与一致性计划 |
| 修复一个拼写错误 | 不适合 | 浪费长跑槽位与费用 |
| CI 中自动规划 | 谨慎 | 长预算作业可能阻塞流水线 |
| 安全相关渗透测试计划 | 视政策 | 可能需审计日志与人工门控 |

> 若你现在就想在官方功能里做「先规划再动手」，直接用 **Plan Mode**（`/plan`、`Shift+Tab`）即可，不需要等任何「隐藏模式」。

---

## 与其他子系统交互

| 子系统 | 交互点 |
|--------|--------|
| **工具系统** | 更多 `Grep`/`Glob`/`LSP` 轮次（`Glob`/`Grep` 在 2026-12 macOS/Linux/WSL 默认不提供，见第 6 篇） |
| **上下文窗口** | 需要摘要与 checkpoint 防溢出（见 [第 8 篇](../part08-context-management/index.md)） |
| **权限** | 长跑中多次触及敏感工具 → `PermissionRequest` Hook |
| **Hooks** | `PreToolUse` 可在深度任务中更严格拦截（见 [第 16 篇](../part16-hooks-skills-plugins/02-pre-tool-use.md)） |

---

## 可观测性（示例命名，非源码）

| 指标（示例名） | 说明 |
|------|------|
| `planning_wall_ms` | 墙钟时间 |
| `planning_tool_calls` | 工具次数 |
| `planning_tokens` | 估算 Token |
| `planning_aborted` | 取消率 |

> 这些指标名是为讨论可观测性而自拟的示例，**不在**任何已核实的源码或官方遥测清单中。若要在自己的实现里埋点，可参考官方可观察到的 `/cost`、`/usage`、`/status` 等入口（见 [第 18 篇](../part18-telemetry-lifecycle/index.md)）。

---

## 用户体验建议

| 实践 | 说明 |
|------|------|
| **显式进度** | 每 N 分钟输出阶段标题 |
| **可取消** | Ctrl+C / Stop 必须可靠 |
| **结果结构化** | 强制 Markdown 章节：目标 / 风险 / 里程碑 / 回滚 |
| **费用提示** | 长跑前二次确认（若产品支持） |

---

## 风险与缓解

| 风险 | 缓解 |
|------|------|
| 模型陷入循环 | 最大轮次 + 重复检测 |
| 上下文爆炸 | 中间摘要压缩 |
| 误触发深度模式 | 意图分类 + Flag 双门槛 |
| 资源挤占 | 每用户并发上限 |

---

## 常见问题 FAQ

| 问题 | 回答方向 |
|------|----------|
| 是否等于「Thinking 更长」？ | 不等同。官方的扩展思考是模型推理的 effort/thinking 档位；本节讨论的是「**规划作业**预算」这一假想设计，仍受工具与模型限制。 |
| 和官方 Plan Mode 什么关系？ | 不同层：Plan Mode 是「先出计划、批准后执行」的交互/权限模式；本节是「给单个规划任务更长预算」的假设。 |
| 能否拆成多会话？ | 教学上可以，用 checkpoint 文件接力；官方场景下可配合会话恢复（`claude -r` / `--resume`）与任务清单工具。 |
| 离线可用？ | **不可离线完成规划**：Claude Code 是云 API 客户端，规划同样要调用远端模型；这里不存在「本地模型」兜底。 |

---

## 与 15.1 Flag 矩阵的映射（示意名，非源码）

| Flag（示意名，非源码） | 作用 |
|----------------|------|
| `DEEP_PLANNING` | 打开门控（假设） |
| `PLANNING_MAX_MINUTES` | 若存在可调优配置（假设） |

---

## 延伸：与企业版 SLA

官方文档并未提供「最长规划时长」之类的可调项，本节不讨论虚构的企业 SLA 表。若关心长任务成本与企业用量，请参考 [第 17 篇 性能与成本](../part17-performance-cost/index.md) 以及官方 costs 文档（https://code.claude.com/docs/en/costs）。

---

## 小结

- **Deep Planning** 在本节中是一个**设计推演**：把「规划」从**短跑**升级为**中长跑**（**~30 分钟**单任务预算的教学口径，示例值）。
- 工程关键是**超时策略 + checkpoint + 工具预算**三位一体——但这只是设计思路，不是已实现功能。
- 使用上遵循「**大事慢炖，小事快餐**」；日常需要先规划时请用官方的 **Plan Mode** 与扩展思考。成本视角与第 17 篇联动。

---

## 课后自测

1. 画一张时间轴：若总预算为 30 分钟、每 5 分钟 checkpoint 一次，中途用户取消时最多会丢失多少分钟的工作？
2. 写伪代码：检测连续三次相同工具相同参数时中断循环。
3. 解释为何长预算规划对「并发槽位」是产品级问题而非纯算法问题。

---

## 附录：伪 API（教学）

```typescript
interface DeepPlanningRequest {
  goal: string;
  constraints: string[];
  nonGoals: string[];
}

interface DeepPlanningResult {
  milestones: { title: string; acceptance: string }[];
  risks: { severity: 'low' | 'med' | 'high'; note: string }[];
  rollback: string;
}
```

---

**上一节**：[15.4 外观一致性与测试（设计推演）](./04-anti-cheat.md)  
**下一节**：[15.6 内部测试开关传闻与伦理边界](./06-internal-easter-eggs.md)
