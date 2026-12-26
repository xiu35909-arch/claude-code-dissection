# 12.4 消息协议：控制面 HTTP、事件上传与 stream-json

> **路径**：`docs/part12-bridge/04-protocol.md`  
> **系列**：拆解 Claude Code · 第 12 篇

> **本节口径**：官方公开的是 `stream-json` 的输入/输出格式（`claude -p --input-format stream-json --output-format stream-json --verbose --replay-user-messages`）；**Remote Control 的云端协议细节没有官方文档**。本节所写的 HTTP 路径、字段名与事件上传机制，来自社区对 v2.1.88 快照 `src/bridge` 与 `cli/transports` 的还原，**未经官方确认**。原书「JSON-RPC 2.0 风格三类消息 + 40xx/41xx 错误码 + 能力协商」是教学化的设计模型，不是已证实的 Bridge 协议；本节把它保留在「对比」位置。

---

## 学习目标

完成本节学习后，你应该能够：

1. **区分** Bridge 的四类消息面：**控制面 HTTP**、**事件上传**、**子会话 stream-json**、**stdin 控制消息**。
2. **解释** `id` 关联在通用请求/响应模型里的作用，以及它为什么 **不是** `src/bridge` 的协议形态。
3. **列举** 事件上传的可靠性要素：序列号、`from_sequence_num` / `Last-Event-ID`、delivery ACK、`worker_epoch` fencing。
4. **设计** 版本演进：向后兼容加可选字段、版本后缀、特性开关。

---

## 生活类比：挂号单、化验单与回执

- 通用 **请求 / 响应** 像 **寄快递**：你拿到 **单号 `id`**，签收时必须带回同一单号——这是教学模型里的 `id` 关联。
- Bridge 的 **控制面 HTTP** 更像 **预约挂号**：一次短连接问「有没有新号（poll）」，拿到后「确认接诊（ack）」。
- **事件上传** 像 **化验单回传**：每张单子有编号（序列号），对方签收（delivery ACK）；断网后可以按「我收到的最后编号」补传。
- **子会话 stream-json** 像 **诊室里的对讲机**：逐行 JSON、按序说话，问一句回一句。

---

## 不是 JSON-RPC：四类消息面

社区对 v2.1.88 快照的还原把消息面分成四类：

```mermaid
flowchart TB
  UI["claude.ai / 手机"] -->|"1. 控制面 HTTP：poll / ack / heartbeat"| CP["云端控制面"]
  CP -->|"2. 事件上传：seq + ACK + epoch fencing"| BM["本机守护进程 bridgeMain"]
  BM -->|"3. 子会话 stream-json：stdin / stdout NDJSON"| CH["子进程 claude --print"]
  BM -->|"4. stdin 控制消息：update_environment_variables"| CH
```

| 消息面 | 方向 | 承载 | 关键字段 / 机制 | 证据等级 |
|--------|------|------|------------------|----------|
| **1. 控制面 HTTP** | 守护进程 ↔ 云端 | HTTPS | v1：`/v1/environments/bridge` 的 poll / ack / heartbeat；v2：`POST /v1/code/sessions` → `POST /v1/code/sessions/{id}/bridge`，返回 `{worker_jwt, expires_in, api_base_url, worker_epoch}` | 社区还原 |
| **2. 事件上传** | 守护进程 → 云端 | HTTPS POST（SSE / Hybrid / WS 写路径） | 序列号、`from_sequence_num` / `Last-Event-ID`、`text_delta` full-so-far 合并、delivery ACK、`worker_epoch` fencing；409 触发 `onEpochMismatch` | 社区还原 |
| **3. 子会话 stream-json** | 守护进程 ↔ 子进程 | stdio NDJSON | `--input-format stream-json`、`--output-format stream-json --verbose`、`--replay-user-messages`；输出含 `system/init`（带 `mcp_server_errors`）等事件 | 官方可观察 + 社区还原细节 |
| **4. stdin 控制消息** | 守护进程 → 子进程 | stdin NDJSON | `update_environment_variables`：把轮换后的 token 推给运行中的子进程 | 社区还原 |

> 所以本节的原题「消息协议：JSON-RPC 风格的请求、响应与通知」应理解为 **通用教学模型**：它帮助理解请求-响应关联，但 `src/bridge` 的真实消息面是上面四类。

---

## 三类消息（通用教学模型）

