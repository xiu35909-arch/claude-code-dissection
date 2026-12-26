# 12.5 JWT 认证：worker_jwt、提前刷新与 epoch fencing

> **路径**：`docs/part12-bridge/05-jwt-auth.md`  
> **系列**：拆解 Claude Code · 第 12 篇

> **本节口径**：官方可观察的是 Remote Control 的登录前提（需要 claude.ai 订阅登录；`claude setup-token` 生成的 token 不能建立 Remote Control 会话）。**「每条 RPC 附带 JWT、验签 + `aud=claude-bridge` + HS256/RS256 + jti 防重放」是原书的教学虚构，并非已证实协议。** 社区对 v2.1.88 快照 `src/bridge/jwtUtils.ts` 的还原是：云端下发 **worker JWT**（`worker_jwt` + `expires_in`）并配合 `worker_epoch`，由 `createTokenRefreshScheduler()` 在到期前提前刷新。以下具体数值与符号均属**社区还原，未经官方确认**。

---

## 学习目标

完成本节学习后，你应该能够：

1. **说明** Remote Control 的登录前提，以及它与 API Key / setup-token 的边界。
2. **描述** 社区还原中 worker JWT 的生命周期：**下发 → 使用 → 到期前提前刷新 → 旧 epoch 失效**。
3. **区分** **401 / 403** 与 **409** 两类失败，并说出各自的恢复分支。
4. **解释** epoch fencing 解决什么问题（双 worker 双写），以及为什么「换 token 不能只换 JWT」。
5. **列举** 通用 JWT 安全卫生：固定算法白名单、不打印 token、时钟偏移处理。

---

## 生活类比：游乐园手带与班组号

worker JWT 像 **带有效期的手带**：门口盖章（**云端签发**）后，园内摊位（**云端接口**）只看手带，不必每次查你身份证——但手带有 **过期时间**，伪造有成本。

`worker_epoch` 则像手带上的 **班组号**：换班时发的就是新号；拿着旧班组的号去上岗（上传事件），门禁会直接拒绝（**409**），以免两个班组同时指挥同一场演出。

---

## 官方可观察的登录与订阅前提

| 官方事实 | 出处 |
|----------|------|
| Remote Control 需要 Claude 订阅（Pro / Max / Ultra / Team / Enterprise）并在 claude.ai 登录 | 官方文档 `remote-control`、`authentication` |
| 在未登录时运行 `/remote-control`，会提示 Remote Control 需要 claude.ai 订阅并告知如何登录 | 官方 `commands` |
| `claude setup-token` 生成的 token **不能**建立 Remote Control 会话 | 官方 `authentication` |
| Remote Control 会话若活得比登录更久，会在登录失效时断开，需重新登录 | 官方 `authentication` |
| `claude doctor` 包含 Remote Control 资格诊断 | 官方 `cli-reference` |

`claude auth login`、`/login`、`/logout` 是登录入口（官方 `cli-reference` / `commands`）。**不存在** `consent.anthropic.com` 这类第三方同意域名。

---

## JWT 在 Bridge 中的位置

```mermaid
flowchart LR
  CP["云端控制面 /bridge"] -->|"worker_jwt + expires_in + worker_epoch"| BM["本机 bridgeMain / 传输层"]
  BM -->|"带 epoch 的请求与事件上传"| CP
  CP -->|"200"| BM
  CP -->|"401 / 403"| F1["decodeJwtExpiry()：过期还是瞬时故障"]
  CP -->|"409"| F2["onEpochMismatch()：被新 epoch 取代"]
```

```mermaid
sequenceDiagram
  participant BM as 本机守护进程
  participant CP as 云端控制面
  BM->>CP: POST /bridge（v2 社区还原）
  CP-->>BM: worker_jwt, expires_in, api_base_url, worker_epoch
  BM->>BM: 建立 transport，开始轮询与上传
  Note over BM: 到期前 5 分钟（社区还原）
  BM->>CP: 再次 /bridge 取新 token
  CP-->>BM: 新 worker_jwt, 更大的 worker_epoch
  BM->>BM: FlushGate 排空在途事件 → 重建 transport
  BM->>CP: 新 epoch 继续上传
```

---

## 社区还原的字段与符号一览

| 项目 | 内容 | 等级 |
|------|------|------|
| 下发字段 | `worker_jwt`、`expires_in`、`api_base_url`、`worker_epoch` | 社区还原 |
| 刷新时机 | 到期前 **5 分钟** 提前刷新（`createTokenRefreshScheduler`） | 社区还原 |
| 过期判断 | `decodeJwtExpiry()` 读取 `exp` 毫秒时间戳 | 社区还原 |
| epoch 递增 | 每次 `/bridge` 调用服务端递增 `worker_epoch` | 社区还原 |
| epoch 校验 | `/worker` 与事件 POST 携带 epoch；不匹配返回 **409** | 社区还原 |
| 409 默认处理 | `onEpochMismatch()` 默认 `process.exit(1)` | 社区还原 |
| 换 token 的代价 | 旧 `CCRClient` 心跳在约 20 秒内会 409；需在 `FlushGate` 排空后 `rebuildTransport` 并带 `initialSequenceNum` | 社区还原 |
| v1 子进程轮换 | 经 stdin `update_environment_variables` 推新 token | 社区还原 |
| 路由谓词 | `src/cli/transports/transportUtils.ts` 按环境变量选传输（12.7） | 社区还原 |

