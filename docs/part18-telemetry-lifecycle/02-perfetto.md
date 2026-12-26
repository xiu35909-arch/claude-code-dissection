# 18.2 性能追踪：Perfetto / Chrome Trace（教学示意）

> **本节焦点**：**Perfetto** 是**可选观测手段**——把本地的运行剖面导出为 Chrome Trace Event JSON，再用 Perfetto UI 在时间轴上切片分析。本节用「每一次 Agent 运行 ≈ 一次微服务调用链」的心智模型讲清 span 怎么画，并给出一个**教学用**的注册 API（`registerPerfettoAgent()`，教学命名，非 v2.1.88 源码符号）。
>
> **官方口径提醒**：Claude Code 在 2026-12 官方文档中公开的可观测性导出是 **OpenTelemetry**（metrics / events / logs，见 [Monitor usage](https://code.claude.com/docs/en/monitoring-usage)）以及本地 `claude --debug` 调试日志；Perfetto 属于社区/工程上常用的**本地剖面查看工具**，并非官方承诺的导出格式。若你只想要官方能力，请把本节的「trace 写入器」换成 OTel exporter。

---

## 学习目标

1. **解释** Perfetto / Chrome Tracing 模型：`track`、`slice`、`flow` 的基本语义。
2. **设计**（教学）一个追踪模块注册 API：注册 name、版本与卸载函数。
3. **映射** Agent 回合 → `turn` slice，工具调用 → 兄弟 child slice，HTTP → nested slice。
4. **评估** 开销：本地默认关闭、按回合一次性采样、异步 buffer。
5. **关联** 全链路遥测（18.3）：同一 `traceId` 贯通日志与追踪。

---

## 生活类比：机场航班雷达

每次 Agent 运行像**一架航班**：起飞（turn 开始）、巡航（模型思考）、经停（工具）、降落（输出完成）。  
Perfetto 是**雷达屏幕**：你看到的是**时间轴上的航迹**，而不是黑盒。

---

## 核心注册流程（概念 API）

```typescript
// 教学用 API 名，不对应 v2.1.88 源码中的真实符号
type PerfettoAgentModule = {
  name: string;
  version: string;
  // 返回卸载函数：dispose 时移除监听，避免热重载泄漏
  onTrace: (emit: PerfettoEmitter) => () => void;
};

declare function registerPerfettoAgent(mod: PerfettoAgentModule): Disposable;

// 关键：slice 用 id 配对，而不是栈式无 id 的 begin/end——
// 并行工具调用时栈会错配。
type SliceId = string;
type PerfettoEmitter = {
  begin(cat: string, title: string, args?: Record<string, unknown>): SliceId;
  end(id: SliceId, args?: Record<string, unknown>): void;
  instant(name: string, args?: Record<string, unknown>): void;
};

declare type Disposable = { dispose(): void | Promise<void> };
```

```mermaid
flowchart TB
  R[registerPerfettoAgent] --> M[模块元数据]
  M --> H[钩子: turn/tool/http]
  H --> E[emit slice（按 id 配对）]
  E --> P[Perfetto / JSON trace]
```

---

## 教学示意（非源码还原）：在回合与工具外包一层

```typescript
const perfetto = registerPerfettoAgent({
  name: "claude-code-agent",
  version: "2.1.88", // 示意：跟随被测产品版本
  onTrace(emit) {
    const offs: Array<() => void> = [];

    offs.push(
      bus.on("turn:start", ({ id }) => {
        emit.begin("agent", `turn:${id}`, { traceId: id });
      })
    );
    offs.push(bus.on("turn:end", ({ id, status }) => emit.end(id, { status })));

    offs.push(
      bus.on("tool:start", ({ id, name, turnId }) => {
        emit.begin("tool", name, { turnId, toolCallId: id });
      })
    );
    offs.push(bus.on("tool:end", ({ id, ok }) => emit.end(id, { ok })));

    offs.push(
      bus.on("http:start", ({ id, route }) => {
        emit.begin("http", route, { id });
      })
    );
    offs.push(
      bus.on("http:end", ({ id, status }) => {
        emit.instant("http:status", { status });
        emit.end(id);
      })
    );

    return () => offs.forEach((off) => off()); // dispose 时逐个 off
  },
});

// 应用退出：用 beforeExit 才能 await 异步 flush；process.on("exit") 里只能做同步操作
let closing = false;
process.once("beforeExit", async () => {
  if (closing) return;
  closing = true;
  await perfetto.dispose(); // 内部应先取消监听，再 flush 缓冲区
});
```

**要点**：

- 每个 `begin` 返回一个 **id**，`end(id)` 按 id 配对；并行工具调用（见 4.11 / 17.3）下才不会把 A 的 end 记到 B 头上。
- 退出时**先停新事件 → flush 缓冲 → 再移除监听**；`process.on("exit")` 回调里无法做异步写文件，改用 `beforeExit` 或显式 shutdown。

---

## 微服务心智：每次运行 = 一次调用链

| Span | 类比微服务 |
|------|------------|
| `turn` | API Gateway 入站请求 |
| `model.stream` | 下游 LLM 服务 |
| `tool.grep` | 内部工具微服务 |
| `mcp.fetch` | 外部 MCP 提供方 |

注意：**工具不是模型 span 的子 span**。模型流结束后才执行工具，二者是同一个 `turn` 下的**兄弟** span：

```mermaid
sequenceDiagram
  participant T as turn span
  participant M as model span
  participant G as tool:grep span
  T->>M: child slice (model.stream)
  M-->>T: end
  T->>G: child slice (tool:grep)
  G-->>T: end
```

### 表：推荐 category 命名

| category | 用途 |
|----------|------|
| `agent` | 回合级 |
| `model` | API 调用 |
| `tool` | 本地工具 |
| `mcp` | 远程 MCP |
| `ui` | 终端渲染 / React commit |

---

## 与 `traceId` / `spanId` 对齐（示意）

```typescript
import { randomUUID } from "node:crypto";

type SpanCtx = { traceId: string; spanId: string; parentSpanId?: string };

function startTurnTrace(): SpanCtx {
  return { traceId: randomUUID(), spanId: randomUUID() };
}

function withSpan<T>(parent: SpanCtx, fn: (child: SpanCtx) => T): T {
  return fn({ traceId: parent.traceId, spanId: randomUUID(), parentSpanId: parent.spanId });
}
```

每一行日志都应带 **`traceId`**（需要时加 `spanId` / `parentSpanId`），才能从 Perfetto slice 跳转到对应的**结构化日志**。若用官方 OpenTelemetry，则用其中的 trace/span 字段，并注意 hooks 的 `prompt_id` 与 OTel 事件属性 `prompt.id` 可直接关联。

---

## 采样策略（教学建议）

本地 CLI 的追踪**默认关闭**，按需开启（如 `claude --debug` 收集日志，或你自建的 profile 开关）并写本地 trace 文件。**不要**对单条事件抛硬币——那会让 `begin` 与 `end` 采到不同的样本，产生未配对 slice。采样决策应在 **turn 入口一次性做出**（trace-level sampling），并可为慢 turn 做**尾部保留**：

```typescript
// 教学示意环境变量：TEACHING_ 前缀表示不是 Claude Code 现有变量
const SAMPLE_RATE = Number(process.env.TEACHING_TRACE_SAMPLE ?? "0.05");

// 在 turn 入口调用一次；后续该 turn 的所有 span 共享同一决定
export function shouldTraceTurn(turnId: string): boolean {
  if (SAMPLE_RATE >= 1) return true;
  if (SAMPLE_RATE <= 0) return false;
  // 用 turnId 派生确定性哈希，保证同一 turn 在所有子进程里决策一致
  const h = [...turnId].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7);
  return (h % 10_000) / 10_000 < SAMPLE_RATE;
}
```

| 场景 | 建议 |
|------|------|
| 本地开发 / 排障 | 100% 追踪（或 `claude --debug`） |
| 本地日常 | 默认关闭；按需对单个会话开启 |
| 若你在自建服务 | 预发 50% 采样；生产 1–5% 采样 + 慢请求全量（示例值） |

---

## 输出格式注意

- **Chrome Trace Event JSON** 是 Perfetto UI 能直接打开的原生格式；**OpenTelemetry** 需要 exporter/转换器才能导出成 Chrome Trace，且会丢失部分 Perfetto 专有语义（如自定义 category 颜色、完整 args）。**不要**把它们当成无损互转。
- **时钟域**：Claude Code 是本地 CLI，主要对齐 **CLI 主进程**、**子进程（Bash / MCP）** 与 **IDE 扩展宿主** 的时钟；若你自建了带浏览器前端的服务，才需要额外处理 `performance.now()` 与 `process.hrtime` 的对齐。

---

## 常见坑

| 坑 | 后果 |
|----|------|
| `begin` 无配对 `end`（含按事件采样导致半开） | trace 文件损坏 / UI 错乱 |
| 栈式无 id 的 slice 遇上并行工具调用 | end 错配到别的 slice |
| slice 过密（每 token） | 体积爆炸 |
| PII 打进 args | 合规风险 |

**脱敏示例**（注意：**截断 ≠ 脱敏**——前 200 字符里的 key、token、家目录、邮箱仍会泄漏，必须先用模式替换再截断）：

```typescript
function redact(s: string): string {
  const masked = s
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[EMAIL]")
    .replace(/(?:\/Users|\/home)\/[^/\s]+/g, "~");
  return masked.length > 200 ? masked.slice(0, 200) + "…" : masked;
}
```

---

## 与第 17 篇性能优化的闭环

| 优化 | 在 Perfetto 中验证 |
|------|-------------------|
| 并行预取 | 启动阶段 slice 墙钟变短 |
| 懒加载 | `tool.register` slice 后移 |
| 流式 | `model.firstChunk` instant 提前 |

---

## 自测

1. 为何要把 **tool** 与 **model** 分成不同 **category**？
2. 采样率与 **问题可复现性** 如何权衡？
3. `instant` 事件与 `slice` 的区别？

> **答案提示**：1. 便于按类过滤/着色，也对应不同的耗时归因；2. 采样越低开销越小但问题越难复现，所以按 turn 整体采样并保留慢 turn；3. `instant` 是零时长的点事件（如 `http:status`），`slice` 有开始与结束、可嵌套。

---

## 小结

- **追踪模块注册**（教学名 `registerPerfettoAgent()`）是把追踪**插件化**的枢纽；每次 Agent 运行视为**微服务调用链**最利于对齐团队语言。
- **按 id 配对 slice**、**按 turn 采样**、**先替换再截断的脱敏** 是上线三板斧。
- 与 **traceId** 日志贯通后，才能从「感觉慢」走到「哪一段慢」。官方栈优先用 **OpenTelemetry**，Perfetto 作为本地剖面补充。

---

*上一节：[index.md](./index.md) · 下一节：[03-telemetry.md](./03-telemetry.md)*
