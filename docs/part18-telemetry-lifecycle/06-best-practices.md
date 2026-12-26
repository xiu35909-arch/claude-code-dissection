# 18.6 排障与可观测性：从用户反馈到本地证据链

> **本节焦点**：把 18.1–18.5 的能力**落到 Claude Code 自己身上**：本地有哪些排障入口（`/debug`、`claude --debug`、`/status`、`/doctor`、`/usage`）、证据存在哪里（transcript、debug 日志）、怎样从一句「刚才卡住了」走到可复现的结论。文末保留一节「若你在自建 Agent 服务（延伸）」，讲 SLO、告警与灰度。

---

## 学习目标

1. **列出** Claude Code 的本地排障入口：`claude --debug`、`/debug`、`/status`、`/doctor`、`/usage`、`/context`。
2. **说明** 会话记录与 debug 日志的位置、格式与保留期（`~/.claude/projects/…jsonl`、`~/.claude/debug/<session-id>.txt`、`cleanupPeriodDays`）。
3. **演练** 一条证据链：用户反馈 → 时间/会话 → transcript → debug 日志 → 资源与限流。
4. **规范** 日志字段：`level`、`traceId`、`turnId`、`agentId`、**无密钥**。
5. **制定**（延伸）自建服务的发布 checklist：特性开关、回滚、灰度。

---

## 生活类比：医院急诊分诊

- **监控**是分诊台体温血压：**常态数据**（`/status`、`/usage`）。
- **告警**是红灯：**哪条线索先看**取决于严重程度。
- **日志**是病历：**后续会诊**都靠它（transcript 与 debug 日志）。
- **调试**是影像科：**定位病灶**，不是猜。

---

## 本地可观测性入口一览

