# 18.3 会话记录与延迟遥测：Transcript、工具计时与 API 延迟

> **本节焦点**：**会话转录（transcript，本地 `~/.claude/projects/<project>/<session-id>.jsonl`）**、**工具调用计时**、**API 延迟统计** 三位一体，构成可审计、可复盘、可排障的数据平面。会话记录**默认开启、可配置**（`cleanupPeriodDays`、`--no-session-persistence`、`claude purge`），并非不可关闭的强制机制。

---

## 学习目标

1. **定义** Transcript 的最小字段集（谁、何时、输入摘要、输出摘要、工具轨迹）。
2. **实现** 工具包装的 **before/after** 计时与错误捕获。
3. **设计** API 延迟直方图：P50/P95/P99 与模型维度切片。
4. **解释** 为何 Transcript 应 **append-only**（审计、续接、并发），并说清它与「可清理 / 可删除」的边界。
5. **对接** Perfetto（18.2）与资源清理（18.4）：同一 `turnId`。

---

## 生活类比：飞机黑匣子

- **Transcript** 是黑匣子：**发生了什么**按时间顺序记下，且**只追加、不改写旧行**。不过黑匣子保留多久由策略决定——本地 transcript 默认保留 30 天（`cleanupPeriodDays`），也可以 `claude purge` 清掉。
- **工具计时** 是每个仪表的**读数间隔**：哪块表异常一目了然。
- **API 延迟** 是**塔台响应时间**：管制慢，整条航线堵。

---

## Transcript 记录模式

> **官方口径**（2026-12）：Claude Code 默认把会话记录写成 JSONL，路径 `~/.claude/projects/<project>/<session-id>.jsonl`（`<project>` 是工作目录路径把非字母数字字符替换为 `-`）。每行是一个 JSON 对象：消息、工具调用/结果、发给模型的请求记录或元数据。**格式是内部实现、随版本变化**，脚本应优先用 `/export`、`claude -p --output-format json` 或 hooks 收到的 `transcript_path`，而不是直接解析。

下表是**教学扩展 schema**（在「一行一条事件」的基础上，方便讲解如何把 `turnId` 与工具 span 挂上去）：

| 字段 | 说明 |
|------|------|
| `turnId` | UUID（教学字段，用于串联同一回合的事件） |
| `ts` | ISO 时间 |
| `actor` | user / agent / sub-agent id |
| `model` | 如 `opus` / `sonnet`（官方别名） |
| `inputDigest` | hash 或截断摘要 |
| `outputDigest` | 同上 |
| `toolSpans` | 有序数组 |
| `status` | ok / error / aborted |

```mermaid
flowchart LR
  U[用户输入] --> T[Transcript append]
  A[Agent思考] --> T
  K[工具调用] --> T
  R[模型输出] --> T
  T --> S["本地 jsonl<br/>~/.claude/projects/…"]
```

---

## 教学示意（非源码还原）：追加写本地 transcript

```typescript
import { appendFile } from "node:fs/promises";
import { join } from "node:path";

type TranscriptEvent =
  | { type: "user"; text: string; turnId: string; ts: string }
  | { type: "assistant"; text: string; turnId: string; ts: string }
  | { type: "tool"; name: string; ms: number; ok: boolean; turnId: string; ts: string }
  | { type: "fault"; stage: string; message: string; turnId: string; ts: string };

// 真实位置：~/.claude/projects/<encoded-cwd>/<session-id>.jsonl
// （<encoded-cwd> = 工作目录路径中非字母数字字符替换为 "-"）
function transcriptPath(sessionId: string) {
  return join(process.env.HOME!, ".claude", "projects", "<encoded-cwd>", `${sessionId}.jsonl`);
}

export async function appendTranscript(sessionId: string, e: TranscriptEvent) {
  // structuredClone 做序列化快照（嵌套数组也随行冻结），避免调用方事后修改对象
  const line = JSON.stringify(structuredClone(e));
  // 只追加一行；多条一起写时可批量拼接后一次 appendFile，并定期 fsync，
  // 不要每条事件都同步 fsync（低延迟目标会变成毫秒级）
  await appendFile(transcriptPath(sessionId), line + "\n", "utf8");
}
```

**为什么 append-only**（三条理由）：

1. **审计保真**：旧行不被改写，事后复盘看到的就是当时写下的内容。
2. **可重放 / 可续接**：`claude -c` / `--resume` 从同一份 jsonl 恢复会话；崩溃后最多丢最后一行。
3. **并发写简单**：只追加不需要跨进程文件锁改旧内容。

**边界（与 18.6 对齐）**：append-only 指**行内不改写**；整行/整个文件仍可按策略删除——`cleanupPeriodDays`（默认 30 天，最小 1）在启动时按年龄清理，`claude purge` 可立刻删除项目数据，`--no-session-persistence`（配合 `claude -p`）可让单次运行不落盘。

**真实的可配置项**（官方，2026-12）：

| 目的 | 设置 |
|------|------|
| 更改 30 天保留期 | `cleanupPeriodDays`（`settings.json`） |
| 所有模式都禁止写 transcript | `CLAUDE_CODE_SKIP_PROMPT_HISTORY`（环境变量） |
| 单次非交互运行不落盘 | `--no-session-persistence`（配合 `claude -p`） |
| 限制 `-p` / Agent SDK 会话的 transcript 大小 | `CLAUDE_CODE_TRANSCRIPT_LOCAL_GC`（环境变量） |
| 搬迁存储目录 | `CLAUDE_CONFIG_DIR`（环境变量） |

---

