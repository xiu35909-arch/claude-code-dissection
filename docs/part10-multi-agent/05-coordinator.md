# 10.5 Coordinator 协调器（项目经理调度）

> **系列**：拆解 Claude Code · 第 10 篇

> **口径说明**：**Coordinator 不是官方内建的 `subagent_type`**，而是本书对「主 Agent 亲自担任调度者」这一**教学角色/工作模式**的称呼。据社区对 v2.1.88 快照的还原（未经官方确认），快照中曾见 `COORDINATOR_MODE` 一类内部模式；2026-12 官方对外提供的相近能力是 subagents（`Agent` 工具）、agent teams（实验性）与 dynamic workflows。本节中的「Worker」同样是由 `general-purpose` 或自定义 `.claude/agents/worker.md` 承担的教学角色。

---

## 学习目标

1. **描述** Coordinator 模式下主 Agent 的**项目经理**心智：拆阶段、派工、汇总。
2. **设计** Phase 1 **并行**宽搜与 Phase 3 **按文件相交关系**并行/串行修改策略，降低**文件冲突**概率。
3. **解释**为何「改同一热点文件或共享接口契约」应**排队**，而「改互不相交且无共享契约的文件」可**并行**。
4. **对接** Explore / Plan / Worker / Verification 在协调流中的**时间序**。

---

## 生活类比：工地总包

**Coordinator** 像总包项目经理：同时安排水电工、木工**并行**勘测（Phase 1），但在**同一面墙**上不能两人同时开槽——必须**串行**（Phase 3）。验收员（Verification）独立巡检，不站队某工种。

---

## Coordinator 模式总览

```mermaid
flowchart TB
  M["主 Agent = Coordinator（调度模式）"] --> P1[Phase 1 并行搜索]
  P1 --> W1[Worker 搜模块 A]
  P1 --> W2[Worker 搜模块 B]
  P1 --> W3[Worker 搜模块 C]
  W1 --> MERGE[Phase 2 合并蒸馏结果]
  W2 --> MERGE
  W3 --> MERGE
  MERGE --> P3[Phase 3 并行/串行修改]
  P3 --> V["Phase 4 Verification（独立）"]
```

```mermaid
sequenceDiagram
  participant C as Coordinator（主会话）
  participant W1 as Worker1
  participant W2 as Worker2
  participant W3 as Worker3
  C->>W1: Phase 1 并行 Agent 调用
  C->>W2: Phase 1 并行 Agent 调用
  C->>W3: Phase 1 并行 Agent 调用
  W1-->>C: 摘要 A
  W2-->>C: 摘要 B
  W3-->>C: 摘要 C
  C->>W1: Phase 3 改 file1（先）
  C->>W2: Phase 3 改 file2（无共享契约时可与 α 并行；有契约时后置）
```

```mermaid
flowchart LR
  subgraph parallelOK [可并行]
    A[file_a.go]
    B[file_b.css]
  end
  subgraph serialNeed [需串行或单工人]
    H[hotspot.tsx 多处编辑]
  end
```

---

## Phase 设计模板（推荐）

沿用 10.1 的统一 Phase 编号：

| 阶段 | 目的 | 并行度 | 典型子 Agent |
|------|------|--------|--------------|
| Phase 0 | 明确目标、范围与验收标准 | 单线程 | 主 Agent（可与用户确认） |
| Phase 1 | 宽搜、建候选集 | **高**（3+ 只读子代理） | `Explore` / `general-purpose` 只读搜 |
| Phase 2 | 锁定修改列表与顺序（可请 Plan 出方案） | 单线程思考 | 主 Coordinator（+ 可选 `Plan`） |
| Phase 3 | 落地修改 | **按文件不相交并行**；相交或共享契约则**串行** | Worker（自定义 `worker` 或 `general-purpose`） |
| Phase 4 | 质检 | 独立 | Verification（自定义 `verifier`） |

---

## 典型调度：Phase 1 三只 Worker 并行搜索

**目标**：尽快获得「全库与 Bug 相关的触点」。

```markdown
Coordinator 指令（示意）

Phase 1 — 并行（3 次 Agent 调用）：
- Worker A：搜索关键字 `timeout` 于 `services/` 下，返回路径+行号。
- Worker B：搜索 `retry` 于 `pkg/net/` 下。
- Worker C：Explore 只读列 `infra/` 与 `deploy/` 中与外部调用相关文件。

description 用 3-5 词任务名（如「搜 timeout」），方便在 /tasks 面板辨认。
```

合并规则：Coordinator **去重路径**，**标注冲突假设**，再进入 Phase 2。

> 旧稿建议所有 description 统一加 `Fork started — processing in background:` 前缀以「提升缓存命中」——该机制不成立（`description` 不进入模型请求），本版已删除，详见 10.8。

---

## Phase 3：按文件相交关系决定并行或串行

是否可并行，不看「是不是不同文件」，而看**改动之间有没有共享写面**：

| 情形 | 示例 | 是否可并行 |
|------|------|------------|
| 文件不相交且无共享契约 | `api/handlers/foo.go` 与 `worker/processor/bar.go` 各自独立修复 | **可并行** |
| 文件不相交但共享接口契约 | A 改函数签名，B 的调用方代码依赖该签名 | **串行**：先契约、后调用方 |
| 同一文件、不同函数 | `hotspot.tsx` 内两处编辑 | 建议**串行**或单 Worker（避免 diff 冲突） |
| 同一函数 / 共享状态 / 锁 | 两人改同一限流锁逻辑 | **必须串行**或单 Worker |
| 共享配置键或 merge 热点 | 同改 `config.yaml` 的同一 key | **串行**或单 Worker |