| 入口 | 作用 | 备注 |
|------|------|------|
| `claude --debug` | 开启调试日志；可带分类过滤，如 `--debug='mcp,startup'` | 过滤只在 `=` 写法生效；`--debug` 本身不往终端打印日志 |
| `claude --debug-file <path>` | 把调试日志写到指定文件（隐式开启 debug） | 优先于 `CLAUDE_CODE_DEBUG_LOGS_DIR` |
| `/debug [description]` | 会话内开启调试日志并读日志排查问题（内置 Skill） | 默认关闭；中途运行只从那一刻开始记录 |
| debug 日志文件 | 每次开启 debug 的会话写一份 | `~/.claude/debug/<session-id>.txt` |
| `/status` | 版本、模型、账号、连通性、设置来源；可看当前会话类型 | 回复过程中也可运行 |
| `/doctor` / `claude doctor` | 安装与配置体检（`claude doctor` 为只读终端诊断；`/doctor` 可提修复建议） | 装不上、配置不生效先跑它 |
| `/usage`（`/cost`、`/stats` 为别名） | 当前会话 token 用量、费用估算、订阅用量条 | API 与订阅两套口径 |
| `/context [all]` | 查看上下文窗口被什么占满 | 配合 `/compact` |
| `/insights` | 生成本机近期会话的分析报告 | 写到 `~/.claude/usage-data/report.html` |
| `/bug`（别名 `/share`；`/feedback` 打开同一对话框） | 带会话上下文反馈问题；第三方提供商或无 Anthropic 凭据时写入本地 `~/.claude/feedback-bundles/` | 发送前有同意页 |
| `claude --safe-mode` | 禁用自定义配置启动，排查「是不是配置惹的祸」 | 设 `CLAUDE_CODE_SAFE_MODE` |
| `claude purge [path]` | 删除某项目的本地状态（transcript、任务、debug 日志、文件历史等） | `--dry-run` 可预览 |
| OpenTelemetry 导出 | 把每用户 token、成本、工具活动送入你自己的观测栈 | 自建/企业观测的官方路径（[Monitor usage](https://code.claude.com/docs/en/monitoring-usage)） |

> 以上入口与参数以 2026-12 官方文档（commands / cli-reference / claude-directory / costs / sessions）为准；版本不同可能有差异。

---

## 观测四维矩阵（本地视角）

| 维度 | 示例指标 | 数据源 |
|------|----------|--------|
| 可用性 | 回合是否完成 / 被中断 | transcript 的 `status`、debug 日志 |
| 延迟 | 首 token、API 用时、工具用时 | debug 日志、OpenTelemetry、statusline |
| 成本 | 会话 token / 费用、订阅用量 | `/usage`（Session 块与计划用量条）、OpenTelemetry |
| 资源 | shell 子进程数、MCP 连接数、上下文占用 | `/context`、`/tasks`、进程表、`/status` |

```mermaid
flowchart TB
  subgraph 本地证据
    T[transcript<br/>~/.claude/projects/…jsonl]
    D[debug 日志<br/>~/.claude/debug/…txt]
    U["/usage、/status、/context"]
  end
  subgraph 可选导出
    O[OpenTelemetry exporter]
  end
  T --> C[排障结论]
  D --> C
  U --> C
  O -.-> C
```

---

## 结构化日志片段

本地 CLI 的「日志」主要是 debug 日志与会话记录；如果你在写自己的工具/插件并想输出结构化日志，可参考下面的最小字段集（pino 只是示例库）：

```typescript
import pino from "pino"; // 第三方库，仅作示例

const log = pino({ level: process.env.LOG_LEVEL ?? "info" });

export function logTurn(opts: {
  traceId: string;
  turnId: string;
  msg: string;
  model: string;
}) {
  log.info(
    {
      traceId: opts.traceId,
      turnId: opts.turnId,
      model: opts.model,
    },
    opts.msg
  );
}
```

| 字段 | 必须？ |
|------|--------|
| `traceId` / `spanId` | 强烈推荐（与 18.2 的追踪一致） |
| `turnId` / `prompt_id` | 推荐；官方 hooks 的 `prompt_id` 与 OTel 事件属性 `prompt.id` 同值 |
| `userId` | 视合规 |
| `prompt` 全文 / 密钥 / token | 通常禁止 |

---

## 调试剧本（复制即用）

1. **拿到线索**：用户的时间点、会话 id（`/status` 或会话文件）、或复现步骤；若问题正在发生，先 `claude --debug` 或 `/debug`。
2. **拉取 transcript**：打开 `~/.claude/projects/<project>/<session-id>.jsonl`（或 `claude --resume` 后 `/export` 看渲染版），按时间找到那一回合：用户输入 → 工具链 → 错误。
3. **读 debug 日志**：看 `~/.claude/debug/<session-id>.txt`（可用 `--debug='mcp,startup'` 缩小范围）；官方文档里的 hook 记录、MCP schema 被拒、分类器模型、权限跳过原因等都写在这里。记得日志只在开启 debug 后才有。
4. **看资源与上下文**：`/context` 是否接近窗口上限；`/tasks` 或进程表是否残留 shell；MCP 是否在 `/mcp` 里显示异常。
5. **看限流与用量**：是 429 / 订阅用量上限吗？用 `/usage` 看用量与重置时间；必要时 `/rate-limit-options`；若是 API 侧问题，对照 18.5 的重试分类与 `Retry-After`。

```mermaid
flowchart LR
  U[用户反馈] --> I[时间 / 会话 id]
  I --> TR[transcript：那一回合]
  I --> DBG[debug 日志]
  TR --> C[结论]
  DBG --> C
```

---

## 本地排障手册（复制即用）

```markdown
## 429 / 用量上限
1. 先看 `/usage`：是速率限制还是订阅用量窗口用完
2. 订阅：等重置或 `/rate-limit-options`；API：核对配额与 `Retry-After`
3. 复核是否刚切到更高默认档模型，或某个工具在刷请求

## 上下文膨胀
1. `/context` 看占用大头（工具输出、记忆、skill 描述）
2. `/compact [focus]` 或 `/rewind`；必要时新开会话
3. 检查是否把大文件/长日志整段读进了上下文

## MCP 工具不可用
1. `/mcp` 看连接状态
2. `claude --debug='mcp'` 后复现，读 `~/.claude/debug/<session-id>.txt`
3. 检查 MCP server 启动命令与凭据，而非只看 Claude 的报错

## 内存上涨 / 卡顿
1. 对自建宿主做 heap snapshot
2. 检查 sessionCache 与 transcript 缓冲（18.3/18.4 的教学结构）
3. 杀 shell 不会释放 Node heap——别把 killShell 当内存修复手段

## 配置 / 安装异常
1. `claude doctor` 或 `/doctor`
2. `claude --safe-mode` 判断是否自定义配置导致
3. 仍有问题用 `/feedback` 附带上下文反馈
```

---

## 可观测性优先的 PR 模板（自建工具 / 插件）

```markdown
## 可观测性
- [ ] 新增代码路径是否打点 / 写 debug 日志？
- [ ] 是否增加 PII 或密钥进日志？
- [ ] 是否需要更新文档里的排障步骤（18.6）？
```

---

## 若你在自建 Agent 服务（延伸）

> 以下内容面向「自己运营多租户 Agent 服务」的读者，**不是** Claude Code 的产品行为。

### SLO 与错误预算（示例）

| 项 | 示例 |
|----|------|
| 可用性 SLO | 回合成功率 ≥ 99%（按 30 天窗口） |
| 延迟 SLO | 首 token P95 < 10s；整回合 P95 < 60s |
| 错误预算 | `(1 - SLO) × 窗口请求数`；预算耗尽即冻结非紧急发布 |

### 告警分级表

| 级别 | 条件（示例） | 响应 |
|------|----------------|------|
| P1 | 成功率 < 90% 持续 10m | 电话 |
| P2 | 首 token P95 > 10s 或 turn P95 > 60s 持续 20m | IM |
| P3 | 单工具失败率突增 | 工单 |

### 特性开关与灰度

| 实践 | 说明 |
|------|------|
| 服务端下发 flag | 对齐第 14/15 篇的模型：服务端下发 + 客户端 `process.env.CLAUDE_*` 一类开关；不要自造变量名 |
| 关闭实验性 MCP server 开关 | 是「特性开关」而非「因 API 异常而 kill switch」 |
| 配置远端下发 | 避免发版才能关功能 |
| 灰度 | 按 workspace/租户百分比开放，并盯成功率、延迟、错误率 |

### 日志查询示例（伪 PromQL / Loki，仅自建服务）

```logql
{app="agent-gateway"} |= "turnId=abc123"
```

```promql
histogram_quantile(0.95, sum(rate(agent_api_latency_ms_bucket[5m])) by (le))
```

### Runbook 联动

| 步骤 | 工具 | 产出 |
|------|------|------|
| 1 | 日志 `traceId` | 时间窗口 |
| 2 | transcript `turnId` | 决策链还原 |
| 3 | trace slice（OTel / Perfetto） | 慢在模型还是工具 |
| 4 | 指标 | 是否系统性故障 |

### 与合规

| 要求 | 做法 |
|------|------|
| GDPR / 数据删除 | 本地：`claude purge`、删除 `~/.claude/projects/` 对应会话；自建服务：按主体删除导出与日志 |
| SOC2 | 访问审计与加密静态存储；本地 transcript 是明文，需靠磁盘加密与访问控制 |
| 企业 SSO | 日志脱敏用户标识 |

### 发布 Checklist

- [ ] 特性开关默认值
- [ ] 回滚脚本 / 镜像 tag
- [ ] 仪表盘已加新 slice category
- [ ] on-call 文档更新

---

## 自测

1. 为何 **P95** 比 **平均值** 更适合延迟 SLO？
2. 日志里放 **API key** 的替代方案是什么？
3. 灰度发布时**最先**观察哪三个指标？

> **答案提示**：1. 平均值会被大量快请求拉低，掩盖长尾；2. 只记 key 的指纹/前缀或引用 ID，正文不落盘；3. 成功率、延迟（首 token / turn P95）、错误率（含 429 与工具失败率）。

---

## 小结（全篇收束）

- **本地三入口**先搞清楚：`--debug` / `/debug` 看过程，transcript 看事实，`/status` `/usage` `/context` 看状态与成本；`/doctor` 查安装与配置。
- **调试剧本**把「玄学」变「工序」：先固定时间与会话，再沿着 transcript → debug 日志 → 资源 → 限流逐层缩小范围。
- 自建服务才需要 SLO、告警分级、灰度与 Runbook；这些是延伸，不要和 Claude Code 本地行为混为一谈。

第 18 篇从 **进程调度** 到 **性能追踪**、**会话记录**、**资源清理**、**错误恢复**、**排障实践**，形成闭环：**看得见、停得掉、救得起、查得到**。

---

*第 18 篇完。下一篇：[第 19 篇 实战 Lab](../part19-labs/index.md) · 回顾性能与成本：[第 17 篇](../part17-performance-cost/index.md)*
