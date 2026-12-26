# 第18篇 · 18.1 进程状态调度：前后台 Agent 与生命周期

> **版本与来源**：本部分架构描述基于 2026-03 公开流传的 Claude Code v2.1.88 快照的社区还原与分析，未经 Anthropic 官方确认；涉及产品行为处已按 2026-12 官方文档核对（https://code.claude.com/docs）。本篇 18.1–18.6 中出现的内部分类、函数名与阈值（如 `forkBackgroundAgent`、`registerPerfettoAgent`、`killShellTasksForAgent`、`CompressBreaker`）均为**教学命名/设计推演（非源码还原）**，不对应 v2.1.88 源码中的真实符号；真实可观察的排障入口见 18.6。本书为非官方独立读本。

> **本篇导读**：Claude Code 类系统在长时间运行中会同时存在**前台交互**与**后台子任务**。本节拆解 **Agent 前后台切换**、**独立 AbortController**、**完成通知回调**与**进度追踪**的工程设计模型；会话级取消可对照 12.6 `sessionRunner`，子代理派发可对照 6.7 `Agent` 工具与 10.x 的后台 Fork 约定。

---

## 学习目标

1. **描述** 前台回合与后台子任务在 **UI 状态机**中的切换条件（运行中排队新消息、派发后台子 Agent、回合完成/取消）。
2. **解释** 为何后台 Agent 必须持有**独立** `AbortController`，与主会话解耦取消语义。
3. **实现** 完成后的 **回调 / 事件总线** 模式，避免轮询浪费。
4. **设计** 进度追踪：`phase`、`percent`（若可估）、`heartbeat` 时间戳。
5. **关联** 第 17 篇：后台任务失败不应拖垮前台 **Token 预算**（隔离上下文）。

---

## 生活类比：餐厅前台与后厨

- **前台**接待新客、点菜、结账 —— **低延迟响应**。
- **后厨**炖汤、慢烤 —— **可后台进行**，好了**按铃**（回调），不应让前台站着干等。
- 若客人离席（**abort**），前台取消**未上的菜**，但不应误删**别桌**正在炖的汤 —— **每桌独立 AbortController**。

---

## 核心概念表

| 概念 | 含义 |
|------|------|
| 前台 Agent | 与用户当前输入绑定的执行上下文 |
| 后台 Agent | fork / 队列中的子任务，可并行（对应 Agent 工具的后台运行；见 6.7） |
| AbortController | 取消 fetch、子进程与流式读取的统一柄（生成器用 `return()` / `throw()` 自行收尾） |
| 回调 / Promise | 任务完成向上层通知 |
| 进度 | 可观测、可展示的中间状态 |

```mermaid
stateDiagram-v2
  [*] --> ForegroundIdle
  ForegroundIdle --> ForegroundRunning: 用户发送
  ForegroundRunning --> BackgroundForked: 派发子Agent
  ForegroundRunning --> ForegroundIdle: 完成/取消
  BackgroundForked --> BackgroundRunning: 子任务执行
  BackgroundRunning --> Notified: onComplete回调
  Notified --> ForegroundIdle: 合并结果可选
```

---

## 教学示意（非源码还原）：独立 AbortController

> 下列函数名（`forkBackgroundAgent` / `cancelAgent` / `runAgentLoop`）是为讲解而设的**教学命名**，在 v2.1.88 社区还原材料中没有同名符号；会话级注册与 `dispose` 的写法请对照 12.6 `sessionRunner`（同样为示意代码）。

