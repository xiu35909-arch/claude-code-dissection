# 10.6 反偷懒机制与工人角色提示词（教学法，非源码）

> **系列**：拆解 Claude Code · 第 10 篇

> **口径说明**：本节讲的是**作者总结的派工方法**，不是 Claude Code 官方源码里的「机制」。旧稿把一段中文工人提示词标为「原文」并建议「原样粘贴」，既没有出处，也有把未经证实的内部提示词当官方文本再分发的风险；本版改称「工人角色提示词模板（作者整理）」，并按官方 2026-12 子代理口径重写（`Agent` 工具、自定义子代理、`tools` 收窄）。

---

## 学习目标

1. **定义**主 Agent 分配任务时的**模糊指令反模式**（如「基于发现修 Bug」）及其危害。
2. **撰写**合格派工单：**路径 + 行号 + 期望行为 + 验收**，禁止把「想清楚」甩给子 Agent。
3. **说出**工人角色提示词要点：**被派出的工人不是经理；少问多做；不要再派生子代理**（设计原则）。
4. **关联**反偷懒与 **Verification**：模糊输入 → 模糊实现 → **FAIL/PARTIAL** 概率上升。

---

## 生活类比：装修工单

若你对工人说「看着弄」，你会得到**随机风格的墙漆**。若你说「客厅东墙，色号 NN-01，两遍面漆，验收按验收清单逐项拍照留证」，工人才能**一次性做对**。主 Agent 写子任务同理：**模糊指令 = 授权偷懒**。

---

## 反偷懒：主 Agent 的责任边界

```mermaid
flowchart TB
  BAD["模糊: 基于发现修 bug"] --> R1[子代理猜]
  R1 --> R2[补丁随机]
  R2 --> R3[Verification FAIL]
  GOOD["明确: 路径+行号+期望"] --> S1[子代理执行]
  S1 --> S2[可对照验收]
  S2 --> S3[高概率 PASS]
```

```mermaid
sequenceDiagram
  participant 父
  participant 工人
  participant 工具
  父->>工人: 含糊: 你看着办
  工人->>工具: 试探性修改
  工人-->>父: 大量追问/假设
  父->>工人: 明确: file.go:120-160 行为 X
  工人->>工具: 精准补丁
  工人-->>父: 简短摘要
```

---

## 禁止的模糊指令（示例表）

| 模糊说法 | 问题 | 改写方向 |
|----------|------|----------|
| 「基于你的发现修 Bug」 | 发现不在父上下文 | 父 Agent **先合并 Explore** 再写行号 |
| 「优化一下性能」 | 无基线无指标 | 指定函数/接口 + pprof 场景 |
| 「重构这块」 | 范围不明 | 文件列表 + 禁止行为 + 允许行为 |
| 「对齐业界最佳实践」 | 不可测试 | 给出具体规范链接或规则条目 |
| 「顺便修一下测试」 | 无测试名 | `TestFoo_Bar` + 期望断言 |

---

## 合格派工单模板（Worker / general-purpose）

可直接作为 `general-purpose` 的 `prompt`，或写进 `.claude/agents/worker.md` 正文（其正文即子代理系统提示）：

```markdown
【身份】你是被派来执行具体任务的工人子代理，不是经理。不要向用户或父级反复提问；
        直接调用工具完成工作；不要再派生子代理（本任务由父 Agent 统一拆分与调度）。

【范围】仅修改 `internal/billing/invoice.go` 第 142-201 行及同文件内直接必要的 import。

【问题】当 `TaxRate` 为 nil 时当前会 panic。

【期望】在计算总价前使用默认税率 0；记录 debug 日志一行（已有 logger）。

【禁止】不得修改 `go.mod`；不得重命名导出符号。

【验收】`go test ./internal/billing/...` 全绿；若红，自行修复至绿或回报精确错误块。

【输出】1) 变更摘要 2) 触及文件列表 3) 测试输出摘要
```

---

## 工人角色提示词模板（作者整理，可贴入 prompt 或自定义子代理正文）

以下段落建议由 **父 Agent** 在每次派 **Worker** 时**整体或略作裁剪**附带。它由作者按公开讨论**重写**，不是官方文本，也不是对泄露提示词的逐字照录：

```text
你是被派来执行具体任务的工人子代理，不是经理。
不要向用户或父级反复提问；信息不足时，基于仓库中可见的证据做最小合理假设并继续，
并在最终摘要里注明你做了哪些假设。
直接调用工具干活：读、搜、改、跑测试。
不要再派生子代理：本任务由父 Agent 统一拆分与调度。
若信息缺失到无法继续（例如缺少密钥，或存在无法从仓库判断的产品二选一），
停止执行，并在摘要中写一行：BLOCKED: 需要确认 ……
```

