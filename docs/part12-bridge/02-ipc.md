# 12.2 跨进程通信基础：stream-json NDJSON、帧与背压

> **路径**：`docs/part12-bridge/02-ipc.md`  
> **系列**：拆解 Claude Code · 第 12 篇

> **本节口径**：官方可观察的是 `claude -p --input-format stream-json --output-format stream-json --replay-user-messages` 的 NDJSON 管道，以及 IDE 扩展 / Remote Control 这些功能入口；社区对 v2.1.88 `src/bridge` 的还原里，出站传输是 **WebSocket / SSE / HTTP POST**（见 12.7），**并不以 Unix domain socket 为主传输**。UDS 与命名管道在这里只作通用 IPC 扩展阅读；原书「Bridge 通过 stdio 与 IDE 通信」的写法已被修正为「守护进程与子会话 CLI 通过 stdio 交换 stream-json」。

---

## 学习目标

完成本节学习后，你应该能够：

1. **对比** **标准流 NDJSON 管道**、**WebSocket 帧** 与 **HTTP 批传** 三种承载方式在 Bridge 场景下的优缺点。
2. **解释** 为何 **换行分隔 JSON（NDJSON）** 常与 stdin/stdout 管道结合出现在 `stream-json` 中。
3. **识别** **背压**：读端慢时写端行为、以及 **缓冲区膨胀** 风险。
4. **为** 后续 `Transport`（12.7）与 `sessionRunner`（12.6）建立 **操作系统级直觉**。

---

## 生活类比：水管 vs 专用电话线

**stdin/stdout** 像 **住宅里的通用上下水**：装修简单、到处可用，但你要自己约定 **水里流的是茶还是油**（**应用层协议**）。在 Claude Code 里，这条水管接的是 **守护进程 ↔ 它拉起的子 CLI**。

**Unix domain socket** 像 **楼宇内部对讲专线**：**不经过网络栈**、延迟更低、可传递 **文件描述符**（能力视 OS），适合 **本机高吞吐** 的服务；只是它不在社区还原的 Remote Control 主路径上。

---

## 本节在整篇的位置

```mermaid
flowchart LR
  subgraph daemon["claude remote-control 守护进程"]
    BM["bridgeMain / sessionRunner"]
  end
  subgraph child["子进程 claude --print"]
    C1["stdin"]
    C2["stdout"]
  end
  subgraph cloud["云端控制面"]
    CP["work / 事件"]
  end
  BM -->|"stdin：stream-json NDJSON"| C1
  C2 -->|"stdout：stream-json NDJSON"| BM
  BM <-->|"WebSocket / SSE / HTTP POST"| CP
```

- 守护进程 **向外** 用的是云端传输（12.7），不是 stdio。
- 守护进程 **向下** 用 `stdio` 管道和子会话交换 NDJSON（社区还原 + 官方 `stream-json`）。
- IDE 集成走的是 **lockfile + WebSocket MCP**（12.8），也不是这里的 stdio。

---

## stdin/stdout 管道模型

```mermaid
flowchart LR
  subgraph parent["父进程 spawn 子系统"]
    OUT["写入子进程 stdin"]
    IN["读取子进程 stdout"]
  end
  subgraph child["子进程 claude --print"]
    CIN["进程 stdin"]
    COUT["进程 stdout"]
  end
  OUT --> CIN
  COUT --> IN
```

| 优点 | 缺点 |
|------|------|
| **跨平台**（概念上）易用 | **半双工心智**易混（实际两路各一根） |
| 与 **CI/脚本** 友好 | **二进制与多帧**需额外分帧 |
| 权限模型简单 | **难做多客户端**（一对一管道） |

官方常见组合（`cli-reference`）：

```bash
claude -p --input-format stream-json --output-format stream-json --verbose --replay-user-messages
```

- `--input-format stream-json`：从 stdin 逐行读 JSON 消息；
- `--output-format stream-json`：向 stdout 逐行写事件（通常配 `--verbose`）；
- `--replay-user-messages`：把 stdin 收到的用户消息回显到 stdout 作为确认（社区还原中的 `sessionRunner` 也依赖这一确认语义）。

