# 14.8 遥测与服务层总结 — 观测、隐私与集成全景

> 最后一节聚焦**遥测**、**性能指标**、**错误报告**的采集与隐私边界，并用一张**集成全景**回扣第1–7节。**口径说明**：Claude Code 本身的第一方遥测（使用统计、错误上报）与官方 **OpenTelemetry 导出**都只公开了行为级说明；下文的事件 schema、队列实现与指标名是**教学示意（非源码）**，不是 Claude Code 的真实实现或真实字段名。

---

## 学习目标

| 能力项 | 说明 |
|--------|------|
| **事件** | 设计 schema：name、timestamp、版本、会话哈希、sampled 标记、属性 |
| **采样** | 与 feature flags 的 `sampleRate` 协同 |
| **PII** | 明确禁止字段与脱敏规则 |
| **性能** | latency histogram、冷启动分段 |
| **伦理** | 可选退出（opt-out）、本地预览队列 |

---

## 生活类比：城市公交刷卡统计

公交公司统计**哪条线路拥挤**（**性能与使用分布**），不需要知道**你是谁**——只需匿名卡号哈希、上下车站点。若有人要求**永不统计**，应提供**关闭刷卡分析**开关（**opt-out**）。遥测就是**城市交通大脑**：优化排班，但不把乘客日记公开。

---

## 四类数据，先分清

| 类别 | Claude Code 中的形态 | 本书的对应 |
|------|---------------------|-----------|
| 第一方使用统计 | 匿名事件与指标；可用 `DISABLE_TELEMETRY` 等关闭 | 本节 envelope / 队列（教学模型） |
| 错误上报 | 崩溃/异常报告；可用 `DISABLE_ERROR_REPORTING` 关闭；`/bug` 由用户确认后提交 | 与错误报告联动表 |
| 自建可观测性 | **OpenTelemetry 导出**（OTLP endpoint），把每用户 token / 成本 / 工具活动送入你自己的观测栈 | 18.3 的 Transcript、指标与本节队列 |
| 本地会话记录 | `~/.claude/projects/<project>/<session>.jsonl`（transcript，默认 30 天，可 `--no-session-persistence`） | [18.3 会话记录与延迟遥测](../part18-telemetry-lifecycle/03-telemetry.md) |

---

## 事件 envelope（教学示意）

```typescript
// 教学示意（路径名为教学虚名，非源码）
export interface TelemetryEvent {
  name: string;
  ts: string;
  cliVersion: string;
  os: string;
  /** 不可逆会话指纹 */
  sessionFingerprint: string;
  /** 是否被采样（对应学习目标的采样要求） */
  sampled: boolean;
  source?: "api" | "mcp" | "lsp" | "ui";
  props?: Record<string, string | number | boolean>;
}

export interface ErrorReport extends TelemetryEvent {
  name: "error";
  props: {
    kind: "api" | "network" | "auth" | "rate_limit";
    code?: string;
    requestId?: string;
    retryCount?: number;
  };
}
```

---

## 批处理与发送（教学实现）

