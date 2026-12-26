# 第 12 篇：Bridge 桥接 · 12.1 总览：从 IDE 集成到 Remote Control

> **路径**：`docs/part12-bridge/index.md`  
> **系列**：拆解 Claude Code

> **版本与来源**：本部分关于 `src/bridge` 的架构描述，主要依据 2026-03 公开流传的 Claude Code v2.1.88 快照的社区还原与分析，**未经 Anthropic 官方确认**；涉及产品行为处（`claude remote-control`、IDE 扩展、`/ide`、stream-json 等）已按 2026-12 官方文档核对（https://code.claude.com/docs）。本书为非官方独立读本。

---

## 口径说明：Bridge、Remote Control 与 IDE 集成不是一回事

读本篇前先对齐三件事，否则很容易把三个不同层次的概念混成一个：

| 名称 | 官方可观察的部分 | 性质 |
|------|------------------|------|
| **IDE 扩展 / 插件** | VS Code 扩展、JetBrains 插件；`/ide` 管理集成并显示状态，`claude --ide` 在启动时自动连接唯一可用的 IDE | **官方功能**；本质是本机 IDE 与 CLI 之间的桥接（社区还原为 lockfile + WebSocket MCP，见 12.8） |
| **Remote Control** | `claude remote-control`（别名 `claude rc`）、`--remote-control` / `--rc`、`/remote-control`（`/rc`）；在手机或浏览器上继续本机会话，执行与文件仍留在本机 | **官方功能**；需要 claude.ai 订阅登录 |
| **Agent SDK / headless** | `claude -p --input-format stream-json --output-format stream-json --replay-user-messages` 等非交互模式 | **官方功能**；IDE 之外的另一种程序化入口 |

**社区对 v2.1.88 快照中 `src/bridge` 的还原，主要对应 Remote Control / 云端桥**：常驻的 `claude remote-control` 守护进程向云端拉取 work，再在本机用 `sessionRunner` 拉起一个个 `claude --print` 子进程干活，并把事件回传云端。

原书把 Bridge 写成「IDE ↔ CLI 的 JSON-RPC + JWT 验签 + 方法注册表」，那是一套**教学化的设计模型**：其中的消息类型、错误码、方法名与 `CLAUDE_BRIDGE_INSECURE` 一类开关，多半来自社区推演或教学虚构，**不是已证实的官方协议**。本篇保留分帧、背压、测试、有界集合、检查表等通用工程内容作为设计解读，同时在每一处标明它属于「官方可观察」「社区还原（未经官方确认）」还是「教学示意」。

---

## 学习目标

完成本节学习后，你应该能够：

1. **区分** 三条线：IDE 扩展（本地桥接）、Remote Control（`claude remote-control`）、Agent SDK / headless；说出 Bridge（`src/bridge`）在社区还原中主要对应哪一条。
2. **说出** Remote Control 解决的痛点：离开工位继续本机会话、云端派发 work、多会话并发、断线重连与 token 轮换。
3. **列举** 社区对 `src/bridge/` 约 30 个文件的分层（入口与循环、work 获取、会话 runner、传输、认证与 epoch、持久化与去重、REPL 侧）。
4. **建立** 本篇路线图：口径 → 分帧与背压 → `bridgeMain` → 消息面 → worker JWT 与 epoch → `sessionRunner` → 传输 → IDE 集成 → `BoundedUUIDSet` → 总结。

---

## 生活类比：连接本地与远端的机场廊桥

把 **Remote Control** 想成一座 **机场廊桥**：你的电脑是 **航站楼**（真正的执行、文件和工具都在这里），手机或浏览器是 **另一侧的候机厅**（界面在那边）。

- **廊桥本身** 不搬运行李——代码不在云端跑，它只让两边的人 **看见、指挥、回话**。这与在云沙箱里运行的 **cloud session** 不同。
- 廊桥要 **先确认接哪一班、有没有空登机口**（work + 容量检查），再确认接机（ack）并放行（spawn 子会话）；反过来先确认再接机，溢出的乘客就会在名单上「消失」。
- 廊桥有 **值班表版本**（`worker_epoch`）：换了班组，旧对讲机（旧连接）就该停用，避免两个班组同时指挥一架飞机。

IDE 扩展更像 **航站楼里的一段内部通道**：它连的是你本机的 CLI，而不是云端。

---

## Bridge 在系统中的位置

下图是社区对 v2.1.88 快照中 Remote Control 链路的还原（文件名与符号未经官方确认）：

