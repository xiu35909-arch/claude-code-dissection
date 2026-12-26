# 第 10 篇：多 Agent 系统 · 10.1 蜂群作战

> **路径**：`docs/part10-multi-agent/index.md`  
> **系列**：拆解 Claude Code

> **版本与来源**：本部分关于多 Agent 协作、`Coordinator` / `Worker` / `Verification` 等角色的架构描述，参考 2026-03 公开流传的 Claude Code v2.1.88 快照的社区还原与分析，未经 Anthropic 官方确认；子代理（subagents）、`Agent` 工具（旧称 `Task`）、内置与自定义子代理、后台运行与恢复、嵌套深度、agent teams 等产品行为已按 2026-12-22 官方文档核对（https://code.claude.com/docs/en/sub-agents 、https://code.claude.com/docs/en/agents 、https://code.claude.com/docs/en/agent-teams 、https://code.claude.com/docs/en/tools-reference 、https://code.claude.com/docs/en/prompt-caching）。**Coordinator / Worker / Verification 是作者提炼的教学角色，不是官方内建子代理**——2026-12 官方文档列出的内置子代理为 `Explore`、`Plan`、`general-purpose`，另有 `claude`、`statusline-setup`、`claude-code-guide`、`web-fetch` 等内置助手。本书为非官方独立读本。

---

## 学习目标

完成本节学习后，你应该能够：

1. **解释**为何在复杂工程任务中，单一大上下文 Agent 往往不如「蜂群式」多 Agent 分工。
2. **区分**「一个人扛全场」与「项目经理 + 工人」两种心智模型，并对应到 Coordinator / Worker 等（教学）角色。
3. **说出** Claude Code 中通过 **Agent 工具**（旧称 **Task**）派生子代理的基本机制，以及子代理**独立上下文**、向父 Agent **返回蒸馏结果**的含义。
4. **建立**对后续小节（角色全图、只读 Explore/Plan、Verification、缓存条件、扁平派工）的整体路线图。

---

## 生活类比：从「全能厨师」到「中央厨房」

想象一家餐厅在晚高峰要出两百份套餐。

- **单打独斗**：一位厨师同时接单、洗菜、切配、炒菜、摆盘——短期可能撑住，但**错误率上升、节奏混乱、无法并行**。
- **蜂群作战**：主厨（类似 **Coordinator / 主 Agent**）拆单：冷菜台、热灶、面点**并行**；需要改同一口锅里的配方时则**串行**排队，避免两人同时加盐。

软件仓库里的「改 Bug、跑测试、搜全库引用」同理：**搜索与验证可以并行**，**改同一文件**往往需要**串行**或明确分工，否则冲突与「口头交代不清」会指数级放大。

---

## 为什么需要多 Agent？

| 维度 | 单 Agent | 多 Agent（合理编排） |
|------|----------|----------------------|
| 上下文 | 所有探索、计划、实现挤在同一窗口，易被噪声淹没 | 子任务**独立窗口**，父 Agent 只收**摘要** |
| 并行度 | 本质串行思考 | 可 **Phase 并行** 多路探索（受工具与策略约束） |
| 专业度 | 同一套提示承担所有角色 | **Explore / Plan / 自定义子代理**等**角色专用**系统提示 |
| 风险 | 「又写又评」易自我确认偏误 | **Verification** 与写代码方**利益隔离** |
| 成本与缓存 | 长对话重复多 | 子代理**独立缓存**；只有 **fork 子代理**（继承父会话）才能首次请求就读到父会话缓存（见 10.8） |

---

## 从「单打独斗」到「蜂群」：心智模型切换

```mermaid
flowchart LR
  subgraph solo [单 Agent]
    A1[读代码] --> A2[想方案]
    A2 --> A3[改文件]
    A3 --> A4[自评]
  end
```

