# 12.9 BoundedUUIDSet：回声抑制与重投递去重

> **路径**：`docs/part12-bridge/09-bounded-uuid-set.md`  
> **系列**：拆解 Claude Code · 第 12 篇

> **本节口径**：社区对 v2.1.88 快照 `src/bridge/bridgeMessaging.ts` 的还原认为：其中有一个 `BoundedUUIDSet`，是 **FIFO 环形缓冲**（Set + 队列），默认容量 **2000**，实例化为 `recentPostedUUIDs`（抑制自己发出消息的回声，与无界集合 `initialMessageUUIDs` 配对）与 `recentInboundUUIDs`（传输切换后的重投递去重）；另有 `useRemoteSession` 中的 `BoundedUUIDSet(50)` 记录已发送消息 id（`sentUUIDsRef`）。**这些文件名、符号与数值均属社区还原，未经官方确认**；本节保留的 Set + 队列实现与之一致，可当作通用有界去重结构学习。原书把它写成「已处理通知 id / 防重放 jti 缓存」「被 bridgeMain 与通知子系统引用」「`bounded_set_evictions_total` 指标」，均为教学虚构。

---

## 学习目标

完成本节学习后，你应该能够：

1. **解释** 为何 Bridge 需要 **有界** 的 UUID 集合：**长时间运行** + **高频消息 id** → **Set 无限增长** 风险。
2. **描述** `BoundedUUIDSet` 的语义：`add`、`has`、**FIFO 淘汰**，以及它与 LRU、Bloom Filter 的取舍。
3. **区分** 两类用途：**回声抑制**（自己发的消息别再显示一遍）与 **重投递去重**（断线重连后同一 id 只处理一次）。
4. **关联** `sessionRunner`（12.6）：**权威会话表** 与 **短期消息去重** 是两套结构，不能互相替代。

---

## 生活类比：门禁卡回收桶

公司发卡（**UUID**）记录 **最近谁进出过门**。若只进不出，办公室堆满 **废卡盒**（**内存泄漏**）。**有界桶**策略：**最多保留最近 N 张卡复印件**——旧复印件扔掉；但 **本楼常驻员工** 的名单 **另有权威登记**（**会话表**），不能靠回收桶判断谁在楼里。

同样，**自己刚刷过的卡**（自己发出的消息）再在门口看到一次，是 **回声**，要忽略；**网络抖动导致同一张卡被重复投递**，要 **去重**。

---

## 问题场景

```mermaid
flowchart TB
  A["大量消息 UUID（自己发出的 / 收到的）"] --> B["回声抑制与重投递去重缓存"]
  B --> C["无界 Set"]
  C --> D["长期运行后内存上涨"]
```

| 场景 | 需要 Bounded？ | 社区还原中的对应 |
|------|----------------|------------------|
| **自己发出消息的回声** | 是 | `recentPostedUUIDs`（默认 2000），与无界 `initialMessageUUIDs` 配对 |
| **传输切换后的重投递** | 是 | `recentInboundUUIDs`（默认 2000） |
| **已发送 id 的短期记录** | 是（小窗口） | `useRemoteSession` 中 `BoundedUUIDSet(50)` |
| **当前会话 Map** | 用 **显式 dispose / kill** 而非盲目增长 | `sessionRunner` 的子进程表（12.6） |
| **调试日志索引** | 可落盘而非内存 | `~/.claude/child-logs/` |

---

## API 形状（示意）

```typescript
// 教学示意（非源码）：BoundedUUIDSet 对外只需三个成员
interface BoundedUUIDSetApi {
  /** 返回 true 表示本次是新加入的 id；已存在或刚被淘汰后再次加入都按实现而定 */
  add(id: string): boolean;
  has(id: string): boolean;
  readonly size: number;
}
```

> 注意「淘汰后旧 id 再来」：在 FIFO 实现里，它会被当成 **新 id** 重新加入——是否可接受取决于你的语义（见自测第 1 题）。