```mermaid
flowchart TB
  subgraph remote["claude.ai / 手机 / 浏览器"]
    UI[网页或 App 界面]
  end
  subgraph cloud["云端控制面"]
    WORK[work 队列]
    EVT["事件存储与 ACK"]
  end
  subgraph local["本机：claude remote-control 守护进程"]
    BM["bridgeMain.ts · runBridgeLoop()"]
    SR["sessionRunner.ts · createSessionSpawner()"]
    CHILD["子进程 claude --print --input-format stream-json"]
    MSG["bridgeMessaging.ts · BoundedUUIDSet"]
    JWT["jwtUtils.ts · 刷新调度器"]
  end
  UI <-->|"HTTPS / WSS"| cloud
  cloud <-->|"poll / ack / 事件上传"| BM
  BM --> SR
  SR --> CHILD
  BM --- MSG
  BM --- JWT
```

```mermaid
sequenceDiagram
  participant UI as claude.ai / 手机
  participant CP as 云端控制面
  participant BM as bridgeMain.runBridgeLoop
  participant CH as 子进程 claude --print
  UI->>CP: 用户输入
  BM->>CP: pollForWork()
  CP-->>BM: work（含 work secret）
  BM->>BM: 容量检查（SPAWN_SESSIONS_DEFAULT = 32，社区口径）
  BM->>CP: ackWork()
  BM->>CH: spawn（stream-json）
  CP->>BM: 下行用户消息
  BM->>CH: stdin stream-json
  CH-->>BM: stdout NDJSON（活动 / can_use_tool）
  BM->>CP: 事件上传（seq + epoch）
  CP-->>BM: delivery ACK
  CP-->>UI: 显示回复
```

**IDE 集成是另一条独立路径**（详见 12.8）：

```mermaid
flowchart LR
  IDE["IDE 扩展 / 插件"] -->|"写 ~/.claude/ide/<port>.lock（含 authToken）"| LOCK["lockfile"]
  CLI["Claude Code CLI"] -->|"/ide 或 --ide 扫描 lockfile"| LOCK
  CLI <-->|"WebSocket MCP（社区还原）"| IDE
```

---

## 官方可观察的三条集成路径

| 路径 | 入口命令 / 提示 | 官方文档要点 |
|------|-----------------|--------------|
| **IDE 扩展** | `/ide`（管理集成并显示状态）、`claude --ide`（启动时若只有一个有效 IDE 则自动连接） | VS Code 扩展提供内联 diff、@ 提及、计划审阅与会话历史；JetBrains 插件在 IDE 终端里运行 Claude Code，并提供交互式 diff 与选区上下文 |
| **Remote Control** | `claude remote-control [--name "My Project"]`、`claude rc`、`claude --remote-control`、`/remote-control`（`/rc`） | 用手机或浏览器控制本机会话；执行与文件留在本机；需要 Claude 订阅登录；`claude setup-token` 生成的 token **不能**建立 Remote Control 会话 |
| **Agent SDK / headless** | `claude -p`、`--input-format stream-json`、`--output-format stream-json --verbose`、`--replay-user-messages`、`--session-id`、`--permission-prompt-tool` | 官方文档 `headless`、`cli-reference`；子进程以 NDJSON 交换消息 |

> 小提示：`claude doctor` 的只读诊断里包含 Remote Control 资格检查；`claude remote-control` 运行期间，每个会话的日志落在 `~/.claude/child-logs/`。

---

## 为何需要 Bridge？

| 没有 Remote Control / Bridge | 有 Remote Control / Bridge |
|---------------------------|----------------------------|
| 离开工位就看不到、接不上本机会话 | 手机或浏览器继续本机会话，文件与执行仍在本机 |
| 断线后事件丢失或重复显示 | 序列号 + 事件 ACK + 重放（12.4 / 12.7） |
| 多窗口/多任务会话互相串线 | `sessionRunner` 每个会话一个子进程，可选 worktree 隔离（12.6） |
| 长期有效的凭证暴露面大 | 短 TTL 的 worker JWT + 提前刷新 + epoch fencing（12.5） |
| 任意本地进程都能冒充工具服务 | IDE 侧 lockfile 校验 + authToken（12.8）；云端侧走登录与 HTTPS |

---

## 约 30 个 Bridge 相关文件：如何分层阅读

社区对 `src/bridge/` 的统计口径在 30 个上下（不同统计人数出 28–31 不等）。下表是社区还原中出现的文件名与职责，**均未经官方确认**，不同版本会增删或改名：

