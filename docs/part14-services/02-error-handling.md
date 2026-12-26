# 14.2 错误分类与降级 — API / 网络 / 认证 / 限流

> 统一 `try/catch` 往往掩盖**可恢复性**差异。本节建立四维错误分类（taxonomy），并给出**策略表 + 状态机**，与第1节客户端、第13篇 `AppState` 对齐。
>
> **分工说明**：本节讲 **client 层**「Response/异常 → 结构化 `AppError`」的分类与映射；QueryEngine 层的静默重试策略、退避公式与 `maxAttempts` 推荐值见 [4.7](../part04-queryengine/07-silent-error-handling.md)，两处分类原则一致。下文代码均为**教学示意（非源码）**。

---

## 学习目标

| 能力项 | 说明 |
|--------|------|
| **分类** | 将异常映射到 API / 网络 / 认证 / 速率限制 |
| **策略** | 每类选择重试、刷新凭证、退避或用户介入 |
| **类型** | 用 TypeScript discriminated union 表达 `AppError` |
| **UX** | 文案分层：开发者详情 vs 用户一句话 |
| **观测** | 错误码、requestId、重试次数进入遥测（第8节） |

---

## 生活类比：快递异常编码

同一句「没收到货」背后可能是：**地址写错**（你的问题 = 4xx）、**分拣中心火灾**（对方问题 = 5xx）、**小区门禁不让进**（认证）、**双十一爆仓**（限流）。客服话术与是否**自动再投**完全不同。软件错误分类就是**先贴对标签再办事**，避免对「门禁问题」疯狂**重试撞门**。

---

## 统一错误类型（教学示意）

```typescript
// AppError — 教学示意（路径名为教学虚名，不是源码路径）
export type AppError =
  | {
      kind: "api";
      status: number;
      code?: string;
      message: string;
      requestId?: string;
      retryable: boolean;
    }
  | {
      kind: "network";
      code: "ECONNRESET" | "ETIMEDOUT" | "ENOTFOUND" | string;
      message: string;
      requestId?: string;
      retryable: true;
    }
  | {
      kind: "auth";
      reason: "expired" | "invalid" | "missing";
      message: string;
      requestId?: string;
      retryable: false;
    }
  | {
      kind: "rate_limit";
      retryAfterMs?: number;
      message: string;
      requestId?: string;
      retryable: true;
    };

export function isRetryable(e: AppError): boolean {
  if (!e.retryable) return false;
  if (e.kind === "api" && e.status >= 400 && e.status < 500) {
    // 4xx 原则上不重试；只有映射阶段显式放行的例外才重试
    return e.status === 408 || (e.status === 403 && e.code === "retryable_by_policy");
  }
  return true;
}
```

---

## 从 fetch Response 映射

```typescript
// 教学示意（非源码）
export async function toAppError(resp: Response, bodyText: string): Promise<AppError> {
  const requestId = resp.headers.get("request-id") ?? undefined;
  if (resp.status === 401)
    return { kind: "auth", reason: "invalid", message: bodyText, requestId, retryable: false };
  if (resp.status === 403)
    return {
      kind: "api",
      status: 403,
      code: "forbidden", // 若产品确需对特定 403 重试，在此显式改为 retryable_by_policy 并在 isRetryable 中放行
      message: bodyText,
      requestId,
      retryable: false,
    };
  if (resp.status === 408)
    return { kind: "network", code: "ETIMEDOUT", message: bodyText, requestId, retryable: true };
  if (resp.status === 429) {
    const retryAfterMs = parseRetryAfter(resp.headers.get("retry-after"));
    return { kind: "rate_limit", retryAfterMs, message: bodyText, requestId, retryable: true };
  }
  if (resp.status >= 500)
    return {
      kind: "api",
      status: resp.status,
      message: bodyText,
      requestId,
      retryable: true,
    };
  return {
    kind: "api",
    status: resp.status,
    message: bodyText,
    requestId,
    retryable: false,
  };
}

// Retry-After 可能是「秒数」也可能是 HTTP-date（RFC 9110）
function parseRetryAfter(v: string | null): number | undefined {
  if (!v) return undefined;
  if (/^\d+$/.test(v)) return Number(v) * 1000;
  const at = Date.parse(v);
  return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now());
}
```

