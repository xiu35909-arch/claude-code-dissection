# 第 9 篇：记忆系统（Memory System）

> **拆解 Claude Code** · 会话会忘、仓库不会忘；记忆把「冷知识」从聊天里救出来。

> **版本与来源**：本篇的 CLAUDE.md 加载规则、Auto memory（`~/.claude/projects/<project>/memory/`、`MEMORY.md` 索引与四类 `type`）、`/memory` 与会话持久化均按 2026-12-22 官方文档（https://code.claude.com/docs/en/memory 、https://code.claude.com/docs/en/sessions）核对；「快速 Sonnet 扫描 + 最多 5 条注入」「Auto Dream / KAIROS」等机制属于社区对 2026-03 公开流传的 v2.1.88 快照的还原与推测，**未经 Anthropic 官方确认**，正文中已逐处标注。本书为非官方独立读本。

---

## 本篇学习目标

完成本篇后，你应能够：

1. **区分** 三层记忆：**会话记忆**（当前对话，transcript 落盘于 `~/.claude/projects/<project>/*.jsonl`）、**项目记忆**（`CLAUDE.md`、`.claude/rules/` 等由开发者维护）、**自动记忆**（`~/.claude/projects/<project>/memory/`，由 Claude 写入）。
2. **解释** 会话记忆的边界：新会话不自动携带上文，但会话记录会落盘；可用 **`claude -c`**（继续当前目录最近会话）或 **`claude -r`**（恢复指定会话）续接。
3. **绘制** `CLAUDE.md` 的拼接顺序：**Managed 策略 → 用户级 → 上级目录 → 当前目录**，每个目录内 `CLAUDE.local.md` 紧跟 `CLAUDE.md`；子目录文件按需加载（详见 [9.2](./02-claude-md.md)）。
4. **说明** 官方 Auto memory 的「`MEMORY.md` 索引（前 200 行或 25KB）+ 按需读取 topic 文件」机制，并知道「快速 Sonnet 扫描、最多注入 5 条」只是**社区还原 / 教学模型**（[9.3](./03-auto-extraction.md)、[9.4](./04-dual-model-retrieval.md)）。
5. **贯彻** **精确度优先**：宁可少注入，也不塞无关记忆；并理解 **记忆会增加上下文 token**（与[第 8 篇](../part08-context-management/index.md)联动）。

---

## 9.1 为什么需要「记忆系统」

### 生活类比：三本笔记本

- **会话记忆**像**草稿纸**：写满就扔，除非你把重要那页撕下来贴进档案袋。
- **项目记忆（CLAUDE.md）**像**团队手册**：谁都能读，版本控制，长期有效。
- **自动记忆**像**私人助理的便签本**：它观察你习惯，悄悄记下「咖啡半糖」，但你要能审查、纠正、删除。

### 核心论断：上下文有限，记忆是「外置硬盘」

[第 8 篇](../part08-context-management/index.md)强调上下文窗口（**200K 或 1M**，随模型）与压缩；本篇强调：**不被压缩卷走的东西，应落在记忆层**。

| 载体 | 谁写 | 持久性 | 典型内容 |
|------|------|--------|----------|
| 会话 | 用户+模型 | transcript 落盘（默认保留 30 天，`cleanupPeriodDays`）；新会话不自动携带 | 当下推理链 |
| CLAUDE.md / `.claude/rules/` | 开发者 | 高（Git） | 命令、约定、架构 |
| 自动记忆 | Claude | 中高（本地 Markdown；不被清理策略删除） | 偏好、纠正、项目背景、外部资料指针 |

---

## Mermaid：三层记忆与 Claude Code 会话

```mermaid
flowchart TB
  subgraph Session["会话记忆"]
    S1[多轮 user/assistant/tool]
  end
  subgraph Project["项目记忆"]
    P1[CLAUDE.md 层级]
  end
  subgraph Auto["自动记忆"]
    A1["~/.claude/projects/<project>/memory/MEMORY.md（前 200 行 / 25KB）"]
    A2["topic 文件（按需用文件工具读取）"]
  end
  Session --> CTX[上下文拼装]
  Project --> CTX
  Auto --> CTX
```

---

## 示意代码（非源码）：拼装时加载记忆

```typescript
// 教学示意：按 2026-12 官方文档的加载方式简化
type MemoryLayer = "session" | "project" | "auto";

function assembleContext(ctx: WorkspaceContext) {
  const projectBlock = loadClaudeMdStack(ctx.cwd);      // Managed→用户→上级目录→cwd，逐级拼接
  const memoryIndex = loadMemoryIndex(ctx.projectId);   // MEMORY.md 前 200 行或 25KB
  // topic 文件不在启动时加载：Claude 需要时用 Read 等文件工具按需读取
  return concatContextParts([projectBlock, memoryIndex]);
}
```

