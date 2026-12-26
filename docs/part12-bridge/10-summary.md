# 12.10 总结：Bridge 全链路检查表

> **路径**：`docs/part12-bridge/10-summary.md`  
> **系列**：拆解 Claude Code · 第 12 篇

> **本节口径**：本节的「全链路」指 **Remote Control 云端桥**（社区对 v2.1.88 快照 `src/bridge` 的还原 + 官方可观察的 `claude remote-control` 行为）；**IDE 集成**（lockfile + authToken + WebSocket MCP）是另一条独立路径（12.8）。凡文件、符号、环境变量与默认值来自社区还原的，均已标注「社区还原」；官方可观察的入口已注明。原书的 `BridgeConfig`（`transport: 'stdio' | 'websocket' | 'tcp'`、`jwt: { audience, issuer }`）与 `transport/*` / `protocol/*` / `auth/*` 目录分工均为虚构，已替换为真实文件地图。

---

## 学习目标

完成本节学习后，你应该能够：

1. **复述** Remote Control 的 **端到端链路**：claude.ai / 手机 → 云端控制面（work）→ 本机守护进程 `bridgeMain.runBridgeLoop` → `sessionRunner` 子进程 → 事件上传 / ACK。
2. **使用** 检查表 **自检** 实现或阅读源码时的遗漏点，并区分「官方可观察」「社区还原」「教学示意」。
3. **说出** 社区还原中 `src/bridge` 约 30 个文件的职责分工（文件 → 职责 → 关键符号）。
4. **关联** 第 11 篇终端 UI 与第 13 篇状态管理：同一会话在不同前端与持久化层的衔接。

---

## 生活类比：收工前的安检清单

飞行员 **降落前** 有 **检查表**，不按表走 **容易漏襟翼**。Bridge 交付也同理：**顺序（capacity → ack）、凭证（worker JWT → epoch）、可靠（seq → ACK → 重放）、清理（stopWork → worktree）** 一条条勾掉，才能 **长期飞行**。

---

## 全链路一张图

```mermaid
flowchart TB
  subgraph remote["claude.ai / 手机 / 浏览器"]
    UI["界面"]
  end
  subgraph cloud["云端控制面"]
    WQ["work 队列"]
    EV["事件存储与 ACK"]
  end
  subgraph daemon["本机：claude remote-control 守护进程（社区还原）"]
    BM["bridgeMain.ts · runBridgeLoop()"]
    WS["workSecret.ts · decodeWorkSecret()"]
    CAP["capacityWake.ts · 容量检查（32 上限）"]
    JWT["jwtUtils.ts · worker_jwt + epoch"]
    TR["传输：WebSocket / Hybrid / SSE+CCR"]
    SR["sessionRunner.ts · createSessionSpawner()"]
    MSG["bridgeMessaging.ts · BoundedUUIDSet + FlushGate"]
  end
  subgraph child["子进程会话"]
    CH["claude --print --input-format stream-json"]
  end
  UI <-->|"HTTPS / WSS"| cloud
  WQ -->|"poll"| BM
  BM --> WS --> CAP -->|"ack"| WQ
  BM --> JWT --> TR
  BM --> SR --> CH
  CH -->|"stdout NDJSON"| SR
  SR --> MSG --> TR -->|"事件：seq + epoch"| EV
  EV -->|"delivery ACK"| MSG
  EV --> UI
```

**IDE 集成是另一条独立路径**（12.8）：IDE 扩展/插件写 `~/.claude/ide/<port>.lock` → CLI 用 `/ide` 或 `--ide` 扫描并校验 → 通过本地 WebSocket MCP（带 authToken）调用 IDE 能力。

```mermaid
flowchart LR
  subgraph review["回归检查"]
    T1["1. 分帧不粘包 / stream-json 可解码"]
    T2["2. ack 前已做容量检查"]
    T3["3. token 刷新后 epoch 与 transport 一致"]
    T4["4. 会话结束：stopWork + worktree 清理"]
    T5["5. 日志不含 token / lockfile 不泄露"]
  end
  G["发布门禁"]
  T1 --> G
  T2 --> G
  T3 --> G
  T4 --> G
  T5 --> G
```

