# 9.8 记忆与上下文交互：注入如何吃掉窗口预算

> 记忆不是「额外附赠的超能力」，而是**从同一只钱包里掏钱**——掏的是上下文 token。

---

## 本节学习目标

1. **量化直觉**：记忆块（`CLAUDE.md` 拼接 + `MEMORY.md` 索引 / 记忆注入）增加输入 token，从而推高**总输入**与**压缩概率**（[第 8 篇](../part08-context-management/index.md)）。
2. **解释** 记忆与 **prompt caching** 的交界：记忆块落在**可缓存前缀之后**，影响的是后缀长度而非静态前缀。
3. **优化** 记忆写法：短索引行 + 精炼 topic 文件，避免把日志和花饰塞进记忆。
4. **权衡** 「多记」vs「少注入」：仓库文档承担部分冷知识。
5. **观测** 一轮对话中 `projectBlock + memoryIndex` 的占比（概念，作者建议的估算方法）。

---

## 生活类比：行李箱里的「必读小册子」

你登机箱总容量固定：

- 每塞一本「旅行必读小册子」（记忆注入），就要拿掉一件 T 恤（原始对话细节）。
- 小册子越薄，你越能多带真正要穿的衣服。

---

## Mermaid：上下文拼装中的记忆位

```mermaid
flowchart TB
  SYS[system 静态前缀] --> B[动态边界]
  B --> CM[CLAUDE.md 拼接块]
  B --> MI["记忆：MEMORY.md 索引（前 200 行 / 25KB）+ 按需读取的 topic 文件"]
  B --> ENV[环境/MCP 等]
  B --> MSGS[user/assistant/tool...]
  CM --> TOT[总输入 token]
  MI --> TOT
  ENV --> TOT
  MSGS --> TOT
```

---

## 表：组成部分与典型可压缩性

| 块 | 是否常被 Tier1 动 | token 弹性 |
|----|-------------------|------------|
| 静态 system | 否 | 低（稳定） |
| CLAUDE.md / rules | 否 | 中（随文件变） |
| 自动记忆（MEMORY.md 索引 + topic 文件） | 否 | **唯一可直接通过删/改记忆文件控量的块**（由 Claude 写入，需审计） |
| 工具输出 | 是 | 高 |

---

## 示意代码：估算记忆占用（非源码）

```typescript
// 教学示意（非源码）：窗口随模型变化；60% 是本书建议的预警线，不是产品行为
function budgetCheck(ctx: Context, model: string) {
  const budget = contextWindowFor(model); // 200K 或 1M，随模型配置
  const inj = estimateMemoryTokens(ctx.claudeMd, ctx.memoryIndex);
  const msgs = countTokens(ctx.messages);
  if (inj + msgs > 0.6 * budget) {
    warn("CLAUDE.md/记忆 + 消息已超窗口 60%（作者建议的预警线）：考虑精简 CLAUDE.md 或记忆索引");
  }
}

function estimateMemoryTokens(claudeMd: string, memoryIndex: string): number {
  return countTokens(claudeMd) + countTokens(memoryIndex);
}
```

---

## Mermaid：记忆长度与压缩触发

```mermaid
flowchart LR
  L["记忆文件 / CLAUDE.md 过长"] --> T[总输入↑]
  T --> F[fillRatio↑]
  F --> C["Tier2 自动压缩（约 80%，随模型/设置）"]
```

---

## 优化技巧表

| 技巧 | 效果 |
|------|------|
| 删冗余修饰语 | −token |
| 用指针代替粘贴 | −大段 |
| 重复事实只存一处 | −重复注入 |
| 把细节外置到仓库文档 | 索引行与 topic 文件变薄 |

---

## 与第 5 篇：`SYSTEM_PROMPT_DYNAMIC_BOUNDARY`

按本书[第 5 篇](../part05-prompt-engineering/index.md)的教学模型（见 [5.4 缓存边界](../part05-prompt-engineering/04-cache-boundary.md)），记忆块应落在**动态边界之后**，避免：

- 污染可缓存前缀；
- 让静态段频繁失效。

> 官方文档补充：CLAUDE.md 内容是以「系统提示之后的 user 消息」送达，而不是系统提示本身的一部分。无论采用哪种拼装视角，结论相同——记忆与 CLAUDE.md **都在可缓存前缀之后**，它们变长不会破坏静态前缀的缓存，但会增加本轮输入并提高触发压缩的概率。

