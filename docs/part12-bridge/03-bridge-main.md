# 12.3 bridgeMain 主循环：轮询、解码、容量检查与派发

> **路径**：`docs/part12-bridge/03-bridge-main.md`  
> **系列**：拆解 Claude Code · 第 12 篇

> **本节口径**：官方可观察的是 `claude remote-control` 这个常驻命令本身（别名 `claude rc`，运行在 server mode，不启动本地交互会话；停止后可以恢复它服务过的会话）。社区对 v2.1.88 快照 `src/bridge/bridgeMain.ts`（约 3000 行，社区口径）的还原认为：它实现 `runBridgeLoop()`，负责 **pollForWork → decodeWorkSecret → 容量检查 → ackWork → registerWorker / buildSdkUrl → sessionRunner spawn**。以下「文件 + 符号 + 行为」均属**社区还原，未经官方确认**；原书「监听 IDE 消息 → method 注册表 → JWT 验签」的模型不是该文件的实际职责，仅作为通用服务端循环的教学对照保留。

---

## 学习目标

完成本节学习后，你应该能够：

1. **描述** `bridgeMain` 主循环（社区还原）的五个阶段：**拉取 work → 解码 → 容量检查 → 确认（ack）→ 派发会话**。
2. **说出** 为什么 **容量检查必须在 ack 之前**，以及顺序颠倒会造成什么故障。
3. **区分** **守护进程主循环** 与 **子会话内循环**：前者管 work 与生命周期，后者才是 Agent 与工具。
4. **关联** `sessionRunner`（12.6）：主循环如何把一条 work 变成一个个子进程。

---

## 生活类比：医院分诊台

分诊台护士（**`runBridgeLoop`**）不是坐在窗口等病人按铃，而是 **主动去挂号系统拉号**：

1. **拉**：去挂号系统取下一个号（**`pollForWork`**）  
2. **核**：看这个号属于哪个科、需要什么准备（**`decodeWorkSecret`**）  
3. **看**：数一数还有没有空诊室（**容量检查**）  
4. **接**：确认接诊（**`ackWork`**）  
5. **叫**：把病人带进诊室、交给医生（**`sessionRunner` 拉起子进程**）

如果先「确认接诊」再看有没有诊室，诊室满了的病人会被从候诊名单上划掉，却没人给他看病——这就是 **ack-before-capacity** 的坑。若护士把多张票 **粘在一起读**，就会误诊——对应 **分帧**（12.2）。

---

## 主循环鸟瞰

社区对 `runBridgeLoop()` 的还原（文件与符号未经官方确认）：

```mermaid
flowchart TB
  P["pollForWork()"] --> D["decodeWorkSecret()"]
  D --> C{"有容量？<br/>SPAWN_SESSIONS_DEFAULT = 32"}
  C -- "否：等待空位（capacityWake）" --> P
  C -- "是" --> A["ackWork()"]
  A --> R["registerWorker（v2）/ buildSdkUrl（v1）"]
  R --> S["sessionRunner.createSessionSpawner() 拉起子进程"]
  S --> W["onSessionDone：stopWork + worktree 清理"]
  W --> P
```

```mermaid
sequenceDiagram
  participant CP as 云端控制面
  participant BM as bridgeMain.runBridgeLoop
  participant SR as sessionRunner
  participant CH as 子进程 claude --print
  BM->>CP: pollForWork()
  CP-->>BM: work（含 work secret）
  BM->>BM: decodeWorkSecret + 容量检查
  BM->>CP: ackWork()
  BM->>CP: registerWorker / buildSdkUrl（取 worker_jwt 与 epoch）
  BM->>SR: createSessionSpawner(secret)
  SR->>CH: spawn（--input-format stream-json）
  CH-->>SR: stdout NDJSON
  SR-->>BM: 活动 / 权限请求 / 完成
```

---

## 处理表（概念）：runBridgeLoop 的五个阶段

| 阶段 | 社区还原符号 / 文件 | 作用 | 失败时 |
|------|----------------------|------|--------|
| **拉取 work** | `pollForWork`；v1 `/v1/environments/bridge` 的 poll，v2 `POST /v1/code/sessions/{id}/bridge` | 长轮询 / 心跳，拿一条待处理 work | 断开后重连并继续 poll |
| **解码 work** | `decodeWorkSecret`（`workSecret.ts`） | 解出 work 对应的会话 ID、凭据与目标地址 | 丢弃并记录，不 ack |
| **容量检查** | `SPAWN_SESSIONS_DEFAULT = 32`（社区口径）、`capacityWake` | 当前子会话数是否已达上限 | **等待空位；不要先 ack** |
| **确认** | `ackWork` | 告诉云端「已受理」；之后云端不再把它派给别人 | 重试或等重投递 |
| **派发** | `registerWorker`（CCR/v2）或 `buildSdkUrl`（v1）；`createSessionSpawner`（`sessionRunner.ts`） | 建立/复用与子会话的连接，拉起 `claude --print` | 失败要 `stopWork` 并释放名额 |

