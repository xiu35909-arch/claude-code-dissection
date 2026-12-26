# 12.6 sessionRunner：子进程会话、worktree 隔离与并发上限

> **路径**：`docs/part12-bridge/06-session-runner.md`  
> **系列**：拆解 Claude Code · 第 12 篇

> **本节口径**：官方可观察的是 `claude remote-control` 的会话模式（含 worktree 模式：每个会话在自己独立的 git worktree 中启动，结束时清理；失败时终端显示 `worktree removal failed, kept: <path>`），以及子 CLI 的 `--print`、`--input-format stream-json`、`--output-format stream-json`、`--replay-user-messages`、`--session-id`、`--permission-prompt-tool` 等 flag。社区对 v2.1.88 快照 `src/bridge/sessionRunner.ts` 的还原认为它导出 `createSessionSpawner()`：拉起子进程、解析 stdout NDJSON、推送 token 轮换、并发上限 `SPAWN_SESSIONS_DEFAULT = 32`。**以下文件与符号细节均为社区还原，未经官方确认**；原书「IDE tab 会话表 + idleTtlMs 扫描 + 每会话队列」是教学化模型，并非该文件的实际结构。

---

## 学习目标

完成本节学习后，你应该能够：

1. **解释** `sessionRunner` 如何把一条 work 变成 **一个本机子进程会话**，并管理其生命周期。
2. **描述** **三种派生模式**：`single-session`、`same-dir`、`worktree`，以及隔离与共享的取舍。
3. **说明** 子进程的 **stream-json 双向流**：stdout 的活动/权限事件，stdin 的用户消息与 `update_environment_variables`。
4. **列举** 会话结束条件与清理动作：子进程退出、`stopWork`、worktree 清理、容量释放。
5. **关联** `BoundedUUIDSet`（12.9）：它做的是消息去重/回声抑制，不是「活跃会话表」。

---

## 生活类比：银行窗口叫号

每个 **会话** 像 **一位进独立诊室的病人**：分诊系统（**`sessionRunner`**）要知道 **当前叫到几号**、**哪间诊室空着**、**病人走了要打扫**。

- 如果所有人挤在同一张诊室桌上，**A 病人** 和 **B 病人** 的 **病历** 会混在一起——对应 **Agent 上下文串线** 的严重 bug。
- **worktree 模式** 像是给每位病人 **单独开一间诊室**（独立 git 工作树）；**same-dir** 则是大家共用一张大桌子，靠约定不同时动同一份文件。
- **`SPAWN_SESSIONS_DEFAULT = 32`** 是 **同时开放的诊室数上限**（社区口径）。

---

## 会话模型

社区对 v2.1.88 快照中 `sessionRunner.ts` 的还原（未经官方确认）：

```mermaid
flowchart TB
  subgraph runner["sessionRunner（createSessionSpawner）"]
    SP["spawn('claude', [...flags])"]
    SCAN["解析 stdout NDJSON"]
    RING["活动环（最近 10 条，社区口径）"]
    PERM["can_use_tool 权限回调"]
    ROT["stdin update_environment_variables"]
  end
  subgraph child["子进程 shell"]
    CH["claude --print --input-format stream-json --output-format stream-json"]
  end
  SP --> CH
  CH -->|"stdout NDJSON"| SCAN
  SCAN --> RING
  SCAN --> PERM
  ROT -->|"stdin NDJSON"| CH
```

| 对象 | 职责 |
|------|------|
| `SessionId` | 与远端会话对应的稳定 id；子 CLI 用官方 `--session-id`（必须是合法 UUID） |
| 子进程 | 一个 `claude --print …`；隔离上下文、崩溃互不影响 |
| 活动环 | 最近若干条活动摘要，用于回显「正在做什么」（社区口径为 10 条） |
| `can_use_tool` 回调 | 子进程请求工具权限时交回守护进程 / 云端（与官方 Agent SDK 的 `can_use_tool` 概念同名） |
| Worktree（可选） | 每个会话独立的 git worktree，结束时清理 |

社区还原中的子进程参数大致如下（**`--sdk-url` 属社区还原用法**，未见于官方 `cli-reference`；其余 flag 可在官方文档查到）：

```bash
claude --print \
  --sdk-url <bridge-url> \
  --session-id <uuid> \
  --input-format stream-json \
  --output-format stream-json \
  --replay-user-messages
```