```mermaid
flowchart LR
  subgraph req["请求"]
    R1["id（必填或可选策略）"]
    R2["method"]
    R3["params"]
  end
  subgraph res["响应"]
    S1["id 与请求一致"]
    S2["result 或 error"]
  end
  subgraph notif["通知"]
    N1["无 result 通道"]
    N2["method 事件名"]
  end
  R1 -->|"按 id 关联"| S1
  R2 -->|"决定返回 result 还是 error"| S2
  R3 -.->|"形状受 method 约束"| S2
  N2 -.->|"无回执，不等响应"| N1
```

| 类型 | 是否有 `id` | 是否期待对端回包 |
|------|-------------|------------------|
| 请求 | **有**（推荐） | 是 |
| 响应 | **同请求 id** | 否（本身是回包） |
| 通知 | **无** 或约定忽略 | 否 |

> 提醒：在 Remote Control 的真实消息面里，没有这样一张「request / response / notification」总表；`id` 关联只是理解 `--replay-user-messages` 的 acknowledge 语义与 Agent SDK 请求-响应时的通用工具。

---

## 为什么不是 JSON-RPC 2.0

| 维度 | JSON-RPC 2.0（教学模型） | Bridge 的实际选择（社区还原 + 官方） |
|------|---------------------------|----------------------------------------|
| 传输 | 任意，常配 stdio / TCP | 控制面与事件走 HTTPS；子会话走 NDJSON stdio |
| 关联 | `id` + `method` + `params` | 控制面靠 HTTP 请求本身；事件靠 **序列号**；子会话靠 **消息顺序** 与 `--replay-user-messages` |
| 错误 | `code` / `message` / `data` | HTTP 状态码（401 / 403 / 409）；子会话内是 JSON 事件里的错误字段 |
| 版本 | 无（或靠 method 后缀） | work 解码结果与 `worker_epoch`、环境变量开关（12.7） |
| 推 / 拉 | 请求-响应为主 | 守护进程主动 poll + 长连接下行事件 |

---

## 设计示意（非源码）：类型判别（对比用）

下面是一套通用的 RPC 风格类型，**不是** `src/bridge` 的导出类型：

```typescript
// 教学示意（非源码）：仅用于理解通用请求-响应关联
type RpcRequest = {
  type: 'request';
  id: string;
  method: string;
  params?: unknown;
};

type RpcResponse = {
  type: 'response';
  id: string;
  result?: unknown;
  error?: RpcError;
};

type RpcNotification = {
  type: 'notification';
  method: string;
  params?: unknown;
};

type RpcError = { code: number; message: string; data?: unknown };
```

---

## 错误语义：HTTP 状态码与 epoch

原书的 `40xx` / `41xx` / `42xx` / `43xx` 分区与 `40101–40103` 是教学设计，不是真实错误码表。社区还原里更常见的是 **HTTP 状态码 + epoch 判定**：

| 信号 | 含义（社区还原） | 处理策略 |
|------|------------------|----------|
| **401** | token 过期或无效 | 先用 `decodeJwtExpiry()` 判断是过期还是瞬时故障；过期则触发刷新（12.5） |
| **403** | 权限 / 订阅 / 资格问题 | 检查 Remote Control 所需订阅登录；必要时重新登录 |
| **409** | `worker_epoch` 过期（被更新的 worker 取代） | 触发 `onEpochMismatch()`（社区还原的默认行为是 `process.exit(1)`），重新取 token 建连 |
| 5xx / 网络错误 | 瞬时故障 | 退避重试；事件按序列号补传 |

> 通用原则仍然成立：**错误要稳定、可机读、可文档化**，只是不要把这套教学码表当成官方协议。

---

## 初始化与能力信息

- 子会话一侧：官方 `stream-json` 的输出里有 `system/init` 这类初始化事件（例如 MCP 文档提到 `system/init` 的 `mcp_server_errors` 字段），用来告诉下游本次运行的模型、工具与 MCP 状态。
- 控制面一侧：社区还原里没有独立的「capability handshake」；能力差异主要由 **v1 / v2 接口**、环境变量开关（12.7）与 `worker_epoch` 体现。
- 原书的 `maxMessageBytes = 8192`、`supportsProgress` 等字段为 **教学虚构**，与 02 的 8MB 实战题也不一致；请不要把它们当作协议常量。

---

## 版本演进策略

| 策略 | 说明 | 例 |
|------|------|----|
| **向后兼容** 加可选字段 | 首选 | 事件里新增可选字段；旧端忽略 |
| **版本后缀** | 大改才用 | `foo.v2` / 新接口路径（v1 → v2 的 `/v1/code/sessions/{id}/bridge`） |
| **特性开关** | 灰度与回退 | 环境变量（12.7）或服务端下发 |

---

## 与传输分帧关系