> 原书那张「`ping` / `handshake` / `runTool` / `openFile` / `subscribe` method 表」是 **教学化的 JSON-RPC 设计**，不属于社区还原的 `bridgeMain`；可把它当成「如果你要自造一个 IDE RPC 桥，会长什么样」的对照。

---

## 设计示意（非源码）：极简循环骨架

```typescript
// 设计示意（非源码）：按社区对 bridgeMain.runBridgeLoop 的还原改写
async function runBridgeLoop(deps: BridgeDeps) {
  while (!deps.stopped) {
    const work = await deps.pollForWork();
    if (!work) continue;

    const secret = decodeWorkSecret(work);            // workSecret.ts（社区还原）

    if (!deps.sessions.hasCapacity()) {               // SPAWN_SESSIONS_DEFAULT = 32
      await deps.capacityWake.wait();                 // 先等空位，绝不先 ack
      continue;
    }

    await deps.ackWork(work);                         // ack 之后云端不再重投
    const session = await deps.spawn(secret);         // sessionRunner.createSessionSpawner
    deps.sessions.add(session, {
      onDone: async () => {
        await deps.stopWork(work);
        await session.cleanupWorktree();              // worktree 模式下清理
      },
    });
  }
}
```

> 说明：原书此处用 `dispatch(msg.method, msg.params, session, deps)` 做 method 路由、把错误映射成 RPC 错误对象——那是通用服务端循环的 **教学模型**，不是 `bridgeMain.ts` 的实际结构；若你要写一个 JSON-RPC 桥，可参考本节末尾「教学版 method 注册表」的对比。

---

## 并发模型

| 模型 | 原书说法 | 社区还原对照 |
|------|----------|--------------|
| **单守护进程循环** | 单线程循环 + worker pool | 一个 `claude remote-control` 守护进程，单循环拉 work；重活都在子进程 |
| **每会话队列** | 避免同会话重入 | 每个会话一个独立 `claude --print` 子进程，stdin 的 stream-json 天然按序消费 |
| **全局并发限制** | 保护 CPU 与文件句柄 | `SPAWN_SESSIONS_DEFAULT = 32`（社区口径）；满则等 `capacityWake` |

```mermaid
flowchart LR
  subgraph q["会话（各自独立子进程）"]
    S1["session A：claude --print"]
    S2["session B：claude --print"]
  end
  BM["bridgeMain 守护进程"] --> S1
  BM --> S2
  S1 -. "stdin：stream-json 按序" .-> S1
```

---

## 通知路径

在 Remote Control 里，**回包不是 RPC 响应**，而是 **事件上传**：子会话 stdout 的 NDJSON 被守护进程转成带 **序列号** 的事件，上传到云端并等待 **delivery ACK**（见 12.4 / 12.7）。子进程的 `can_use_tool` 权限请求由守护进程通过 `bridgePermissionCallbacks` 处理，再经云端呈现给用户。

> 官方可观察的旁证：Remote Control 连接期间，能拦截的 hook 仍然会拦截；只是拦截原因不会显示给用户或 Claude（官方 hooks 文档）。这说明权限系统依旧是同一条链路。

---

## 关闭与优雅退出

| 阶段 | 动作 |
|------|------|
| SIGINT | 停止 `pollForWork`，不再接新 work |
| drain | 等在途事件上传完成（社区还原：`FlushGate`），子会话按序收尾 |
| cleanup | `stopWork`、终止/回收子进程、worktree 模式下清理 worktree |
| 恢复 | 官方：停止 `claude remote-control` 服务后，可重新带回它服务过的会话 |

> 官方 hooks 文档提到：`claude remote-control` 在 worktree 模式清理失败时，会在运行它的终端里显示 `worktree removal failed, kept: <path>`——这是排障时值得留意的可观察信号。

---

## 可观测性

| 字段 / 入口 | 作用 |
|-------------|------|
| work id / session id | 串联「云端一次任务」与「本机一个子进程」 |
| `worker_epoch` / 序列号 | 判断 409、重放与重复投递 |
| `--debug` / `--debug-file` | 官方调试输出（可按类别过滤，如 `--debug='mcp,startup'`） |
| `~/.claude/child-logs/` | 官方：`claude remote-control` 拉起的子会话日志目录 |
| `claude doctor` | 官方：包含 Remote Control 资格诊断 |

