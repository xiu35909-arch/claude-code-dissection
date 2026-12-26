# 5.3 动态部分：当期政策（Dynamic Policy）

## 学习目标

- 列举 **六大动态注入** 及其「每次不同」的来源。
- 解释动态块如何赋予 Agent **环境感知** 与 **会话连贯**。
- 能说明 **记忆片段上限（如 5 条）** 的工程原因（上下文、噪声、成本）。
- 绘制一条从「仓库文件」到「模型读到的系统提示」的数据路径。

---

## 生活类比：导航里的「实时路况」

离线地图告诉你：**道路规则、限速、单行道**（像静态宪法）。

导航 App 叠加：**此刻拥堵、施工、你家的目的地**（像动态政策）。

没有路况，你仍能开车；没有规则，路况再好也会乱套。**在本书模型里，动态块就是「实时路况层」**——让模型知道 **此刻** 为谁、在哪、读过什么、能用什么插件、还剩多少预算。

> **来源标注（先读这一句）**：真实的 Claude Code 请求里，「动态内容」并不全塞在同一条 system 字符串末尾，而是分布在三处——① system 里的环境块等；② API 的 `tools` 参数（工具定义）；③ 随每轮消息注入的 `system-reminder`（提醒、上下文余量、压缩提示等）。本节先按「六大动态注入」的**教学模型**讲清楚各自负责什么，再在表里标出每项的**实际注入位置**。标注为「社区还原」的说法来自对 v2.1.88 快照或公开抓包的观察，未经官方确认。

---

## 动态六大注入内容（教学模型）

### 1. 会话引导（Session preamble）

**是什么**：本轮或本会话的 **开场白式上下文**——例如任务摘要、用户显式目标、多轮对话中的「当前子任务」指针。

**注入位置（教学模型）**：在 Claude Code 中，**用户消息本身并不写进 system prompt**；会话摘要、子任务切换提醒等通常以 `system-reminder` 或压缩后的 user 消息随消息注入（据公开抓包/社区还原）。把它想象成 system 里的「开场白」是本书的教学简化。

**为何每次不同**：

- 会话 ID、用户最新一句、子任务切换都会变。
- 若写进静态块，等于 **所有用户共用同一段开场**，产品不可用。

**环境感知价值**：

- 把「用户刚说了什么」压缩成 **对模型可见的短期意图**，减少遗忘与跑题。

---

### 2. 记忆片段（Memory injections，常上限 5 条）

**是什么**：从长期记忆存储里检索出的 **短摘要**，注入模型上下文（条数受限）。

**与官方机制的关系**：按 2026-12 官方文档，Claude Code 的 **auto memory** 入口文件 `MEMORY.md` 在 **会话开始时** 加载（前 200 行或 25KB），主题文件按需读取；由 `#` 快捷写入、`/memory` 查看编辑。「每轮按查询检索 top-5 条注入 system」是**本书教学模型 / 社区说法**，不是官方口径。

**为何每次不同**：

- 检索依赖 **当前查询 / 会话主题**；不同问题命中不同记忆。
- 用户可能随时 **新增 / 修正** 记忆。

**为何常限制 ≤5 条**（教学解释）：

| 原因 | 说明 |
|------|------|
| 上下文窗口 | 记忆过长挤压用户消息与工具输出 |
| 噪声 | 过多记忆引入 **错误先验**（模型过度「觉得你过去一定…」） |
| 成本 | 动态前缀越长，缓存命中越难，费用越高 |
| 延迟 | 检索与拼装本身耗时 |

---

### 3. 环境信息（Environment）

**是什么**：**运行时事实**。据官方文档与公开系统提示词整理，常见字段包括：工作目录、是否为 git 仓库（及分支与最近提交）、平台（`darwin` / `linux` / `win32`）、Shell、OS 版本、今天的日期、当前模型等。

**为何每次不同**：

- 用户换机器、换目录、升级运行时，事实即变。
- 同一静态宪法无法承载 **无限多环境**。

**环境感知价值**：

- 避免模型 **假设** 用户在 Linux 而实为 macOS。
- 对路径分隔符、权限、包管理器的建议更接地气。

> 注意：环境块里塞入用户路径，会让不同目录、不同机器的缓存前缀互不相通（`prompt-caching` 官方文档称之为「cache effectively scoped to one machine and directory」）。

---

### 4. CLAUDE.md（仓库级指令）

**是什么**：工作区内的项目说明文件（名称以产品为准），通常包含：构建命令、测试命令、目录约定、团队规范。官方位置包括项目根 `./CLAUDE.md`、`~/.claude/CLAUDE.md`、子目录 `CLAUDE.md`、`.claude/rules/*.md` 与 `./CLAUDE.local.md`；多层文件是 **拼接（concatenated）而非覆盖**，子目录文件按需加载。

**为何每次不同**：

- **换仓库即换内容**；同一用户在项目 A 与 B 的规则不同。
- 文件可能被用户 **随时编辑**。

**环境感知价值**：

- 把 **领域知识** 从模型先验转移到 **可验证的本地文本**。
- 减少「通用建议」与「此仓库实际做法」的冲突。

---

### 5. MCP 插件说明（MCP tool / server blurbs）

**是什么**：当前会话启用的 MCP 服务器与工具说明。准确说，**工具定义走 API 的 `tools` 参数**（工具名、描述、JSON Schema），而不是拼进 system 字符串；MCP 服务器的说明（server instructions）帮助模型判断何时使用它们。

**为何每次不同**：

