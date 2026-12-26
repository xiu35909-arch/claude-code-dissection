# 12.7 传输层：WebSocket、SSE/CCR 与 Hybrid

> **路径**：`docs/part12-bridge/07-transport.md`  
> **系列**：拆解 Claude Code · 第 12 篇

> **本节口径**：官方文档没有公开 Remote Control 的传输实现；社区对 v2.1.88 快照 `src/cli/transports/transportUtils.ts` 与 `src/bridge` 的还原认为：传输 **由环境变量选择**，共有三种——默认 **WebSocketTransport**、**HybridTransport**（`CLAUDE_CODE_POST_FOR_SESSION_INGRESS_V2`）、**SSETransport + CCRClient**（`CLAUDE_CODE_USE_CCR_V2`）。**不存在** 用户配置的 `transport: 'stdio' | 'websocket' | 'tcp'`、TCP loopback 或 mTLS 选项；`stdio` 只是子会话的 stream-json 管道（12.2 / 12.6）。以下环境变量名、缓冲大小与符号均属**社区还原，未经官方确认**。

---

## 学习目标

完成本节学习后，你应该能够：

1. **定义** **Transport** 接口：**双向消息流**、**连接/断开**、**重放** 与 **背压** 语义。
2. **对比** 社区还原的三种云端传输，以及它们的 **选择条件** 与读写形态。
3. **解释** **1000 条环形缓冲 + `X-Last-Request-Id`** 与 **序列号重放** 的工程意义。
4. **列举** WebSocket 与 SSE 下 **心跳、重连、序列号、epoch** 的注意点。

---

## 生活类比：同一种语言，不同交通工具

协议像 **普通话**；传输像 **高铁 / 飞机 / 公交**。你可以 **换交通工具** 仍说同一种话——Transport 抽象让 Bridge **换连接方式** 而不重写 **消息语义**。

不同的是：真实 Bridge 的「交通工具」不是用户在配置里选的，而是 **客户端按环境变量与场景自动选择**；而且三种车票各有各的 **回执制度**（ACK、序列号）。

---

## 接口形状（示意）

```typescript
// 教学示意（非源码）：Transport 的职责边界；具体实现见三种传输
type BridgeMessage = { type: string; [k: string]: unknown };

type Transport = {
  readonly name: string;
  connect(): Promise<void>;
  close(): Promise<void>;
  /** 读：持续产出服务端下行消息（WS message / SSE event） */
  incoming(): AsyncIterable<BridgeMessage>;
  /** 写：把上行事件交给底层（WS send 或批量 HTTP POST） */
  send(msg: BridgeMessage): Promise<void>;
};
```

真实实现可能把「读」做成事件回调或异步迭代器二选一，且写路径会经过批量上传器；这里只保留最小心智模型。

---

## 三种传输对比

| 传输 | 选择条件（社区还原） | 读 | 写 | 重放 / 去重 |
|------|----------------------|----|----|-------------|
| **WebSocketTransport**（默认） | 未设置下述环境变量时 | WebSocket 下行 | WebSocket 上行 | **1000 条 `CircularBuffer`**；重连带 `X-Last-Request-Id` 回放未确认请求 |
| **HybridTransport** | `CLAUDE_CODE_POST_FOR_SESSION_INGRESS_V2` | WebSocket 下行 | `SerialBatchEventUploader`：把事件批量 HTTP POST | 序列号 + ACK |
| **SSETransport + CCRClient** | `CLAUDE_CODE_USE_CCR_V2` | SSE（`Last-Event-ID` / `from_sequence_num` 续传） | 批量 POST（`CCRClient`） | 序列号 + delivery ACK + `worker_epoch` fencing；409 → `onEpochMismatch` |

```mermaid
flowchart TB
  U["transportUtils.ts（社区还原）"] -->|"默认"| W["WebSocketTransport：WS 读写 + 1000 条环形缓冲 + X-Last-Request-Id"]
  U -->|"CLAUDE_CODE_POST_FOR_SESSION_INGRESS_V2"| H["HybridTransport：WS 读 + SerialBatchEventUploader HTTP POST 写"]
  U -->|"CLAUDE_CODE_USE_CCR_V2"| S["SSETransport + CCRClient：SSE 读 + 批量 POST 写 + epoch fencing"]
  SUB["子会话"] -. "stdio NDJSON（不是这三种之一）" .-> C["claude --print（12.6）"]
```

