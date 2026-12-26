# 10.10 消息路由（父子 Agent 通信模式）

> **系列**：拆解 Claude Code · 第 10 篇

> **口径说明**：2026-12 官方文档（https://code.claude.com/docs/en/sub-agents ）：非 fork 子代理从**全新的独立上下文**开始，父对话看不到它的中间工具调用与输出，只收到最终结果；主会话派生的子代理（`web-fetch` 除外）默认在**后台**运行，完成后以通知形式回到主会话。本节的结构化返回字段是**作者约定的教学协议**，不是官方 schema。

---

## 学习目标

1. **描述**子 Agent **独立上下文窗口**与父 Agent 的关系。
2. **解释**「蒸馏结果」如何回传父 Agent 并进入**下一轮决策**。
3. **设计**结构化返回字段，便于 **Coordinator** 做 **merge**。
4. **区分**后台运行与前台等待（2026-12 官方：默认后台，完成通知后续到达；可用 fork 模式/`CLAUDE_CODE_FORK_SUBAGENT=0` 等改变等待行为，以官方文档为准）。

---

## 生活类比：专案组与指挥部

子 Agent 像**一线专案组**：自己翻卷宗、取证、写笔录（工具调用）。指挥部（**父 Agent**）不看每一份原始复印件，只看**摘要卷**（**蒸馏结果**），再决定下一组警力派往何处。若专案组每天把全部复印件堆到指挥部，**信息流会瘫痪**——对应 **上下文爆炸**。

---

## 父子通信总览

```mermaid
flowchart TB
  P[父 Agent 上下文] -->|"Agent prompt"| C[子 Agent 新上下文]
  C -->|工具轨迹 局部| C
  C -->|最终消息 蒸馏| P
```

```mermaid
sequenceDiagram
  participant User
  participant Parent
  participant Child
  User->>Parent: 目标
  Parent->>Child: Agent(prompt)
  loop 子上下文内
    Child->>Child: Read / Grep / Bash …
  end
  Child-->>Parent: structured summary
  Parent-->>User: 汇总答复
```

```mermaid
flowchart LR
  subgraph childWin [子窗口]
    RAW[大量中间输出]
  end
  subgraph parentWin [父窗口]
    DST[短摘要 + 要点]
  end
  RAW -.->|不全部转发| DST
```

---

## 蒸馏结果应包含什么？

| 字段（建议） | 用途 |
|--------------|------|
| `summary` | 3-8 句结论 |
| `evidence` | 关键路径/行号/命令输出片段 |
| `touched_files` | 若子 Agent 可写 |
| `commands_run` | 便于 Verification 复现 |
| `open_questions` | 需人类/父级决策 |
| `verdict` | 若子角色为 Verification：PASS/FAIL/PARTIAL |

父 Agent **不应**要求子 Agent 粘贴 **全文** `grep` 结果，除非调试需要。

---

## Agent 工具与上下文隔离

**子 Agent 独立上下文窗口** 意味着：

- 非 fork 子代理的上下文是全新的：它有自己定义的系统提示 + 委派任务消息（以及 CLAUDE.md、git 状态快照等；内置 Explore/Plan 会跳过 CLAUDE.md 与 git 状态以保持轻量）。
- 父会话 **看不到** 子会话中间工具细节，只收到最终结果。
- **返回蒸馏结果**是教学协议上的**必选义务**（不是官方字段约束）。

```json
{
  "child_return_shape": {
    "summary": "string",
    "evidence": ["path:line — snippet"],
    "open_questions": []
  }
}
```

> 上面是**教学约定的返回结构**，不是 `Agent` 工具的官方输出 schema。官方 `Agent` 调用把子代理的最终报告带回父对话；恢复已结束的子代理用 `SendMessage`（`to` 为 agent ID 或 name）。

---

## 路由模式表

| 模式 | 描述 | 适用 |
|------|------|------|
| 单跳 | 父 → 一子 → 回父 | 小任务 |
| 星型 | 父 → 多子并行 → 父 merge | Coordinator Phase 1 |
| 链式（仍扁平） | 父依次派子，**非**子再派子（本书建议） | 串行改文件 |
| 验证旁路 | 父 → 实现子 → 父 → 验证子 | 利益隔离 |

---

## 父 Agent 合并示意（教学伪代码，非源码）

```text
results = []
for task in phase1_tasks:
  results.append(await Agent(subagent_type=..., description=..., prompt=...))

merged_paths = dedupe(flatten(r.evidence.paths for r in results))
conflicts = detect_overlap(merged_paths)
dispatch_phase3(merged_paths, conflicts)
```

> 真实调用由主 Agent 在工具循环里发起；子代理默认后台运行，结果以通知形式在后续轮次回到主会话，并非 Python 式的 `await`。

---

## 后台运行与 UI 提示

2026-12 官方：主会话派生的子代理（`web-fetch` 除外）默认在**后台**运行，主会话可以继续工作；子代理完成后以**完成通知**的形式在后续轮次到达主会话，回传最终结果。`/tasks` 列出当前会话的后台工作（含已完成的子代理），可查看其 transcript 或停止；`/subtask` 可启动继承完整对话的 fork 子代理。

