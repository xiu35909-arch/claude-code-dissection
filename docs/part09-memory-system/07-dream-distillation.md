# 9.7 Auto Dream 整理：四阶段与记忆文件形态

> **口径说明**：本节描述的是社区对 Claude Code v2.1.88 快照中 **Auto Dream** 的观察（未经 Anthropic 官方确认，非 2026-12 官方文档功能），以及官方文档可查的自动记忆文件形态（`MEMORY.md` 索引 + topic 文件 + 四类 `type`）。前版标题里的「蒸馏 / 用户偏好卡片 / evidence_ids」来自旧的教学虚构，本版已改为「整理」并换成真实的文件格式。背景见 [9.6](./06-kairos-dreaming.md)。

> 像写周报：每天随手记工作日志（流水账），周末把几天的记录收拢成「结论 + 待办 + 参考」。

---

## 本节学习目标

1. **描述** 社区观察到的 Auto Dream 四阶段：Orient → Gather Signal → Consolidate → Prune & Index。
2. **列举** 官方自动记忆的四类 `type`（`user` / `feedback` / `project` / `reference`），以及 `MEMORY.md` 索引与 topic 文件的分工。
3. **对比** 整理前后的体积：`MEMORY.md` 保持简洁（每行一条、≤200 行），细节放进 topic 文件。
4. **编写** 一份整理清单（教学用），便于团队手工维护或自建整理流程。
5. **处理** 冲突：新信号与旧条目矛盾时的合并、去重与人工复核策略。

---

## 生活类比：周报

员工每天写工作日志（流水账），周五写周报（整理）：

- 日志：**过程**  
- 周报：**结果 + 风险 + 下周计划**

老板只看周报也能掌握大局——类似未来的会话只看精简的 `MEMORY.md` 索引。

---

## Mermaid：输入—输出形态（社区还原 + 官方文件格式）

```mermaid
flowchart TB
  T["会话 transcript（~/.claude/projects/&lt;project&gt;/*.jsonl）"] --> G["Gather Signal：grep 纠正与决策"]
  MEM["现有 MEMORY.md + topic 文件"] --> O["Orient"]
  O --> G
  G --> C["Consolidate：合并进 topic 文件"]
  C --> P["Prune / Index：去重、删矛盾、重建简洁索引"]
  P --> MEM2["更新后的 memory/ 目录"]
```

---

## 四阶段（社区还原）

| 阶段 | 做什么 | 产物 |
|------|--------|------|
| **Orient** | 读 `MEMORY.md` 与现有 topic 文件，摸清已经记了什么 | 现状清单 |
| **Gather Signal** | 在会话 transcript 里 grep 用户的纠正、确认过的做法与决策 | 候选信号 |
| **Consolidate** | 把信号合并进对应 `type` 的 topic 文件；把「昨天 / 下周」等相对日期改成绝对日期 | 更新的 topic 文件 |
| **Prune & Index** | 删矛盾、去重、删过时条目；重建 `MEMORY.md`（每行一条、保持简洁） | `MEMORY.md` 索引 |

---

## 四类记忆（官方 frontmatter `type`）

官方文档用 YAML frontmatter 的 `type` 字段把自动记忆分为四类；Auto Dream 整理的是这些**既有文件**，不是生成「用户偏好 / 项目背景」两种卡片：

| `type` | 含义 | 示例 |
|--------|------|------|
| `user` | 你的角色、专业与工作偏好 | 沟通用简体中文；先结论后细节 |
| `feedback` | 你给 Claude 的纠正、你确认过的做法 | 包管理用 pnpm；PR 需附测试结果摘要 |
| `project` | 无法从代码或 git 推导的进行中工作、期限与决定 | 本季度把 E2E 迁到 playwright；legacy/v1 冻结 |
| `reference` | 项目之外的信息在哪找 | issue 在 Linear；看板在 Grafana |

---

## 教学示意：整理子代理的任务描述（非源码）

```text
（社区还原的四阶段，翻成一段可执行的任务描述；教学示意，不是源码）
1. Orient：阅读 memory/ 下的 MEMORY.md 与 topic 文件。
2. Gather Signal：在会话记录里寻找用户的纠正、确认与决策。
3. Consolidate：把新信号合并进合适的 topic 文件；相对日期改成绝对日期。
4. Prune / Index：删过时或矛盾的条目；重建 MEMORY.md，每行一条、保持简洁。
约束：只写 memory/ 目录；不删除会话 transcript；不写入密钥与个人隐私。
```

---

## Mermaid：合并去重

```mermaid
flowchart LR
  A["topic 文件：pnpm 偏好（旧）"] --> M["合并器"]
  B["会话信号：又强调了一次 pnpm"] --> M
  M --> C["单条更新后的 topic 文件 + 一行索引"]
```

---

## 表：整理质量检查

| 检查项 | 通过标准 |
|--------|----------|
| 无密钥 | 正则扫描（如 `sk-`、`BEGIN RSA`、`password=`） |
| frontmatter | 有 `type`（四类之一）与 `modified` |
| 日期 | 相对日期已改为绝对日期 |
| 索引 | `MEMORY.md` 每行一条；总长 ≤200 行 / 25KB |
| 项目归属 | 只写当前 `<project>` 的 memory 目录 |
| 去重 | 不与 `CLAUDE.md` 已有内容重复（官方会跳过） |

---

## 与 CLAUDE.md 的升格