协议层假设拿到 **完整一条消息**；分帧由 **12.2 / 12.7** 负责：子会话是 NDJSON 行，云端可能是 WebSocket 帧、SSE 事件或 HTTP 批传。

---

## 安全字段放置

| 字段 | 位置 | 说明 |
|------|------|------|
| worker JWT | 控制面与传输层的 `Authorization` 头 / 握手（社区还原） | **不是**每条「RPC 消息」都带 token |
| `worker_epoch` | 事件上传与 `/worker` 调用（社区还原） | 用于 fencing，防止旧连接继续写 |
| 子会话 token | 子进程环境变量，或经 stdin `update_environment_variables`（社区还原） | 不要打印到 stdout |
| `sessionId` | work secret / `--session-id`（官方 flag 要求 UUID） | 可出现在日志中，但注意隐私 |

避免把密钥塞进 **可日志化的 method 名** 或 URL 路径。

---

## 小结

Bridge 的消息面不是一套 JSON-RPC 方言，而是 **「HTTP 控制面 + 带序列号的事件上传 + stream-json 子会话 + stdin 控制消息」** 四条通道各司其职：控制面回答「有没有活、接不接」，事件上传回答「怎么可靠地回话」，子会话回答「怎么和 Agent 有序对话」。下一节 **12.5 JWT 认证** 讲清 worker JWT 与 epoch。

---

## 自测

1. 为什么控制面可以用普通 HTTP，而事件上传必须要「序列号 + ACK」？  
2. 409 与 401 分别意味着什么？恢复策略有何不同？

---

## 与 IDE 生成代码

为自造协议建立 **联合类型 + discriminated union** 仍是好习惯（教学示意，非官方协议）：

```typescript
type Methods =
  | { method: 'ping'; params?: undefined }
  | { method: 'open'; params: { path: string } };
```

---

## 术语

| 英文 | 中文 | 说明 |
|------|------|------|
| correlation id | 关联 id | 通用请求-响应模型的关联字段（非本协议） |
| fire-and-forget | 发后即忘 | 无回执的消息 |
| from_sequence_num | 起始序列号 | 断线后续传的起点（社区还原） |
| Last-Event-ID | 最后事件 ID | 重连时告诉服务端从哪继续（社区还原） |
| fencing | 隔离令牌 | 用递增 epoch 阻止旧连接继续写（社区还原） |
| stream-json | 流式 JSON | 官方 print 模式输入/输出格式 |

---

## 调试输出注意

日志打印 **截断 params**、**脱敏 token**；事件重放时用 **序列号** 核对是否重复，不要靠肉眼比对全文。

---

## 实战题

设计 **断线重连后的事件补传**：客户端本地只保存最后确认的序列号，服务端提供按 `from_sequence_num` 拉取的能力。请写出：如何避免重复显示、如何处理服务端表示「太旧了，已截断」的返回、以及为何不能把未 ACK 的事件无限缓存。

---

## 教学示意（非源码）：id 关联等待（对比用）

```typescript
// 教学示意（非源码）：通用请求-响应关联；Bridge 的控制面/事件面不用它
const pending = new Map<string, (r: RpcResponse) => void>();

function onInbound(msg: RpcResponse) {
  const resolve = pending.get(msg.id);
  resolve?.(msg);
  pending.delete(msg.id);
}
```

---

## 与 bridgeMain

`bridgeMain` 的主循环每轮做的是 **poll → decode → capacity → ack → spawn**（12.3）；它并不 `switch (msg.kind)` 去路由 method。事件面则在子会话 stdout 与云端上传之间做转换：把 `text_delta` 做 full-so-far 合并、分配序列号、等待 ACK。

---

## 常见扩展：流式进度与增量合并

长任务不要另造 `progress` 通知：官方在 `stream-json` 上提供了 `--include-partial-messages`（输出部分流式事件）与 `--include-hook-events`（输出 hook 生命周期事件）；社区还原的云端侧则把连续 `text_delta` 合并为「截至目前的全文」再上传，减少重放时的拼装成本。

```json
{ "type": "stream_event", "event": "content_block_delta", "delta": { "type": "text_delta", "text": "…" } }
```

> 上例行仅示意 stream-json 的风格；具体字段以官方 `headless` 文档为准。

---

## 结语

协议是 **契约**；契约清晰，约 30 个文件才不会变成 30 种方言。但要先分清：哪些契约有官方文档可查，哪些只是社区还原或教学模型。

---

**上一节**：[12.3 bridgeMain 主循环](./03-bridge-main.md) · **下一节**：[12.5 JWT 认证](./05-jwt-auth.md)