```mermaid
flowchart TB
  subgraph swarm [多 Agent 蜂群（教学角色划分）]
    M[主 Agent / Coordinator 调度模式] --> W1[Worker / 子任务 A]
    M --> W2[Worker / 子任务 B]
    M --> E[Explore 只读]
    M --> P[Plan 只读]
    M --> V[Verification 独立验证]
    W1 --> R1[蒸馏结果]
    W2 --> R2[蒸馏结果]
    E --> Re[路径/符号清单]
    P --> Rp[阶段与风险]
    V --> Ver[PASS/FAIL/PARTIAL]
    R1 --> M
    R2 --> M
    Re --> M
    Rp --> M
    Ver --> M
  end
```

```mermaid
sequenceDiagram
  participant User as 用户
  participant Parent as 主 Agent
  participant Agent as Agent 工具（旧称 Task）
  participant Child as 子代理
  User->>Parent: 复杂目标
  Parent->>Agent: 派生子任务(subagent_type + prompt)
  Agent->>Child: 独立上下文 + 子代理定义的系统提示
  Child->>Child: 工具调用(读/写/测…)
  Child-->>Parent: 结构化摘要/最终结果
  Parent-->>User: 汇总与下一步
```

---

## Agent 工具：派生子代理的机制（概念层）

在 Claude Code 的抽象模型中，**Agent 工具**（旧称 **Task**，v2.1.88 快照的社区材料中也常写作 `AgentTool`）是「派生子代理」的入口：父 Agent 不直接在自身上下文里完成所有探索，而是把任务**委派**给具有**独立上下文窗口**的子代理；子代理运行结束后，只把**最终结果**（例如文件路径列表、结论段落、测试输出摘要）返回给父 Agent 合并——父对话看不到子代理中间的工具调用与输出。

**调用示意（教学示意，非泄露源码）**——字段按 2026-12 官方 `Agent` 工具口径，详见 [6.7 Agent 工具](../part06-tool-system/07-agent-tool.md)：

```json
{
  "tool": "Agent",
  "subagent_type": "Explore",
  "description": "定位 payment 引用",
  "prompt": "只读搜索：列出所有引用 payment.Service 的 Go 文件路径…"
}
```

要点：

- `subagent_type` 选择子代理类型（**大小写敏感**）：官方内置 `Explore`、`Plan`、`general-purpose`、`claude`、`statusline-setup`、`claude-code-guide`、`web-fetch`，或你在 `.claude/agents/<name>.md` 中定义的自定义子代理（如 `worker`、`verifier`）。
- **只读不是入参**：没有 `readonly: true` 这个字段。内置 `Explore` / `Plan` 的只读来自工具集——它们不含 `Edit` / `Write` / `NotebookEdit`，但仍**可用 `Bash` 与 MCP 工具**（详见 10.3、10.4）。
- `description` 是显示在任务面板的**简短任务描述**，`prompt` 才是交给子代理的完整任务说明（写法见 10.6）。
- 子代理的其它约束（工具清单、模型、权限模式、最大轮数）写在**子代理定义文件**的 frontmatter 里，而不是每次调用传参，详见 10.2。
- 子代理**能否再派生子代理**：2026-12 官方默认允许嵌套（最多三层，可用 `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` 调整）；本书推荐默认**扁平派工**作为设计原则（见 10.9）。

---

## 子 Agent 独立上下文与「蒸馏返回」

| 概念 | 含义 |
|------|------|
| 独立上下文 | 子代理的对话与工具轨迹与父级隔离，避免父窗口被中间步骤塞爆 |
| 蒸馏结果 | 父 Agent 需要的是**决策级信息**（改哪些文件、证据链、测试是否红），而非每一次 `grep` 的原始输出 |
| 父级职责 | 合并多路子结果、解决冲突、安排串行/并行阶段 |

---

## 何时不该用多 Agent？

多 Agent 不是银弹。以下情况**优先单 Agent**或小步迭代：

- 改动范围极小（单文件数行）。
- 任务无法被拆成**可验证**的子目标（拆了就丢上下文）。
- 过度派生导致**汇总成本**高于**直接动手**。

---

## 本篇路线图（第 10 篇 12 节）