> 原书那张「stdio / WebSocket / TCP 三选一」比较表，其中 **stdio 与 TCP 两行在 Remote Control 里不成立**；下面把 stdio 单独放回它的真实位置。

---

## stdio（子会话管道）要点

| 点 | 说明 |
|----|------|
| **用途** | 守护进程 ↔ 子进程 `claude --print` 的 stream-json（不是到云端） |
| **stdin 非 tty** | 与交互 CLI 抢 stdin 时要协调 |
| **stdout 与日志** | **结构化输出**与 **人类日志** 分离（日志走 stderr 或文件） |
| **Windows** | 换行与编码 **UTF-8** 统一 |

---

## WebSocket 实现要点

```mermaid
sequenceDiagram
  participant C as 客户端（本机守护进程）
  participant S as 云端服务端
  C->>S: WSS connect（携带凭证 / 子协议）
  S-->>C: accepted
  loop 心跳
    C->>S: ping
    S-->>C: pong
  end
  Note over C,S: 断线重连时带 X-Last-Request-Id
  C->>S: reconnect + X-Last-Request-Id
  S-->>C: 重放在途 / 未确认消息
```

| 点 | 说明 |
|----|------|
| 子协议 | 社区还原未公开具体子协议名；不要写成 `claude-bridge.v1` 这种定论 |
| 消息类型 | text vs binary（与序列化一致） |
| 重连 | 用 **环形缓冲** 保留最近 1000 条；带 `X-Last-Request-Id` 请求重放 |

---

## SSE / HTTP 批传要点

| 点 | 说明 |
|----|------|
| 读：SSE | 断线重连带 `Last-Event-ID`，或按 `from_sequence_num` 续传（社区还原） |
| 写：批量 POST | `SerialBatchEventUploader` 把多个事件打包上传，减少请求数（社区还原） |
| 去重 | delivery ACK + 接收端去重（`BoundedUUIDSet`，12.9） |
| fencing | 每次请求携带 `worker_epoch`；旧 epoch 返回 **409** |
| 重试 | 指数退避；重试前先确认事件是否已被 ACK，避免重复 |

> 原书的「TLS `ca` 校验、证书固定、localhost 绑定」对应的是一个不存在的 TCP 传输；真实链路到云端一律是 HTTPS / WSS，证书校验由标准 TLS 栈完成。

---

## 设计示意（非源码）：适配器组合

```typescript
// 设计示意（非源码）：在一种 Transport 之上叠加编解码/分帧
type Codec<T> = {
  decodeChunk(chunk: T): BridgeMessage[];
  encode(msg: BridgeMessage): T[];
};

class FramingTransport<T> implements Transport {
  readonly name = 'framing';
  constructor(private inner: Transport, private codec: Codec<T>) {}

  async connect() { await this.inner.connect(); }
  async close() { await this.inner.close(); }

  async *incoming(): AsyncIterable<BridgeMessage> {
    for await (const f of this.inner.incoming()) {
      for (const msg of this.codec.decodeChunk(f as unknown as T)) {
        yield msg;
      }
    }
  }

  async send(msg: BridgeMessage) {
    for (const chunk of this.codec.encode(msg)) {
      await this.inner.send(chunk as unknown as BridgeMessage);
    }
  }
}
```

> 若你的分帧是「字节流 → 行」，可把 `Codec<T>` 换成基于 12.2 `ndjsonLines` 的实现；若是 WebSocket，帧边界已由协议给出，无需再做长度前缀。

---

## 传输选择（社区还原的环境变量开关）

