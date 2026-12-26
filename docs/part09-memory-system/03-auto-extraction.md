# 9.3 自动记忆提取：观察、写入与审计

> 像称职的秘书：记住你爱喝半糖，但若记错了，你要能翻开笔记本划掉那一行。

---

## 本节学习目标

1. **定义** 自动记忆（Auto memory）：Claude 在会话中**自行判断**值得未来会话记住的内容，写成 Markdown 文件放在 **`~/.claude/projects/<project>/memory/`**（`<project>` 由 git 仓库派生）。
2. **说明** 官方结构：`MEMORY.md` 是索引（开场加载前 200 行或 25KB），每个主题一个 topic 文件（按需用文件工具读取），frontmatter 的 `type` 分 `user` / `feedback` / `project` / `reference` 四类。
3. **列举** 适合自动沉淀的信息与**不适合**的信息（密钥、一次性试错、CLAUDE.md 已写的内容）。
4. **设计** 个人审计节奏：用 `/memory` 定期查看、删除、纠正错误记忆。
5. **区分** 官方机制与社区推测：「Sonnet 扫标题打分、最多注入 5 条」属于社区对 v2.1.88 快照的还原，不是官方文档口径（见 [9.4](./04-dual-model-retrieval.md)）。

---

## 生活类比：Spotify 的「猜你喜欢」

流媒体会记录你切歌行为来调整推荐：

- **好处**：少搜几次。
- **风险**：某次借账号给朋友听了一晚重金属，推荐就歪了——你需要「重置口味」或删历史。

自动记忆同理：**高效但有偏**，需要**人类把关**。

---

## 自动记忆可能记录什么（官方四类）

官方文档按 `type` 把自动记忆分为四类（内容由 Claude 自己判断，官方说「不是每个会话都写」，也不会重复记 CLAUDE.md 已写的内容或能从代码/git 推出的内容）：

| 官方 `type` | 含义 | 示例 |
|------|------|------|
| `user` | 你的角色、专业与工作偏好 | 「回复用简体中文」 |
| `feedback` | 你给 Claude 的纠正、你确认过的做法 | 「优先 pnpm 不用 npm」 |
| `project` | 无法从代码或 git 推导的进行中工作、期限与决定 | 「本季度把 E2E 迁到 playwright」 |
| `reference` | 项目之外的信息在哪找 | 「issue 在 Linear 的 XXX 项目；看板在 Grafana」 |

---

## Mermaid：从观察到落盘

```mermaid
flowchart LR
  U["用户行为 / 纠正"] --> O["Claude 判断是否值得记"]
  O --> C{"未来会话有用？"}
  C -->|是| W["写入 memory/ 下的 topic 文件<br/>并更新 MEMORY.md 索引"]
  C -->|否| X["不写入"]
  W --> R["下次会话开始时加载 MEMORY.md 前 200 行 / 25KB"]
```

---

## 记忆文件形态（官方：Markdown + YAML frontmatter）

官方文档里，自动记忆**不是 JSON 卡片**，而是你可以直接编辑、删除的普通 Markdown 文件。每个项目一个目录，里面有一个 `MEMORY.md` 索引和若干主题文件：

```text
~/.claude/projects/<project>/memory/
├── MEMORY.md            # 索引：每行一条，会话开始时加载前 200 行或 25KB
├── user_role.md         # 一条记忆（topic 文件）
├── feedback_pnpm.md     # 一条记忆
└── ...                  # Claude 创建的其它 topic 文件
```

```markdown
<!-- ~/.claude/projects/<project>/memory/user_role.md -->
---
type: user
modified: 2026-12-01T09:30:00Z
---
用户是前端转 AI 产品经理，偏好简体中文回复、先给结论再给细节。
```

```markdown
<!-- ~/.claude/projects/<project>/memory/MEMORY.md -->
- [user_role.md](user_role.md) — 用户背景与语言偏好
- [feedback_pnpm.md](feedback_pnpm.md) — 包管理用 pnpm
```

- `modified` 由 Claude Code 在写入带 YAML frontmatter 的记忆文件时自动记录（ISO 8601）。
- 会话中看到「Saved 2 memories」「Recalled 2 memories」提示，表示 Claude 正在更新或读取自动记忆。
- 官方文档没有 `confidence`、`scope`、`title`、`description` 这类 JSON 字段；**topic 文件的文件名 + `type` + 简短正文**就是它的「可检索性」。

---

## 表：适合 vs 不适合自动记忆

| 适合 | 不适合 |
|------|--------|
| 重复 ≥3 次的偏好 | 临时 A/B 尝试 |
| 可公开的项目习惯 | 密码、token |
| 与仓库文档一致的事实 | 未验证的猜测 |
| 个人效率设置 | 法务敏感结论 |

---

## 审计 SOP（建议每月）

1. 在会话里运行 `/memory`，选 **Open auto-memory folder**（或直接打开 `~/.claude/projects/<project>/memory/`）。
2. 删除**错误**或**已过时**的条目与 `MEMORY.md` 索引行。
3. 把应团队共享的条目**升格**为 `CLAUDE.md` PR（升格后可从记忆里删掉重复项）。
4. 对错误条目直接向 Claude 说一句纠正（或手动改文件）；Claude 可能更新对应 topic 文件。

---

## Mermaid：错误记忆的放大回路

```mermaid
flowchart TB
  BAD[错误记忆落盘] --> R[检索命中]
  R --> INJ[注入上下文]
  INJ --> M[模型依错误偏好行动]
  M --> U[用户不满/纠正]
  U --> FIX[人工删除/改写记忆]
```

---

## 与「双模型检索」的衔接（社区还原 / 教学模型）

