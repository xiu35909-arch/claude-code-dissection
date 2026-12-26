# 18.4 资源清理：Shell 子进程、MCP 连接与运行时 Hook

> **本节焦点**：一个回合、一个子 Agent、或一个会话结束时，系统性回收 **Shell 子进程树**、**闲置 MCP 连接**、**运行时 Hook** 与**状态缓存**，避免僵尸进程与内存泄漏拖垮长会话。本节代码为**教学示意（非源码还原）**：`killShellTasksForAgent` 等函数名是教学命名，不对应 v2.1.88 源码中的真实符号。

---

## 学习目标

1. **实现** `killShellTasksForAgent(agentId)`（教学名）的语义：按 Agent 维度终止 shell **进程组**，先 SIGTERM、宽限后 SIGKILL，并 `await` 退出。
2. **描述** MCP 客户端**空闲断开**策略：超时、引用计数（in-flight）、优雅 shutdown，以及它和工具调用的竞态。
3. **列举** 常见运行时 Hook（`fetch` patch、`console` wrap）的**卸载**顺序与「只还原自己那层」的写法。
4. **清空** 状态缓存：会话级 Map、WeakMap/弱引用何时失效、LRU 何时淘汰。
5. **把** 清理挂到 **turn abort**、**会话结束**、**进程退出** 三类触发源（分清谁该清、谁不该清）。

---

## 生活类比：剧组收工

拍完一场戏要：**关灯**（断 MCP）、**遣散群演**（杀 shell）、**拆轨道**（卸 Hook）、**清空化妆台**（状态缓存）。  
若只喊「散会」不做收工清单，第二天片场全是**遗留道具**和**占着场地的车**。  
但注意：**停拍当前这一场**（turn abort）只撤本场的道具；整个剧组杀青（会话结束/进程退出）才做全套收工。

---

## Shell 僵尸：问题陈述

| 现象 | 根因 |
|------|------|
| 端口仍占用 | 子进程未 SIGTERM |
| CPU 风扇狂转 | 死循环脚本 |
| 文件锁 | `git` / 编译进程未退出 |

```mermaid
flowchart TB
  A[Agent A] --> S1[shell 进程组<br/>bash + 孙进程]
  A2[Agent B] --> S2[shell 进程组<br/>zsh]
  R[按 agentId 清理 A] --> K1[终止 S1 进程组]
  R -.->|不影响| S2
```

---

## 教学示意（非源码还原）：按 Agent 追踪并终止 Shell 树

```typescript
import { spawn, type ChildProcess } from "node:child_process";

type ShellTask = { pid: number; agentId: string; child: ChildProcess };
const shells = new Set<ShellTask>();
const GRACE_MS = 5_000;

export function spawnShellTracked(agentId: string, command: string) {
  // detached: true 让子进程成为新进程组组长——之后才能用 -pid 给整棵树发信号。
  // 若用 shell: true 包一层，组长是那个 shell，孙进程同组，依然能被 -pid 覆盖。
  const child = spawn(command, { shell: true, detached: true });
  const task: ShellTask = { pid: child.pid!, agentId, child };
  shells.add(task);
  child.once("exit", () => shells.delete(task));
  return child;
}

function signalTree(task: ShellTask, sig: NodeJS.Signals) {
  try {
    process.kill(-task.pid, sig); // 负 PID = 整个进程组
  } catch {
    task.child.kill(sig); // 已退组/无进程组时退化为只杀直接子进程
  }
}

async function terminateTree(task: ShellTask, graceMs = GRACE_MS) {
  if (task.child.exitCode !== null || task.child.signalCode !== null) return; // 已退出
  let exited = false;
  const done = new Promise<void>((resolve) =>
    task.child.once("exit", () => {
      exited = true;
      resolve();
    })
  );
  signalTree(task, "SIGTERM");
  const graceful = await Promise.race([
    done.then(() => true),
    new Promise<boolean>((r) => setTimeout(() => r(false), graceMs)),
  ]);
  if (!graceful && !exited) signalTree(task, "SIGKILL"); // 宽限期到，强杀
  await done; // 必须等到真正退出，再让上游继续
}

export async function killShellTasksForAgent(agentId: string) {
  // 先「认领」出表，再逐个结束，避免并发清理时重复处理同一任务
  const targets = [...shells].filter((s) => s.agentId === agentId);
  for (const s of targets) shells.delete(s);
  await Promise.all(targets.map((s) => terminateTree(s)));
}
```

> Windows / 无进程组环境需换策略：可用 `taskkill /PID <pid> /T /F` 杀整棵树（`/T` 连带子进程）。此处 Unix 教学为主。  
> 另：官方文档说明，Claude Code 会把 Bash 工具的 shell 快照（别名、函数、选项）写到 `~/.claude/shell-snapshots/`，**干净退出时移除**，崩溃残留由下次启动清理——这是产品级的兜底之一。