| 分层 | 代表文件（社区还原） | 关键符号 / 行为 |
|------|----------------------|-----------------|
| **入口与主循环** | `bridgeMain.ts`、`bridgeEnabled.ts`、`bridgePointer.ts`、`trustedDevice.ts` | `runBridgeLoop()`：poll → decode → 容量 → ack → spawn |
| **work 获取与解码** | `workSecret.ts`、`codeSessionApi.ts`、`capacityWake.ts` | `decodeWorkSecret()`、容量空位唤醒 |
| **会话执行** | `sessionRunner.ts`、`bridgePermissionCallbacks.ts` | `createSessionSpawner()`、`can_use_tool` 权限回调 |
| **传输与缓冲** | `bridgeMessaging.ts`、`flushGate.ts`、`types.ts` | `BoundedUUIDSet`、`FlushGate`、环形缓冲 |
| **认证与刷新** | `jwtUtils.ts` | `createTokenRefreshScheduler()`、`decodeJwtExpiry()` |
| **REPL 侧** | `replBridge.ts`、`remoteBridgeCore.ts`、`initReplBridge.ts`、`replBridgeTransport.ts`、`inboundMessages.ts`、`inboundAttachments.ts`、`sessionIdCompat.ts` | `useReplBridge → initReplBridge → replBridge(v1) / remoteBridgeCore(v2)` |

（文件清单来自社区分析；本节提供 **心智地图**，不替代对具体版本的核对。）

---

## 设计示意（非源码）：概念性桥接门面

下面的类型只是帮助理解「两侧各管什么」，不是任何真实导出接口：

```typescript
// 设计示意（非源码）：Remote Control 桥的两侧职责
type BridgeDaemon = {
  pollWork(): Promise<Work | null>;
  ackWork(work: Work): Promise<void>;
  spawnSession(secret: WorkSecret): Promise<SessionHandle>;
  stopWork(workId: string): Promise<void>;
};

type ReplBridge = {
  connect(): Promise<void>;                      // 交互式会话里 /remote-control 时启用
  attachLocalSession(sessionId: string): Promise<void>;
  close(): Promise<void>;
};
```

---

## 与第 11 篇终端 UI 的关系

| 终端 UI（第 11 篇） | Bridge 相关（第 12 篇） |
|----------------------|--------------------------|
| stdout 字符画布 | 远端界面（claude.ai / 手机）或 IDE 原生 UI 展示同一会话 |
| 键盘、鼠标、粘贴 | 远端输入经控制面转给本机子会话的 stdin |
| 终端主题与配色 | 官方：Remote Control 连接时 `/color` 的颜色会同步到 claude.ai/code；原书「可从 IDE 同步主题」未找到出处 |

---

## 安全心智

| 话题 | 要点 | 证据等级 |
|------|------|----------|
| worker JWT | 短有效期，到期前提前刷新（社区还原为提前 5 分钟） | 社区还原 |
| worker epoch | 每次换 token 递增；409 表示被更新的 epoch 取代，旧连接应退出 | 社区还原 |
| 传输 | 到云端走 HTTPS / WSS；本机子会话走 stdio 管道 | 官方 + 通识 |
| 日志 | 永不打印 token 原文，只打截断 hash 或长度 | 安全通识 |
| IDE lockfile | 含 authToken，注意文件权限、pid 存活校验与陈旧文件清理 | 社区还原 |

---

## 本篇目录

| 小节 | 文件 | 主题 |
|------|------|------|
| 12.2 | `02-ipc.md` | 跨进程通信基础：NDJSON 分帧、WebSocket 帧与背压 |
| 12.3 | `03-bridge-main.md` | `bridgeMain` 主循环：轮询、解码、容量检查与派发 |
| 12.4 | `04-protocol.md` | 消息面：控制面 HTTP、事件上传与 stream-json |
| 12.5 | `05-jwt-auth.md` | worker JWT：提前刷新、epoch fencing 与错误分支 |
| 12.6 | `06-session-runner.md` | `sessionRunner`：子进程会话、worktree 隔离与并发上限 |
| 12.7 | `07-transport.md` | 传输层：WebSocket、SSE/CCR 与 Hybrid |
| 12.8 | `08-ide-integration.md` | IDE 集成：lockfile 发现、authToken 与 WebSocket MCP |
| 12.9 | `09-bounded-uuid-set.md` | `BoundedUUIDSet`：回声抑制与重投递去重 |
| 12.10 | `10-summary.md` | 总结：全链路检查表与文件地图 |

---

## 常见误解