| 整理结果 | 动作 |
|----------|------|
| 团队应共识 | 提 PR 到 `CLAUDE.md`；随后从自动记忆中删除重复项（官方：CLAUDE.md 已写的内容不会重复记） |
| 纯个人 | 留在 topic 文件，在 `MEMORY.md` 保留一行索引 |
| 重复 / 过时 | 合并或删除 |

---

## 练习

1. 给一段虚构流水账（5 行），手写整理后的 2 个 topic 文件片段（含 `type` frontmatter）和 2 行 `MEMORY.md` 索引。  
2. 指出哪一行流水账应被**丢弃**而非整理。

---

## FAQ

**Q：整理会删证据吗？**  
A：Auto Dream 不删除源会话 transcript；它只在 `memory/` 目录内合并、删减条目。但记忆只保留结论性描述——重要决策仍应落到仓库文档（`CLAUDE.md` / ADR），不要只留在聊天里。

**Q：能否人工触发整理？**  
A：官方文档没有公开入口；社区报道 `/dream` 在多数安装报 Unknown skill。想手动整理，用 `/memory` 打开记忆目录直接编辑即可。

**Q：前版说的「蒸馏模型」「evidence_ids」是什么？**  
A：旧版的教学虚构。官方与社区资料里都没有 JSON 输出、`evidence_ids` 或「蒸馏模型」角色；记忆就是带 YAML frontmatter 的 Markdown 文件。

---

## 小结

Auto Dream 的整理把社区观察到的四阶段落实到官方可查的文件形态上：**四类 `type` 的 topic 文件 + 简洁的 `MEMORY.md` 索引**。它降低的是索引噪声与每次会话的加载量，是记忆系统「**由乱到治**」的关键一步；但请记住它属于社区还原，**未经官方确认**。

---

## 附录：整理产物示例（Markdown，非 JSON）

```markdown
<!-- ~/.claude/projects/<project>/memory/feedback_pnpm.md -->
---
type: feedback
modified: 2026-12-01T10:00:00Z
---
包管理一律用 pnpm；不要生成 npm 命令示例。
```

```markdown
<!-- ~/.claude/projects/<project>/memory/project_e2e.md -->
---
type: project
modified: 2026-12-01T10:00:00Z
---
E2E 测试在 packages/web 下运行；需要先执行 `docker compose up testdeps`。
```

```markdown
<!-- ~/.claude/projects/<project>/memory/MEMORY.md -->
- [feedback_pnpm.md](feedback_pnpm.md) — 包管理用 pnpm
- [project_e2e.md](project_e2e.md) — E2E 在 packages/web，需 docker compose
```

---

## 失败时的边界

```mermaid
stateDiagram-v2
  [*] --> Run
  Run --> OK: 写入与索引重建完成
  Run --> Fail: 出错或被中断
  Fail --> Keep: 保留原有 MEMORY.md 与 topic 文件
```

> 教学示意：整理应当**要么写完整、要么保持原样**，不要留下半截写入的索引；这也是社区观察中「只写记忆目录 + 加锁」的意义。

---

## Token 直觉表（教学示意）

| 阶段 | 相对体积 |
|------|----------|
| 堆满条目的旧 `MEMORY.md`（示意） | 100% |
| 整理后的索引 + 少量 topic 文件（示意） | ~15% |

> 示意比例，非实测数据；实际体积以你的 `wc -l` / `wc -c` 为准（`MEMORY.md` 上限 200 行或 25KB）。

---

## 冲突解决策略

| 策略 | 何时 |
|------|------|
| 时间新覆盖旧 | 偏好变更（用 `modified` 时间戳判断新旧） |
| 合并描述 | 互补事实 |
| 标注待人工审计（作者建议） | 不确定或互相矛盾 |

---

## 反模式

| 反模式 | 后果 |
|--------|------|
| 索引越写越长 | 超过 200 行 / 25KB 的部分不会被加载 |
| 把流水账原样复制进 topic 文件 | 没有整理 |
| 无校验直接写入 | 脏数据 |
| 把临时决定固化成 `project` | 长期误导 |

---

## 与模型选择

| 角色 | 建议 |
|------|------|
| 后台整理 | 社区观察中由后台子代理执行，用当期较强模型更稳；具体型号以官方文档为准 |
| 会话中读取记忆 | 由主模型用文件工具按需读取 topic 文件；官方没有独立的「扫描模型」 |

> 2026-12 的模型别名（`opus` / `sonnet` / `haiku` / `fable` 等）与定价见[第 17 篇](../part17-performance-cost/index.md)与官方 [model-config](https://code.claude.com/docs/en/model-config)。

---

## 术语

| 英文 | 中文 |
|------|------|
| consolidation | 整理（旧称「蒸馏」） |
| topic file | 主题记忆文件 |
| MEMORY.md index | 记忆索引 |

---

## 企业扩展

- 整理任务走**审计日志**；  
- 输出经 **PII 扫描** 再落盘；
- 可用 `autoMemoryDirectory` 把记忆目录放到受控位置，遵守组织的保留与删除策略。

---

## 与 9.5 精确度优先

整理时应**主动丢弃**弱相关、一次性的流水行，预先践行「宁缺毋滥」（见 [9.5](./05-precision-first.md)）。

---

## 复盘模板（示例，非真实运行记录）

```markdown
## Auto Dream 整理记录（示例）
- 日期：2026-04-02
- 合并的纠正：6 条
- 删掉的过时条目：2 条
- 人工复核：1 处（见 issue #...）
```