```typescript
type Result = unknown;
type JobSpec = { prompt: string };
type Progress = { phase: string; step: number; message: string; ts: number; etaMs?: number };

type AgentHandle = {
  id: string;
  parentId: string;
  abort: AbortController;
  cancelRequested: boolean;
  lastSeen: number;
  onComplete: (result: Result) => void;
  onError: (error: unknown) => void;
  onProgress?: (p: Progress) => void;
};

const agents = new Map<string, AgentHandle>();
declare function emit(event: string, payload: unknown): void;
declare function runAgentLoop(
  job: JobSpec,
  opts: { signal: AbortSignal; onProgress?: (p: Progress) => void }
): Promise<Result>;

export function forkBackgroundAgent(job: JobSpec, parentId: string): string {
  const id = crypto.randomUUID();
  const abort = new AbortController();

  const handle: AgentHandle = {
    id,
    parentId,
    abort,
    cancelRequested: false,
    lastSeen: Date.now(),
    onComplete: (result) => emit("agent:complete", { id, parentId, result }),
    onError: (error) => emit("agent:error", { id, parentId, error }),
    onProgress: (p) => {
      handle.lastSeen = p.ts; // 心跳：进度即「还活着」的证据
      emit("agent:progress", { id, p });
    },
  };

  agents.set(id, handle);
  void runAgentLoop(job, { signal: abort.signal, onProgress: handle.onProgress })
    .then((result) => {
      if (!handle.cancelRequested) handle.onComplete(result);
    })
    .catch((error) => handle.onError(error))
    .finally(() => agents.delete(id)); // 无论成功、失败、取消都回收
  return id;
}

export function cancelAgent(id: string) {
  const h = agents.get(id);
  if (!h) return;
  h.cancelRequested = true;
  h.abort.abort(); // 清理在 finally 中统一完成
}
```

**要点**：

- **子** `AbortSignal` 不应用父 signal **直接替换**，否则父取消会误杀无关后台任务（除非业务明确要求级联）。
- `runAgentLoop` 必须 `.then/.catch/.finally` 三个分支都接上：否则抛出时 `onComplete` 永不触发、`agents` 表永久残留，还可能产生未处理的 Promise 拒绝。
- 在 Claude Code 中，用户按 **Esc** 中断的是**当前回合**（它对应当前回合自己的 signal）；已经派发到后台的子代理需要单独取消，不应被前台中断连带杀掉。

---

## 级联取消 vs 独立取消

| 策略 | 场景 |
|------|------|
| 独立 | 用户按 Esc 只想停当前输入，后台子代理 / 后台命令继续跑 |
| 级联 | 会话结束（退出、`/clear`、`SessionEnd`）—— 全员 abort |
| 按任务类型约定 | 由调用方决定：前台回合的工具调用链接回合 signal；后台任务持独立 signal（**非** Claude Code 现有设置项） |

> 说明：Claude Code 没有 `background.detachOnCancel` 之类的公开设置键；「后台任务是否随前台取消」属于产品设计选择，此处只讨论取舍。

```mermaid
flowchart TD
  P[父 AbortController] -->|可选 link| C[子 AbortController]
  U[用户取消前台] --> X{级联策略?}
  X -->|否| Y[仅 abort 前台]
  X -->|是| Z[abort 子树]
```

---

## 进度追踪字段建议

| 字段 | 类型 | 说明 |
|------|------|------|
| `phase` | string | `planning` / `tooling` / `summarizing` |
| `step` | number | 单调递增 |
| `message` | string | 人类可读 |
| `ts` | number | `Date.now()` heartbeat |
| `etaMs` | number? | 可估则填，不可则省略 |

```typescript
type Progress = {
  phase: string;
  step: number;
  message: string;
  ts: number;
  etaMs?: number;
};

function heartbeat(handle: AgentHandle, p: Progress) {
  handle.onProgress?.(p);
}
```

---

## 与 UI 的绑定：无缝切换

1. **前台 running**：Claude 正在回复时输入框**仍可用**——输入的后续消息会排队（Enter 排队，等当前回合结束后发送）；要中断当前回合用 **Esc**（或 Ctrl+C），界面显示中断提示。
2. **后台 running**：状态栏/任务列表显示 **N 个后台任务**（如 `/tasks`），可查看进度或单独停止。
3. **完成**：一条通知 + 在会话中注入摘要，**不把整段子上下文合并**进前台（避免 Token 爆炸）— 只合并**结论**。

