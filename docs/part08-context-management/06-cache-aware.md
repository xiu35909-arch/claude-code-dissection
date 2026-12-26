# 8.6 缓存感知压缩：前缀纪律、原地改写与 context edit

> 整理书架时只抽走几本厚书，而不是把整面墙重新粉刷——否则「常读区」的标签全得重贴。

> 说明：本节的 prompt caching 机制（前缀匹配、`cache_control` 断点、TTL、缓存读写计费）按 2026-12 官方文档核对（https://code.claude.com/docs/en/prompt-caching 与 https://platform.claude.com/docs/en/build-with-claude/prompt-caching）；「客户端原地改历史会失配 vs 服务端 context edit 才保缓存」是理解压缩成本的核心直觉。注意：`cache_edits` 不是公开 API，本节不使用该术语作为机制名。

---

## 本节学习目标

1. **解释** 提示词 **prompt caching** 的基本收益：稳定前缀命中 → 更低费用/更快首包（视产品与模型支持而定）。
2. **说明** 朴素压缩（整段重写对话）如何**破坏缓存前缀**，从而「省下的上下文」被「上涨的单价」反噬。
3. **描述** 两种「删除」的缓存后果：**客户端原地改历史**会让从改动点起的后续前缀全部失配；**服务端 context edit** 在视图上缩短内容，原始前缀字节不变。
4. **对照** 「删消息」与「改消息」对缓存的不同影响（概念层面）。
5. **制定** 团队规范：哪些块必须 append-only，哪些块可以交给服务端 context edit 清理。

---

## 生活类比：超市会员价标签

超市对「会员价」贴在**固定展板**上（缓存前缀）：

- 若店员每天把整块展板撕掉重贴（整段重写上下文），系统要重新录入、重新核对——成本高。
- 更好的做法是：展板底板不动，把「已过期的价签」交给**超市后台**从你的导购单里抽走（服务端在视图上应用 edit）——你手里的原始展板并没有被重贴。

服务端 **context edit** 就是「在视图上抽走旧插槽」，而不是由客户端重贴整块板。

---

## 缓存前缀为何脆弱

| 行为 | 对前缀的影响 |
|------|----------------|
| 在前缀后 append 新消息 | 通常**不破坏**既有前缀匹配（官方：通常一轮里只有最新一轮交互是新的） |
| 修改前缀中任意字符 | **通常破坏**：精确匹配，任何改动都会重算其后的全部内容 |
| 重排早期消息顺序 | **高风险** |
| 把工具输出插到前缀之前 | **极高风险**（改变前缀边界） |

> 精确语义以 Anthropic 官方 prompt caching 文档为准；本节给 Claude Code 学习者的**工程直觉**。另外，官方文档列出的失缓存动作还包括：中途切换模型或 effort、增删 MCP 工具定义（未启用 tool search 时）、启用/停用插件、把整个工具加入 deny、压缩对话、升级 Claude Code 等。

---

## Mermaid：朴素压缩 vs context edit

```mermaid
flowchart TB
  subgraph Naive["客户端原地改写（错误示范）"]
    N1[读取全量 messages] --> N2[替换旧消息 content]
    N2 --> N3[发送时请求字节改变]
    N3 --> NB[从改动点起前缀全部失配]
  end
  subgraph Surgical["服务端 context edit"]
    S1[客户端照发原始 messages] --> S2[在 context_management.edits 中声明 edit]
    S2 --> S3[服务端在视图上删除/缩短旧内容]
    S3 --> SB[原始前缀字节不变，可继续命中]
  end
```

---

## 教学示意（TypeScript）：客户端原地改写会让前缀失效（非源码）

```typescript
// 教学示意：演示「客户端原地改写历史」的后果，不是生产代码
function rewriteInPlace(messages: Message[], index: number, placeholder: string): Message[] {
  const next = messages.slice();
  next[index] = { ...next[index], content: placeholder }; // 内容变了 → 请求字节变了
  return next;
  // 若缓存断点在末尾，从这条消息开始的前缀都会失配：
  // 官方文档的准确说法是「change anywhere in the prefix recomputes everything after it」。
}
```