---

## 真实文件地图（约 30 个文件，社区统计口径）

> 下表文件名与职责来自社区对 v2.1.88 快照的还原，**未经官方确认**；`src/bridge/` 是扁平目录，不是 `transport/*`、`protocol/*` 之类的分层目录。

| 文件（社区还原） | 职责 | 关键符号 / 行为 |
|------------------|------|-----------------|
| `bridgeMain.ts` | 守护进程入口与主循环 | `runBridgeLoop()`：poll → decode → 容量 → ack → spawn |
| `workSecret.ts` | 解码 work 凭据 | `decodeWorkSecret()` |
| `capacityWake.ts` | 容量等待与唤醒 | 满 32 会话时等空位，避免先 ack |
| `codeSessionApi.ts` | v2 code sessions / bridge 接口封装 | `POST /v1/code/sessions/{id}/bridge` → `{worker_jwt, expires_in, api_base_url, worker_epoch}` |
| `sessionRunner.ts` | 拉起并管理子进程会话 | `createSessionSpawner()`、活动环、`can_use_tool` |
| `bridgePermissionCallbacks.ts` | 子会话权限请求回调 | 把权限请求交回守护进程 / 云端 |
| `bridgeMessaging.ts` | 消息缓冲与去重 | `BoundedUUIDSet`（默认 2000）、`recentPostedUUIDs` / `recentInboundUUIDs` |
| `flushGate.ts` | 换 token / 关闭前排空在途事件 | `FlushGate` |
| `jwtUtils.ts` | worker JWT 刷新与过期解析 | `createTokenRefreshScheduler()`、`decodeJwtExpiry()` |
| `bridgePointer.ts` | 会话/指针信息（用途社区未详述） | — |
| `trustedDevice.ts` | 可信设备判定 | — |
| `bridgeEnabled.ts` | 功能启用判定 | — |
| `types.ts` | 公共类型 | — |
| `replBridge.ts`、`remoteBridgeCore.ts` | REPL 侧桥的 v1 / v2 实现 | `useReplBridge → initReplBridge → replBridge(v1) / remoteBridgeCore(v2)` |
| `initReplBridge.ts`、`replBridgeTransport.ts` | 初始化与 REPL 侧传输 | — |
| `inboundMessages.ts`、`inboundAttachments.ts` | 入站消息与附件处理 | — |
| `sessionIdCompat.ts` | 会话 id 兼容映射 | — |

**相关但不在 `src/bridge/` 的文件**（社区还原）：`cli/transports/transportUtils.ts`（按环境变量选 WebSocket / Hybrid / SSE+CCR 传输）。

---

## 检查表：安全

| 项 | 通过标准 |
|----|----------|
| 登录前提 | Remote Control 需要 claude.ai 订阅登录；`setup-token` 的 token 不能建立 Remote Control 会话 |
| worker JWT | 到期前提前刷新（社区还原：提前 5 分钟）；失败要区分 401 与瞬时错误 |
| epoch fencing | 请求与事件上传携带 `worker_epoch`；收到 409 按 `onEpochMismatch` 处理，不双写 |
| 传输 | 到云端走 HTTPS / WSS；不要自建明文 TCP 或对生产流量做中间人 |
| 日志脱敏 | 无裸 token；只打长度 / 截断 hash / epoch |
| IDE lockfile | `~/.claude/ide/<port>.lock` 含 authToken：权限收紧、校验 pid 存活、清理陈旧文件 |
| 开关来源 | 把 `CLAUDE_CODE_USE_CCR_V2` 等标为社区还原，不冒充官方 env |

---

## 检查表：正确性

