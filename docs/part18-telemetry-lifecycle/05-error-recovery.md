# 18.5 错误恢复：熔断、重试、退避与优雅降级

> **本节焦点**：**连续 3 次压缩失败熔断**（教学口径，与第 8 篇 8.4 一致）、**API 错误自动重试 + 指数退避**、**优雅降级**（降模型、缩上下文、关工具、切到 Plan 只读协助），让 Agent 在故障下仍可「带病运行」。`CompressBreaker` 等类名是**教学命名（非源码还原）**。

---

## 学习目标

1. **实现** 压缩失败计数器与**熔断**状态机（开路 / 半开 / 闭合），半开时只放一个试探。
2. **设计** API 重试：可重试状态码（429、529、5xx、网络）vs 不可重试（400、401、用户取消）。
3. **应用** 指数退避 + **抖动**避免惊群，并消费 `Retry-After`。
4. **定义**（设计推演）降级阶梯：降模型 → 截断历史 → 禁用 MCP → 切换到 Plan 模式（只读协助）。
5. **记录** 每次故障到 Transcript（18.3）供事后复盘。

---

## 生活类比：电梯检修

- **重试**：按一次没反应，**稍等再按**，而不是狂按一百次。
- **熔断**：连续三次故障，电梯**停运检修**（开路），避免把人困在半空反复撞击。
- **降级**：货梯坏了，**走楼梯**（功能降级但仍可达）。

---

## 压缩失败熔断（教学口径：连续 3 次）

```typescript
type BreakerState = "closed" | "open" | "halfOpen";

// 教学示意（非源码还原）：压缩失败熔断，半开只放一个试探请求
export class CompressBreaker {
  private state: BreakerState = "closed";
  private failures = 0;
  private openUntil = 0;
  private probeInFlight = false;

  constructor(
    private readonly threshold = 3,
    private readonly cooldownMs = 60_000,
    private readonly onFailure?: (err: unknown) => void
  ) {}

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.state === "open") {
      if (Date.now() < this.openUntil) {
        throw new Error("compressor circuit open — skip compress");
      }
      // 冷却结束：只允许一个试探请求进入 halfOpen
      if (this.probeInFlight) throw new Error("compressor half-open probe in flight");
      this.state = "halfOpen";
      this.probeInFlight = true;
    } else if (this.state === "halfOpen") {
      // 已有试探在飞：其余并发请求按开路处理，不跟着放行
      throw new Error("compressor half-open probe in flight");
    }

    try {
      const out = await work();
      this.failures = 0;
      this.state = "closed"; // 闭合 / 半开试探成功 → 闭合
      return out;
    } catch (e) {
      this.onFailure?.(e); // 记录到 transcript（见下文 recordFailure）
      this.failures += 1;
      // 闭合态累计到阈值才开路；半开态试探失败立即重开并重置冷却
      if (this.state === "halfOpen" || this.failures >= this.threshold) {
        this.state = "open";
        this.openUntil = Date.now() + this.cooldownMs;
      }
      throw e;
    } finally {
      this.probeInFlight = false;
    }
  }
}
```

```mermaid
stateDiagram-v2
  [*] --> Closed
  Closed --> Closed: 成功（failures 清零）
  Closed --> Open: 连续失败 >= 3
  Open --> HalfOpen: 冷却结束（仅放一个试探）
  HalfOpen --> Closed: 试探成功
  HalfOpen --> Open: 试探失败（立即重开，重置冷却）
```

> 「连续 3 次」是书中的**教学口径**（第 8 篇 8.4 同）：用于说明「别在坏路径上无限重试」，不是官方公布的固定阈值。

---

## API 重试与退避

```typescript
async function sleep(ms: number, signal?: AbortSignal) {
  await new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new Error("aborted"));
    const onAbort = () => {
      clearTimeout(t);
      reject(signal?.reason ?? new Error("aborted"));
    };
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function jitter(ms: number) {
  return Math.floor(ms * (0.5 + Math.random()));
}

function retryAfterMs(e: any): number | undefined {
  const raw = e?.headers?.get?.("retry-after-ms") ?? e?.headers?.get?.("retry-after");
  if (raw == null) return undefined;
  const n = Number(raw);
  if (Number.isFinite(n)) return n; // 若是 HTTP 日期，可再 Date.parse(raw) - Date.now()
  const at = Date.parse(raw);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : undefined;
}

function isRetriable(e: any) {
  const code = e?.status ?? e?.code;
  if (code === 429) return true; // rate limit
  if (code === 529) return true; // overloaded（Anthropic API）
  if (typeof code === "number" && code >= 500) return true;
  if (e?.name === "AbortError") return false; // 用户取消，不重试
  // 只把「fetch failed」这类网络错误当抖动；别把所有 TypeError 都重试（undefined.foo 会被拖慢）
  return e?.name === "TypeError" && /fetch failed/i.test(e?.message ?? "");
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  opts?: { max?: number; signal?: AbortSignal }
) {
  const max = opts?.max ?? 4;
  let attempt = 0;
  let delay = 500;
  for (;;) {
    try {
      return await fn();
    } catch (e: any) {
      attempt += 1;
      if (attempt >= max) throw e;
      if (!isRetriable(e)) throw e;
      await sleep(retryAfterMs(e) ?? jitter(delay), opts?.signal); // 服务端给的 Retry-After 优先
      delay = Math.min(delay * 2, 30_000);
    }
  }
}
```

