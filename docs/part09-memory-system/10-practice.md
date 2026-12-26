# 9.10 综合练习：从空白仓库到「可记忆」协作

> 像考驾照前的场地练习：把本篇机制跑一遍，才算真会。

---

## 本节学习目标

1. **完成** 一套最小演练：创建 `CLAUDE.md`、模拟 `CLAUDE.local.md`、书写带 `type` frontmatter 的记忆文件与 `MEMORY.md` 索引。
2. **自查** 精确度优先：为同一查询设计 **0/3/5** 条注入的预期（教学模型）。
3. **演练** 整理（Auto Dream 式，社区观察）：把流水账手工归并成四类 `type` 的 topic 文件。
4. **对照** [第 8 篇](../part08-context-management/index.md)：估算记忆占用对 **60% 预警线**（作者建议）的影响。
5. **输出** 团队规范草案（半页纸）。

---

## 练习 A：分层文件搭建（45 分钟）

### 步骤

1. 新建仓库 `memory-lab`。
2. 添加根 `CLAUDE.md`（50 行内）：运行、测试、目录说明。
3. 添加仓库根目录的 `CLAUDE.local.md`（3～10 行）个人偏好；**gitignore** 之。
4. 可选：添加 `packages/demo/CLAUDE.md` 目录级规则。

### 验收标准

| 项 | 标准 |
|----|------|
| 根文件 | 命令写清所在目录与运行方式（新建仓库没有 `package.json` 时，可用 `ls`、`echo` 等真实可跑的命令代替） |
| local | `git status` 不显示 `CLAUDE.local.md` |
| 目录级 | `packages/demo/CLAUDE.md` 不在启动时加载，只在读写该目录文件时出现（`/context all` 的 Memory files 可核对） |

---

## 练习 B：记忆文件写作（30 分钟）

按官方格式写 **3 条**记忆（虚构即可），分别覆盖 `user` / `feedback` / `project` / `reference` 四类中的三类：每条是一个带 YAML frontmatter 的 Markdown topic 文件，并配一行 `MEMORY.md` 索引。再写 **1 条**「不应被记住」的例子并说明原因。

```markdown
<!-- feedback_pnpm.md -->
---
type: feedback
modified: 2026-12-01T10:00:00Z
---
包管理用 pnpm；不要生成 npm 命令示例。
```

```markdown
<!-- MEMORY.md 中的一行 -->
- [feedback_pnpm.md](feedback_pnpm.md) — 包管理用 pnpm
```

### 讨论题

- 哪一条「不应被记住」？（提示：临时试错、CLAUDE.md 已写过、密钥）  
- 如何把含糊的索引行改到一眼可读？

---

## Mermaid：练习 A 目录结构

```mermaid
flowchart TB
  R["memory-lab/CLAUDE.md"]
  L["CLAUDE.local.md（仓库根，gitignored）"]
  P["packages/demo/CLAUDE.md（按需加载）"]
  R --> LAB[仓库]
  L --> LAB
  P --> LAB
```

---

## 练习 C：双模型检索桌游（20 分钟，教学模型）

三人一组：

1. **法官**给出用户查询。  
2. **Sonnet 扮演者**快速从 20 条 `MEMORY.md` 索引行中选 ≤5。  
3. **主模型扮演者**仅基于 5 条回复。  
4. 复盘：漏了哪条关键记忆？为什么索引行没帮到？

---

## 练习 D：Auto Dream 式整理（30 分钟，社区观察）

给定流水账：

```text
[09:10] 用户讨厌 any
[09:40] 用户说先别写测试（临时）
[10:05] 用户要求 pnpm
[10:06] 用户要求 pnpm（重复强调）
[11:00] 用户说 E2E 要 docker
```

**任务**：按官方四类 `type` 归并到 topic 文件（写出 frontmatter 与正文），并给出 `MEMORY.md` 索引行；标注丢弃了哪行及原因。

---

## 练习 E：上下文账簿（15 分钟）

假设：

- `CLAUDE.md` 折合 **2.5K tokens**  
- 注入 **5 条**记忆各 **200 tokens**（教学模型）  
- 消息 **90K tokens**

填写下表：

| 块 | tokens |
|----|--------|
| CLAUDE.md | 2500 |
| 记忆 | ? |
| 消息 | 90000 |
| **合计** | ? |
| 占 200K 比例 | ? |
| 是否过 60%？ | ? |

### 参考答案（练习 E）