> 下面是一个**自建 OTel exporter 的教学替代品**：带 opt-out 门控、有界缓冲、`unref` 定时器与 `dispose()`，避免「不检查 opt-out」「阻止 CLI 退出」「失败整批丢失」三个常见坑。真实 Claude Code 用官方 OpenTelemetry 导出或内建通道，端点与字段以 [monitoring-usage](https://code.claude.com/docs/en/monitoring-usage) 为准。

```typescript
export class TelemetryQueue {
  private buf: TelemetryEvent[] = [];
  private timer: ReturnType<typeof setInterval>;

  constructor(
    private max: number,
    private flushMs: number,
    private enabled: () => boolean, // 读 opt-out 设置，例如 DISABLE_TELEMETRY
    private endpoint = "https://telemetry.example/v1/batch" // 示意端点
  ) {
    this.timer = setInterval(() => void this.flush(), flushMs);
    this.timer.unref?.(); // 不阻止 CLI 退出
  }

  push(e: TelemetryEvent) {
    if (!this.enabled()) return; // opt-out：连本地缓冲都不写
    if (this.buf.length >= this.max * 5) this.buf.splice(0, this.buf.length - this.max); // 有界
    this.buf.push(e);
    if (this.buf.length >= this.max) void this.flush();
  }

  async flush() {
    if (!this.enabled() || !this.buf.length) return;
    const batch = this.buf.splice(0, this.buf.length);
    try {
      const res = await fetch(this.endpoint, {
        method: "POST",
        body: JSON.stringify({ events: batch }),
        headers: { "content-type": "application/json" },
        keepalive: true,
      });
      if (!res.ok) throw new Error(`telemetry ${res.status}`);
    } catch {
      // 失败：回写到队首重试，但保留上限，防止内存无限增长（自测第 1 题）
      this.buf = [...batch, ...this.buf].slice(-this.max * 5);
    }
  }

  dispose() {
    clearInterval(this.timer);
    void this.flush(); // 退出前尽力冲刷一次
  }
}
```

---

## 性能分段

| span | 说明 |
|------|------|
| `boot.migrate` | migrations 耗时 |
| `boot.hydrate` | 读配置与 memory |
| `api.first_token_ms` | 首 token 延迟 |
| `mcp.connect` | 各 server 握手 |
| `lsp.query` | LSP 请求/诊断耗时（语言服务由 code intelligence 插件配置，见 14.5） |

```typescript
// 教学示意：span 接收 queue 参数，try/finally 保证异常路径也记录
export function span<T>(
  queue: TelemetryQueue,
  name: string,
  fn: () => Promise<T>,
  source: TelemetryEvent["source"] = "api"
): Promise<T> {
  const t0 = performance.now();
  return fn().finally(() => {
    const dt = performance.now() - t0;
    queue.push({
      name: `perf.${name}`,
      ts: new Date().toISOString(),
      cliVersion: "0.0.0-example",
      os: process.platform,
      sessionFingerprint: sessionFingerprint(), // 外部定义的不可逆哈希，见隐私清单
      sampled: true,
      source,
      props: { ms: Math.round(dt) },
    });
  });
}
```

> 需要把事件与某次工具调用/会话对齐时，可参考 18.3 的 `turnId` 与官方 OpenTelemetry 的属性关联（如 hooks 的 `prompt_id` 与 OTel 事件属性 `prompt.id` 同值）。

---

## 遥测管线（Mermaid）

```mermaid
flowchart LR
  subgraph producers
    API[API Client]
    MCP[MCP]
    LSP[LSP]
    UI[UI 事件]
  end
  subgraph core
    Q[TelemetryQueue]
    F[feature sampleRate]
  end
  subgraph sink
    NET[HTTPS batch / OTLP]
    DISK[本地缓存，有限重试]
  end
  API --> Q
  MCP --> Q
  LSP --> Q
  UI --> Q
  F --> Q
  Q --> NET
  Q --> DISK
```

## 第14篇集成全景（Mermaid）

```mermaid
flowchart TB
  subgraph Services["第14篇 服务与集成"]
    A1[Messages API 客户端]
    E1[错误分类]
    M1[MCP 协议]
    T1[MCP 传输]
    L1[LSP]
    O1[OAuth]
    F1[Feature Flags]
    Y1[遥测]
  end
  subgraph State["第13篇 状态管理"]
    ST[AppState]
    FX[副作用 / 持久化]
  end
  A1 --> E1
  E1 --> ST
  M1 --> T1
  L1 --> ST
  O1 --> A1
  F1 --> A1
  F1 --> M1
  Y1 --> FX
  ST --> A1
```

> 读图：`M1 --> T1` 是单向依赖——**协议定义消息，传输负责搬运**；不是互相依赖。`O1 --> A1` 表示认证向客户端提供凭据，`F1` 投影到客户端与 MCP 行为，`Y1` 经状态层的副作用进入持久化/上报。

---

## 隐私清单

| 禁止 | 替代 |
|------|------|
| 完整 prompt | 长度 + 哈希 |
| API Key | 永不 |
| 绝对路径 | 哈希 basename |
| 邮箱 | 稳定匿名 id |

---

## Opt-out 实现表（2026-12 官方变量）

| 层级 | 机制 |
|------|------|
| 环境变量 | `DISABLE_TELEMETRY=1` 关闭遥测/统计与 feature flag 拉取；`DO_NOT_TRACK=1` 同类效果；`DISABLE_ERROR_REPORTING=1` 关闭错误上报；`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` 关闭非必要流量 |
| settings | 在 `settings.json` 的 `env` 字段里设置上述变量（项目 / 用户级） |
| 企业策略 | managed settings 下发 `env`，强制关闭 |
| 本地记录 | Transcript 由 `cleanupPeriodDays`、`claude purge`、`--no-session-persistence` 控制（见 18.3）；它与遥测 opt-out **不是同一个开关** |
| 自建观测 | 默认不外发；启用 OpenTelemetry 导出后只发往你自己配置的 OTLP 端点 |

> 注意：`TELEMETRY_DISABLED=1` **不是** Claude Code 的开关，照此配置不会生效。

---

## 与错误报告联动

| 数据 | 用途 |
|------|------|
| `requestId` | 与服务商日志关联（用户授权支持包时） |
| `retryCount` | 评估重试策略是否过激 |
| `subsystem` | MCP/LSP/API 切片 |

---

## 全篇回顾与术语索引

| 节 | 主题 | 关键术语 |
|----|------|----------|
| 14.1 | API 客户端 | SSE、`message_stop`、`input_json_delta`、重试、降级 |
| 14.2 | 错误分类与降级 | `AppError`、`isRetryable`、`requestId`、Retry-After |
| 14.3 | MCP 协议 | `initialize`、`tools/list`、`list_changed`、JSON-RPC |
| 14.4 | MCP 传输 | stdio、Streamable HTTP、SSE（已弃用）、WS（扩展） |
| 14.5 | LSP 集成 | `Content-Length` 分帧、`publishDiagnostics`、code intelligence 插件 |
| 14.6 | OAuth 2.0 + PKCE | PKCE、state、Keychain、`setup-token`、`invalid_grant` |
| 14.7 | 特性标志 | `mergeFlags`、ETag、分桶、kill switch |
| 14.8 | 遥测与总结 | `TelemetryQueue`、opt-out、`DISABLE_TELEMETRY`、OpenTelemetry |

---

## 小结

**服务与集成层**把 Claude Code 连到外部世界：**API** 负责模型对话；**错误系统**统一韧性；**MCP** 扩展工具；**LSP** 深化代码理解；**OAuth** 保安全认证；**Feature Flags** 控发布；**遥测**在**隐私约束**下闭环改进。与**状态管理**结合，形成可观测、可恢复、可灰度的整体架构。

---

## 自测

1. 批处理失败落盘重试时，如何防止无限增长？  
2. perf span 与业务事件在 schema 上如何共用字段？  
3. 企业客户要求「零出站」，应关闭哪些子系统？

---

## 延伸阅读与动手

- [18.3 会话记录与延迟遥测](../part18-telemetry-lifecycle/03-telemetry.md)：Transcript、`turnId`、官方 OpenTelemetry 与本地排障
- [15.1 隐藏功能总览](../part15-hidden-features/index.md)：社区对 feature flags 的观察
- [14.1 API 客户端](./index.md) · [14.7 特性标志](./07-feature-flags.md)
- 官方文档：[Monitor usage（OpenTelemetry）](https://code.claude.com/docs/en/monitoring-usage) · [Data usage](https://code.claude.com/docs/en/data-usage)

---

**上一节**：[07-feature-flags.md](./07-feature-flags.md) · **返回索引**：[index.md](./index.md)
