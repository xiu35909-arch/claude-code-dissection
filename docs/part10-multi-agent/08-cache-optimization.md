# 10.8 子代理与 Prompt 缓存：前缀条件与统一标记

> **系列**：拆解 Claude Code · 第 10 篇

> **口径说明**：本节按 2026-12-22 官方文档重写——[Prompt caching](https://code.claude.com/docs/en/prompt-caching) 与 [Sub-agents](https://code.claude.com/docs/en/sub-agents)。旧稿的核心论点「在 `description` 中统一写 `Fork started — processing in background` 可做字节级前缀匹配、提升 KV 缓存命中」**不成立**：`description` 只是显示在 UI 的任务摘要，不进入子代理的模型请求。更完整的 prompt caching 原理见 [17.2 Prompt 缓存](../part17-performance-cost/02-prompt-caching.md) 与 [17.5 子 Agent 缓存](../part17-performance-cost/05-sub-agent-cache.md)；若两处表述有差异，以官方文档为准。

---

## 学习目标

1. **说明** Anthropic prompt cache 的命中条件：请求**开头（前缀）逐字节一致**，并通过 `cache_control` 断点标记可缓存内容；模型相同。
2. **区分**普通子代理与 **fork 子代理**的缓存行为：普通子代理有自己的 system prompt 与工具集，首次请求不读父缓存、自建缓存；fork 继承父会话的 system prompt、工具与历史，首次请求可复用父缓存。
3. **设计**「稳定在前、可变在后」的请求结构（system → tools → messages），知道哪些做法真的有助于复用。
4. **把「统一前缀」降级为可观测性约定**：便于在 `/tasks` 面板与日志里辨认任务，而不是当作缓存优化。

---

## 生活类比：接着背稿 vs 另起一段

缓存命中像**接着上次背过的稿子继续背**：必须从第一句起一字不差，中间改了一个词，后面全得重新背。**普通子代理**像另起一段新稿（自己的角色设定与工具清单），只能磨热自己的稿子；**fork 子代理**才是「拿着同一份稿子从第一页接着背」，所以它第一次开口就能用上父会话已经背过的部分。

---

## 前缀条件直观图

```mermaid
flowchart TB
  A["请求前缀: system prompt → tools 定义 → messages"] -->|"逐字节一致且落在 cache_control 断点内"| H[读取缓存]
  A -->|"任何一处变化"| M[其后内容全部重新计算]
```

```mermaid
flowchart LR
  P["父会话已预热的缓存"] -->|"fork 子代理: 继承 system/tools/历史"| F["首次请求可命中"]
  P -.->|"普通子代理: 不同 system 与工具集"| S["首次请求不命中, 自建缓存"]
```

---

## 旧稿提议与更正

旧稿推荐把 `Fork started — processing in background` 作为所有子任务的固定前缀写进 `description`，理由是「推理服务可对该前缀做字节级前缀匹配」。逐条更正：

| 旧稿说法 | 实际情况（2026-12 官方） |
|----------|--------------------------|
| `description` 常出现在子会话首条，**高相关** | `description` 是简短任务描述，显示在任务面板/子代理面板；**不进入**子代理的模型请求 |
| `prompt` 顶部重复同一前缀有益缓存 | 子代理的请求前缀由它自己的 system prompt 与工具定义起头；不同 `subagent_type` 前缀本就不同。同一类型子代理是否共享前缀，取决于断点位置、TTL 与实现，需实测（见下「哪些做法真有用」） |
| 统一语言（中/英）减少 tokenizer 差异 | 与 prompt cache 命中无关；缓存按**字节**比较前缀 |
| 输出侧做类似优化（`Fork completed — summary:`） | prompt cache 只作用于**输入**前缀；输出是现场生成，不存在「输出侧前缀缓存」 |
| 固定前缀便于日志 grep | 这一条成立，但属于**可观测性约定**，不是缓存机制 |

**可以保留的习惯**：如果团队需要统一日志标记，可在子代理**返回摘要**里固定首行（如 `## 结论`）或在 `description` 用一致的任务命名风格；这属于可读性约定，不是缓存优化。

---

## 哪些做法真有用（按证据强弱）

| 做法 | 是否有助缓存 | 说明 |
|------|--------------|------|
| 同一子代理类型复用同一份定义（相同 system prompt + tools） | 有前提地有帮助 | 前缀的 system/tools 段相同；是否命中取决于 `cache_control` 断点位置与 TTL，可用 `cache_read_input_tokens` / `/cost` 观察 |
| 使用 **fork 子代理**（`/subtask` 或 fork 模式） | **有** | 官方：fork 继承父会话的 system prompt、工具与完整历史，首次请求读取父会话缓存 |
| 用 `SendMessage` 恢复已结束的子代理 | **有** | 官方：恢复后的首次请求可读取原运行预热的缓存 |
| 在子代理 frontmatter 设 `experimental.cacheTtl: 5m \| 1h` | 控制 TTL | 5 分钟默认；1 小时写入更贵（2× 输入价） |
| 把动态内容（时间戳、随机 ID、任务名）放进 system prompt 或工具描述 | **有害** | 前缀每次不同，整段失效 |
| 统一 `description` 文案 | **无** | 不进入请求 |
| 统一中/英文 | **无** | 与缓存键无关 |
| 输出侧固定开头 | **无** | 缓存只认输入前缀 |

> 工作流 fan-out 场景官方另有优化：同一前缀的多个子代理，Claude Code 默认让其余请求最多等待 5 秒，以便读取第一个请求写入的缓存（见 [prompt-caching](https://code.claude.com/docs/en/prompt-caching#subagents-and-the-cache)）。

---

## Agent 调用中的字段与缓存相关性

```json
{
  "tool": "Agent",
  "subagent_type": "general-purpose",
  "description": "修复 invoice 空指针",
  "prompt": "…详细工单…"
}
```

| 字段 / 层 | 是否进入子代理模型请求 | 与缓存的关系 |
|-----------|------------------------|--------------|
| `description` | **否**（任务面板显示） | 无 |
| `subagent_type` | 间接：决定子代理定义（system prompt + 工具集） | 不同类型前缀不同、互不共享；同类型才可能复用 |
| `prompt` | **是**（子代理的首条任务消息） | 同类型子代理的多次调用若共享相同开头，才有机会复用后半段 |
| 子代理 system prompt + 工具定义 | **是**，位于前缀最前 | 最稳定的一段；相同定义才可跨调用复用 |

> 官方说明：普通子代理开启自己的对话，有自己的 system prompt 与工具集，首次请求不读父会话缓存（两者前缀不同），而是在自己的多轮之间慢慢预热；父会话缓存不受影响。子代理默认走 5 分钟 TTL（订阅用户也是），除非另行配置。

---

## 批量派工模板（可观测性约定，教学示意）

```markdown
Phase 1 并行派工（3 次 Agent 调用）：

- Agent 1: subagent_type=Explore,          description=搜 payment 服务
- Agent 2: subagent_type=Explore,          description=搜 pkg/retry
- Agent 3: subagent_type=general-purpose,  description=列 deploy 清单
```

`description` 写 3-5 词的任务名，方便在 `/tasks` 面板与子代理面板里一眼辨认；主会话派生的子代理默认后台运行，完成后以通知形式回到主会话。

---

## 监控与 A/B（团队向）

| 指标 | 说明 |
|------|------|
| `cache_read_input_tokens` / `cache_creation_input_tokens` | 看缓存读/写比例；读多写少说明前缀稳定 |
| `cache_creation` 持续偏高 | 前缀在变（system/tools/早期消息被改动） |
| `/cost` 会话费用 | 间接指标；结合缓存字段一起看 |
| 首包延迟 | 受缓存、模型、负载多因素影响，不要单独归因于「前缀」 |

---

## 边界：前缀不是万能药

| 限制 | 说明 |
|------|------|
| 缓存按「机器 + 目录」作用域 | 系统提示含工作目录、平台、auto memory 路径等，不同目录/不同模型前缀不同 |
| 子代理 TTL 默认 5 分钟 | 可用 `experimental.cacheTtl: 1h` 或 `CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL` 调整（1 小时写入价 2×） |
| 模型或工具集切换 | 前缀变化则整段失效 |
| 后缀极长且迥异 | 仅前缀段可能复用 |
| 隐私与合规 | 勿把密钥写进 `description`、`prompt` 或 system prompt |

---

## 与扁平派工、消息路由的协同

- **扁平派工（10.9）**：同一类型子代理反复使用同一份定义，前缀统计更稳定；深层嵌套会让前缀组合难以分析。
- **消息路由（10.10）**：返回结构固定 + 摘要首行统一（如 `## 结论`），父 Agent 解析成本更低——这是**可读性与解析**收益，不是缓存收益。

---

## 反模式表

| 反模式 | 后果 |
|--------|------|
| 把 `description` 当缓存字段写统一前缀 | 无效果，还把任务描述挤得难读 |
| 在 system prompt 里插当前时间/随机 ID | 前缀每次失效 |
| 同类型子代理却各用不同的系统提示模板 | 无法共享 system/tools 前缀 |
| 以为普通子代理与父会话共享缓存 | 只有 fork 才共享；普通子代理自建缓存 |
| 为「缓存」统一中/英文或给输出加前缀 | 无依据的心理安慰 |

---

## 案例：三个同类型探索子代理

**旧做法**：三次 `Explore` 调用分别加不同的自定义前缀/emoji，并无实际缓存收益；`description` 里塞了长句，在 `/tasks` 面板里反而看不清。

**新做法**：

- 三次调用都用内置 `Explore`（或同一份自定义 `Explore` 定义），`description` 写 3-5 词任务名；
- 想要真正复用父会话缓存时，改用 **fork 子代理**（`/subtask`）或把任务拆给同一主会话内的连续轮次；
- 在 `/cost` 与用量字段里观察 `cache_read_input_tokens` 是否上升，用数据判断，而不是靠文案约定。

---

## 小结

- Prompt cache 命中的是**请求前缀**：system → tools → messages 逐字节一致 + `cache_control` 断点 + 模型一致。
- **普通子代理不共享父缓存**（自建缓存）；**fork 子代理**继承父会话 system/tools/历史，首次请求可读父缓存；恢复的子代理可读原运行预热的缓存。
- `description` 不进模型请求；统一前缀只是可观测性约定，不是缓存优化。
- 旧稿的「`Fork started — processing in background` 提升 KV 缓存命中」「统一语言减少 tokenizer 差异」「输出侧缓存」均已删除。

---

## 自测

1. 普通子代理的首次请求为什么读不到父会话缓存？什么情况下能读到？  
2. 把 `Fork started — processing in background` 写进 `description` 能提升缓存命中吗？为什么？  
3. 哪三种做法对缓存复用真有帮助？

<details>
<summary>参考答案</summary>

1. 普通子代理有自己的 system prompt 与工具集，前缀与父会话不同，所以首次请求不命中；fork 子代理继承父会话的 system prompt、工具与历史，首次请求可读父会话缓存；被 `SendMessage` 恢复的子代理也可读原运行预热的缓存。  
2. 不能。`description` 只用于任务面板显示，不进入子代理的模型请求；缓存只看请求前缀（system/tools/messages）是否逐字节一致。  
3. ①使用 fork 子代理或恢复已有子代理；②同类型子代理复用同一份定义（稳定 system prompt + 工具集）；③把动态内容后置、避免污染前缀，并按需设置 `cacheTtl`。

</details>

---

*上一节：[10.7 Verification](./07-verification-agent.md) · 下一节：[10.9 防递归](./09-anti-recursion.md)*