| 块 | tokens |
|----|--------|
| CLAUDE.md | 2500 |
| 记忆 | 5 × 200 = **1000** |
| 消息 | 90000 |
| **合计** | **93500** |
| 占 200K 比例 | 93500 / 200000 = **46.75%** |
| 是否过 60%？（作者建议的预警线） | **否**（但消息继续增长很快会触线；若窗口是 1M，则仅占 9.35%） |

---

## 练习 F：持久化剧本

描述场景：**笔记本送修一周**，你用备用机。

列出你会：

1. **拷贝**哪些目录？参考：`~/.claude/CLAUDE.md`、`~/.claude/projects/<project>/memory/`、可选 `~/.claude/projects/<project>/*.jsonl`、`~/.claude/settings.json`、`~/.claude/rules/`，以及仓库（含 `CLAUDE.md`）与根目录 `CLAUDE.local.md`。  
2. **无法恢复**什么（若没 Git）？仓库里的 `CLAUDE.md`、代码与提交历史。  
3. **`-c`** 能否救你？不能「凭空」救：`claude -c` / `--continue` 只继续**本机当前目录**最近一次会话；备用机上没有 transcript 就无从继续。若把 `~/.claude/projects/` 一并拷过去，`claude -r <id|name>` 可恢复对应会话。

---

## 评分 rubric（自学用）

| 等级 | 标准 |
|------|------|
| 及格 | 分清三层记忆 |
| 良好 | CLAUDE.md 分层正确 + 3 条记忆文件规范 |
| 优秀 | 整理 + 检索（教学模型）+ token 账簿全对 |

---

## 参考答案节选（练习 D）

| 流水行 | 整理命运 |
|--------|----------|
| 讨厌 any | `feedback`：TypeScript 严格，禁止 `any` |
| 先别写测试 | **丢弃**（临时） |
| pnpm×2 | 合并为 1 条 `feedback` |
| E2E docker | `project`：E2E 需要 `docker compose up testdeps` |

示例索引行：`- [project_e2e.md](project_e2e.md) — E2E 需要 docker compose`

---

## Mermaid：全篇知识串联

```mermaid
mindmap
  root((第9篇演练))
    CLAUDE.md
      全局根目录local
    自动记忆
      写入检索整理
    上下文
      注入token
    持久化
      git与-c与-r
```

---

## 团队规范草案模板

```markdown
# 记忆与 CLAUDE 规范 v0.1
1. 团队真相只进 Git（CLAUDE.md / ADR）
2. 个人偏好进 CLAUDE.local.md（根目录、gitignore）或自动记忆
3. MEMORY.md 每行一条索引、可检索；topic 文件带 `type` frontmatter
4. topic 正文保持简短（作者建议）；MEMORY.md ≤200 行 / 25KB
5. 每月用 /memory 审计自动记忆
6. 密钥永不写入任何层
```

---

## FAQ

**Q：必须全做吗？**  
A：至少 **A+B+D+E**；C 适合工作坊。

**Q：没有 Claude Code 环境？**  
A：纸面推演同样有效。

---

## 小结

练习把 **CLAUDE.md 层级、自动记忆、双模型检索（教学模型）、精确度优先、Auto Dream 式整理、上下文成本、持久化** 穿成一条可执行链。完成本篇，你应具备**搭建与治理**记忆系统的基础能力。

---

## 附录：打卡清单

- [ ] 根 `CLAUDE.md`  
- [ ] `.gitignore` 含 `CLAUDE.local.md`  
- [ ] 3 条规范记忆文件与索引  
- [ ] 1 次整理手写  
- [ ] 1 次 token 估算  
- [ ] 半页团队规范  

---

## 延伸阅读

- [第 8 篇：上下文管理](../part08-context-management/index.md)：上下文与压缩。  
- [第 5 篇：提示词工程](../part05-prompt-engineering/index.md)：动态边界与拼装。  
- [9.8 记忆与上下文](./08-memory-context.md)、[9.9 持久化](./09-persistence.md)。

---

## 最后寄语

记忆系统的敌人不是「忘」，而是**脏、重、乱**。保持**短、准、审**，比追求「全记住」更接近专业用法。

---

## 附加挑战（可选）

用脚本统计你的 `CLAUDE.md` 行数（`wc -l CLAUDE.md`）：若超过 **200 行**（官方建议上限），尝试删到 **120 行**左右并保证信息不丢（通过链接到 `docs/` 或拆到 `.claude/rules/`）。

---

## 与开源协作

对外开源前：

```bash
git check-ignore -v CLAUDE.local.md
rg -n "SECRET|TOKEN" CLAUDE.md
```

---

## 术语收官

| 英文 | 中文 |
|------|------|
| rubric | 评分量规 |
| drill | 演练 |