| 错误类型 | 重试？ |
|----------|--------|
| 429 | ✓（配合 Retry-After） |
| 529 overloaded | ✓（退避后重试） |
| 502/503/504 | ✓ |
| 网络错误（`TypeError: fetch failed`） | ✓ |
| 401 | ✗（刷新凭证 / 重新登录） |
| 400 | ✗（修正请求） |
| 用户取消（AbortError） | ✗ |

---

## 优雅降级阶梯（设计推演）

> 以下是**设计推演**，用于讨论「故障时如何保底」，**不是** Claude Code v2.1.88 已证实的逐级降级产品行为。第 4 级「只读」对应第 7 篇的 **Plan 模式**（只探索与规划，文件编辑在批准前被阻断），不要另造「只读协助模式」这一术语。

```mermaid
flowchart TD
  E[错误/熔断] --> D1[降模型到经济档]
  D1 --> D2[截断历史尾部]
  D2 --> D3[禁用 MCP 等外部工具]
  D3 --> D4[切换到 Plan 模式（只读协助）]
  D4 --> D5[提示用户导出会话]
```

| 级别 | 用户可见文案（示例） |
|------|----------------------|
| L1 | 「已切换至经济档模型（如 Haiku / Sonnet）」 |
| L2 | 「历史较早部分已折叠，可手动展开」 |
| L3 | 「外部工具暂不可用」 |
| L4 | 「当前为 Plan 模式：只做只读探索与规划，不会改动文件」 |

---

## 与流式结合（第 17 篇）

若流式中途失败：

1. **不要**把半拉子 tool JSON 提交给执行器。
2. **标记** turn `status=error`，允许用户「重试最后一步」。

把故障写进 Transcript（18.3）时，用专门的 `fault` 事件类型，不要拿 `tool` 事件冒充一个叫 `stream` 的工具；`turnId` 作为参数传入，不依赖隐式作用域：

```typescript
import { appendTranscript } from "./03-telemetry"; // 教学：定义见 18.3，实际代码应抽到独立模块

type FaultStage = "compress" | "api" | "stream";

function recordFailure(sessionId: string, stage: FaultStage, err: unknown, turnId: string) {
  void appendTranscript(sessionId, {
    type: "fault",
    stage,
    message: String(err),
    turnId,
    ts: new Date().toISOString(),
  });
}

// 接入点示例：
// const breaker = new CompressBreaker(3, 60_000, (err) => recordFailure(sessionId, "compress", err, turnId));
// await withRetry(() => callApi(), { signal: turnAbort.signal })
//   .catch((err) => { recordFailure(sessionId, "api", err, turnId); throw err; });
```

---

## 半开试探

半开试探已并入上面的 `CompressBreaker`：冷却期结束后**只放一个**试探请求（`probeInFlight` 标志），其余并发请求仍按开路处理；试探成功 → `closed`，试探失败 → `open` 并重置冷却。不要只留一个空函数体充数。

---

## 告警阈值建议

| 指标 | 阈值（示例，非 Claude Code 内置） |
|------|----------------|
| 压缩熔断次数 / h | > 5 |
| API 429 比例 | > 10% |
| 重试后仍失败 | 页面级 banner |
| 首 token / turn 延迟 P95 | 与 18.3 指标同名（示例阈值见 18.6） |

---

## 自测

1. 为何需要 **抖动**？
2. 连续压缩失败可能暗示哪些**根因**（模型、网络、上下文过大）？
3. 降级到「只读」（Plan 模式）时如何防止**误导用户**以为仍能写文件？

> **答案提示**：1. 多个客户端同时退避会在同一时刻再次撞击，加抖动把重试打散；2. 摘要模型不可用、网络/网关抖动、上下文超窗导致请求本身非法、工具输出把日志灌爆；3. 用明确的模式名与文案（Plan 模式 = 不落盘编辑），并在文件编辑被阻断时给出原因。

---

## 表：重试头处理

| 响应头 | 行为 |
|--------|------|
| `Retry-After` / `retry-after-ms` | 优先使用（数值秒/毫秒或 HTTP 日期） |
| 无 | 指数退避 + 抖动 |
| `x-ratelimit-reset` | 可选对齐 |

---

## 小结

- **三次压缩失败熔断**避免在坏路径上浪费 Token 与 CPU；半开只放一个试探。
- **可重试错误 + 退避 + 抖动 + Retry-After** 是 API 集成的底线配置，且重试必须能被用户取消。
- **降级阶梯**把「全挂」变成「能用但不完美」，用文案管理预期；「只读」请统一用 **Plan 模式** 的说法。

---

*上一节：[04-resource-cleanup.md](./04-resource-cleanup.md) · 下一节：[06-best-practices.md](./06-best-practices.md)*