---

## 实现策略对比

| 策略 | 优点 | 缺点 |
|------|------|------|
| **Set + 队列（FIFO）** | 精确、实现简单、可预测 | 不刷新热度、无 TTL 过期；淘汰后旧 id 会被判为新 |
| **Map + LRU** | 可刷新热点 | 稍复杂，需要维护迭代顺序 |
| **Bloom Filter** | 省内存 | **假阳性**、难以删除 |

Bridge 的 **回声抑制** 与 **重投递去重** 若不能容忍假阳性或假阴性，优先 **精确结构**——社区还原中用的就是 Set + 队列。

---

## 设计示意（非源码）：Set + 队列（FIFO）

下面是与社区还原同构的最小实现（Set 判重 O(1)，队列按插入顺序淘汰），可直接运行：

```typescript
// 教学示意：FIFO 有界 UUID 集合；社区还原中 bridgeMessaging.ts 的同名结构默认 maxSize = 2000
class BoundedUUIDSet {
  private readonly set = new Set<string>();
  private readonly q: string[] = [];

  constructor(private readonly maxSize: number) {}

  add(id: string): boolean {
    if (this.set.has(id)) return false;
    this.set.add(id);
    this.q.push(id);
    while (this.q.length > this.maxSize) {
      const old = this.q.shift();
      if (old !== undefined) this.set.delete(old);
    }
    return true;
  }

  has(id: string): boolean {
    return this.set.has(id);
  }

  get size(): number {
    return this.set.size;
  }
}
```

> 复杂度：`add` 均摊 O(1)（`Array.shift` 在小规模下可接受；追求严格 O(1) 可用环形数组或头指针），`has` O(1)，空间 O(maxSize)。
> 工程上还可以把 `q` 换成定长数组 + 读写指针，避免大量 `shift`；但面试与阅读源码时，Set + 队列的版本最直观。

---

## 与 sessionRunner 的边界

| 结构 | 职责 |
|------|------|
| `Map<SessionId, Session>` / 子进程句柄表 | **权威活跃会话**（12.6） |
| `BoundedUUIDSet` | **短期消息去重 / 回声抑制** |

**勿用 Bounded 结构代替会话释放逻辑**：被淘汰的会话 id 不代表会话已结束；反过来，会话结束也必须显式释放。

---

## 参数选择

| 参数 | 经验直觉 |
|------|----------|
| `maxSize` | 与 **峰值消息率 × 去重窗口** 相关；要覆盖一次典型断线重连期间的重投递量 |
| 默认值 | 社区还原：消息去重实例 **2000**；`useRemoteSession` 的已发送 id 实例 **50** |
| 监控 | 淘汰速率（淘汰太快 → 窗口不够或重投递风暴）；原书的 `bounded_set_evictions_total` 是 **教学指标名**，不是真实指标 |

---

## 并发

多线程语言需要 **锁**；Node **单线程** 下 `add` / `has` 是 **同步函数**，本身是原子的，**不需要** 把批量 `add` 凑进同一 tick。

真正要小心的是 **跨 `await` 的“查—改—写”**：例如「先 `has(id)` → `await 网络` → 再 `add(id)`」的写法会让同一 id 被并发处理两次。把去重判定与状态更新放在 **同一个同步调用** 里（如 `if (!seen.add(id)) return;` 之后再 `await`），才是正确用法。

```typescript
// 教学示意：先同步占位，再异步处理
async function onMessage(msg: { id: string }) {
  if (!seen.add(msg.id)) return;   // 已见过或刚被淘汰后重入
  await handleMessage(msg);        // 之后的 await 不会破坏去重语义
}
```

---

## 小结

**BoundedUUIDSet** 是 **小工具、大收益**：防止 **边缘路径** 把 **长期进程** 拖死。在 Bridge 里，它守的是「回声」和「重投递」两条边界；最后一节 **12.10 总结** 会把全链路收成检查表。