| 小节 | 文件 | 主题 |
|------|------|------|
| 10.1 | `index.md` | 蜂群作战与 Agent 机制总览 |
| 10.2 | `02-six-agents.md` | 六类角色全图：官方内置 vs 自定义 vs 协作模式 |
| 10.3 | `03-explore-agent.md` | Explore 只读探索 |
| 10.4 | `04-plan-agent.md` | Plan 只读规划 |
| 10.5 | `05-coordinator.md` | Coordinator 调度模式与并行/串行 |
| 10.6 | `06-anti-lazy.md` | 反偷懒与工人角色提示词（教学法） |
| 10.7 | `07-verification-agent.md` | Verification：Try to break it |
| 10.8 | `08-cache-optimization.md` | 子代理与 Prompt 缓存条件 |
| 10.9 | `09-anti-recursion.md` | 防无限递归（设计原则：优先扁平） |
| 10.10 | `10-message-routing.md` | 父子消息路由 |
| 10.11 | `11-swarm-vs-coordinator.md` | Swarm（并行探索）vs Coordinator（集中调度） |
| 10.12 | `12-practice.md` | 实践：设计多 Agent 工作流 |

**全篇统一的工作流 Phase 编号**（10.5、10.11、10.12 共用）：

| 阶段 | 做什么 | 并行性 |
|------|--------|--------|
| Phase 0 | 明确目标、范围与验收标准 | 串行（主 Agent / 人机确认） |
| Phase 1 | 并行只读探索，收敛候选文件与行号 | 并行 |
| Phase 2 | 父 Agent 合并结果、锁定修改列表与顺序（可请 Plan 出方案） | 串行 |
| Phase 3 | Worker 落地修改：文件不相交可并行，相交或共享契约则串行 | 视文件相交关系 |
| Phase 4 | Verification 独立验证并给出 PASS / FAIL / PARTIAL | 独立 |

---

## 小结

- **蜂群作战**的本质是：**分工、并行、可验证、可汇总**。
- **Agent 工具**（旧称 Task）负责派生子代理；子代理有**独立上下文**，向父 Agent 返回**蒸馏结果**。
- **主 Agent** 应像项目经理一样：**明确子任务边界**，并为 **Verification** 与实现方留出**利益隔离**空间（10.7 展开）。

---

## 自测 checklist

- [ ] 能否用「中央厨房」类比解释并行与串行的取舍？
- [ ] 能否说明「独立上下文」解决了什么问题？
- [ ] 是否理解「扁平派工」在架构上的必要性，以及它与官方默认可嵌套行为的关系？

<details>
<summary>参考答案</summary>

1. 并行适合互不依赖的搜索/验证；同一文件、同一函数或共享契约的修改要串行，否则冲突。  
2. 子代理的中间工具输出留在自己的窗口，父窗口只收摘要，避免上下文被噪声塞满，也便于隔离权限与模型。  
3. 扁平派工让成本、责任与审计都停在一个调度平面；官方 2026-12 默认允许子代理再派生（最多三层），但本书推荐默认单层，必要时显式设深度上限。

</details>

---

## 深入：复杂任务中的「证据链」

蜂群模式的一个隐藏收益是：**每一类子 Agent 产出不同形态的证据**。

| 证据类型 | 典型产出者 | 父 Agent 合并时检查什么 |
|----------|------------|-------------------------|
| 存在性 | Explore | 路径是否真实、引用是否完整 |
| 可行性 | Plan | 阶段是否可执行、依赖是否闭环 |
| 正确性 | Worker | 补丁是否落在约定行号/文件 |
| 外部性 | Verification | Build/Test/Lint/HTTP 是否客观失败 |

父 Agent 若跳过某一类证据（例如只有代码 diff 没有测试），系统整体**置信度**应主动降级，并在对用户汇报时标明 **PARTIAL**（与 10.7 对齐）。

---

## 与「子 Agent 缓存」的关系（10.8 预告）

