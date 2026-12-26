# 9.6 Auto Dream：记忆整理（社区发现、flag 门控、非官方功能）

> **口径说明**：本节基于社区对 Claude Code v2.1.88 快照与 Feature Flag 的逆向观察，**未经 Anthropic 官方确认**，也不是 2026-12 官方文档中的功能。官方文档可查的跨会话记忆机制是 CLAUDE.md 与 Auto memory（`MEMORY.md` 索引 + topic 文件，见 [9.3](./03-auto-extraction.md)）。本节把社区的 Auto Dream 观察当作**设计解读**，不构成使用建议。

> 像睡眠整理白天碎片：白天把经历先记在草稿本上，后有闲暇时大脑做重组，醒来留下几条清晰结论。

---

## 本节学习目标

1. **说明** Auto Dream 是什么：社区观察到的、**flag 门控**的后台记忆整理子代理（非官方文档功能）。
2. **区分** 「KAIROS」与「Auto Dream」：前者是快照中的另一个内部代号，与整理记忆的绑定未获证实。
3. **复述** 社区验证过的触发条件：距上次整理 **≥24 小时且 ≥5 个会话**，另有节流与锁。
4. **描述** 四阶段：Orient → Gather Signal → Consolidate → Prune & Index。
5. **评估** 边界与风险：整理只写记忆目录、不删源会话记录；仍需人工审计。

---

## 生活类比：旅行日记与游记

- **白天**：在高铁上随手记「3:15 误车」「酒店在 X 路」——**流水账**。
- **有空时**：把几天的记录整理成「行程」「结论」「明天待办」——**整理（旧称「做梦蒸馏」）**。

Auto Dream 的社区观察，正是把自动记忆从「草稿」整理成「游记」的后台任务。

---

## Mermaid：Auto Dream 四阶段（社区还原）

```mermaid
flowchart LR
  O["Orient：读 MEMORY.md 与现有 topic 文件"] --> G["Gather Signal：grep 会话记录找纠正与决策"]
  G --> C["Consolidate：合并进 topic 文件，相对日期改绝对"]
  C --> P["Prune 与 Index：删矛盾去重，重建简洁的 MEMORY.md"]
```

---

## 它是什么（社区观察）

- 社区对快照的还原里，Auto Dream 是一个在后台运行的**记忆整理子代理**：不是用户主动调用的功能，用户会话里通常看不到它。
- 它由 **Feature Flag 门控**（社区逆向提到 `tengu_*` 风格的开关），并未出现在 2026-12 官方文档中；在多数安装上 `/dream` 报 Unknown skill，设置里也没有可靠的 `auto_dream` 开关可开。
- 它**只写记忆目录** `~/.claude/projects/<project>/memory/`，不删除源会话 transcript。
- 它读取的是**既有** `MEMORY.md` 与 topic 文件，加上会话记录里的纠正/决策信号，做一轮「反思式」（reflective）整理——不是在每次会话后生成新卡片。

> 社区还原属于**未经官方确认**的逆向分析；不同版本、不同账号的实验开关可能不同，请勿把它当成稳定可用的产品功能。

---

## 触发条件表（社区还原）

| 条件 | 社区观察 |
|------|----------|
| 距上次整理 | **≥ 24 小时** |
| 会话数量 | 自上次整理以来 **≥ 5 个会话** |
| 节流 / 锁 | 有节流与 PID 锁，避免并发重复整理 |
| 开关 | Feature Flag 门控；非官方文档功能，无法可靠开启 |
| 作用范围 | 仅 `~/.claude/projects/<project>/memory/` 目录 |

> 前版曾写「低活跃 30～120 分钟」「夜间 23:00～07:00」「`dream` 技能 YAML」——这些**没有可靠出处**，本版不采用。

---

## 会话记录里被整理的信号（虚构示例）

社区观察中的 Auto Dream 会在会话 transcript 里寻找这类信号（下方时间线为教学虚构）：

```text
[10:01] 用户拒绝使用 npm，要求 pnpm
[10:18] 用户说测试要 Docker
[11:03] 用户纠正：E2E 在 packages/web
```

整理后应变成带 `type` 的 topic 条目与一行索引（见 [9.7](./07-dream-distillation.md)）。

---

## Mermaid：与主会话的关系（社区观察）

```mermaid
sequenceDiagram
  participant U as User
  participant M as Main Claude
  participant MEM as Memory files
  participant D as Auto Dream subagent
  U->>M: 多轮对话（transcript 落盘）
  M->>MEM: 写入 topic 文件与 MEMORY.md
  Note over D: flag 开启时，≥24h 且 ≥5 个会话
  D->>MEM: 读 MEMORY.md 与 topic 文件
  D->>MEM: 合并、去重、重建索引
```

---

## 名称辨析：Auto Dream 与「KAIROS」

| 名称 | 来源 | 与「做梦/整理」的关系 |
|------|------|------------------------|
| Auto Dream | 社区对 v2.1.88 快照与 flag 的观察 | 社区观察到的后台记忆整理子代理；非官方文档功能 |
| KAIROS | 泄露快照中的另一个内部代号（本书第 3 篇把它描述为高级助手/专家顾问类逻辑） | **没有证据**表明 KAIROS 是「做梦」机制；前版把两者绑定是误读 |