官方可查的替代/相关 flag：`--permission-prompt-tool mcp__<server>__<tool>`（非交互模式下由 MCP 工具应答权限）、`--permission-prompts none`（无人应答时直接拒绝）、`--include-partial-messages`、`--include-hook-events`。

环境变量方面，社区还原会注入 `CLAUDE_CODE_SESSION_ACCESS_TOKEN` 一类会话级 token（未经官方确认；不要把这些环境变量整体导出到日志）。

---

## 并发策略

```mermaid
sequenceDiagram
  participant S1 as 会话 A（子进程）
  participant S2 as 会话 B（子进程）
  participant SR as sessionRunner
  participant CP as 云端控制面
  CP->>SR: work A、work B
  SR->>S1: spawn A
  SR->>S2: spawn B
  par 会话间并行
    S1-->>SR: 事件流 A
  and
    S2-->>SR: 事件流 B
  end
  SR-->>CP: 分别上传（各自序列号与 epoch）
```

| 策略 | 说明 | 社区还原中的实现 |
|------|------|------------------|
| **会话内串行** | 避免同上下文重入 | 每个会话一个子进程，stdin 的 stream-json 按序消费 |
| **会话间并行** | 提高吞吐 | 多个子进程并行；事件分别上传 |
| 全局上限 | **保护文件描述符、CPU 与内存** | `SPAWN_SESSIONS_DEFAULT = 32`（社区口径） |
| 满容量时 | 不丢 work | 不 ack、等 `capacityWake`（12.3） |

---

## 设计示意（非源码）：会话派生骨架

```typescript
// 设计示意（非源码）：按社区对 sessionRunner.createSessionSpawner 的还原改写
import { spawn, type ChildProcess } from 'node:child_process';

type SpawnOpts = { sessionId: string; token: string };
type SpawnedSession = {
  id: string;
  proc: ChildProcess;
  kill: () => void;
};

function createSessionSpawner(deps: {
  sdkUrl: string;               // 社区还原用法，非官方 flag
  claudeBin?: string;
}) {
  return function spawnSession(opts: SpawnOpts): SpawnedSession {
    const proc = spawn(deps.claudeBin ?? 'claude', [
      '--print',
      '--sdk-url', deps.sdkUrl,
      '--session-id', opts.sessionId,
      '--input-format', 'stream-json',
      '--output-format', 'stream-json',
      '--replay-user-messages',
    ], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, CLAUDE_CODE_SESSION_ACCESS_TOKEN: opts.token },
    });
    return { id: opts.sessionId, proc, kill: () => proc.kill('SIGTERM') };
  };
}
```

> 生产实现还要处理：stdout 按行解 NDJSON（02 的 `ndjsonLines`）、`stderr` 单独落日志、子进程退出码、spawn 失败重试、以及 token 轮换（向 stdin 写 `update_environment_variables`）。

---

## 与 bridgeMain 集成

1. 主循环收到 work，解码出会话信息（12.3）。  
2. 做容量检查，未满才 `ackWork`。  
3. `createSessionSpawner(secret)` 拉起子进程；记录 session id 与进程句柄。  
4. 解析子进程 stdout NDJSON：更新活动环、标题；遇到 `can_use_tool` 类权限请求转给云端用户。  
5. token 刷新后，经 stdin 写 `update_environment_variables`（社区还原），避免重启子进程丢上下文。  
6. 子进程退出 → `onSessionDone` → `stopWork`；worktree 模式下清理工作树并释放容量。

---

## 会话结束条件

| 触发 | 动作 |
|------|------|
| 子进程正常退出或崩溃 | `onSessionDone` → `stopWork`；记录退出码 |
| 用户在远端停止 / 停止 `claude remote-control` | 终止或收尾子进程；官方：停止服务后可恢复其服务过的会话 |
| worktree 模式下清理失败 | 工作树保留在磁盘，终端显示 `worktree removal failed, kept: <path>`（官方 hooks 文档提及） |
| 守护进程退出 | 子进程回收；未上传事件尽量排空（`FlushGate`） |

> 原书中的 `idleTtlMs` / `sweepIntervalMs` 并未出现在社区还原或官方文档里，属于教学参数；如果要做空闲回收，请按你的产品需求自行设计，并明确通知远端，避免「幽灵会话」。

---

## 错误隔离