---

## Unix Domain Socket 模型（扩展阅读）

> 以下为通用 IPC 知识，用于和 stdio / 网络套接字对比；**不是**社区还原中 `src/bridge` 的主传输。

```mermaid
flowchart TB
  subgraph kernel["本机内核"]
    S["socket 文件或抽象名"]
  end
  subgraph client["客户端进程"]
    IC["客户端 fd"]
  end
  subgraph server["服务端进程"]
    SV["服务端 listen"]
  end
  IC <--> S
  SV <--> S
```

| 优点 | 缺点 |
|------|------|
| **面向连接**，可多路复用架构 | 路径/权限要管理 |
| 性能常优于管道突发场景 | **Windows 命名管道**是另一套 API |
| 可做 **凭证**（部分 OS） | 调试工具链与 stdout 不同 |

---

## 分帧：为何不能「裸 JSON 粘包」

TCP / 流式 socket 上 **无消息边界**；stdout 管道同理。常见策略：

| 策略 | 说明 | 本区域出现处 |
|------|------|--------------|
| **NDJSON** | 每行一个 JSON，`\n` 为界 | 子会话 `stream-json`（官方）；MCP stdio |
| **长度前缀** | `u32 be length` + `utf8 payload` | LSP 的 `Content-Length`（见第 14 篇）与通用二进制协议 |
| **WebSocket 帧** | 帧边界由协议提供 | 云端 WebSocket 传输（12.7） |
| **HTTP 批传** | 一次 POST 携带一批事件（JSON 数组），靠序列号排序 | SSE / Hybrid 的写路径（12.7，社区还原） |

无论采用哪种承载，**协议层都必须有明确边界**，否则解析器会在 **半个对象** 处失败。

---

## 背压与流控

```mermaid
sequenceDiagram
  participant W as 写端（父进程或云端）
  participant K as 内核缓冲 / 发送队列
  participant R as 读端（子进程或守护进程）
  W->>K: 大量写入
  K->>K: 缓冲满
  K-->>W: write 阻塞或 EAGAIN（或队列到上限）
  R->>K: 慢读
```

| 现象 | 解释 | 工程对策 |
|------|------|----------|
| 子进程处理慢 | 父进程写 stdin 的缓冲涨，**内存压力** | 限制并发写入，按 `drain` / 流控回压 |
| 云端上传慢 | 事件在本地队列堆积 | 有界队列（如社区还原的 1000 条环形缓冲）+ 序列号重传 |
| 写端洪泛 | 读端来不及消费 | **限流** 或 **队列丢弃策略**（谨慎，不能丢不可重放的状态） |

---

## 教学示意（非源码）：按行解码 NDJSON

```typescript
// 教学示意：可直接复用于读取子进程的 stream-json stdout
import { createInterface } from 'node:readline';

async function* ndjsonLines(stdin: NodeJS.ReadableStream) {
  const rl = createInterface({ input: stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    yield JSON.parse(line);
  }
}
```

生产代码还需 **try/catch**（坏行不能拖垮整条流）、**最大行长度**（防恶意超长行）、带预算的 `JSON.parse`，以及把解析失败的信息回传给对端而不是静默丢弃。

---

## 安全注意

| 面 | 建议 |
|----|------|
| 子进程环境变量 | 社区还原中 token 经环境变量（如 `CLAUDE_CODE_SESSION_ACCESS_TOKEN`）注入子进程；不要整体 dump `process.env` 到日志 |
| 本地 socket 文件（若自建） | **文件权限** `0600` 级别；清理陈旧文件 |
| 任意本地连接 | 需要 **token** 或等价校验；IDE 侧由 lockfile 的 authToken 把关（12.8） |
| 环境注入 | 小心 **LD_PRELOAD** 等（运维向） |

---

## 与 Windows 的映射