---

## Claims 教学表（通用）

以下是 **JWT 通用校验字段**；worker JWT 的具体 claim 命名未在官方文档出现，除 `exp` 外不要当成事实：

| Claim | 含义 | 校验 |
|-------|------|------|
| `iss` | 签发者 | 白名单 |
| `aud` | 受众 | 按签发方约定，**不是**固定的 `claude-bridge` |
| `sub` | 主体 | 用户或设备 id |
| `exp` | 过期 | **必须**；社区还原用 `decodeJwtExpiry()` 读取 |
| `nbf` | 生效时间 | 可选 |
| `jti` | 令牌 id | 防重放（若配合存储）——**不是** Bridge 的机制 |

---

## 设计示意（非源码）：验签与刷新调度

```typescript
// 设计示意（非源码）：通用 JWT 验签 + 社区还原风格的刷新调度
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';

const JWKS = createRemoteJWKSet(new URL(process.env.JWKS_URL!)); // 教学示例：真实来源以签发方为准

type VerifyResult = { ok: true; claims: JWTPayload } | { ok: false; reason: string };

async function verifyJwt(token: string, expectedAud: string): Promise<VerifyResult> {
  try {
    const { payload } = await jwtVerify(token, JWKS, {
      audience: expectedAud,
      issuer: process.env.ALLOWED_ISS,
      algorithms: ['RS256', 'ES256'],
    });
    return { ok: true, claims: payload };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

/** 社区还原中的 decodeJwtExpiry 风格：只解析 exp，不做验签 */
function decodeJwtExpiry(token: string): number | null {
  try {
    const [, payload] = token.split('.');
    if (!payload) return null;
    const json = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof json.exp === 'number' ? json.exp * 1000 : null;
  } catch {
    return null;
  }
}

/** 社区还原中的 createTokenRefreshScheduler 风格（示意） */
function createTokenRefreshScheduler(opts: {
  expiresInSec: number;
  refreshBeforeSec?: number; // 社区还原：提前 5 分钟
  onRefresh: () => Promise<{ expiresInSec: number }>;
  now?: () => number;
}) {
  const now = opts.now ?? Date.now;
  const lead = (opts.refreshBeforeSec ?? 300) * 1000;
  let expiresAt = now() + opts.expiresInSec * 1000;
  let timer: NodeJS.Timeout | undefined;
  const arm = () => {
    clearTimeout(timer);
    const delay = Math.max(0, expiresAt - lead - now());
    timer = setTimeout(async () => {
      const next = await opts.onRefresh();
      expiresAt = now() + next.expiresInSec * 1000;
      arm();
    }, delay);
  };
  arm();
  return { stop: () => clearTimeout(timer) };
}
```

**禁止**接受 `alg: none` 或未声明算法的 **kid 混淆** 攻击面——使用成熟库并 **固定算法白名单**。注意 `decodeJwtExpiry` **只解析不验签**，只能用于「判断是否过期」这类非授权决策。

---

## 对称 vs 非对称（通用安全侧栏）

| 方案 | 场景 | 备注 |
|------|------|------|
| **HS256** | 本机共享密钥、短期自签 | 轮换需 **同步两端** |
| **RS256 / ES256 + JWKS** | 签发方与调用方分离 | **私钥**集中在签发服务 |

这是通用取舍；worker JWT 的算法由云端与客户端决定（未见官方文档）。

---

## 提前刷新与 epoch 轮换

```mermaid
flowchart TB
  K1["T-5min：触发刷新"] --> K2["调 /bridge 拿新 worker_jwt + epoch+1"]
  K2 --> K3["FlushGate：排空在途事件上传"]
  K3 --> K4["rebuildTransport(initialSequenceNum)"]
  K4 --> K5["旧连接废弃；旧 epoch 请求被 409 拒绝"]
```

| 实践 | 说明 |
|------|------|
| 提前刷新窗口 | 社区还原为到期前 5 分钟；太晚会让长任务卡在过期边界 |
| `worker_epoch` | 每次 `/bridge` 递增；服务端拒绝旧 epoch（409） |
| 为什么不能只换 JWT | 旧 `CCRClient` 的心跳会带着旧 epoch，约 20 秒内触发 409；必须先排空、再重建 transport 并带上 `initialSequenceNum` |
| v1 / 子进程 | 子进程的 token 经 stdin `update_environment_variables` 更新，不需要重启子进程 |
| 紧急吊销 | 官方层面是重新登录 / 停止 Remote Control；社区还原层面是 epoch 递增使旧凭证立即失效 |