按 2026-12 官方文档，自动记忆的加载方式是**索引 + 按需读取**：会话开始时加载 `MEMORY.md` 的前 200 行或 25KB，Claude 需要细节时再用文件工具读取 topic 文件。至于「由 **Sonnet** 快速扫描标题/描述打分、**最多注入 5 条**」，属于**社区对 v2.1.88 快照的推测（未经官方确认）**，本书在 [9.4](./04-dual-model-retrieval.md) 把它当作**教学模型**讨论。

---

## 示意代码：写入前的判断（非源码）

```typescript
// 教学示意（非源码）：前两条来自官方文档描述的「不记什么」，最后一条是作者建议的安全底线
function worthRemembering(obs: Observation): boolean {
  if (obs.isOneOff) return false;                       // 一次性试错，未来会话没用
  if (obs.derivableFromCodeOrGit) return false;         // 官方：能从代码/git 推导的不记
  if (obs.alreadyInClaudeMd) return false;              // 官方：CLAUDE.md 已写的不重复记
  if (obs.containsSecret()) return false;               // 作者建议：密钥、token 永不落盘
  return obs.usefulInFutureSession;                     // 官方：Claude 自行判断是否值得未来使用
}
```

---

## 练习

1. 写出你希望**永远不要**自动记录的两类信息。  
2. 设计一条「团队政策」：自动记忆默认关闭还是开启。  
3. 为「自动记忆默认关闭」写一条用户可见的产品说明（不超过 100 字）。

---

## FAQ

**Q：自动记忆会同步到云端吗？**  
A：按 2026-12 官方文档，自动记忆是本机 `~/.claude/projects/<project>/memory/` 下的 Markdown 文件；是否随账号同步以你所用客户端与隐私说明为准。敏感项目建议关闭自动记忆（`/memory` 开关或 `autoMemoryEnabled: false`）。

**Q：能否按项目隔离？**  
A：可以。官方路径是 `~/.claude/projects/<project>/memory/`：`<project>` 由 git 仓库派生，因此**同一仓库的所有 worktree 和子目录共享一个记忆目录**；非 git 目录以项目根为准。可用 `autoMemoryDirectory` 设置迁移到自定义路径，用 `autoMemoryEnabled` 开关或 `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` 关闭。

**Q：自动记忆的准确路径是什么？**  
A：`~/.claude/projects/<project>/memory/`——每个项目一个 `<project>` 子目录（由 git 仓库派生）。旧版书漏写了 `<project>` 这一级、把路径写成所有项目共用一个目录，本版已全局更正。

---

## 小结

自动记忆让 Claude 从「复读你的偏好」进化到「记住你的偏好」：官方机制是 **`MEMORY.md` 索引 + 按需读取 topic 文件 + 四类 `type`**。但它仍需**审计与升格策略**：可靠的进 `CLAUDE.md`，个人的留记忆文件，**机密永不落盘**。

---

## 附录：观察信号表

| 信号强度 | 说明 |
|----------|------|
| 弱 | 说过一次 |
| 中 | 同一项目多次 |
| 强 | 纠正模型后仍坚持 |

> 上表是**作者经验（非官方规则）**，用来说明「哪些观察更值得记」；实际写不写由 Claude 按官方文档所述自行判断。

---

## 与合规

若你在受监管行业：

- 记录**数据保留策略**；
- 记忆目录纳入**退出权**流程（删除用户数据时一并清）。

---

## Mermaid：CLAUDE.md 升格路径

```mermaid
flowchart LR
  A[自动记忆候选] --> B{团队需要共识?}
  B -->|是| C[PR 更新 CLAUDE.md]
  B -->|否| D[保留个人记忆]
  C --> E[从自动记忆删除重复项]
```

---

## 反模式

| 反模式 | 修复 |
|--------|------|
| 从不审计 | 设日历提醒 |
| 把机密写进记忆 | 换用 vault |
| 团队靠记忆传规范 | 应用 `CLAUDE.md` |

---

## 术语

| 英文 | 中文 |
|------|------|
| extraction | 提取 |
| observation | 观察 |

---

## 扩展：写入节流（作者设想，非产品机制）

> 下面是**作者提出的建议规则**，用来演示思路；官方文档没有「10 分钟节流」之类的写入频率规定，也不存在置信度分档。若你的团队自建记忆流水线，可以参考：

```typescript
// 作者设想的节流示意（非产品机制）
const lastWrite = new Map<string, number>();

function throttleWrite(key: string, minIntervalMs: number): boolean {
  const now = Date.now();
  const prev = lastWrite.get(key) ?? 0;
  if (now - prev < minIntervalMs) return false;
  lastWrite.set(key, now);
  return true;
}
```

---

## Mermaid：多项目隔离（官方目录规则）

```mermaid
flowchart TB
  R1["git 仓库 shop（含 packages/web、packages/api 及所有 worktree）"] --> M1["~/.claude/projects/&lt;project&gt;/memory/"]
  R2["非 git 目录 ~/dotfiles（以项目根为准）"] --> M2["~/.claude/projects/&lt;project&gt;/memory/"]
```

`<project>` 由 git 仓库派生：**同一仓库的 worktree 与子目录共享一个记忆目录**，不同仓库各自独立。需要改位置时设置 `autoMemoryDirectory`（绝对路径或 `~/` 开头）。

---

## 关于「置信度」与「待确认」

官方文档里没有置信度分数、`scope` 字段，也没有「待确认」状态：Auto memory 文件就是普通 Markdown，由 Claude 自行判断何时写、写什么，你随时可以在 `/memory` 中审计和删改。前版把「置信度 <0.5 不写 / 0.5～0.8 待确认 / >0.8 直接写」写成产品行为，本版已删除；需要人工把关时请采用上面的审计 SOP。