---

## MCP 连接：空闲断开（设计建议，非 Claude Code 现有超时）

> 说明：`IDLE_MS = 60_000` 是**教学设定**，Claude Code 未公开这种 idle 超时；真实的 MCP 子进程通常是**会话级生存**（随会话开始与结束）。下面演示的是一个客户端若要自行实现「闲置回收」时容易踩的坑：**重入**、**调用中被回收**、**非空断言**。

```typescript
type MCPConn = {
  id: string;
  close: () => Promise<void>;
  inFlight: number; // 引用计数：正在进行的工具调用数
  closed: boolean;
  timer?: ReturnType<typeof setTimeout>;
};

const mcps = new Map<string, MCPConn>();
const IDLE_MS = 60_000; // 教学设定，不是 Claude Code 现有配置

function scheduleIdleCheck(id: string) {
  const c = mcps.get(id);
  if (!c || c.closed) return;
  clearTimeout(c.timer);
  c.timer = setTimeout(() => void closeIfIdle(id), IDLE_MS);
  c.timer.unref?.();
}

async function closeIfIdle(id: string) {
  const c = mcps.get(id);
  if (!c || c.closed || c.inFlight > 0) return; // 调用中不回收
  c.closed = true;
  mcps.delete(id); // 先移出表（claim），再 await close，避免定时器重入 double close
  await c.close().catch(() => {});
}

export function touchMcp(id: string) {
  scheduleIdleCheck(id); // 每次使用重置计时
}

export async function withMcp<T>(id: string, fn: (c: MCPConn) => Promise<T>): Promise<T> {
  const c = mcps.get(id);
  if (!c || c.closed) throw new Error(`MCP connection closed: ${id}`);
  c.inFlight += 1;
  clearTimeout(c.timer);
  try {
    return await fn(c);
  } finally {
    c.inFlight -= 1;
    scheduleIdleCheck(id); // 调用结束才重新开始计闲置时间
  }
}
```

| 策略 | 适用 |
|------|------|
| 固定 idle 超时 | 大多数（每次使用重置计时，调用期间不回收） |
| 引用计数（in-flight） | 多消费者共享连接 |
| 立即关 | 会话结束 / 单次脚本 |

---

## 卸载运行时 Hook

```typescript
type HookRestore = () => void;
const restores: HookRestore[] = [];

let capturedErrors: unknown[][] = [];

export function installFetchHook() {
  const orig = globalThis.fetch;
  const wrapped: typeof fetch = function (...args) {
    // 遥测、注入 header...
    return orig.apply(globalThis, args); // 注意：apply 绑定 this，别写 orig(...args)
  };
  globalThis.fetch = wrapped;
  restores.push(() => {
    if (globalThis.fetch === wrapped) globalThis.fetch = orig; // 只还原自己装的那层
  });
}

export function installConsoleErrorHook() {
  const orig = console.error;
  const wrapped = (...args: unknown[]) => {
    capturedErrors.push(args);
    orig.apply(console, args);
  };
  console.error = wrapped;
  restores.push(() => {
    if (console.error === wrapped) console.error = orig;
  });
}

export function uninstallAllHooks() {
  while (restores.length) {
    restores.pop()!(); // LIFO：后装先卸
  }
  capturedErrors = [];
}
```

**顺序**：先停新请求 → 等飞行中完成 → 再 `uninstall`。

```mermaid
sequenceDiagram
  participant App
  participant Hook
  participant Net
  App->>Hook: 停止接受新 turn
  Hook->>Net: 等待 in-flight 结束
  Net-->>Hook: done
  Hook->>App: uninstall hooks
```

> 若中间有第三方也 patch 过 `fetch` / `console`，强行 `globalThis.fetch = orig` 会覆盖别人的包装。所以恢复前要**比对当前值是否仍是自己装的那层**；更稳的做法是改用 `AsyncLocalStorage`、`diagnostics_channel` 或 OpenTelemetry instrumentation，少用 monkey-patch。

---

## 清空状态缓存

| 缓存类型 | 清理触发 |
|----------|----------|
| 会话 Map | `session:end`（或该会话键全部删除） |
| 全局 LRU | 容量上限 / `memory pressure`（教学建议） |
| WeakMap（键为会话对象） | 键对象被 GC 时**自动失效**，无需也不能手动清空 |