---

## 时钟偏移

| 问题 | 缓解 |
|------|------|
| 本机时钟快 5 分钟 | `nbf` 误判；可设 `clockTolerance: '60s'`（谨慎） |
| 本机时钟慢 | 以为没过期，实际上服务端已判 401；用 `exp` 的毫秒值与本地时间都比较更稳 |
| NTP 未同步 | 运维层面修 |

---

## 与传输安全关系

| 传输 | 凭证是否足够 |
|------|--------------|
| **HTTPS / WSS** | 防窃听；JWT / epoch 防 **伪造与旧连接双写** |
| 明文 HTTP | **不应使用**；token 泄露即被盗用 |
| 本机 stdio（子会话） | 依赖 **OS 进程边界** + 子进程环境变量里的 token |

> 原书「明文 TCP 必须 TLS」的表述对应的是一个不存在的 TCP 传输；真实链路到云端一律走 HTTPS / WSS。

---

## 错误语义：401 / 403 / 409

| 状态 | 含义（社区还原） | 处理 |
|------|------------------|------|
| **401** | token 过期或无效 | 用 `decodeJwtExpiry()` 区分「过期」与「瞬时故障」；过期 → 刷新；否则退避重试或重新登录 |
| **403** | 权限 / 订阅 / 资格问题 | 检查订阅与登录；官方会在未登录时提示需要 claude.ai 订阅 |
| **409** | `worker_epoch` 过期（被更新 worker 取代） | `onEpochMismatch()`；默认退出，避免两个 worker 同时写同一会话 |

---

## 小结

**JWT** 让 Remote Control 在 **多客户端** 与 **多会话** 场景下仍能 **快速拒绝非法请求**。正确性来自 **短寿命 + 提前刷新 + epoch fencing + 传输层 HTTPS**；而「每条 RPC 都验签、按 jti 防重放」是原书的教学模型，不是这套系统的真实形态。下一节 **12.6 sessionRunner**。

---

## 自测

1. 为何 **仅 Base64 解码 payload 不够**？  
2. 为什么「只换 JWT、不重建 transport」会很快 409？`worker_epoch` 在这一步起什么作用？

---

## 威胁建模简表（通用安全侧栏）

| 威胁 | 缓解 |
|------|------|
| 令牌窃取 | 短 TTL、提前刷新、不出现在日志/URL |
| 重放 / 旧连接双写 | 序列号 + ACK + `worker_epoch` fencing（社区还原）；通用场景可用 `jti` + 短期缓存 |
| 算法降级 | 固定 `algorithms` 白名单 |
| 日志泄露 | 只打 token 长度或截断 hash，不打原文 |

---

## 术语

| 英文 | 中文 | 说明 |
|------|------|------|
| claim | 声明 / 载荷字段 | JWT payload 中的字段 |
| JWKS | JSON Web Key Set | 公钥集合 |
| worker_jwt | 工作凭证 | 社区还原中 `/bridge` 下发的短期 JWT |
| epoch / fencing | 纪元 / 隔离 | 递增版本号，拒绝旧连接 |
| FlushGate | 排空闸门 | 社区还原中换 token 前等待在途事件完成（未经官方确认） |

---

## 与 IDE 集成

IDE 集成的凭证不是这条链路：社区还原中 IDE 在 `~/.claude/ide/<port>.lock` 里写入 `authToken`，CLI 凭它连接本地 WebSocket MCP（12.8）。Remote Control 则走 claude.ai 的订阅登录。

---

## 实战题

请画出 **一条 401 分支与一条 409 分支** 的恢复流程：从收到错误到重新可用，各自需要更新哪些状态（token、epoch、transport、序列号）？哪些步骤必须先排空在途事件？

> 附加思考：社区曾流传一个「开发用不安全开关」`CLAUDE_BRIDGE_INSECURE`（**未经官方确认，不建议尝试**）。如果真要做开发模式，如何保证它只在编译期或本地构建中生效？

---

## 教学示意（非源码）：clockTolerance

```typescript
// 教学示意（非源码）
await jwtVerify(token, key, {
  audience: AUD,
  clockTolerance: '60s',
});
```

---

## 日志纪律

**永不** `console.log(token)`；出错只打印 **截断 hash 或长度**，必要时打 token 的 `exp` 与 epoch，而不是原文。

---

## 合规注意

若 JWT **含 PII**，日志与崩溃上报需 **脱敏**；Remote Control 的会话内容同样按敏感数据对待（`~/.claude/child-logs/` 也不例外）。

---

## 结语

JWT 不是「**万能钥匙**」，而是 **时间盒凭证**：短、可验、可轮换，再配上一个递增的 epoch，才配得上 **Bridge 这种长连接通道**。

---

**上一节**：[12.4 消息协议](./04-protocol.md) · **下一节**：[12.6 sessionRunner](./06-session-runner.md)