子代理默认从**独立上下文**起步，有自己的 system prompt 与工具集，所以首次请求**不会**读父会话的缓存，而是逐步建立自己的缓存；只有 **fork 子代理**（继承父会话完整 system prompt、工具与历史）才能首次请求就读到父会话的缓存。想提高复用率，关键是把**稳定内容放在前面、可变内容放在后面**，并满足 prompt cache 的**前缀逐字节一致**与 `cache_control` 断点条件（见 10.8 与 [17.5 子 Agent 缓存](../part17-performance-cost/05-sub-agent-cache.md)）。

> 旧版书稿建议在 `description` 中统一写 `Fork started — processing in background` 来「命中缓存」——这个机制**不成立**：`description` 是显示在任务面板的简短描述，**不进入**子代理的模型请求。

---

## 防递归与组织边界（10.9 预告）

若不加限制地允许「子 Agent 再派生子 Agent」，会出现：

1. **深度爆炸**：每层都复制一套工具与提示，成本不可控。
2. **责任模糊**：失败时难以判定是哪一层指令含糊。
3. **死锁风险**：循环委派「你再去派一个人看看」。

因此，本书推荐的设计原则是：**默认扁平派工，由父 Agent 统一持有 Agent 派发权**。2026-12 官方文档说明子代理默认可以再派生（最多三层），但可在自定义子代理的 `tools` 中省略 `Agent` 或设 `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=1` 关闭嵌套。据社区对 v2.1.88 快照的还原（未经官方确认），早期内部提示中也曾见「subagent 不得调用 Task」一类约束。

```mermaid
flowchart TB
  OK[父 Agent] --> C1[子 Agent A]
  OK --> C2[子 Agent B]
  BAD[子 Agent A] -.->|本书建议: 不再派生| X[孙 Agent]
```

---

## Coordinator 模式的直观结构（10.5 预告）

在 **Coordinator** 心智下，主 Agent **不急于亲自改代码**，而是：

- **Phase 1**：并行派出多只只读 Worker / Explore 做宽搜索，收敛候选文件集合。
- **Phase 2**：主 Agent 根据蒸馏结果**锁定**修改列表与顺序（可请 Plan 出方案）。
- **Phase 3**：对**不相交且无共享契约的文件**可并行；对**同一热点文件或共享接口契约**应**串行**派工，避免冲突。
- **Phase 4**：独立 Verification 判决。

| 步骤 | 动作 | 并行性 |
|------|------|--------|
| Phase 1 | Worker 搜 A / B / C（只读） | 并行 |
| Phase 2 | 主 Agent 合并、锁定文件与行号 | 串行 |
| Phase 3 | Worker 改 file1、file2（两文件不相交且无共享契约） | 可并行 |
| Phase 3（另一种情形） | 两文件共享接口契约，或改同一文件 | 串行 / 单 Worker |
| Phase 4 | Verification | 独立 |

---

## 「反偷懒」在总览层的含义（10.6 预告）

主 Agent 常犯的一类错误是：给子 Agent 一句「根据你的发现修 Bug」。这在工程上等于**把责任推给子上下文**，且子 Agent **没有你的全局产品约束**。正确做法是：**文件路径 + 行号范围 + 期望行为 + 复现步骤**（或测试名）。工人角色提示词则强调：被派出的 Worker **不是经理**，**不要再委派**、**少问多做**——这是教学法约定，不是官方源码里的机制（见 10.6）。

---

## Verification 为何是「全场最佳设计」之一（10.7 预告）

**Verification** 的核心口号是：**Try to break it**。它被要求：

- **严禁**「只读代码就认为 OK」。
- **必须**跑可执行检查：**Build / Test / Lint**；前端项目可用浏览器自动化，后端可用 **curl** 实测（按项目类型选用，见 10.7）。
- 使用 **adversarial probes**（对抗性探测）挑战边界条件。
- 输出 **PASS / FAIL / PARTIAL**，且与写代码 Agent **利益隔离**（不能互相「给面子」）。

> 注意：官方内置子代理里**没有** `verification` 类型；落地方式是自建 `.claude/agents/verifier.md`，或另起一次独立的 `general-purpose` 调用（10.7 给出配置示例）。

---

## 术语速查表

