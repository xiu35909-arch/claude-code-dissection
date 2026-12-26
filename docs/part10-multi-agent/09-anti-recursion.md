# 10.9 防无限递归（设计原则：优先扁平派工）

> **系列**：拆解 Claude Code · 第 10 篇

> **口径说明**：本节需要区分两件事。
> 1. **官方现状（2026-12）**：子代理**默认可以**再派生子代理，最多三层（`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` 可调；设为 `1` 关闭嵌套）。到达深度上限时，`Agent` 工具对子代理不可用（fork 除外，但调用会报错）。要让某个自定义子代理不能派生，可在其 `tools` 中省略 `Agent` 或加入 `disallowedTools`。fork 本身不能再派生 fork。
> 2. **社区对 v2.1.88 快照的还原（未经官方确认）**：社区分析材料中常把子代理描述为单层、不得再调用 `Task`；旧稿据此写成「平台层硬约束」，与本版核对的官方行为不符。
>
> 因此，本节保留「防无限递归」作为**架构设计原则**——推荐默认扁平派工、由父 Agent 统一调度——而不是对当前产品的描述。参考：https://code.claude.com/docs/en/sub-agents

---

## 学习目标

1. **陈述**官方嵌套现状（默认最多三层）与本书推荐的单层扁平做法。
2. **分析**若允许无限制递归委派，会在**成本、责任、死锁**上产生哪些问题。
3. **掌握**扁平化拆分：由**父 Agent** 统一持有 **Agent** 派发权。
4. **关联**工人角色提示词（10.6）：Worker 提示词中写明「不要再派生」，必要时用 `tools` 硬约束。

---

## 生活类比：俄罗斯套娃式派活

若经理派组长，组长再派副组长，副组长再派「临时负责人」，最后**没人真正搬砖**，只剩**开会链**。工程上对应 **token 与 wall time 爆炸**。正确做法是：**一个调度平面**（父/Coordinator）**扁平**派工到执行面（Worker）。

---

## 递归风险示意图

```mermaid
flowchart TB
  ROOT[父 Agent] --> C1[子 Agent A]
  ROOT --> C2[子 Agent B]
  C1 -.->|"本书建议: 不再派生"| X[孙 Agent]
  C2 -.->|"本书建议: 不再派生"| X
```

```mermaid
sequenceDiagram
  participant 父
  participant 子
  participant 假想的孙
  父->>子: Agent 调用
  Note over 子,假想的孙: 本书建议 子不再派生
  子-->>父: 蒸馏结果
```

---

## 为何要防无限递归？

| 问题 | 说明 |
|------|------|
| 成本 | 每层独立上下文，**指数级** token |
| 延迟 | 串行等待子子任务，**墙钟时间**不可控 |
| 责任 | 「谁的理解错了」在深层栈中**不可审计** |
| 死锁 | A 等 B、B 等 A 的委派环 |
| 工具风暴 | 并发工具调用在深层放大 |

官方对此已有工程约束：默认深度上限三层 + 并发子代理上限（v2.1.349 起，按机器内存默认 64 或 32），超限排队或回收 `Agent` 工具。但对**单个工作流**而言，默认扁平仍是更可控的选择。

---

## Agent 工具与嵌套：官方现状 vs 本书建议

**官方 2026-12 行为**：

- 子代理默认可以再派生子代理，最多三层（相对主会话）；到上限时对子代理收回 `Agent` 工具，由它自己完成剩余工作并返回一份摘要。
- `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=2` 限制为两层，`=1` 关闭嵌套。
- 需要保持只读/不可委派的子代理：在 `tools` 中省略 `Agent`，或把它加入 `disallowedTools`。
- 终端里嵌套子代理在子代理面板中显示为树，仍有后代的节点标 `(+N)`。
- fork 不能再派生 fork。

**本书建议（设计原则）**：

```text
推荐（扁平）：
  Parent --Agent--> Child --tools--> done --summary--> Parent

需要嵌套时（显式、有限深度、有理由）：
  Parent --Agent--> Child --Agent--> GrandChild --> Child --> Parent
```

仅在「被委派的任务本身会裂成多个并行子任务」（例如审查子代理按每条发现派一个验证子代理）时，才考虑让子代理再派生；并在父 Agent 的派工单里写明深度上限与回报方式。

---

## 扁平化拆分模式

| 原错误思路 | 扁平替代 |
|------------|----------|
| 「子 Agent 你再派一个人搜」 | 父 Agent **直接**发起第二次 `Agent` 调用 |
| 「让孙 Agent 写测试」 | 父 Agent 派 **Verification**（自定义 `verifier`） |
| 「子 Agent 内部再 plan」 | 父 Agent 先 **Plan** 只读，再派 **Worker** |

```mermaid
flowchart TB
  F[父 Agent] --> E1["Agent: Explore"]
  F --> E2["Agent: Explore"]
  F --> W["Agent: Worker"]
  F --> V["Agent: Verification"]
```

---

## 自定义子代理里如何写明「不要再派生」（示意）

**硬约束**：在自定义子代理的 frontmatter 中不授予 `Agent` 工具。

```markdown
---
name: worker
description: 按父 Agent 的明确工单执行单点修改并回报摘要
tools: Read, Edit, Write, Bash, Grep
model: sonnet
---

你是被派来执行具体任务的工人子代理，不是经理。
不要再派生子代理；若任务太大，停止并把拆分建议写进摘要（NEEDS_SPLIT: …）交给父 Agent。
```

**软约束**：在 prompt 里加一句英文或中文禁令，例如（教学示意，非官方文本）：

```text
Do not spawn subagents. If the task is too large, return a structured
decomposition request for the parent agent.
```