---

## 自测

1. 队列淘汰后 **旧 id 再来** 会被如何判断？是否符合你的 **防重放 / 去重** 语义？  
2. 为何 LRU 有时优于 FIFO？在「回声抑制」场景里，FIFO 是否反而更合适？  
3. 为什么 `await` 之后再 `add` 会产生竞态？如何修？

---

## 术语

| 英文 | 中文 | 说明 |
|------|------|------|
| eviction | 淘汰 | 超出容量时丢弃最旧条目 |
| FIFO | 先进先出 | 按插入顺序淘汰 |
| LRU | 最近最少使用 | 按最近访问顺序淘汰 |
| echo suppression | 回声抑制 | 不把自己发出的消息再当新消息显示 |
| redelivery | 重投递 | 断线重连后服务端重发的事件 |

---

## 测试用例

- `maxSize=3`，依次 `add` `a b c d` 后 `has(a)` 期望为 `false`、`has(d)` 为 `true`。  
- `add` 同一 id 两次：第二次返回 `false`，`size` 不增。  
- 并发 1e5 次随机 uuid：内存平台稳定在 `maxSize` 以内。

---

## 实战题

若需要 **强吊销 / 长期精确去重**（例如跨天仍要拒绝某个 id），`BoundedSet` 不够——应补充什么存储（落盘、TTL 数据库、布隆过滤器 + 白名单？）？请给出在你场景下的取舍。

---

## 教学示意（非源码）：LRU Map

```typescript
// 教学示意（非源码）：利用 Map 的插入顺序实现 LRU
function touch(m: Map<string, true>, id: string, max: number) {
  if (m.has(id)) m.delete(id);       // 先删再插，移到末尾
  m.set(id, true);
  while (m.size > max) {
    const first = m.keys().next().value;
    if (first === undefined) break;
    m.delete(first);
  }
}
```

---

## 在 bridge 文件地图中的位置

社区还原中，`BoundedUUIDSet` 位于 `src/bridge/bridgeMessaging.ts`；同文件还承载消息缓冲与发送路径。使用它的位置包括 REPL 侧 `replBridge.ts` / `remoteBridgeCore.ts` 的消息收发，以及 `useRemoteSession` 的 `sentUUIDsRef`（容量 50）。这些符号均未经官方确认。

---

## 监控告警（教学建议）

若 **淘汰速率** 持续高于预期，可能 **maxSize 过小**、**重投递风暴**（上游反复重发），或 **自己发出的回声没有被正确识别**；分别检查窗口大小、ACK 路径与发送时的 id 记录。

---

## 与其他「有界」结构类比

| 结构 | 用途 |
|------|------|
| 有界队列 | 限制待处理消息 / RPC 深度 |
| **环形缓冲**（社区还原：WebSocketTransport 的 1000 条 `CircularBuffer`） | 断线后按 `X-Last-Request-Id` 重放最近消息（12.7） |
| Ring buffer 日志 | 限制内存中 **最近 N 条** 诊断 |
| **BoundedUUIDSet** | 限制 **回声抑制 / 去重** 集合 |

统一哲学：**长期进程中的任何无限集合都要么落盘，要么有界。**

---

## 复杂度小结

| 操作 | Set + 队列实现 |
|------|----------------|
| `add` | 均摊 O(1) |
| `has` | O(1) |
| 空间 | O(maxSize) |

在 **maxSize** 为几千量级（如默认 2000）时，对 Bridge **微不足道**；换来 **可预测的内存上界**。

---

## 结语

工程魅力常在 **边界条件**：**有界数据结构** 是 **成熟后端本能** 在 Bridge 中的投影——它不解决所有问题，但能让长时间运行的进程「不会因为一件小事慢慢死掉」。

---

**上一节**：[12.8 IDE 集成实践](./08-ide-integration.md) · **下一节**：[12.10 总结](./10-summary.md)