| 顺序 | Worker | 文件 | 说明 |
|------|--------|------|------|
| 1 | Worker-α | `api/handlers/foo.go` | 改动不依赖 β，可独立完成并给简短摘要 |
| 2 | Worker-β | `worker/processor/bar.go` | 与 α 无共享契约时**可与 α 并行**；若依赖 α 的接口契约则等 α 完成后再派 |

| 时间片 | 并行版（两文件不相交且无共享契约） | 串行版（共享接口契约） |
|--------|------------------------------------|------------------------|
| T1 | Worker α 改 `foo.go`；Worker β 改 `bar.go` | Worker α 改 `foo.go` 并给出接口契约摘要 |
| T2 | 父 Agent 汇总、检查接口一致性 | Worker β 基于 α 的新契约改 `bar.go` |
| T3 | Phase 4 Verification | Phase 4 Verification |

若 **同一文件**：

```mermaid
flowchart LR
  WX[Worker 单线程] --> F[hotspot.go]
  F --> WX2[或排队：等前一子代理结束]
```

---

## 调度示意（教学伪代码，非源码）

```text
# 非真实语言，仅表达协调逻辑（不是泄露源码）
phase1 = [
  Agent(subagent_type="Explore",          description="搜 services",  prompt="…搜 services/…"),
  Agent(subagent_type="Explore",          description="搜 pkg/net",   prompt="…搜 pkg/net/…"),
  Agent(subagent_type="general-purpose",  description="列 infra",     prompt="…只读列 infra/…"),
]
results = gather(phase1)
plan = coordinator_merge(results)
# worker 为 .claude/agents/worker.md 中定义的自定义子代理
phase3 = [
  Agent(subagent_type="worker", description="改 handlers/foo", prompt="改 api/handlers/foo.go 第 40-80 行…"),
  Agent(subagent_type="worker", description="改 processor/bar", prompt="改 worker/processor/bar.go 第 10-55 行…"),
]
```

实际在 Claude Code 中由**主 Agent**通过多次 **`Agent` 工具调用**实现：主会话派生的子代理默认在**后台**运行，完成后以通知形式回到主会话；并发数受上限约束（2026-12 官方：v2.1.349 起默认 64 或 32，取决于机器内存，可用 `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS` 调整），超限时后派的任务排队等待。

---

## Coordinator 与 Plan/Explore 的分工

| 角色 | 贡献 |
|------|------|
| Explore | Phase 1 **只读**候选，轻量 |
| Plan | Phase 2 前给出**风险与阶段**蓝图 |
| Coordinator | **拍板**并行度与顺序 |
| Worker | **执行** |
| Verification | **判决** |

---

## 冲突类型与策略表

| 冲突类型 | 现象 | 策略 |
|----------|------|------|
| 文件级 | 两 Worker 同改一文件 | **串行**或单 Worker |
| 契约级 | A 改接口 B 未跟进 | Phase 2 **锁定契约**再派工（串行） |
| 测试级 | 单元绿、集成红 | Verification **FAIL**，回滚或补测 |
| 过程级 | 子任务描述含糊 | **反偷懒**（10.6）重写 prompt |

---

## 反模式

| 反模式 | 后果 |
|--------|------|
| Phase 1 只派一只 Worker 全库盲跑 | 时延大、上下文噪声 |
| Phase 3 并行改同一文件 | diff 冲突、逻辑撕裂 |
| 跳过合并直接派下一波 | 重复劳动/矛盾补丁 |
| Coordinator 亲自写大量代码 | 失去调度视角 |

---

## 与消息路由的关系（10.10）

Coordinator 应要求子 Agent 返回**固定字段**：`summary` / `touched_files` / `open_questions`，便于父级**路由**到下一轮调用。

---

## 案例简叙：配置热更新

1. **Phase 1**：三只只读子代理并行搜 `config`、`viper`、`watch`。  
2. **Phase 2**：合并后锁定 `internal/config/loader.go` 与 `cmd/agent/main.go`。  
3. **Phase 3**：两文件互不相交且无共享契约时，可并行两只 Worker；若两处共享同一把锁或同一配置键的解析逻辑，则**串行**。  
4. **Phase 4 Verification**：`go test` + 对抗性「坏 YAML」输入。

---

## 小结

- Coordinator = **项目经理**：**并行宽搜、串行热点、合并蒸馏**。
- Phase 1 **多路并行**，Phase 3 **按文件相交关系与共享契约**决定并行或排队。
- 与 **Verification** 配合形成**调度→执行→判决**闭环。

---

## 自测

1. 何时 Phase 3 必须串行？  
2. Phase 1 并行三只 Worker 的收益与成本各是什么？  
3. Coordinator 输出合并时最少应检查哪三类信息？

<details>
<summary>参考答案</summary>

1. 改动落在同一文件/同一函数/共享锁或共享配置键，或存在接口契约依赖（A 改签名、B 依赖）时必须串行；互不相交且无共享契约时可并行。  
2. 收益：缩短 wall time、降低单窗口噪声、多视角覆盖；成本：token 成倍、汇总与一致性检查、可能重复搜索、并发上限内排队。  
3. 路径去重与真实性、冲突假设/共享契约、每条结论的证据（行号/命令输出）；对应 `summary` / `touched_files` / `open_questions` 三组字段。

</details>

---

*上一节：[10.4 Plan](./04-plan-agent.md) · 下一节：[10.6 反偷懒](./06-anti-lazy.md)*