| 项 | 通过标准 |
|----|----------|
| **顺序** | 容量检查在 `ackWork` 之前；满容量时不 ack，等空位 |
| **事件可靠** | 每个事件有序列号；上传后等 delivery ACK；断线用 `from_sequence_num` / `Last-Event-ID` / `X-Last-Request-Id` 续传 |
| **去重与回声** | `recentPostedUUIDs` 抑制回声、`recentInboundUUIDs` 去重；两者都有界 |
| **换 token** | `FlushGate` 排空 → 重建 transport（带 `initialSequenceNum`）→ 旧连接废弃 |
| **子会话协议** | `--input-format stream-json`、`--output-format stream-json`（配 `--verbose`）、`--replay-user-messages`、`--session-id` |
| **收尾** | 子进程退出 → `stopWork`；worktree 模式清理工作树，失败时记录 `kept: <path>` |
| **IDE 发现** | 校验 pid / 祖先进程；`CLAUDE_CODE_SSE_PORT` → 端口匹配 → cwd 匹配 `workspaceFolders`（社区还原） |

---

## 检查表：性能与资源

| 项 | 通过标准 |
|----|----------|
| 背压 | 慢消费者 **不无限缓冲**；事件上传用批量队列且有上限 |
| 会话上限 | 满 32（社区口径）时等待或拒绝策略明确，不丢 work |
| 有界集合 | 去重集合有上限（2000 / 50）；淘汰速率可观测 |
| 重放缓冲 | WebSocketTransport 的 1000 条环形缓冲够覆盖一次典型断线 |
| 大 payload | 事件合并（`text_delta` full-so-far）或分块，不一次 `JSON.stringify` 整个会话 |

---

## 检查表：可观测性

| 入口 / 字段 | 通过标准 |
|-------------|----------|
| `~/.claude/child-logs/` | 官方：`claude remote-control` 子会话日志；按会话可查 |
| `--debug` / `--debug-file` | 官方调试入口；需要时按类别过滤（如 `--debug='mcp,startup'`） |
| `claude doctor` | 官方：包含 Remote Control 资格诊断 |
| work id / session id / epoch / seq | 日志里能串起「云端任务 → 本机子进程 → 上传事件」 |
| `/ide` | 官方：查看 IDE 集成状态 |

---

## 与第 11 篇关系小结

第 11 篇讲终端里的字符画布；第 12 篇讲同一会话如何出现在远端界面（claude.ai / 手机）或 IDE 原生 UI 里。两者是「同一引擎、不同前端」的关系，详细对照表见 [12.1 总览](./index.md) 的「与第 11 篇终端 UI 的关系」一节（其中「IDE 同步主题」一说已删除；官方可查的是 Remote Control 连接时 `/color` 会同步到 claude.ai/code）。

---

## 阅读顺序建议

与章节顺序一致，一条主线读下来即可：

1. `index.md`（12.1 口径）  
2. `02-ipc.md`（12.2 分帧与背压）  
3. `03-bridge-main.md`（12.3 `runBridgeLoop`）  
4. `04-protocol.md`（12.4 四类消息面）  
5. `05-jwt-auth.md`（12.5 worker JWT 与 epoch）  
6. `06-session-runner.md`（12.6 子进程与 worktree）  
7. `07-transport.md`（12.7 三种传输）  
8. `08-ide-integration.md`（12.8 IDE 集成，独立路径）  
9. `09-bounded-uuid-set.md`（12.9 有界去重）  
10. `10-summary.md`（本节）

---

## 设计示意（非源码）：启动配置校验与真实开关

原书的 `BridgeConfig` 校验（`!c.jwt` 对对象恒假）永远不会触发，且 `transport` 三选一是虚构的。下面给出一个 **可用的教学校验**（非源码），以及 **真实可查** 的命令 / 开关：

```typescript
// 教学示意（非源码）：最小可用的配置校验
type BridgeConfig = {
  mode: 'server' | 'repl';
  maxSessions: number;  // 社区还原：SPAWN_SESSIONS_DEFAULT = 32
  worktree: boolean;
};

function assertBridgeConfig(c: BridgeConfig) {
  if (c.mode !== 'server' && c.mode !== 'repl') throw new Error('invalid mode');
  if (!Number.isInteger(c.maxSessions) || c.maxSessions <= 0) {
    throw new Error('maxSessions must be a positive integer');
  }
}
```