## 工具调用计时包装器

```typescript
type ToolFn<TArgs, TRes> = (args: TArgs) => Promise<TRes>;

function instrumentTool<TArgs, TRes>(
  name: string,
  fn: ToolFn<TArgs, TRes>,
  sessionId: string,
  turnId: string
): ToolFn<TArgs, TRes> {
  return async (args) => {
    const t0 = performance.now();
    try {
      const res = await fn(args);
      void appendTranscript(sessionId, {
        type: "tool",
        name,
        ms: performance.now() - t0,
        ok: true,
        turnId,
        ts: new Date().toISOString(),
      });
      return res;
    } catch (e) {
      void appendTranscript(sessionId, {
        type: "tool",
        name,
        ms: performance.now() - t0,
        ok: false,
        turnId,
        ts: new Date().toISOString(),
      });
      throw e;
    }
  };
}
```

---

## API 延迟监控

```typescript
type LatencySample = { route: string; ms: number; model?: string; ts: number };

const samples: LatencySample[] = [];

export function recordApiLatency(s: LatencySample) {
  samples.push(s);
  // 教学：内存数组；需要上报时用官方 OpenTelemetry 导出（monitoring-usage）或自建直方图
}

export function p95(values: number[]) {
  if (!values.length) return 0;
  const a = [...values].sort((x, y) => x - y);
  // nearest-rank：ceil(0.95 * n) - 1；n 很小时（如 n=2）仅供参考，生产用直方图
  const idx = Math.min(a.length - 1, Math.ceil(0.95 * a.length) - 1);
  return a[idx];
}
```

| 指标名（示意） | 类型 | 标签 |
|----------------|------|------|
| `claude_api_latency_ms` | histogram | `model`, `region` |
| `tool_duration_ms` | histogram | `tool` |
| `turn_total_ms` | summary | `agent_mode` |

> 想接官方观测栈时，不必自己造指标名：用 `claude --debug` 看本地日志，或用 [OpenTelemetry 导出](https://code.claude.com/docs/en/monitoring-usage) 把每用户 token / 成本 / 工具活动送入你自己的观测系统。

---

## 全链路 ID 贯通

```mermaid
flowchart TB
  turnId[turnId]
  traceId[traceId from Perfetto]
  turnId --> L[日志]
  traceId --> L
  turnId --> T[Transcript]
  traceId --> P[Perfetto trace]
```

> 官方 OpenTelemetry 里，hooks 输入字段 `prompt_id` 与 OTel 事件属性 `prompt.id` 是同一个值，可用来把 hook 输出与遥测关联。

---

## 存储与保留策略

| 层级 | 保留 | 备注 |
|------|------|------|
| 本地 transcript（jsonl） | 默认 30 天（`cleanupPeriodDays`，最小 1） | 启动时按年龄清理；`claude purge` 可立即删除 |
| 本地 debug 日志（`~/.claude/debug/`） | 同上 | 只在 `--debug` / `/debug` 开启时写入 |
| 若你在自建服务：热 / 温 / 冷 | 7 天 / 90 天 / 1 年+（设计示例） | **不是** Claude Code 行为，仅作自建集中式落盘的设计参考 |

---

## 隐私与脱敏

> 官方文档明确：transcript 是**明文**，凡是经过工具的内容（文件内容、命令输出、粘贴文本）都会写入磁盘；transcript 还可能包含发给模型的 system prompt、工具定义、请求参数与加载的 `CLAUDE.md`。对外分享或上报前必须自行脱敏。

| 数据 | 策略 |
|------|------|
| 源代码文本 | 仅 hash + 行号 |
| env 秘密 | 永不写入 Transcript |
| 用户消息 | 按策略掩码邮箱/电话 |

---

## 与成本分析（第 17 篇）

| Transcript 字段 | 用于 |
|-------------------|------|
| `model` | 分模型账单核对（对照 `/usage` 的按模型分解） |
| `toolSpans` | 识别异常频繁工具调用 |
| `tokens`（若记录） | 与实际 API usage 对账（官方 `/usage` 的 Session 块可看 token 用量） |

---

## 自测

1. 为何 `Object.freeze` 事件对象（教学）有助于审计心智？它有什么局限？
2. `instrumentTool` 中若 `fn` 内部再次调用未包装工具，会出现什么观测盲区？
3. P95 与 P99 分别适合哪种告警？

> **答案提示**：1. 阻止调用方事后改字段，减少「记录与事实不符」；但 `Object.freeze` 是浅冻结，嵌套的 `toolSpans` 数组仍可变，所以示例改用 `structuredClone` 序列化快照；2. 嵌套调用的耗时会算进外层工具，且失败无法归因到内层工具；3. P95 看常态尾部退化，P99 看极端长尾与抖动。

---

## Dashboard 草图（文字）

- **Panel A**：每分钟 turn 数
- **Panel B**：API P95 按模型
- **Panel C**：工具失败率 TopN
- **Panel D**：aborted 占比

---

## 小结

- **Transcript append-only** 是可信叙事的基础（行内不改写），但**保留期与删除**由 `cleanupPeriodDays` / `claude purge` 控制；**工具计时**定位局部慢；**API 延迟**定位网络/服务端慢。
- **turnId + traceId** 把日志、追踪、会话记录缝成一条线。
- 与 **Perfetto、资源清理、错误恢复** 共用同一套事件总线最省事；要接官方观测栈则用 OpenTelemetry。

---

*上一节：[02-perfetto.md](./02-perfetto.md) · 下一节：[04-resource-cleanup.md](./04-resource-cleanup.md)*