工人角色提示词（10.6）应与此**一致**。

---

## 与 Explore/Plan 只读的关系

只读子代理若有权再派生子代理，可能通过「找个帮手改文件」绕过只读约定。官方给出的解法是：对需要保持只读的子代理，**在 `tools` 中省略 `Agent`** 或加入 `disallowedTools`——这比只写提示词更可靠。

---

## 误用场景与纠正

| 误用 | 纠正 |
|------|------|
| Worker prompt 写「你再开个子任务」 | 删除；改由父 Agent 拆 |
| 子 Agent 发现任务太大就自行派一堆孙代理 | 返回 `NEEDS_SPLIT` 结构化块给父；或父侧设 `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=1` |
| Coordinator 在子会话里再当 Coordinator | **单平面**：仅父会话调度 |
| 子代理把 `Agent` 工具当默认选项 | 用 `tools` 省略 `Agent`，并写明深度上限 |

---

## 边界：父 Agent 连续多次 Agent 调用是否递归？

**否**。同一 **父上下文** 连续发起 `Agent` 调用属于**广度扁平**，不是深度递归。

```mermaid
flowchart LR
  P[父] --> T1["Agent 1"]
  P --> T2["Agent 2"]
  P --> T3["Agent 3"]
```

---

## 监控与排障

| 征兆 | 可能原因 |
|------|----------|
| 出现 `(+N)` 的嵌套树且层级很深 | 子代理在自行派生，考虑设深度上限或收窄 `tools` |
| 重复搜索 | 子代理无法委派又没拿到足够上下文 → 父应合并 Explore 结果 |
| 费用暴增 | 多个并行子任务无门控；检查并发与嵌套深度 |
| 出现 `Concurrent subagent limit reached` | 并发达到上限（可用 `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS` 调整），后派任务排队 |

---

## 与缓存（10.8）的协同

扁平派工使同一类型子代理反复使用同一份定义，system prompt / tools 前缀稳定，便于观察缓存表现；深层嵌套会让前缀组合难以分析，也更容易让每层系统提示各不相同。

---

## 案例

**错误**：Worker 被提示「若不确定就再 spawn 一个 Explore」。  
**正确**：Worker 返回 `UNCERTAIN: 需在 pkg/foo 全量 grep`，父 Agent 再派一次 `Explore`。

---

## 小结

- **官方 2026-12**：子代理默认可再派生（最多三层），可在 `tools` 省略 `Agent` 或设 `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=1` 关闭嵌套。
- **本书建议**：默认**扁平派工**——由父 Agent 统一持有 `Agent` 派发权，降低成本、责任与死锁风险。
- 子 Agent 发现任务过大时，返回 `NEEDS_SPLIT` 结构化块交父 Agent 处理。

---

## 自测

1. 为何「孙 Agent」会放大成本？  
2. 子 Agent 发现任务过大时应如何响应？  
3. 父 Agent 连发 3 次 `Agent` 调用是否违规？官方默认允许子代理再派生吗？

<details>
<summary>参考答案</summary>

1. 每层都是独立上下文，token 随层数相乘；等待链变长、责任难审计、还可能形成委派环。  
2. 返回 `NEEDS_SPLIT` / `UNCERTAIN` 结构化摘要，说明需要父 Agent 拆分的范围与理由，而不是自行继续派生。  
3. 不违规——同一父上下文连续派发是广度扁平。官方 2026-12 默认允许子代理再派生（最多三层），本书只是推荐默认扁平作为更可控的设计原则。

</details>

---

## FAQ

**Q：若产品 UI 显示「子 Agent 启动了子 Agent」怎么办？**  
A：2026-12 官方文档确认这是默认能力（最多三层，面板中以树和 `(+N)` 显示）。教学上仍建议按**单层**设计工作流；若确实需要嵌套，显式设 `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` 并在审计日志中区分「父连续调用」与「嵌套调用」。

**Q：能否用「同一个会话多角色扮演」代替多 Agent 调用？**  
A：那是**单上下文技巧**，不是派生子代理；缺少独立窗口与角色系统提示的隔离，**不等价**于子代理。

---

## 与六类角色的交叉表

| 角色 | 递归风险点 | 缓解 |
|------|------------|------|
| Worker（自定义 `worker` / `general-purpose`） | 想再派 Explore | 父扁平派 Explore；`tools` 省略 `Agent` |
| 通用 Agent（`general-purpose`） | 任务过大想分包 | 返回 `SPLIT_REQUEST` |
| Coordinator（若误放进子上下文） | 误以为可继续嵌套 | **仅父会话**持有调度权 |
| Verification（自定义 `verifier`） | 不应再派实现者 | 只出判决与证据；`tools` 只给读+执行 |
| Explore / Plan | 通过派生绕过只读 | `tools` 省略 `Agent` |

---

## 伪代码：检测非法嵌套（教学示意，非源码）

```text
on_tool_call(agent, tool):
  if agent.depth >= MAX_DEPTH and tool == "Agent" and not agent.is_fork:
    reject("subagent cannot spawn at depth limit")
```

官方的真实实现是深度上限回收 `Agent` 工具（fork 例外，调用报错）；上面的伪代码仅表达语义，**不是**泄露源码。

---

## 延伸阅读：与消息蒸馏的衔接

子 Agent 若试图用再派生「甩锅」，会破坏 **10.10** 的星型拓扑。正确返回：

```markdown
## 需要父 Agent 代为派发的子任务
- 类型: Explore
- 范围: pkg/net/
- 理由: 超出当前 token/时间盒
```

---

*上一节：[10.8 缓存](./08-cache-optimization.md) · 下一节：[10.10 消息路由](./10-message-routing.md)*