> 旧稿称「用户侧常看到统一前缀 `Fork started — processing in background`」——该字符串并未出现在 2026-12 官方文档中，本版不再把它当产品事实。要在 UI 或日志里辨认子任务，用 `description`（3-5 词任务名）与 `/tasks` 面板即可；父 Agent 对用户汇报时仍应**分段说明**「已派出哪些子任务、结果何时回来」，避免用户以为「没反应」。

---

## 反模式

| 反模式 | 后果 |
|--------|------|
| 子 Agent 返回整屏日志 | 父上下文污染 |
| 父 Agent 不读摘要直接再派 | 重复/矛盾 |
| 把用户直接 @ 给子 Agent | 责任链混乱；应父统一对口 |
| 子 Agent 提问循环 | 违反工人角色提示词（10.6） |

---

## 与防递归（10.9）的关系

官方 2026-12 默认允许子代理再派生（最多三层）；本书建议默认单层扁平。在单层设计下，子 Agent 若遇到需要他人协作的任务，不应自行「Task 转发给同事」，而应返回 **`NEEDS_PARENT_DISPATCH`** 结构化回报，由父 Agent 发起下一次调用。

---

## 深入：多子 Agent 结果冲突时如何路由？

| 冲突类型 | 父 Agent 动作 |
|----------|----------------|
| 路径列表不一致 | 抽样 Read 或再派 **Explore** 仲裁 |
| 技术方案相反 | 抬升给用户或 **Plan** 只读裁决 |
| 测试结论矛盾 | **Verification** 独立跑 |

```mermaid
flowchart TB
  M[merge 冲突] --> E{可只读仲裁?}
  E -->|是| EX[Explore]
  E -->|否| PL[Plan 或 用户]
```

---

## 安全与隐私路由

| 注意点 | 建议 |
|--------|------|
| 密钥 | 子摘要 **脱敏** |
| 客户数据 | **最小必要**片段 |
| 日志 | **截断**与**哈希** |

---

## 案例：三路搜索合并

1. 子 A 返回 `services/a` 下 4 文件。  
2. 子 B 返回 `pkg/b` 下 2 文件。  
3. 子 C 返回 `deploy` 目录树。  
4. 父 Agent **去重** → Phase 3 派 **Worker** 仅触及 **不相交**集合；共享契约或同一文件则 **串行**（10.5）。

---

## 小结

- **子 Agent 独立上下文**；父 Agent 依赖 **蒸馏结果** 决策。  
- **结构化返回** = 可 merge、可验证、可观测。  
- **星型路由** + **扁平派工** = 可扩展蜂群（默认可嵌套，但本书建议单层）。

---

## 自测

1. 为何不能把子 Agent 的全量工具日志都塞进父上下文？  
2. 写出你建议的五字段返回结构。  
3. 星型与链式（扁平）有何区别？

<details>
<summary>参考答案</summary>

1. 父窗口会被中间 grep/日志塞满，推高 token 成本并淹没决策信息；子代理只回最终结果，父只看摘要。  
2. 例：`summary`（结论）、`evidence`（路径+行号+片段）、`touched_files`（改了哪些文件）、`commands_run`（可复现命令）、`open_questions`（待决策点）；若为验证角色可加 `verdict`。  
3. 星型是父并行派多个子代理后统一 merge；链式是父按顺序依次派子代理（每个子代理只回父）。两者都是单层扁平，区别在并行度与阶段门。

</details>

---

## 与可观测性约定（10.8）的衔接

| 环节 | 建议 |
|------|------|
| `Agent.description` | 3-5 词任务名，显示在 `/tasks` 与子代理面板，便于辨认（不作缓存用途） |
| 子 Agent 最终答复首行 | 可用固定小节 `## 结论` 或 `Summary —`（教学约定，便于父解析） |
| 日志归档 | 按 agent ID / task ID 区分；`/tasks` 可查看各子代理 transcript |

---

## 失败模式诊断表

| 症状 | 可能根因 | 修复 |
|------|----------|------|
| 父 Agent 重复问用户同样问题 | 子摘要未含 `open_questions` | 强制模板 |
| merge 后路径仍错 | evidence 无行号 | 反偷懒（10.6） |
| 用户看到乱序回复 | 多个子代理回收通知的顺序非提交顺序 | 父侧排序再呈现；必要时在 Phase 2 记录任务顺序 |

---

## 示例：结构化 JSON 风格摘要（可选）

若你的编排层支持 JSON mode：

```json
{
  "summary": "找到 3 处引用",
  "evidence": [
    {"path": "a.go", "lines": "10-40", "note": "调用 Foo"}
  ],
  "open_questions": []
}
```

父 Agent 解析 → merge → 派下一轮，比散文更稳（这是团队约定，不是官方输出格式）。

---

*上一节：[10.9 防递归](./09-anti-recursion.md) · 下一节：[10.11 Swarm 与 Coordinator](./11-swarm-vs-coordinator.md)*