| 原则 | 说明 |
|------|------|
| **会话 A 抛错** | 不关闭 **全局 Bridge**；只结束该子进程并 `stopWork` |
| 记录 `sessionId` | 日志可过滤；与云端 work 对得上 |
| 不共用工作区（可选） | worktree 模式把单会话的破坏限制在自己的工作树里 |

---

## 与 BoundedUUIDSet

**注意边界**：`BoundedUUIDSet`（12.9）在社区还原中位于 `bridgeMessaging.ts`，用于 **自己发出消息的回声抑制** 与 **传输切换后的重投递去重**；它 **不是** 活跃会话的集合。活跃会话由 `sessionRunner` 里的显式结构（进程句柄、session 表）管理，结束时必须显式释放，不能靠有界淘汰「顺其自然」。

---

## 小结

`sessionRunner` 是 **Remote Control 多会话** 的 **地基**：**子进程隔离**、**可取消**、**生命周期与 worktree 清理** 三角缺一不可；并发上限与「先容量后 ack」一起保护守护进程。下一节 **12.7 传输层**。

---

## 自测

1. 同会话并发两个请求会发生什么？在「每会话一个子进程」的模型下如何选策略？  
2. 子进程被终止时，`abort` / kill 应传播到哪些下游（stdin、子进程、worktree、未完成事件）？

---

## 资源表

| 资源 | 每会话 |
|------|--------|
| 子进程 | 一个 `claude --print`；绑定 kill / 退出监听 |
| 工作区 | worktree 模式：独立 git worktree；same-dir：共享目录 |
| 临时目录 / 打开文件 | 视工具调用而定，**ulimit** 级别保护 |
| 内存 | 独立上下文，随会话增长；上限由会话数与单会话长度决定 |

---

## 术语

| 英文 | 中文 | 说明 |
|------|------|------|
| spawner | 派生器 | 社区还原中 `createSessionSpawner` 返回的会话启动函数 |
| worktree | 工作树 | git 的独立工作目录，用于隔离并行会话 |
| stream-json | 流式 JSON | 子进程 stdin/stdout 的 NDJSON 格式 |
| can_use_tool | 工具可用性回调 | 子进程请求权限的接口概念 |

---

## 测试用例

- 并发达到上限（如 32）后批量终止子进程，不泄漏句柄与 worktree。  
- **kill / abort** 后 **无新 chunk** 到达上级回调。  
- 子进程 stdout 混入非 JSON 行（如误打到 stdout 的日志）时，解码器不崩溃。

---

## 实战题

设计 **会话迁移**：守护进程重启后要恢复之前的 sessionId。请说明 **恢复同 sessionId** 的风险（旧子进程还在？worktree 已被改动？）与 **新 session** 策略；官方提到停止 `claude remote-control` 后可以恢复其服务过的会话，你会保留哪些最小状态（session id、worktree 路径、最后序列号）？

---

## 教学示意（非源码）：每会话写入串行化

```typescript
// 教学示意（非源码）：同一会话的 stdin 写入排队，避免并发写坏 NDJSON
function makeSerialWriter(write: (line: string) => Promise<void>) {
  let tail: Promise<void> = Promise.resolve();
  return (obj: unknown) => {
    const line = JSON.stringify(obj) + '\n';
    tail = tail.then(() => write(line)).catch((e) => {
      console.error('stdin write failed', e);
    });
    return tail;
  };
}
```

---

## 与多 Agent

**会话** 内部可以再用 `Agent` 工具派生多个子 Agent（第 10 篇），但 **`sessionRunner`** 不直接编排 Agent——它只提供 **进程边界、流式输入输出与终止信号**。

---

## 监控指标（教学命名）

| 指标 | 含义 |
|------|------|
| `sessions_active` | 当前活跃子会话数（对照上限 32） |
| `sessions_spawned_total` | 累计派生数 |
| `spawn_failures_total` | 派生失败数 |
| `epoch_mismatch_total` | 409 次数 |
| `events_uploaded_total` | 已确认上传的事件数 |

---

## 结语

会话管理是 **分布式系统的微缩版**：哪怕只有 **本机两进程**，也要 **正经对待隔离**——每个会话一个子进程、能不共享工作区就不共享、结束就干净收尾。

---

**上一节**：[12.5 JWT 认证](./05-jwt-auth.md) · **下一节**：[12.7 传输层](./07-transport.md)