---

## 补充：`/compact` 之后，CLAUDE.md 与记忆怎么办

官方 `context-window` 文档的「What survives compaction」：`/compact` 把对话历史替换为结构化摘要后，以下内容会**从磁盘重新加载**：

- 项目根 `CLAUDE.md` 与无 `paths` 的 rules；
- **auto memory（`MEMORY.md` 索引）**；
- skill 描述（v2.1.304+）、`plan` 模式写下的计划；
- 带 `paths:` 的规则与子目录 `CLAUDE.md` / `.claude/rules/` 仍按需加载；
- v2.1.345+ 会提示最多 5 个最近修改文件的路径，让 Claude 重新读取。

**没存下来的**：只在对话里口头说过的指令、被摘要掉的细节。所以：想跨压缩保留的约定，写进 `CLAUDE.md` 或记忆文件，而不是只在会话里说一遍。

---

## 练习

1. 取一条你的记忆描述，尝试压缩到 **50% 字数**而不失语义。  
2. 解释为何「注入 5 条长描述（教学模型）」比「注入 2 条短文」更易触发自动压缩。

---

## FAQ

**Q：能不注入记忆吗？**  
A：可以。用 `/memory` 面板关闭 auto memory（写入 `autoMemoryEnabled: false`），或直接删改记忆文件；但会损失个性化。

**Q：记忆和 CLAUDE.md 会重复计费吗？**  
A：二者都在输入中；**重复内容 = 双倍浪费**。

---

## 小结

记忆与上下文是**零和博弈**：注入越多，留给工具输出与对话历史的余量越少。**精确度优先 + 短文描述 + 文档外置** 是正统解法。

---

## 附录：示例对比

### 冗长注入（反例）

```markdown
### 关于包管理器的一些说明
在之前的对话中我们多次讨论过，用户似乎更喜欢……
```

### 精简注入（正例）

```markdown
### 包管理：pnpm
使用 pnpm；勿生成 npm 命令。
```

---

## Mermaid：与 Tier1 的并行关系

```mermaid
flowchart TB
  INJ[记忆注入固定块] --> CTX
  TOOL[工具输出] --> T1[Tier1 可裁剪]
  T1 --> CTX
```

记忆块通常**不由 Tier1 当垃圾删**——更需源头控制长度。

---

## 监控字段建议（作者建议的埋点命名，非官方字段）

| 字段 | 用途 |
|------|------|
| `injection_tokens` | 成本归因 |
| `claude_md_tokens` | 是否文档过长 |
| `messages_tokens` | 对话主体 |

---

## 与多会话

每开新会话：

- **消息**清空重来；
- **记忆**仍可能被检索注入 → **跨会话成本基线**存在。

---

## 反模式

| 反模式 | 后果 |
|--------|------|
| 把日志贴进记忆描述 | 注入像 Tier2 失败现场 |
| 记忆与 CLAUDE.md 双份维护 | 同步地狱 |
| 依赖记忆保存密钥 | 安全与体积双输 |

---

## 术语

| 英文 | 中文 |
|------|------|
| injection budget | 注入预算 |
| dynamic tail | 动态后缀 |

---

## 与产品演进

若未来支持「按模型上下文上限自适应 K」（**作者设想**）：

- 小窗口模型 → K 从 5 降到 3；  
- 仍应坚持 **精确度优先**。

---

## 速算

```text
以 200K 窗口为例：假设每条记忆 ~150 tokens，5 条 ≈ 750
750 / 200000 ≈ 0.375% 窗口 — 看似少，
但与会话消息相加后，60% 预警线很快到达。
（1M 窗口时占比更低，但同样与消息、工具输出累加。）
```

---

## 团队政策示例

> 单条记忆描述 ≤ 120 英文词或等价中文；超出请写文档链接（作者建议，非官方限制）。

---

## 与 8.9 成本篇

记忆推高**有效输入**，在可比单价下**费用随体积上升**——与 30K vs 150K 的直觉一致。详见[第 8 篇 8.9 成本分析](../part08-context-management/09-cost-analysis.md)与[第 17 篇 成本速查](../part17-performance-cost/08-cost-cheatsheet.md)。

---

## 反思

你愿意为「个性化」支付多少**每轮固定 token 税**？写入 `CLAUDE.md` 共享是否更划算？