- 用户 **增减 MCP**、改配置、换密钥，工具可见集即变。
- 与 [5.6 缓存失效](./06-cache-pitfalls.md) 中「加减 MCP」强相关——官方文档说明：默认启用 MCP tool search（工具定义延迟加载）时，会话会保持首次请求的工具列表，中途增减服务器通常不破坏缓存；关闭 tool search 或工具未延迟加载时，工具定义变化会使缓存失效。

**环境感知价值**：

- 让模型知道 **此刻真能调用什么**，而不是背诵训练数据里的过时 API。

---

### 6. Token 预算提示（Budget hints）

**是什么**：对剩余上下文、压缩策略、何时需要总结的 **管理提示**。

**注入位置**：在 Claude Code 中，上下文余量、压缩触发提醒（auto-compact 阈值常见约 80%）等通常以 `system-reminder` 随消息注入，而非常驻 system 的固定块；`/context` 可查看当前占用，`/compact [focus]` 可手动压缩。

**为何每次不同**：

- 每轮对话消耗不同，剩余预算 **随轮次变化**。
- 长对话中可能触发 **不同的截断或摘要策略**，提示需同步更新。

**环境感知价值**：

- 引导模型 **省着用上下文**：少废话、多引用、必要时主动要用户精简输入。

---

## Mermaid：六大动态块的数据来源

```mermaid
flowchart TB
  subgraph Sources["动态信息源"]
    U[用户消息 / 会话状态]
    M[记忆存储检索]
    E[平台 / shell / cwd / git 状态]
    F[CLAUDE.md 等仓库文件]
    P[MCP 配置与工具清单]
    T[Token 计量器]
  end

  subgraph Dynamic["动态：当期政策"]
    D1[会话引导]
    D2[记忆 ≤5]
    D3[环境信息]
    D4[CLAUDE.md]
    D5[MCP 说明]
    D6[Token 预算]
  end

  U --> D1
  M --> D2
  E --> D3
  F --> D4
  P --> D5
  T --> D6
```

---

## Mermaid：从仓库到 system 提示的路径

```mermaid
sequenceDiagram
  participant User as 用户
  participant Host as 宿主进程
  participant FS as 文件系统
  participant Builder as getSystemPrompt
  participant Model as 模型

  User->>Host: 发起会话 / 发送消息
  Host->>FS: 读取 CLAUDE.md、配置
  Host->>Builder: SessionContext
  Builder->>Model: system = 静态宪法 + 边界 + 动态政策
  Note over Builder,Model: 教学模型：真实请求里还混有 tools 参数与随消息的 system-reminder
```

---

## 表格：动态块 — 变化触发因素 / 风险 / 实际注入位置

| 动态块 | 典型触发变化 | 主要风险 | 实际注入位置（据 2026-12 官方文档与社区观察） |
|--------|----------------|----------|--------------------------------------------|
| 会话引导 | 新消息、子任务切换 | 摘要错误导致误解用户意图 | `system-reminder` / 压缩后的 user 消息（社区还原） |
| 记忆 | 检索词变化、记忆库更新 | 陈旧或矛盾记忆 | `MEMORY.md` 会话开始时加载，主题文件按需读（官方） |
| 环境 | 换目录、升级运行时 | 过时环境块误导命令建议 | system 环境块 / 会话开头的公告（官方） |
| CLAUDE.md | 用户编辑、切分支 | 与代码实际不一致 | 项目上下文层，会话开始或 `/clear`、`/compact` 后重载（官方） |
| MCP | 增删插件、改 tool 列表 | **缓存失效**、工具幻觉 | API `tools` 参数；启用 tool search 时默认延迟加载（官方） |
| Token 预算 | 每轮消耗 | 过度激进截断损失信息 | `system-reminder`（教学模型/社区观察） |

---

## 教学伪代码：动态尾部的拼装

```typescript
// 教学示意（非源码）：真实的注入点混合了 system 字符串、tools 参数与 system-reminder
type Memory = { id: string; text: string; score: number };

function buildDynamicTail(ctx: SessionContext): string {
  const memories = topK(ctx.memoryCandidates, 5); // 教学模型：最多 5 条

  return [
    renderSessionPreamble(ctx.turnSummary),
    renderMemories(memories),
    renderEnvironment(ctx.envSnapshot),
    renderClaudeMd(ctx.workspace.claudeMdText),
    renderMcpSection(ctx.mcp.tools),
    renderTokenBudget(ctx.meter.remainingTokens),
  ]
    .filter(Boolean)
    .join("\n\n");
}
```

---

## 「环境感知」的三层模型（进阶）

| 层级 | 内容 | 是否适合动态注入 |
|------|------|------------------|
| L1 运行时 | cwd、OS、版本号 | 是 |
| L2 仓库 | CLAUDE.md、目录结构摘要 | 是（常需工具先读后注入） |
| L3 组织 | 内部策略、合规 | 常放静态或受控配置；**慎用**用户可编辑文件 |

---

## 与静态宪法的协作原则

1. **动态不推翻静态**：例如宪法要求先读后写，动态块不应写「可直接 sed」。
2. **冲突时显式排序**：在提示中写明 **优先级**（产品决策），避免模型仲裁。
3. **可验证优先**：环境块里尽量 **事实**（可 `uname`），少 **猜测**。

---

## 自测题

1. 为什么「记忆」不适合无上限注入？
2. MCP 工具列表变化如何同时影响 **行为** 与 **成本**？
3. CLAUDE.md 与「任务哲学」若冲突，你会把裁决规则写在哪一层？

---

## 导航

- [← 5.2 静态宪法](./02-static-constitution.md)
- [5.4 缓存边界设计 →](./04-cache-boundary.md)