| 环境 / 条件 | 行为 |
|-------------|------|
| 默认 | WebSocketTransport（环形缓冲 1000 条） |
| `CLAUDE_CODE_USE_CCR_V2` | SSETransport + CCRClient（SSE 读 + 批量 POST 写） |
| `CLAUDE_CODE_POST_FOR_SESSION_INGRESS_V2` | HybridTransport（WS 读 + HTTP POST 写） |
| `CLAUDE_CODE_SSE_PORT` | 与 IDE lockfile 发现有关（12.8），不是 Remote Control 的传输选择 |
| 企业代理限制长连接 | 可由部署方引导使用 HTTP POST 写路径（视产品支持） |

> 这些变量名来自社区还原；官方环境变量文档可能另有命名或调整，使用前请以你所用版本的官方文档为准。

---

## 小结

**Transport 抽象** 让 Bridge 的 **读写形态** 可替换：默认 WebSocket，受限网络下退到 Hybrid 或 SSE/CCR；协议语义保持稳定。下一节 **12.8 IDE 集成实践**。

---

## 自测

1. 为何 **日志** 不应与 **协议 stdout** 混用？  
2. WebSocket 断线时 **进行中的上传** 如何处理？（提示：环形缓冲 + `X-Last-Request-Id` / 序列号 + ACK）

---

## 术语

| 英文 | 中文 | 说明 |
|------|------|------|
| multiplexing | 多路复用 | 一条连接承载多路消息 |
| keepalive | 保活 | 心跳维持连接 |
| ring buffer | 环形缓冲 | 固定容量、覆盖最旧数据的缓冲 |
| sequence number | 序列号 | 事件排序与续传的依据 |
| replay | 重放 | 断线后补发未确认消息 |

---

## 与 worker_jwt / epoch

社区还原中，每次调用 `/bridge` 都会得到新 `worker_jwt` 与更大的 `worker_epoch`；**换 token 时必须重建 transport**：先在 `FlushGate` 排空在途事件，再用 `initialSequenceNum` 重建连接（12.5）。WS 首帧发 `auth` 或走 HTTPS 头只是通用做法，不是这里已确认的机制。

---

## 实战题

设计 **双通道**：一条 **低延迟控制面**、一条 **大块日志面**，是否值得？请结合「序列号 + ACK + epoch」讨论：拆成两条连接后，两边事件如何统一排序？epoch 变化时如何一起切换？

---

## 教学示意（非源码）：stdio 双工

```typescript
// 教学示意（非源码）：子会话 stdin/stdout 的 NDJSON 双工
const incoming = ndjsonLines(process.stdin);
function send(obj: unknown) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}
```

---

## 性能

**批量 send** 减少 HTTP 往返（Hybrid / CCR 的写路径就是批量上传器）；事件合并（`text_delta` full-so-far）可减少重放数据量；注意 **writev** 或缓冲合并。

---

## 调试

为每种 Transport 提供 **内存 fake**（同一接口、内存队列实现），可在 **单元测试** 里跑完整 `runBridgeLoop`（12.3）。官方可用的调试入口：`--debug='...'`、`--debug-file <path>`；**不要**用明文中间人抓包生产流量。

---

## 常见坑

| 坑 | 修复 |
|----|------|
| 子进程 stdout 混入人类日志 | 子进程 stdout 只放 NDJSON；日志走 stderr / 文件 |
| 缓冲区无上限 | 用有界环形缓冲（社区还原：1000 条），并监控淘汰 |
| 断线重连不做重放 | 用 `X-Last-Request-Id` 或 `from_sequence_num` 续传 + 去重 |
| 换 token 不重建 transport | 先 `FlushGate`，再重建并带 `initialSequenceNum` |
| 把 `CLAUDE_CODE_USE_CCR_V2` 等社区变量当官方开关 | 文档中注明来源；升级前回归验证 |

---

## 结语

传输是可替换的 **齿轮**；**不要在齿轮里写业务**——这是约 30 个文件能维护住的关键：协议层说「消息是什么」，传输层只负责「怎么把它送过去、怎么确认送到」。

---

**上一节**：[12.6 sessionRunner](./06-session-runner.md) · **下一节**：[12.8 IDE 集成实践](./08-ide-integration.md)