### 服务端 context edit 长什么样（示意）

服务端编辑由 Anthropic Messages API 的 `context_management.edits` 表达：你仍然发送**原始的**消息历史，API 在自己的视图上应用 edit。2026-12 官方文档中，压缩类 edit 的字段是：

```json
{
  "context_management": {
    "edits": [
      { "type": "compact_20260112" }
    ]
  }
}
```

配套的 beta 头是 `anthropic-beta: compact-2026-01-12`；另一种思路是上下文编辑（context editing，清理旧工具结果/旧思考块）。两者的字段与参数以官方文档为准，详见 [8.7](./07-api-compaction.md)。**不存在** `cache_edits` 这个公开 API，也不存在本地数组改写意义上的「保缓存删除」。

---

## 表：可编辑 vs 不可编辑（团队规范示例）

| 消息类型 | 是否适合服务端 context edit / 清理 | 备注 |
|----------|----------------------|------|
| 系统提示静态段 | **否** | 动了就失缓存 |
| 用户原始消息 | 谨慎 | 语义敏感 |
| 工具结果 | **是** | 体积大户 |
| 助手最终答复 | 视情况 | 可能影响连贯索引 |

---

## Mermaid：上下文拼装顺序与「前缀边界」

```mermaid
flowchart LR
  SYS[system 静态宪法] --> BOUND[动态边界标记]
  BOUND --> DYN[环境/记忆/CLAUDE.md...]
  DYN --> TURN[多轮 user/assistant/tool]
  SYS -.->|尽量字节稳定| CACHE[缓存前缀命中区]
  TURN -->|旧工具结果是最值得清理的部分| HOT[高变更区]
```

> 官方 prompt-caching 文档把 Claude Code 的请求分为三层：system prompt（核心指令、工具定义）→ project context（CLAUDE.md、auto memory、无路径规则）→ conversation（消息、回复、工具结果）；改 system prompt 会失效全部后续，追加 conversation 只影响新增部分。

---

## 与 Tier1 的协同

Tier1「清旧工具结果」若实现为：

- **客户端原地替换或定点删除**：请求字节会改变，从改动点起缓存全部失配——官方把这类未命中计为 `expected rebuild`（预期重建），不会当成故障；
- **服务端 context edit**：原样发送历史，由服务端在视图上缩短内容，原始前缀字节不变；
- **差**：无论哪条路，把整轮 messages 重新序列化导致无关空格/字段顺序变化，只会让情况更糟。

---

## 实操：让缓存「有东西可命中」

| 建议 | 解释 |
|------|------|
| 少改系统提示模板 | 提高静态段稳定性 |
| 在会话开头定好模型与 effort | 中途切换模型/effort 会重算整个请求 |
| 动态内容集中在边界后 | 保护前缀 |
| 大内容走文件指针 | 工具输出变小 |
| 合并无意义的小修小补 | 减少前缀抖动频率 |
| `/compact` 留到任务自然断点 | 官方建议：压缩会重建对话层缓存 |

---

## 反模式清单

| 反模式 | 后果 |
|--------|------|
| 每次压缩都 pretty-print JSON | 空白变化 → 前缀变 |
| 随机重排消息 | 哈希变 |
| 把 timestamp 写入静态前缀 | 前缀永不稳定 |
| 同一策略两种字符串拼接顺序 | 难以命中 |
| 中途切换模型/effort，或增删 MCP 工具定义（未启用 tool search 时） | 官方列出的失缓存动作 |
| 同一会话里反复开关插件、整体 deny 工具 | 可能触发前缀重建 |

---

## 练习

1. 画你项目里「静态系统提示」与「动态后缀」的分界线。  
2. 写三条清理规则：哪些旧工具结果可以清理、哪些必须保留（说明它们为什么不能由客户端原地改写）。  
3. 列举三个会改变 JSON 序列化从而破坏缓存的「无害」代码改动。