| 入口 / 开关 | 性质 | 说明 |
|-------------|------|------|
| `claude remote-control [--name "My Project"]`（`claude rc`） | 官方 | 启动 Remote Control 服务器（server mode）；停止后可恢复其服务过的会话 |
| `claude --remote-control` / `--rc` | 官方 | 在交互式会话里启用 Remote Control |
| `/remote-control`（`/rc`） | 官方 | 把当前会话交给 Remote Control |
| `--remote-control-session-name-prefix <prefix>`、`CLAUDE_REMOTE_CONTROL_SESSION_NAME_PREFIX` | 官方 | 未显式命名时的会话名前缀（默认主机名） |
| `CLAUDE_CODE_BRIDGE_SESSION_ID` | 官方 | v2.1.199+：本地会话有活跃 Remote Control 连接时设置的会话 ID |
| `CLAUDE_CODE_REMOTE` | 官方 | 在远程 web 环境为 `"true"`，本地 CLI 不设置 |
| `CLAUDE_CODE_USE_CCR_V2`、`CLAUDE_CODE_POST_FOR_SESSION_INGRESS_V2` | 社区还原 | 选择 SSE/CCR 或 Hybrid 传输（12.7） |
| `CLAUDE_CODE_SESSION_ACCESS_TOKEN` | 社区还原 | 注入子会话的环境变量 token（12.6） |

---

## 常见反模式

| 反模式 | 后果 |
|--------|------|
| 业务逻辑塞进 Transport | 不可测试 |
| 全局单会话 | 多窗口 / 多任务 **串线** |
| 无限缓存 uuid | **内存泄漏** |
| 日志打印帧全文 | **密钥与隐私泄露** |
| 先 ack 再查容量 | 溢出 work **永久丢失** |
| 换 token 不重建 transport | 旧连接心跳很快 409 |
| 用有界集合当会话表 | 活跃会话被误淘汰，无法收尾 |

---

## 本篇一句提纲

**Bridge ≈ Remote Control 云端桥：work 轮询与确认 + worker JWT / epoch + 子进程会话 + 序列号事件上传 + 有界去重；IDE 集成是另一套 lockfile + authToken + WebSocket MCP。**

---

## 自测总复习

1. 画出 **一条 work 的生命周期**：从云端 poll 到本机子进程退出、`stopWork`、worktree 清理。  
2. 解释 **401 / 403 / 409** 各对应哪个分支，恢复时分别要更新什么状态。  
3. `SessionRunner` 与 `BoundedUUIDSet` **各防什么**？为什么不能互相替代？  
4. 说出 Remote Control 与 IDE 集成在 **入口命令、发现方式、凭证** 上的三处差别。

---

## 术语总表

| 英文 | 中文 | 说明 |
|------|------|------|
| Bridge | 桥接 | 本篇指 `src/bridge` 相关组件（社区还原） |
| Remote Control | 远程控制 | 官方功能：`claude remote-control` / `/remote-control` |
| work / work secret | 工作项 / 工作凭据 | 社区还原：云端派发给守护进程的任务与其解码信息 |
| worker_jwt | 工作凭证 | 社区还原：`/bridge` 下发的短期 JWT |
| epoch / fencing | 纪元 / 隔离 | 社区还原：递增版本号，拒绝旧连接 |
| FlushGate | 排空闸门 | 社区还原：换 token 前等待在途事件完成 |
| stream-json | 流式 JSON | 官方 print 模式输入/输出格式（NDJSON） |
| worktree | 工作树 | 官方：`claude remote-control` 的 worktree 模式为每个会话建独立 git worktree |
| lockfile | 锁文件 | 社区还原：`~/.claude/ide/<port>.lock` |
| authToken | 认证令牌 | 社区还原：IDE 本地 WebSocket 连接凭证 |
| MCP | Model Context Protocol | IDE 向 CLI 暴露能力的协议 |

---

## 团队落地建议

| 角色 | 关注点 |
|------|--------|
| 后端 / CLI | work 顺序、token 刷新、epoch、事件 ACK |
| 扩展开发 | lockfile、authToken、IDE MCP 能力、UX 映射 |
| SRE | HTTPS/WSS、`child-logs/` 留存与脱敏、订阅与登录排障 |

---

## 与系列其他篇的接口