> 据社区对 v2.1.88 快照的还原（未经官方确认），内部提示中曾见「subagent 不得调用 Task」一类约束；2026-12 官方默认允许子代理再派生（最多三层），但可在自定义子代理的 `tools` 中省略 `Agent` 来让它真正无法派生（见 10.9）。提示词里的禁令是**软约束**，`tools` 省略才是硬约束。

---

## 为何建议「子 Agent 少提问」？

| 原因 | 说明 |
|------|------|
| 延迟 | 问答往返拉长 wall time |
| 上下文漂移 | 子窗口与父窗口易不一致 |
| 责任回滚 | 失败时难以判定「谁没问清」 |

**例外**：致命缺失（如密钥、产品二选一）可由子 Agent **单次**在摘要中标注 `BLOCKED: 需人类确认 X`，但不应展开多轮闲聊。

> 这是本书的**派工约定**，不是产品强制：官方子代理仍可向你提问（后台子代理的权限提示会回到主会话），但清晰的派工单能显著减少往返。

---

## 与 Explore/Plan 的衔接

| 步骤 | 负责方 | 产出 |
|------|--------|------|
| 宽搜 | Explore | 路径+行号候选 |
| 战略 | Plan | 阶段与风险 |
| **合并** | **父 Agent** | **去模糊**后的工单 |
| 施工 | Worker | diff |

**父 Agent 禁止**把「合并」甩给 Worker：那是**经理活**。

---

## 派工前自检（教学伪代码，非源码）

```text
function dispatch_worker(explore_result, bug_report):
  require explore_result.paths.non_empty
  for each change:
    require change.file
    require change.line_range
    require change.expected_behavior
    require change.verification_command
  prompt = render_template(WORKER_TEMPLATE, change)
  Agent(subagent_type="worker", description=short_task_name(change), prompt=prompt)
  # worker 为 .claude/agents/worker.md 中定义的自定义子代理（或改用 general-purpose）
```

---

## Verification 对模糊派的「报复链」

```mermaid
flowchart TB
  V["Verification: Try to break it"]
  V --> T[跑 Test/Lint/Build]
  T -->|红| F[FAIL]
  T -->|部分| P[PARTIAL]
  M[模糊派工] -.->|提高概率| F
```

模糊派工 → 子 Agent **过度猜测** → 测试未覆盖分支 → **adversarial probes** 抓穿 → **FAIL** 或 **PARTIAL**。

---

## 反模式对照表（经理 vs 工人）

| 经理（父/Coordinator）应做 | 工人（Worker）应做 |
|----------------------------|-------------------|
| 合并 Explore 输出 | 按行号改 |
| 决定并行/串行 | 不调度他人 |
| 写清验收命令 | 跑命令并贴摘要 |
| 对接 Verification 结果 | 不「自评满分」 |

---

## 案例：从模糊到明确

**模糊**：「Worker：根据前面讨论修登录。」

**明确**：

- 文件：`auth/login.go`  
- 行号：`88-112`（`VerifyPassword`）  
- 期望：连续失败 5 次后锁定 15 分钟；错误信息不区分用户不存在与密码错误  
- 验收：`go test ./auth -run TestLogin` + `curl` 样例两条  

---

## 小结

- **反偷懒**核心：**主 Agent 去模糊**，子 Agent **执行**。
- **工人角色提示词**减少无效对话，推荐写明「不要再派生」；要硬约束就在 `tools` 中省略 `Agent`。
- 与 **Verification** 形成压力：**含糊工单 → 更易 FAIL**。

---

## 自测

1. 写出两句「模糊指令」并改写为「明确工单」。  
2. 工人角色提示词的三条要点是什么？  
3. 为什么合并 Explore 结果不该由 Worker 代劳？

<details>
<summary>参考答案</summary>

1. 例1「优化一下性能」→「`repo/report.go:210-260` 的 `BuildReport` 在 1 万行数据下 p95 超过 2s，改为走索引并附 `EXPLAIN` 对比」；例2「顺便修一下测试」→「修 `TestInvoice_NilTaxRate`，期望 nil 税率按 0 计算且不 panic」。  
2. ①你是工人不是经理，不要再派生子代理；②少问多做，信息不足时做最小合理假设并在摘要注明；③直接调用工具干活，确实无法继续时返回 `BLOCKED:`。  
3. 合并需要全局视野（多路结果去重、冲突判断、契约锁定），Worker 看不到其它子任务结果；应由父 Agent 合并后再下发明确工单。

</details>

---

*上一节：[10.5 Coordinator](./05-coordinator.md) · 下一节：[10.7 Verification](./07-verification-agent.md)*