| 术语 | 解释 |
|------|------|
| Fork（本书旧稿用法） | 旧稿用「Fork」泛指派生子代理。官方语境中，**fork 子代理**特指继承父会话完整 system prompt、工具与历史的子代理（`/subtask` 或 fork 模式启动）；与 `--fork-session` 的**会话分叉**不是一回事。本版正文统一称「派生子代理」，仅在讲官方 fork 时保留 Fork 一词 |
| 蒸馏结果 | 压缩后的结论文本/结构化要点，回传父级 |
| 只读模式 | 工具集不含 `Edit` / `Write` / `NotebookEdit`；`Bash` 仍可用，须靠任务约定只做无副作用命令 |
| 利益隔离 | Verification 与实现方目标对立统一：找茬 vs 修码 |
| 前缀缓存 | 请求开头（system → tools → messages）逐字节一致且命中 `cache_control` 断点时才可复用；见 10.8 |

---

## 常见误解

**误解 1**：「子 Agent 越多越好。」  
**正解**：子 Agent 数量上升会带来**汇总与一致性**成本；应有**阶段门控**。

**误解 2**：「Explore 可以顺便改个小文件。」  
**正解**：Explore/Plan 的**只读**来自工具集不含写文件工具，是**安全与职责**设计，不是建议项（10.3、10.4）。

**误解 3**：「Verification 看一下 diff 就行。」  
**正解**：必须以**可执行检查**为主，代码审查为辅（10.7）。

---

## 迷你案例：登录异常流量上升

1. **Phase 1（并行）**：Worker A 搜 `login` 相关路由；Worker B 搜限流中间件；Explore 列 `auth` 包目录与最近改动。
2. **Phase 2（主 Agent）**：合并路径清单，锁定 `middleware/rate_limit.go:88-120` 与 `handlers/login.go:40-55`。
3. **Phase 3（修改）**：Worker1 改限流；Worker2 改 handler（两文件不相交且无共享契约时可并行；否则串行）。
4. **Phase 4（Verification）**：跑单测 + `curl` 登录接口 + adversarial 探测（错误密码、空 body、超大 payload）。
5. **判决**：若 Lint 红但功能绿 → **PARTIAL**，要求修复 Lint 后再 PASS。

---

## 与 Swarm 模式的对照（10.11 预告）

**Swarm** 更强调**对等与自治**的多路探索；**Coordinator** 更强调**中心化调度与阶段门**。二者可混合：早期大范围并行探索，后期 Coordinator 收口。需要说明：官方文档没有名为「Swarm」的功能，本节把 Swarm 用作作者类比的「并行探索模式」；官方相近能力是 subagents、agent teams（实验性）与 dynamic workflows。详见 `11-swarm-vs-coordinator.md`。

---

## 延伸阅读（本仓库内）

- [10.2 六类角色全图](./02-six-agents.md)
- [10.10 消息路由](./10-message-routing.md)
- [10.12 实践](./12-practice.md)

---

## 版本对照与资料来源

- **2026-12 官方文档**（本版事实基线）：[Sub-agents](https://code.claude.com/docs/en/sub-agents)、[Run agents in parallel](https://code.claude.com/docs/en/agents)、[Agent teams](https://code.claude.com/docs/en/agent-teams)、[Tools reference](https://code.claude.com/docs/en/tools-reference)、[Prompt caching](https://code.claude.com/docs/en/prompt-caching)、[Hooks](https://code.claude.com/docs/en/hooks)（子代理相关事件 `SubagentStart` / `SubagentStop`）。
- **2026-03 v2.1.88 快照社区还原**（未经官方确认）：`Worker` / `Verification` 等内部角色与 `COORDINATOR_MODE` 之类的内部模式说法来自社区分析材料，本版一律标注为「教学角色」或「社区还原」。
- 集成到你的内部文档时，请以当前版本的 `Agent` 入参与子代理 frontmatter 为准；旧版书稿中的 `readonly`、`model: "fast"`、`subagent_type: "explore"`（小写）、`generalPurpose` 等写法**均非官方口径**，已在本版更正。

---

*下一节：[10.2 六类角色全图](./02-six-agents.md)*
