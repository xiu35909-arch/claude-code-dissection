# 9.4 双模型检索：快速 Sonnet 扫描与「最多 5 条」注入（教学模型）

> 像图书馆检索台：先由管理员快速扫书名目录挑出五本书，再把书送到阅览室，而不是把整个书库搬进去。

> **口径提示**：本节讲的「快速 Sonnet 扫标题/描述打分、最多注入 5 条」是**社区对 v2.1.88 快照的推测 + 本书教学模型**，未经 Anthropic 官方确认。2026-12 官方文档（https://code.claude.com/docs/en/memory）描述的 auto memory 加载方式是 **`MEMORY.md` 索引（前 200 行或 25KB）+ 按需读取 topic 文件**，见 [9.3](./03-auto-extraction.md)。本站把它保留下来，是因为它在「如何在有限预算下选择注入什么」这一工程问题上仍有教学价值。

---

## 本节学习目标

1. **描述**（教学模型）双模型检索管线：**快速 Sonnet** 负责扫描记忆条目的**标题/描述**，做相关性打分与筛选。
2. **解释** 注入上限 **最多 5 条**：平衡「有用」与「上下文成本」——5 是社区还原/教学数，不是官方配置项。
3. **对比** 单阶段大模型全量读取所有记忆的反例：延迟高、费用高、噪声大。
4. **说明** 筛选结果如何进入动态段（与[第 5 篇](../part05-prompt-engineering/index.md)的[动态边界](../part05-prompt-engineering/04-cache-boundary.md)呼应）。
5. **调试** 记忆质量：索引行含糊、topic 文件过短、跨项目污染。

---

## 生活类比：急诊分诊

到医院：

- **分诊护士**（快速 Sonnet）看你主诉关键词，决定你去哪科——**快**。
- **专科医生**（主模型）再深度处理——**贵且慢**不能用来做海量初筛。

记忆检索同样：**快模型筛目录，主模型用结果**。

---

## Mermaid：双阶段检索（教学模型）

```mermaid
flowchart TB
  Q["用户查询 + 会话上下文"] --> S["Sonnet 快速扫描（教学模型）"]
  MPOOL["候选记忆 N 条"] --> S
  S --> TOP["Top-K ≤ 5"]
  TOP --> INJ["格式化注入动态段"]
  INJ --> MAIN["主模型推理"]
```

---

## 示意代码：检索接口（非源码，教学模型）

```typescript
// 教学示意（非源码）：社区对「双模型检索」的还原，不是官方机制
type MemoryCard = {
  id: string;
  title: string;
  description: string;
};

async function dualModelRetrieve(
  candidates: MemoryCard[],
  userQuery: string,
  opts: { max: number }
): Promise<MemoryCard[]> {
  const scored = await fastSonnetScore(candidates, userQuery); // 只看 title/desc
  return scored.slice(0, opts.max); // 教学默认 max = 5
}
```

---

## 表：为什么限制 5 条（教学解释）

| 若 K 太大 | 结果 |
|-----------|------|
| token 膨胀 | 费用↑ 压缩↑ |
| 不相关混入 | 行为偏移 |
| 延迟 | 注入块解析变慢 |

| 若 K 太小 | 结果 |
|-----------|------|
| 丢偏好 | 体验下降 |

**5** 是社区还原里的数字，也是产品与成本的折中（**教学数，非官方配置项**）。官方文档可查的上限是另一个：开场加载 `MEMORY.md` 的**前 200 行或 25KB**。

---

## Mermaid：候选池来源

```mermaid
flowchart LR
  AUTO["自动记忆 topic 文件"] --> POOL["MEMORY.md 索引（每行一条）"]
  MANUAL["开发者补充的 topic 文件"] --> POOL
  POOL --> SCAN["会话开场加载 / 教学模型中的 Sonnet 扫描"]
```

---

## 写好索引行 / topic 文件的技巧

如果按教学模型理解，**可检索性**直接决定初筛质量；按官方机制理解，清晰的 `MEMORY.md` 索引行和文件名同样决定 Claude 能否快速判断该读哪个 topic 文件。