| 误解 | 澄清 |
|------|------|
| Bridge 就是 IDE 集成通道 | **不是**。IDE 集成是 lockfile + authToken + WebSocket MCP；社区还原的 `src/bridge` 主要对应 Remote Control 云端桥 |
| Remote Control 就是 MCP 远程传输 | **不同层次**。Remote Control 是「远端界面控制本机会话」；MCP 是工具/服务器协议，二者可同时在用 |
| Bridge 负责代码补全或 LSP | 不负责。LSP 属于语言服务与 IDE 能力（见第 14 篇），与 Bridge 无关 |
| Bridge 等于 LSP | 不同协议与目标；新版理解应为「Remote Control ≠ MCP ≠ IDE 集成」 |
| 有 Remote Control 就在云端运行 | **不是**。执行与文件留在本机；云端沙箱里跑的是 cloud session |
| 有 Bridge 就不要终端 UI | 很多用户只用终端；Remote Control / IDE 都是同一引擎的其他前端 |

---

## 小结

**Bridge** 在官方可观察的层面是 **Remote Control**（把本地会话接到手机/浏览器）与 **IDE 扩展**（把本机 CLI 接到编辑器）两条线；社区还原的 `src/bridge` 主要描绘了前者：靠 **work 轮询与 ack** 接单，靠 **worker JWT + epoch** 验身，靠 **`sessionRunner`** 拉起子进程，靠 **传输与序列号** 回传事件。下一节 **12.2** 先夯实 **分帧与背压** 这些对所有流式通道都成立的基础。

---

## 自测

1. 画出一次「手机发消息 → 本机执行 → 回显」的往返箭头图，标出 poll、ack、spawn、事件 ACK 各在哪一步。  
2. 说出 Remote Control 与 IDE 集成的两处差别（入口命令、发现/认证方式各一）。

---

## 延伸阅读建议

先读 **12.2**（分帧）与 **12.4**（消息面），再读 **12.3**（`bridgeMain`），可最快建立「一条 work 从云端到子进程再回来」的全景；想先看产品面，可直接跳到 **12.8**（IDE 集成）。

---

## 术语表

| 英文 | 中文 | 说明 |
|------|------|------|
| Remote Control | 远程控制 | 官方功能：从手机/浏览器继续本机会话 |
| work | 工作项 | 社区还原中云端派给本机守护进程的一次任务 |
| worker JWT | 工作凭证 | 社区还原中 `/bridge` 下发的短期令牌 |
| epoch | 纪元 / 版本号 | 社区还原中每次换 token 递增，用于 fencing |
| stream-json | 流式 JSON | 官方的 print 模式输入/输出格式（NDJSON） |
| lockfile | 锁文件 | 社区还原中 IDE 写入 `~/.claude/ide/<port>.lock` 供 CLI 发现 |

---

## 运维视角

| 场景 | 提示 |
|------|------|
| CI 无 IDE | 不需要 Bridge；用 `claude -p` / SDK 或 `--output-format json` |
| 远程开发（Remote SSH） | 执行应发生在文件所在的一端；Remote Control 需要能登录 claude.ai 的订阅 |
| 排障 | `claude doctor` 看 Remote Control 资格；`--debug` / `--debug-file` 看日志；远程会话日志在 `~/.claude/child-logs/` |
| 审计 | 把 `~/.claude/ide/*.lock` 与 `~/.claude/child-logs/` 当作敏感目录对待 |

---

## 与多 Agent（第 10 篇）的边界

**`sessionRunner`** 管的是 **Remote Control 会话 ↔ 本机子进程** 的一对一映射（一个远程会话对应一个 `claude --print` 子进程）；**多 Agent** 则是子进程内部由 `Agent` 工具再派生子代理。二者可在 **session id** 上对齐，但职责不同。

---

## 实现清单（读者对照）

- [ ] `claude remote-control` 的启动、停止与恢复会话  
- [ ] work 的 **先容量检查、后 ack** 顺序  
- [ ] `worker_jwt` 提前刷新与 **epoch** 校验  
- [ ] 事件的 **序列号 + ACK + 重放** 路径  
- [ ] 子进程退出时 **flush 事件、清理 worktree、`stopWork`**

---

## 质量属性

| 属性 | Bridge 相关手段 |
|------|-----------------|
| 可靠 | 序列号、重投递去重、断线重放、FlushGate 排空 |
| 性能 | 批量事件上传、有界环形缓冲、会话数量上限 |
| 可观测 | `child-logs/`、`--debug`、结构化日志（work id / session id / epoch / seq） |

---

## 结语

把 Bridge 想成 **同一条 Agent 引擎的「远程前厅」**：终端用户看到 **字符画布**，IDE 用户看到 **编辑器原生体验**，手机用户看到 **网页或 App**——**同一核心，多个前端**；而连接它们的，是 work 队列、短期凭证与子进程会话这几样朴素但讲究顺序的工程件。

---

**下一节**：[12.2 跨进程通信基础](./02-ipc.md)