| 系列篇 | 接口 |
|--------|------|
| [第 7 篇 权限](../part07-permissions/index.md) | 子会话权限请求（`can_use_tool` / `--permission-prompt-tool`）；Remote Control 下 hook 仍可拦截 |
| [第 10 篇 多 Agent](../part10-multi-agent/index.md) | 会话内再用 `Agent` 工具派生子代理 |
| [第 13 篇 状态管理](../part13-state-management/index.md) | 会话状态、transcript 与持久化（下一步） |
| [第 14 篇 服务与集成](../part14-services/index.md) | MCP、LSP 与 IDE servers |
| [第 16 篇 Hooks / Skills / Plugins](../part16-hooks-skills-plugins/index.md) | 权限拦截与工具服务如何接入 |
| [第 18 篇 遥测与生命周期](../part18-telemetry-lifecycle/index.md) | 子进程清理、会话日志与排障 |

---

## 附录：最小可行演示（教学 mock）

> 下面用 **Node 内置 `http`** 起一个 mock 控制面，演示「poll → ack」的最小闭环。**路径与字段是教学示意（参考社区还原的 v1 路径风格），不是官方 API 契约**，不要据此对接真实服务。

```typescript
// 教学示意（非源码）：mock 控制面，演示 poll → ack
import { createServer } from 'node:http';

const queue = [{ id: 'w1', sessionId: '550e8400-e29b-41d4-a716-446655440000' }];
const acked = new Set<string>();
const capacity = 1;
let active = 0;

createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/v1/environments/bridge/poll') {
    const work = active < capacity ? (queue.shift() ?? null) : null;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(work));
    return;
  }
  if (req.method === 'POST' && req.url === '/v1/environments/bridge/ack') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const { id } = JSON.parse(body) as { id: string };
      acked.add(id);
      active += 1;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ ok: true, acked: [...acked] }));
    });
    return;
  }
  res.statusCode = 404;
  res.end();
}).listen(8787, () => console.log('mock bridge on http://127.0.0.1:8787'));
```

先在终端 1 启动 mock：

```bash
node mock-bridge.mjs
```

再在终端 2 里 poll 拿到 work；在容量未满时再 ack：

```bash
curl -s -X POST http://127.0.0.1:8787/v1/environments/bridge/poll
curl -s -X POST http://127.0.0.1:8787/v1/environments/bridge/ack \
  -H 'content-type: application/json' -d '{"id":"w1"}'
```

> 真实的 `claude remote-control` 还涉及登录、HTTPS 证书、`worker_jwt`、事件上传等；这个 mock 只帮你确认「先看容量、再 ack」的顺序。

---

## 下一步学习

本篇讲的是 **远程控制与桥接**。下一站进入 **第 13 篇 状态管理**（[part13-state-management](../part13-state-management/index.md)）：会话的 transcript 如何落成 `<session-uuid>.jsonl`、状态如何持久化与迁移；之后可看 **第 14 篇 服务与集成**（[part14-services](../part14-services/index.md)）补齐 MCP / LSP / 认证。

---

## 质量门禁建议

- [ ] 对 `stream-json` 与事件上传输出做 **Schema CI 校验**  
- [ ] **模糊测试** 解码器（坏行、超长行、非法 JSON）  
- [ ] **渗透**：伪造 token / 过期 token / 旧 epoch（409）、目录穿越（IDE 侧）  
- [ ] **断线与重放**：注入重复投递、乱序序列号、半关连接  
- [ ] **清理**：并发到上限后批量终止，确认无残留 worktree 与子进程  

---

## 致谢读者

若你 **逐篇读到 12.10**，已经能分清哪些是官方可观察、哪些是社区还原、哪些只是教学模型；剩下的是在具体版本里对号入座文件名。

---

## 结语

Bridge 把 Claude Code 从 **终端单形态** 扩展到 **远程与多前端**。掌握 **12.2–12.7** 即可 **读懂大部分故障**；**12.5 / 12.6 / 12.9** 决定 **能不能长期跑**；而 **12.8** 提醒你：IDE 集成与 Remote Control 是两条路，别把它们混成一个「Bridge」。

---

**上一节**：[12.9 BoundedUUIDSet](./09-bounded-uuid-set.md) · **下一节**：[第 13 篇 状态管理](../part13-state-management/index.md)