| 差 | 好 |
|----|-----|
| 「偏好」 | `feedback_pnpm.md` — 包管理：优先 pnpm |
| 「注意」 | `project_legacy.md` — 勿修改 legacy/v1 路由 |
| 「项目」 | `reference_e2e.md` — E2E：playwright + docker compose |

---

## 示意代码：注入格式化（非源码）

```typescript
// 教学示意（非源码）
function formatInjections(picked: MemoryCard[]): string {
  return [
    "## Retrieved memories (max 5)",
    ...picked.map(
      (m) => `### ${m.title}\n${m.description}\n(ref: ${m.id})`
    ),
  ].join("\n\n");
}
```

---

## 调试清单

| 症状 | 检查 |
|------|------|
| 记忆没起作用 | `MEMORY.md` 是否存在、前 200 行/25KB 是否覆盖到该条 |
| 注入了无关内容 | 索引行是否太泛、是否跨项目 |
| 注入了过时信息 | 审计 topic 文件与 `MEMORY.md` |
| 与 CLAUDE.md 重复 | 官方会自动跳过 CLAUDE.md 已写的内容；检查是否被手工写重 |

---

## 与精确度优先（下一节预告）

双模型检索是工程手段；**产品哲学**是「宁缺毋滥」——若不确定相关，**少注入**。见 [9.5](./05-precision-first.md)。

---

## 练习

1. 给你三条真实偏好写「索引行 + topic 文件名」各一行。  
2. 假设候选池有 20 条，手写你认为应对某查询返回的 5 条 id（教学练习）。

---

## FAQ

**Q：能否全用 Opus 检索？**  
A：在社区还原的教学模型里可以但贵；**快速 Sonnet** 被认为是性价比常见的初筛角色。官方文档没有描述独立的「检索模型」。

**Q：5 能改吗？**  
A：官方没有公开的「5 条上限」配置；「5」是社区还原/教学数。真实可调的是记忆体积：精简 `MEMORY.md` 索引与 topic 文件，或用 `/memory` 开关 auto memory。

---

## 小结

教学模型里的双模型检索，用 **Sonnet 快速扫标题/描述** 从候选池挑出 **最多 5 条** 记忆注入，避免把记忆系统做成「第二个无限上下文」。官方机制下，对应的问题是**把 `MEMORY.md` 索引写短、写准**，让 Claude 按需读取正确的 topic 文件——写好索引，比盲目增加条数更重要。

---

## 附录：打分特征（教学概念）

| 特征 | 用途 |
|------|------|
| 关键词重叠 | 粗匹配 |
| 项目归属（`<project>` 目录） | 防跨仓污染 |
| 时间（`modified` 字段） | 降权旧记忆 |

---

## Mermaid：失败路径

```mermaid
flowchart TB
  SCAN[Sonnet 扫描] --> E{错误}
  E -->|全低分| NONE[注入 0 条]
  E -->|API 错| RETRY[退避重试]
  NONE --> MAIN[主模型无记忆偏置]
```

---

## 性能直觉

| 阶段 | 相对成本 |
|------|----------|
| 扫描 50 条标题 | 低 |
| 主模型读 5 段描述 | 中 |
| 主模型读 50 段全文 | 高 |

---

## 反模式

| 反模式 | 后果 |
|--------|------|
| 描述写成长文 | 索引行（或扫描模型）抓不住重点，浪费维护成本 |
| 同一事实复制 10 条 | 检索抖动、`MEMORY.md` 膨胀 |
| 跨项目同名标题 | 误注入 |

---

## 团队规范示例

```markdown
## 记忆文件规范（团队建议）
- MEMORY.md：每行一条 `- [topic-file.md](topic-file.md) — 一句话说明`
- topic 文件：YAML frontmatter 写 `type: user|feedback|project|reference`
- 正文 1～3 句、可执行；相对日期换成绝对日期
- 禁止放密钥
```