---

## FAQ

**Q：我怎么知道前缀有没有命中？**  
A：在 Claude Code 里运行 `/cost`，看 `Prompt cache (main)` 行：请求数、输入 token 中被缓存服务的比例、misses（含上次 miss 的时间与被重写的 token 数）、`expected rebuild`（compaction 或 tool-result clearing）以及缓存是否 warm（含 TTL）。

**Q：我能自己实现「删了旧内容但缓存照旧命中」吗？**  
A：客户端做不到：prompt cache 按请求开头逐字节匹配，改动任何历史字节都会让之后的前缀全部重算。只有让服务端在视图上应用 edit（如 `context_management.edits`）才可能保缓存；官方也提到，`/compact` 会让对话层缓存失效，下一轮用更短的历史重建缓存。

---

## 小结

缓存感知压缩的核心是：**能删工具结果，就别重写世界**。理解「客户端原地改写会失配、服务端 context edit 才可能保缓存」这两条因果，才能让「减负」与「省钱」一致起来，而不是互相打架。

---

## 附录：与第 5 篇边界的对照

| 概念 | 第 5 篇重点 | 本篇重点 |
|------|-------------|----------|
| 动态边界 | `SYSTEM_PROMPT_DYNAMIC_BOUNDARY`（社区还原口径） | 压缩不跨越边界胡改 |
| 静态宪法 | 可缓存 | Tier1/2/3 都慎动 |

参见 [5.4 缓存边界](../part05-prompt-engineering/04-cache-boundary.md)。

---

## 扩展：哈希稳定性的最小示例

```typescript
import { createHash } from "node:crypto";

// 教学示意：递归按键排序的稳定序列化，用来演示「序列化细节影响命中」
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(",")}}`;
}

function stableHash(messages: Message[]) {
  return createHash("sha256").update(stableStringify(messages)).digest("hex");
}
```

工程上常改用**更细粒度**的「前缀字节范围哈希」；此处仅说明：**序列化细节影响命中**。注意：即使哈希稳定，只要内容本身变了（例如原地 elide 工具结果），前缀仍然失配——稳定序列化只能排除「无意义变化」；真实缓存匹配由服务端按 token 级前缀完成，不是这个教学函数。

---

## Mermaid：服务端 context edit 在视图上截去旧内容

```mermaid
flowchart TB
  REQ["客户端原样发送 messages（字节不变）"] --> EDITS["context_management.edits：在视图上清理旧工具结果/压缩旧历史"]
  EDITS --> VIEW["服务端实际处理的视图：前缀不变 + 旧内容被替换/删除"]
  VIEW --> MODEL[模型]
```

---

## 表：服务商缓存语义备忘（学习者）

| 概念 | 记住一句话 |
|------|------------|
| prefix cache | API 按请求开头做**精确前缀匹配**；任意位置改动都会重算其后的全部内容 |
| `cache_control` | 显式缓存断点（最多 4 个），标注要缓存的前缀终点 |
| TTL | 默认 5 分钟，可选 1 小时；每次命中会重置计时；空闲过久后首次请求需重建 |
| 计费 | 缓存写：5 分钟 1.25×、1 小时 2× 输入价；缓存读远低于输入价（按模型约 0.025×–0.1×） |
| 何时重建 | 切换模型/effort、增删 MCP 工具定义（未启用 tool search 时）、开关插件、整体 deny 工具、压缩对话、升级 Claude Code 等 |

以官方文档为准（https://platform.claude.com/docs/en/build-with-claude/prompt-caching）。

---

## 实战：审查一次 PR 中的「压缩实现」

检查清单：

1. 是否意识到**客户端原地修改**工具消息会让缓存失效？若需保缓存，是否改走服务端 context edit？
2. 是否避免对 system 块 `trim()`？
3. 是否有单元测试覆盖「edit 后前缀哈希」？