---

## 小结

`bridgeMain` 是 Remote Control 的 **调度心脏**（社区还原）：把 **云端 work** 变成 **本机子进程**，并把 **容量、确认、清理** 放在最外层。记住一句话：**先看诊室，再接病人**（capacity 在 ack 之前）。下一节 **12.4 消息协议** 细化四类消息面。

---

## 自测

1. 为何容量检查必须在 `ackWork` 之前？把顺序反过来会发生什么？  
2. 同会话串行 vs 全局并行各解决什么 bug？在「每会话一个子进程」的模型下它们分别由谁保证？

---

## 与 JWT / epoch 的顺序

真实顺序（社区还原）是：**先通过 `/bridge` 之类接口拿到 `worker_jwt`、`expires_in` 与 `worker_epoch`，再建传输、开始 poll**；而每调用一次 `/bridge`，服务端会把 `worker_epoch` 递增，旧 epoch 的请求会被以 **409** 拒绝（12.5）。原书写的「先验 JWT 再解析业务体」是通用 RPC 的思路，不是这条链路的顺序。

---

## 术语

| 英文 | 中文 | 说明 |
|------|------|------|
| poll | 轮询 | 守护进程主动向云端询问有没有新 work |
| ack | 确认 | 告诉云端已受理 |
| dispatch | 分发 | 把 work 交给具体子会话 |
| graceful shutdown | 优雅退出 | 停止接单、排空在途、清理资源 |
| capacityWake | 容量唤醒 | 社区还原中的空位通知机制（未经官方确认） |

---

## 常见坑

| 坑 | 后果 |
|----|------|
| 先 ack 再查容量 | 溢出的 work 被云端视为已受理，**永久丢失** |
| 换 token 后只换 JWT、不重建 transport | 旧连接的心跳很快 409（12.5） |
| 会话结束忘记 `stopWork` | 云端以为会话还在，用户侧「幽灵会话」 |
| worktree 清理失败被忽略 | 磁盘残留隔离目录，排障时要看 `kept: <path>` |
| 未捕获 Promise | 子进程或上传失败被 **静默吞掉** |

---

## 测试策略

- **假 transport**：内存双端队列模拟 poll / 事件上传，可在单测里跑完整 `runBridgeLoop`。  
- **属性测试**：随机化 work 到达顺序、容量上限、token 过期时刻与 409 注入。  
- **混沌**：半关 socket、重复投递、ack 超时，观察是否出现丢 work 或重复 spawn。

---

## 实战题

容量已满时收到一条 work：写出 **不会丢 work** 的处理顺序；并设计容量释放后如何及时唤醒循环（而不是等下一次 poll）。

---

## 教学示意（非源码）：教学版 method 注册表（对比用）

如果你自造一个 IDE ↔ CLI 的 JSON-RPC 桥，可能会写成这样；**它不属于 `src/bridge`**：

```typescript
// 教学示意（非源码）：通用 JSON-RPC 风格注册表，仅作对比
type Handler = (p: unknown, s: Session) => Promise<unknown>;
const registry = new Map<string, Handler>();

function register(method: string, fn: Handler) {
  registry.set(method, fn);
}

async function dispatch(method: string, params: unknown, session: Session) {
  const fn = registry.get(method);
  if (!fn) throw new Error(`method not found: ${method}`);
  return fn(params, session);
}
```

---

## 在 bridge 文件地图中的位置

社区还原里，`bridgeMain.ts` 是入口文件，周边协作的文件包括：`workSecret.ts`（`decodeWorkSecret`）、`capacityWake.ts`（容量唤醒）、`sessionRunner.ts`（`createSessionSpawner`）、`bridgeMessaging.ts`（`BoundedUUIDSet` 与消息缓冲）、`flushGate.ts`（`FlushGate`）、`jwtUtils.ts`（刷新调度）、`bridgePointer.ts`、`trustedDevice.ts`、`bridgeEnabled.ts`、`codeSessionApi.ts`。约 30 个文件，完整清单见 12.10。

---

## 性能提示

**热路径**避免同步 **大 JSON.stringify**；事件尽量 **批量上传**（社区还原的 `SerialBatchEventUploader`），减少 HTTP 往返；子进程 stdout 解析用行流而非累积整块。

---

## 结语

主循环代码往往 **不长**，但决定 **系统性格**：顺序（capacity → ack）、清理（stopWork / worktree）、可测试（假 transport）——比「功能多」更重要。

---

**上一节**：[12.2 跨进程通信基础](./02-ipc.md) · **下一节**：[12.4 消息协议](./04-protocol.md)