---

## 并发与资源上限

| 风险 | 缓解 |
|------|------|
| 无限制 fork | 队列 + maxParallel |
| 内存膨胀 | 子 Agent 输出落盘，摘要进主会话 |
| 僵尸进程 | 见 `04-resource-cleanup.md` |

---

## 事件命名规范（建议）

| 事件 | payload |
|------|---------|
| `agent:start` | `{ id, parentId, mode }` |
| `agent:progress` | `{ id, p }` |
| `agent:complete` | `{ id, result }` |
| `agent:error` | `{ id, error }` |

便于 **性能追踪**（18.2）与 **会话记录 / 遥测**（18.3）订阅（事件名为教学命名，非官方协议）。

---

## 自测

1. 何时应使用**独立** AbortController，何时应**链接**父 signal？
2. 后台完成回调里，应避免把哪些内容合并进主上下文？
3. 参照本节状态图，写出「空闲 / 前台运行 / 子任务派生 / 后台运行 / 已通知」之间的切换条件；想一想为什么「完成」不等于「回到空闲」。

> **答案提示**：1. 用户只停当前回合时独立（如后台索引/子代理），会话结束或必须整体撤销时链接；2. 整段子上下文、中间工具输出，只合并结论；3. 见本节 `stateDiagram-v2`，`Notified` 需消费通知后才回到 `ForegroundIdle`。

---

## 与 18.2–18.6 的路线图

| 文件 | 主题 |
|------|------|
| `02-perfetto.md` | 性能追踪（Perfetto / Chrome Trace，教学示意） |
| `03-telemetry.md` | 会话记录（transcript）、计时、延迟 |
| `04-resource-cleanup.md` | Shell 子进程 / MCP / 运行时 Hook |
| `05-error-recovery.md` | 熔断、重试、降级 |
| `06-best-practices.md` | 本地排障与可观测性 |

---

## 小结

- **前后台分离**是长会话产品化的基础；**独立 abort** 是正确取消的底线。
- **回调 + 事件**优于忙轮询；**进度 heartbeat** 是体验与遥测的共同数据源。
- 与 **资源清理、错误恢复** 拼起来，才构成完整生命周期。

---

## 进阶：任务队列与公平性（若你在自建服务）

当多个后台 Agent 竞争同一资源（CPU、Git 锁、MCP 配额）时，建议引入**轻量队列**。下面偏多租户服务端视角，单用户 CLI 只需关心「并发上限 + 排队」本身就够用：

| 策略 | 描述 | 代价 |
|------|------|------|
| FIFO | 先到先得 | 长任务阻塞短任务 |
| 加权公平 | 按 `priority` 与已消耗配额排序 | 实现复杂 |
| 配额隔离 | 按调用方/工作区设并发上限（多租户场景） | 资源碎片化 |

```mermaid
flowchart LR
  Q[任务队列] --> W1[Worker 1]
  Q --> W2[Worker 2]
  subgraph 限流
    L[并发上限（示例=2）]
  end
  Q --> L
```

---

## 与 Windows / IDE 宿主的注意点

| 平台 | 建议 |
|------|------|
| Windows | `process.kill` 语义不同，shell 追踪用 `child.pid` + `taskkill` 备选 |
| IDE 扩展宿主 | 在扩展 `deactivate()` 与进程退出钩子里调用清理（见 18.4）；若你在写 Electron 桌面壳，才需要 `before-quit` / `window-all-closed` 这类钩子 |
| 沙箱 | 子进程可能无法发信号给孙进程，需记录整棵 PID 树 |

---

## 术语表

| 英文 | 中文 |
|------|------|
| Foreground | 前台 |
| Background | 后台 |
| AbortSignal | 取消信号 |
| Callback | 回调 |
| Heartbeat | 心跳 / 进度戳 |

---

*下一节：[`02-perfetto.md`](./02-perfetto.md) — Perfetto 性能追踪。*