```typescript
const sessionCache = new Map<string, unknown>();

export function clearStateForSession(sessionId: string) {
  for (const key of [...sessionCache.keys()]) {
    if (key.startsWith(sessionId + ":")) sessionCache.delete(key);
  }
}

// 弱引用：会话对象被回收后条目自动消失，适合「每个会话对象的附属数据」
const perSession = new WeakMap<object, Map<string, unknown>>();

// LRU（教学示意）：容量满时淘汰最久未使用的条目
class LRU<K, V> {
  private map = new Map<K, V>();
  constructor(private capacity: number) {}
  get(k: K): V | undefined {
    const v = this.map.get(k);
    if (v !== undefined) {
      this.map.delete(k);
      this.map.set(k, v); // 重新插入到队尾
    }
    return v;
  }
  set(k: K, v: V) {
    this.map.delete(k);
    this.map.set(k, v);
    if (this.map.size > this.capacity) {
      this.map.delete(this.map.keys().next().value!); // 淘汰队首
    }
  }
}
```

---

## 与 AbortController 集成（18.1）

> 原则：**turn abort 只清本回合的东西**。用户按 Esc 中断当前回合时，被 abort 的是**当前回合**的 signal；后台子 Agent 持有自己的 `AbortController`，**不在**这次清理里。

```typescript
// ownerId：前台场景传当前 turnId；后台子 Agent 用自己的 agentId 单独挂
function wireCleanup(ownerId: string, signal: AbortSignal) {
  signal.addEventListener(
    "abort",
    () => {
      void killShellTasksForAgent(ownerId); // 只清该 owner 名下的 shell
      clearStateForSession(ownerId);
    },
    { once: true }
  );
}

// 会话级结束（退出、/clear、SessionEnd）：统一 abort 所有后台任务并等清理完成
async function shutdownSession(agents: Map<string, { abort: AbortController }>) {
  for (const h of agents.values()) h.abort.abort();
  await Promise.all([...agents.keys()].map((id) => killShellTasksForAgent(id)));
  uninstallAllHooks();
}
```

---

## 检查清单

- [ ] 子进程是否 `detached: true` 并注册到 **全局表**（否则 `-pid` 杀不到树）？
- [ ] 终止后是否 **await exit**，再删记录 / 清状态？
- [ ] SIGTERM 后是否有 **grace period → SIGKILL** 升级？
- [ ] MCP `close` 是否先出表再 **await**，并防止调用中被回收？
- [ ] Hook 是否可 **幂等** 卸载，只还原自己那层？
- [ ] 清理是否挂在 **SIGINT / SIGTERM、`beforeExit`、IDE 扩展 `deactivate()`** 上且只执行一次？（若你在写 Electron 桌面壳，才需要 `before-quit` / `window-all-closed`）

---

## 常见坑

| 坑 | 修复 |
|----|------|
| SIGKILL 过早 | 先 SIGTERM，grace period 后 KILL |
| 未设 `detached` 就 `kill(-pid)` | 进程组不存在会抛 ESRCH；先设 detached，失败再退化 `child.kill` |
| 进程组 ID 为 1 | 检测并降级为单 PID |
| MCP 半开 TCP | 设 keepalive / socket timeout |
| 杀完立刻删表不等 exit | 与仍在写的进程竞态；`await` 退出后再清状态 |

---

## 自测

1. 为何按 **agentId** 杀 shell 而不是全局 `pkill`？
2. Hook 卸载为何要等 **in-flight**？
3. idle MCP 断开如何与 **工具调用中** 竞态？

> **答案提示**：1. 全局 `pkill` 会误杀别的 Agent/会话的进程，也可能杀掉宿主自身；2. 飞行中的请求还在用被 patch 的封装，提前还原可能让回调找不到 `this`/造成半截遥测；3. 调用超过 idle 窗口时连接会被误关——用 `inFlight` 计数期间禁止回收、先出表再 close 才能避免。

---

## 表：清理动作与触发源

| 动作 | turn abort（Esc 中断当前回合） | session end（退出 / `/clear`） | app quit |
|------|-------------------------------|-------------------------------|----------|
| 清本回合的 shell（前台 Bash 工具） | ✓ | ✓ | ✓ |
| 清后台 Agent 的 shell（按 agentId） | ✗（后台任务继续；单独取消才清） | ✓ | ✓ |
| MCP close | — | ✓（先出表再 await） | ✓ |
| uninstall hooks（进程内 patch） | — | — | ✓ |
| clear session cache | 仅本回合条目 | ✓（整会话） | ✓ |

---

## 小结

- **按 owner（turn / agent）追踪并终止 shell 进程组** 是防止 **shell 僵尸** 的第一道闸：`detached` + 负 PID + TERM→宽限→KILL + await。
- **MCP 闲置断开**（若自行实现）要配 in-flight 计数与 claim-then-close；真实 Claude Code 的 MCP 子进程通常是会话级生存。
- **Hook 卸载 + 缓存清空** 让长时间运行的 CLI / IDE 扩展 **可预测地回到基线**；turn abort 与会话结束的清理范围要分清。

---

*上一节：[03-telemetry.md](./03-telemetry.md) · 下一节：[05-error-recovery.md](./05-error-recovery.md)*