---

## 与第 8 篇的交界：记忆不是免费

每注入一条记忆，都在吃掉 **token 预算**：

```mermaid
flowchart LR
  M[记忆条数↑] --> T[上下文 token↑]
  T --> C[费用↑]
  T --> X[压缩概率↑]
```

因此 **精确度优先**（宁缺毋滥）同时是**成本策略**。

---

## 本篇路线图（10 节）

| 节 | 文件 | 主题 |
|----|------|------|
| 9.1 | [index.md](./index.md) | 总览与三层记忆 |
| 9.2 | [02-claude-md.md](./02-claude-md.md) | CLAUDE.md 层级、拼接与规则 |
| 9.3 | [03-auto-extraction.md](./03-auto-extraction.md) | 自动记忆：索引、写入与审计 |
| 9.4 | [04-dual-model-retrieval.md](./04-dual-model-retrieval.md) | 双模型检索（社区还原 / 教学模型） |
| 9.5 | [05-precision-first.md](./05-precision-first.md) | 精确度优先 |
| 9.6 | [06-kairos-dreaming.md](./06-kairos-dreaming.md) | Auto Dream：社区发现的记忆整理 |
| 9.7 | [07-dream-distillation.md](./07-dream-distillation.md) | Auto Dream 的四阶段与整理产物 |
| 9.8 | [08-memory-context.md](./08-memory-context.md) | 记忆与上下文交互 |
| 9.9 | [09-persistence.md](./09-persistence.md) | 会话持久化：`claude -c` / `-r` |
| 9.10 | [10-practice.md](./10-practice.md) | 综合练习与检查清单 |

---

## Auto Dream（预告：社区观察，非官方功能）

社区对 v2.1.88 快照的逆向观察提到一个 flag 门控的后台整理子代理 **Auto Dream**：当距上次整理 **≥24 小时且 ≥5 个会话**时，它 grep 会话记录、把纠正与决策合并进既有记忆文件，并重建 `MEMORY.md` 索引。它**不是 2026-12 官方文档中的功能**；前版把它称作「KAIROS 做梦模式」也不准确（KAIROS 是快照中另一个内部代号，与「做梦」的绑定未获证实）。详见 [9.6](./06-kairos-dreaming.md)～[9.7](./07-dream-distillation.md)。

---

## 常见误解

| 误解 | 纠正 |
|------|------|
| 「记忆越多越好」 | 注入有上限与成本，**精确度优先** |
| 「自动记忆永远正确」 | 需审计；可删可改 |
| 「自动记忆由 Sonnet 打分、最多注入 5 条」 | 这是社区对快照的推测 / 教学模型；官方机制是 `MEMORY.md` 索引（前 200 行 / 25KB）+ 按需读取 topic 文件 |
| 「CLAUDE.md 越长越好」 | 官方建议每个文件 **≤200 行**（作者经验甜区约 50～200 行）；更长应拆到 `.claude/rules/` 或 skills |

---

## 练习（开篇）

1. 列出三条你只愿意放在 `CLAUDE.local.md` 而不愿意提交 Git 的信息。  
2. 画一张图：你的项目里「会话 vs 仓库文档」各自负责什么。

---

## 术语表

| 术语 | 含义 |
|------|------|
| Injection | 将记忆块写入当轮上下文（教学用语） |
| Retrieval | 从候选集中挑选相关记忆（社区还原中的检索步骤） |
| Distillation | 从流水账压缩成结构化偏好（社区对 Auto Dream 的旧称，本版统称「整理」） |

---

## 小结

记忆系统是 Claude Code 的**第二存储层次**：会话负责当下，**CLAUDE.md** 负责团队真相，**自动记忆**负责个性化沉淀。下一步深入 **`02-claude-md.md`**，把层级与拼接规则写进你的肌肉记忆。

---

## 附录：目录级 CLAUDE.md 示意图（文字版）

```text
/Library/Application Support/ClaudeCode/CLAUDE.md  ← Managed 策略（macOS；Linux/WSL 在 /etc/claude-code/）
~/.claude/CLAUDE.md                 ← 用户级（所有项目）
repo/CLAUDE.md（或 repo/.claude/CLAUDE.md） ← 项目级
repo/CLAUDE.local.md                ← 本地个人（仓库根目录，gitignore）
repo/services/api/CLAUDE.md         ← 子目录（若存在；读写该目录文件时按需加载）
repo/.claude/rules/*.md             ← 规则文件（无 paths 随会话加载；有 paths 按匹配文件加载）
```