「AI 睡觉」只是隐喻：实际是**后台整理任务**。词源上 Kairos 是古希腊语「恰当时机」，这个联想可以帮你记住「择机整理」——但它不是这个功能的正式名称。

---

## 关于 `dream` 技能 / 命令

- 官方文档（2026-12）没有 `dream` 命令或技能；社区报道 `/dream` 在多数安装上报 Unknown skill。
- 前版给出的 `dream` 技能 YAML（`triggers: idle_night` 等）是教学虚构，本版已删除。
- 想手动整理，直接运行 `/memory` 打开自动记忆目录手动编辑即可。

---

## 风险表

| 风险 | 缓解 |
|------|------|
| 整理写错 / 误删记忆 | 整理只改记忆目录、不删 transcript；建议备份或把记忆目录纳入版本管理；定期 `/memory` 审计 |
| 开关不可靠（非官方） | 不要把 Auto Dream 当产品功能依赖；需要稳定行为请用官方 Auto memory 设置 |
| 后台读取本地文件 | 确保磁盘加密；企业环境评估 DLP 策略 |
| 费心以为「AI 在偷偷改记忆」 | 它写的就是 `memory/` 下的普通 Markdown，可随时查看与回滚 |

---

## 练习

1. 用社区四阶段，为你的 `memory/` 目录写一份「手工整理清单」（Orient → Gather → Consolidate → Prune）。  
2. 解释为什么「KAIROS = 做梦」是误读，以及这提醒我们如何对待快照里的内部代号。

---

## FAQ

**Q：Auto Dream 会调用模型吗？**  
A：社区观察中它是后台子代理，需要模型参与；成本低于把全部会话记录每轮都塞进上下文。

**Q：和 `/compact` 什么关系？**  
A：`/compact` 压**会话上下文**（对话历史）；Auto Dream 社区观察的是整理 **`memory/` 文件**——层次不同。官方文档明确：`/compact` 后 auto memory 会从磁盘重新加载。

**Q：官方文档里有 Auto Dream 吗？**  
A：没有。官方可查的是 Auto memory（`MEMORY.md` 索引 + topic 文件）、`/memory` 开关与 `autoMemoryEnabled` / `autoMemoryDirectory` 设置，见 [9.3](./03-auto-extraction.md)。

---

## 小结

Auto Dream 是社区在 v2.1.88 快照与 flag 中观察到的后台记忆整理：当距上次整理 ≥24 小时且 ≥5 个会话时，由后台子代理把会话里的纠正与决策合并进既有记忆文件，并重建 `MEMORY.md` 索引。它**未经官方确认**；学习价值在于理解「索引 + 主题文件 + 定期整理」的记忆治理思路。它是连接 [9.3 写入](./03-auto-extraction.md) 与 [9.7 整理产物](./07-dream-distillation.md) 的桥梁。

---

## 附录：时间线示意图

```text
|---活跃会话--->| 达到 ≥24h 且 ≥5 个会话 |---Auto Dream--->| 重建 MEMORY.md |
```

---

## 关于开关：能可靠控制的设置

Auto Dream 由 flag 门控，普通用户没有可靠开关；官方文档里能可靠控制 auto memory 的是：

```json
{
  "autoMemoryEnabled": true,
  "autoMemoryDirectory": "~/my-custom-memory-dir"
}
```

（前者也可在 `/memory` 面板里切换；环境变量 `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` 可关闭。）

---

## 与隐私

后台整理读取本地记忆文件与会话记录：

- 确保磁盘加密；  
- 企业环境评估 **DLP** 策略；
- 敏感项目可关闭 auto memory，或把记忆目录放到受控位置。

---

## 反模式

| 反模式 | 后果 |
|--------|------|
| 每轮都全量整理 | 费用爆炸 |
| 从不整理只堆流水账 | 索引膨胀、检索差 |
| 整理失败静默忽略 | 记忆腐化 |
| 把社区观察当官方功能去依赖 | 行为不可预期 |

---

## 术语

| 英文 | 中文 |
|------|------|
| Auto Dream | 自动记忆后台整理（社区称呼） |
| reflective pass | 反思式整理 |
| KAIROS | 快照内部代号（与整理机制的关系未证实） |

---

## 与第 8 篇

会话压缩会丢细节；**整理**把可保留的长期项写入记忆文件，形成互补。官方行为：`/compact` 后 auto memory 会从磁盘重新加载（见 [9.8](./08-memory-context.md) 与[第 8 篇](../part08-context-management/index.md)）。

---

## 场景推演（教学示意）

**周一长会话** 产生 40 条待整理信号；**周二** 达到「≥24h 且 ≥5 个会话」后（假设 flag 开启）Auto Dream 合并为 6 条 topic 条目、重建索引；**周三** 新会话开场只加载精简后的 `MEMORY.md` —— 更快更准。

---

## 监控建议（作者建议的埋点命名，非官方字段）

- `dream_runs_count`  
- `distilled_cards_count`  
- `dream_fail_rate`  

---

## 文化注记

「AI 睡觉」是**隐喻**：实际是**后台批处理/整理**；避免用户以为模型真有意识。