---

## 处理策略表

| kind | 首选动作 | 次选 | 禁止 |
|------|----------|------|------|
| api (5xx) | 退避重试 | 换模型/缩短上下文 | 无限循环 |
| api (4xx 业务) | 展示具体原因 | 修正输入 | 盲重试 |
| network | 重试 + jitter | 检查代理 | 立即判定密钥错误 |
| auth | 订阅 OAuth：刷新 / 重新登录；API Key 或云平台凭据：提示检查密钥 | 提示 settings | 重试同一 token |
| rate_limit | 等待 Retry-After | 降并发 | 忽略 header 狂刷 |

---

## 错误处理决策树（Mermaid）

```mermaid
flowchart TD
  E[捕获异常] --> T{已结构化 AppError?}
  T -->|否| W[包装为 network 或 unknown]
  T -->|是| K{kind}
  K -->|auth| L[刷新 OAuth 或提示检查密钥]
  K -->|rate_limit| R[sleep + 重试]
  K -->|network| N[退避重试]
  K -->|api| A{retryable?}
  A -->|是| N
  A -->|否| U[用户可见错误 + 停止]
```

## 与状态管理联动（Mermaid）

```mermaid
sequenceDiagram
  participant CLI
  participant API
  participant ST as AppState
  CLI->>API: stream
  API-->>CLI: 429
  CLI->>ST: dispatch tools/SET_LAST_ERROR
  CLI->>CLI: schedule retry
  Note over ST: UI 订阅展示横幅
```

---

## 用户文案 vs 日志

| 层级 | 内容 |
|------|------|
| 用户 | 「请求过于频繁，将在几秒后重试」 |
| 日志 | `rate_limit requestId=... retryAfter=...` |
| 支持包 | 完整堆栈 + 脱敏配置快照 |

---

## 与 MCP / LSP 错误的关系

| 子系统 | 额外错误源 |
|--------|------------|
| MCP | 工具执行异常、协议版本不兼容 |
| LSP | `initialize` 失败、服务器崩溃 |

统一建议：**外层仍归并为上述四类之一**，并附加 `subsystem: "mcp" | "lsp"` 字段便于遥测切片。

---

## 教学示意：重试包装器（非源码）

```typescript
export async function withRetries<T>(
  fn: () => Promise<T>,
  opts: { max: number; baseMs: number; classify: (e: unknown) => AppError }
): Promise<T> {
  let attempt = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      return await fn();
    } catch (e) {
      const err = opts.classify(e);
      attempt++;
      if (!isRetryable(err) || attempt > opts.max) throw err;
      const jitter = Math.random() * opts.baseMs;
      const wait = opts.baseMs * 2 ** (attempt - 1) + jitter;
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}
```

---

## HTTP 状态速查

| 状态 | 归类 | retryable |
|------|------|-----------|
| 400 | api 业务 | false |
| 401 | auth | false |
| 403 | api 权限 | false（组织策略显式允许的例外除外） |
| 404 | api 业务 | false |
| 408 | network/timeout | true |
| 429 | rate_limit | true |
| 500–504 | api 服务端 | true |

---

## 小结

**先分类、再策略**：认证与业务 4xx 不应重试；网络与 5xx、429 可退避。用 **discriminated union** 表达错误可在编译期穷尽处理分支，并与 **UI 状态**、**遥测**统一。

---

## 自测

1. 403 与 401 在产品上应如何区分提示？  
2. 若 `Retry-After` 为 HTTP-date 而非秒数，解析应注意什么？  
3. `unknown` 错误如何防止泄露敏感信息到用户界面？

---

## 延伸阅读与动手

- [4.7 静默错误修复](../part04-queryengine/07-silent-error-handling.md)：QueryEngine 层的重试策略、退避 + jitter 与推荐重试次数
- [14.6 OAuth 2.0 + PKCE](./06-oauth.md)：401 与 token 刷新路径
- [Lab 3：添加权限控制](../part19-labs/03-permissions.md)：错误处理如何与权限拒绝交互

---

**上一节**：[index.md](./index.md) · **下一节**：[03-mcp-protocol.md](./03-mcp-protocol.md)
