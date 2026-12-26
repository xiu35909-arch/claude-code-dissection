# 10.11 Swarm 与 Coordinator（并行探索 vs 集中调度）

> **系列**：拆解 Claude Code · 第 10 篇

> **口径说明**：Claude Code 官方文档中**没有**名为「Swarm」的功能或模式。本节把 **Swarm** 用作作者类比的「**并行探索模式**」（去中心化、多路各自探索），把 **Coordinator** 用作「**集中调度模式**」（主 Agent 调度子代理）的教学称谓。官方产品中与此相近的能力有：subagents（[sub-agents](https://code.claude.com/docs/en/sub-agents)）、agent teams（**实验性、默认关闭**，需设 `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`，见 [agent-teams](https://code.claude.com/docs/en/agent-teams)）与 dynamic workflows（[workflows](https://code.claude.com/docs/en/workflows)）。据社区对 v2.1.88 快照的还原（未经官方确认），内部存在名为 Coordinator 的模式，但不代表官方对外提供名为 `coordinator` 的 `subagent_type`。

---

## 学习目标

1. **对比**「并行探索模式（Swarm 类比）」（对等、发散）与「集中调度模式（Coordinator）」（中心调度）的适用场景。
2. **选择**在宽搜、收敛、落地、验证各阶段分别偏向哪种模式。
3. **解释**二者如何**混合**：早期并行宽搜 + 晚期集中收口。
4. **关联**反偷懒、防递归、Verification 在两种模式下的**共性要求**。

---

## 生活类比：跳蚤市场 vs 连锁总部

**Swarm** 像**跳蚤市场**：多个摊主各自吆喝、各自发现顾客，**没有**统一麦克风，但**覆盖面大**。**Coordinator** 像**连锁总部**：分区经理听汇报、排班、决定谁先补货——**强中心**、**强阶段门**。软件里：**未知问题**常先并行发散；**强交付**常收集中调度。

---

## 双模式概念图

```mermaid
flowchart TB
  subgraph swarm [Swarm 倾向 并行探索]
    A1[子 Agent A 自治探索]
    A2[子 Agent B 自治探索]
    A3[子 Agent C 自治探索]
    A1 --- A2
    A2 --- A3
  end
```

```mermaid
flowchart TB
  subgraph coord [Coordinator 倾向 集中调度]
    C0[主 Agent] --> C1["Agent 1"]
    C0 --> C2["Agent 2"]
    C0 --> C3["Agent 3"]
    C1 & C2 & C3 --> C0
  end
```

---

## 对照总表

| 维度 | Swarm（并行探索，作者类比） | Coordinator（集中调度） |
|------|-----------------------------|--------------------------|
| 官方对应 | 无同名功能；相近：并行 subagents、agent teams（实验性）、workflows | 主 Agent 通过 `Agent` 工具调度子代理（默认用法） |
| 决策中心 | **弱** / 多路并行各自探索 | **强** / 父 Agent 拍板 |
| 适用阶段 | 未知问题、**发散** | 已知路线、**收敛交付** |
| 汇总成本 | 可能高（重复） | 中等（显式 merge） |
| 冲突处理 | 事后发现 | **Phase 2** 预先排序 |
| 风险 | 上下文碎片化、重复劳动 | 中心瓶颈、调度失误 |
| 与 Verification | **仍需独立** | **仍需独立** |

---

## 何时偏并行探索（Swarm 类比）？

| 场景 | 理由 |
|------|------|
| 新仓库 onboarding | 多视角快速扫 |
| 根因不明 incident | 并行假设验证（只读为主） |
| 技术调研 | 广撒网收集替代方案 |

**注意**：并行探索**不是**鼓励无限制嵌套；官方默认允许子代理再派生（最多三层），但本书仍建议**扁平**（10.9）。

---

## 何时偏 Coordinator（集中调度）？

| 场景 | 理由 |
|------|------|
| 明确里程碑发布 | 阶段门 + 责任到人 |
| 多文件改造需**顺序** | **串行** Worker（10.5） |
| 大团队仿真 | 角色分明（Explore/Plan/Worker/Verify） |

---

## 混合模式（推荐）

沿用 10.1 的统一 Phase 编号：

```text
Phase 0：明确目标、范围与验收标准
Phase 1（偏 Swarm）：3 路 Explore / 只读搜索并行宽搜
Phase 2（Coordinator）：父 merge → 锁定路径与顺序（可请 Plan 出方案）
Phase 3（Coordinator）：Worker 按文件相交关系并行或串行修改
Phase 4（独立）：Verification 判决
```

```mermaid
flowchart TB
  S[Phase 1 并行宽搜] --> M[Phase 2 集中 merge]
  M --> D[Phase 3 集中派工]
  D --> V[Phase 4 Verification]
```

---

## 与「反偷懒」的共性

无论哪种模式，**模糊指令**都会放大无效探索：

| 模式 | 模糊指令的后果 |
|------|----------------|
| 并行探索 | 多子 Agent **重复跑偏** |
| 集中调度 | **错误并行**浪费 |

**父 Agent** 必须在进入 Phase 1 前给出**搜索边界**（目录/关键字/时间范围）。

---

## 与缓存（10.8）

两种模式都**不能**靠统一 `description` 文案命中缓存（`description` 不进入模型请求）；真正相关的是：同类型子代理复用同一份定义（system prompt + 工具集一致）时前缀更稳定，fork 子代理可读父会话缓存。并行任务越多，越值得观察 `cache_read_input_tokens` 与 `/cost`，见 10.8。

---

## 与消息路由（10.10）

- **并行探索**：父 merge **负担重** → 更需要 **结构化返回**。  
- **Coordinator**：路由 **显式**，但仍依赖 **蒸馏** 质量。

---

## 案例对照

**场景**：全库「慢查询」优化。

| 模式 | 做法 |
|------|------|
| 并行探索向 | 三子分别搜 ORM、索引、日志配置 |
| 集中调度 | 父合并后指定 **只改** `queries/report.sql` 与 `index migration` 顺序 |

若全程并行无收口 → 可能三人**各改一处**冲突。若全程无宽搜 → **搜索覆盖**不足。

---

## 反模式

| 反模式 | 说明 |
|--------|------|
| 假 Swarm：子 Agent 再派一堆孙代理 | 官方允许但易失控；本书建议扁平（10.9） |
| 假 Coordinator：父从不 merge | 并行失控 |
| 无 Verification | 两种模式**都**不可信 |

---

## 选型速查

```mermaid
flowchart TD
  Q{问题边界清吗?}
  Q -->|否| SW[先并行宽搜]
  Q -->|是| CO[直接集中调度]
  SW --> M[merge]
  M --> CO
```

---

## 小结

- **并行探索（Swarm 类比）** = **发散、覆盖**；**Coordinator** = **收敛、调度**。  
- **混合**最常见：**宽搜 → 收口 → 独立验证**。  
- **扁平派工、反偷懒、利益隔离** 两种模式**都要**。

---

## 自测

1. 何时不应使用纯并行探索？  
2. Coordinator 的最大风险是什么？  
3. 写出一个你项目里的三阶段混合流程。

<details>
<summary>参考答案</summary>

1. 已知路线且需要严格顺序的交付（如多文件共享契约的迁移）、改动很小、或汇总成本会超过直接动手时；还有需要成员互相讨论协商时，可考虑官方 agent teams（实验性）。  
2. 中心瓶颈与调度失误：父 Agent 若不 merge、不锁定契约就派工，会引发冲突或重复劳动。  
3. 例：Phase 1 三个 Explore 并行搜 ORM / 索引 / 日志配置 → Phase 2 父合并锁定一个 SQL 文件与一条索引迁移顺序 → Phase 3 单个 Worker 修改（或两个不相交文件并行）→ Phase 4 自定义 verifier 跑基准与 EXPLAIN 对比。

</details>

---

## 与 Verification 的「模式无关」原则

无论哪种模式，**Verification** 都必须：

- **Try to break it**（10.7）  
- **PASS/FAIL/PARTIAL** 附**命令证据**  
- 与实现子 Agent **会话隔离**

---

## 团队规模与模式倾向（经验法则）

| 团队 / 使用场景 | 倾向 |
|-----------------|------|
| 单人 + 超大仓 | 先并行宽搜再集中调度 |
| 强发布火车 | Coordinator 主导 |
| 研究型探索（spike） | 并行探索向 |

---

## 术语对照

| 口语 | 本文含义 |
|------|----------|
| 蜂群（Swarm） | 多子 Agent 并行探索（**扁平**），作者类比名，非官方功能名 |
| 协调器（Coordinator） | 主会话的集中 merge 与派工模式（教学角色） |
| 混合 | 并行宽搜 → 集中调度 → 独立验证 的流水线 |

---

*上一节：[10.10 消息路由](./10-message-routing.md) · 下一节：[10.12 实践](./12-practice.md)*