官方文档：所有发现的文件是**拼接（concatenated）而非覆盖**，按「全局 → 上层目录 → 当前目录」顺序读入，每个目录内 `CLAUDE.local.md` 跟在 `CLAUDE.md` 之后；**没有**「窄范围覆盖」的正式优先级——两条指令矛盾时 Claude 可能任选其一，应定期审计并删除冲突。

---

## 安全提示

自动记忆可能记录路径、命令习惯；**敏感凭证**应走密钥管理，不进记忆文件。

---

## Mermaid：本篇阅读顺序

```mermaid
flowchart LR
  I[index] --> A[02 CLAUDE.md]
  A --> B[03 自动提取]
  B --> C[04 双模型检索]
  C --> D[05 精确度]
  D --> E[06 Auto Dream]
  E --> F[07 整理]
  F --> G[08 上下文]
  G --> H[09 持久化]
  H --> J[10 练习]
```

---

## 与其它工具的记忆文件对比

| 系统 | 类比功能 |
|------|----------|
| `.cursor/rules` | Cursor 的项目规则（另一产品；`/init` 会读取并并入生成的 CLAUDE.md） |
| `AGENTS.md` | 跨工具通用代理说明；Claude Code 自 v2.1.277 起原生读取（无 CLAUDE.md 时作为项目指令，见 9.2） |
| `CLAUDE.md` | Claude Code 一等公民（可同时挂 `.claude/rules/`） |

---

## 延伸阅读

- [第 8 篇：上下文管理](../part08-context-management/index.md)：窗口预算、压缩与缓存；[9.8 记忆与上下文](./08-memory-context.md)给出估算算例。  
- [第 5 篇：提示词工程](../part05-prompt-engineering/index.md)：[5.4 缓存边界](../part05-prompt-engineering/04-cache-boundary.md)讲动态边界决定记忆块落在哪一段。

---

## 版本说明

路径 `~/.claude/projects/<project>/memory/`、命令 `claude -c` / `claude -r`、`/memory` 与四类 `type` 均按 2026-12-22 官方文档核对；「双模型检索 / 最多 5 条 / Auto Dream」为社区还原或教学模型。具体行为以你所安装版本的官方文档为准。

---

## 自测（简答）

1. 官方 auto memory 在会话开始时加载什么？有哪些上限？  
2. `CLAUDE.local.md` 为什么要 gitignore？

---

> **下一节**：[9.2 CLAUDE.md](./02-claude-md.md) —— 从全局到本地的拼接艺术，以及 200 行的篇幅纪律。

---

## Mermaid：记忆写入与读取方向

```mermaid
flowchart TB
  U[用户] --> S[会话中表达偏好]
  S --> W1{应团队共享?}
  W1 -->|是| MD[编辑 CLAUDE.md]
  W1 -->|否| AM[自动记忆候选]
  AM --> R[后续会话检索注入]
  MD --> R2[拼装时直接 concat]
```

---

## 与「精确度优先」的一句话

**记忆系统的 KPI 不是条数，而是「注入后更少纠正」。** 见 [9.5](./05-precision-first.md)。

---

## 与「Auto Dream」的一句话

**索引 + 主题文件 + 社区观察到的后台整理 = 低成本的跨会话记忆。** 见 [9.6](./06-kairos-dreaming.md)～[9.7](./07-dream-distillation.md)。

---

## 快速对照：第 8 篇链接

| 第 8 篇概念 | 第 9 篇关联 |
|-------------|-------------|
| 60% 主动介入（作者建议的预警线） | CLAUDE.md 与记忆索引也计入已用窗口 |
| 自动压缩约 80%（随模型/设置；社区常引 167K/200K≈83.5%） | 冗长的 CLAUDE.md / 记忆文件会加速触线 |
| `/compact` | 压会话；项目根 CLAUDE.md 与 auto memory 在压缩后从磁盘重载，不替代记忆文件 |

---

## 自测答案提示

1. 加载 `~/.claude/projects/<project>/memory/MEMORY.md` 的**前 200 行或 25KB**（先到为准）；topic 文件不在启动时加载，由 Claude 按需用文件工具读取。  
2. `CLAUDE.local.md` 位于仓库根目录、与 `CLAUDE.md` 同层；gitignore 以免个人路径、口味等进入团队仓库。