| Unix | Windows 思路 |
|------|----------------|
| UDS | **命名管道 Named Pipe** 或 loopback TCP（仅扩展阅读） |
| `fork/spawn` | **CreateProcess** 与句柄继承；Node 的 `child_process.spawn` 已封装 |

社区还原里提到 `runningInWindows` 字段出现在 IDE 的 lockfile 中，用于处理 WSL / Windows 路径差异（12.8）。

---

## 小结

**分帧与背压** 决定 Bridge 的 **延迟、吞吐、安全面**。stdin/stdout 承接的是 **子会话的 stream-json**；云端那一侧则是 WebSocket / SSE / HTTP（12.7）。二者都需要 **明确分帧** 与 **背压意识**。下一节 **12.3 bridgeMain 主循环**。

---

## 自测

1. 说明 **粘包** 在 stdout NDJSON 中的成因。  
2. 何时 UDS 优于匿名管道？（通用场景，非 Remote Control 主路径）

---

## 调试技巧

| 工具 | 用途 |
|------|------|
| `socat` / `nc` | 探针本地 socket（若你在调试自建服务） |
| `strace` / `dtruss` | 看 read/write 阻塞点 |
| `--debug` / `--debug-file` | 官方调试输出；代理日志在 **解码前后** 打印长度与类型（不要打印 token） |

---

## 术语

| 英文 | 中文 | 说明 |
|------|------|------|
| backpressure | 背压 | 读端变慢时对写端的反向约束 |
| framing | 分帧 | 在字节流中划出消息边界 |
| NDJSON | 换行分隔 JSON | 每行一条独立 JSON |
| stream-json | 流式 JSON | 官方 print 模式的输入/输出格式 |

---

## 性能数量级（直觉）

本机管道与 UDS 常是 **微秒级** 往返；真正瓶颈多在 **JSON 序列化**、**事件批量大小** 与 **上层模型调用**。

---

## 与 12.4 协议衔接

分帧之上才谈得上「一条消息是什么」：12.4 会把它拆成 **控制面 HTTP、事件上传、子会话 stream-json、stdin 控制消息** 四类消息面。

---

## 常见问答

**问**：能用 gRPC 吗？  
**答**：自建服务可以；但 Claude Code 官方公开的程序化接口是 `stream-json`（官方 `headless` / `cli-reference`），Remote Control 的云端协议细节未公开。gRPC 不在官方公开接口之列，教程里若出现只能算教学示意。

---

## 实战题

设计 **最大消息大小** 为 8MB 时，如何在解码前 **拒绝** 恶意前缀长度攻击？

---

## 教学示意（非源码）：长度前缀读取

```typescript
// 教学示意（非源码）：长度前缀协议的最小读取器
async function readExact(rs: NodeJS.ReadableStream, n: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let got = 0;
  while (got < n) {
    const buf = await readChunk(rs, n - got); // readChunk 为示意辅助函数
    if (!buf) throw new Error('EOF');
    chunks.push(buf);
    got += buf.length;
  }
  return Buffer.concat(chunks, n);
}

// 先读 4 字节长度并检查上限，再读取 payload —— 不要先分配再校验
const declared = (await readExact(rs, 4)).readUInt32BE(0);
if (declared > 8 * 1024 * 1024) throw new Error('message too large');
const payload = await readExact(rs, declared);
```

---

## 清单：选择传输前的问题

- [ ] 是否 **仅本机进程间**？  
- [ ] 是否需要 **多客户端**？  
- [ ] 是否需要 **双向同时** 高频？  
- [ ] **断线后** 是否需要重放/去重（序列号与 ACK）？  
- [ ] **防火墙/代理** 是否限制长连接？

---

## 结语

理解 IPC 像理解 **Bridge 的地基**：协议是 **钢筋**，传输是 **地基土质**。在 Claude Code 里，子会话的「地基」是 NDJSON 管道，Remote Control 的「地基」是带序列号与重放的云端连接。

---

**上一节**：[12.1 总览](./index.md) · **下一节**：[12.3 bridgeMain 主循环](./03-bridge-main.md)
