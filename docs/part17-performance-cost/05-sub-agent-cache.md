# 17.5 子 Agent 缓存：统一前缀与字节级命中

> **本节焦点**：Prompt 缓存只认**请求开头逐字节一致**的前缀（system → tools → messages，并经 `cache_control` 断点标记）。多 Agent 协作时，只有**同一类型子代理复用同一份定义**或 **fork 子代理继承父会话**时才谈得上复用缓存；`description` 之类的 UI 文案**不进入模型请求**。本节补字节级细节与观测约定。

> **口径说明**：本节按 2026-12-22 官方文档（[Prompt caching](https://code.claude.com/docs/en/prompt-caching)、[Sub-agents](https://code.claude.com/docs/en/sub-agents)）重写。旧稿「在 `description` 中统一写 `Fork started — processing in background` 可做字节级前缀匹配、与主会话共享缓存」**不成立**：`description` 只是任务面板里的摘要，不进入子代理请求。完整的前缀条件与「哪些做法真有用」见 [10.8 子代理与 Prompt 缓存](../part10-multi-agent/08-cache-optimization.md)；原理与定价见 [17.2](./02-prompt-caching.md) 与 [5.5](../part05-prompt-engineering/05-token-economics.md)。若两处表述有差异，以官方文档为准。

---

## 学习目标

1. **解释** 为何同一类型子代理的 system prompt 与工具定义应**高度一致、可预测**。
2. **描述** 字节级前缀匹配与「字符串相等」的差异直觉（BOM、换行符、空格）。
3. **设计** 子代理的 **system / tools 前缀规范**，避免一字之差导致整段失效。
4. **区分** 普通子代理与 **fork 子代理**的缓存行为：前者从自己的 system/tools 起步、首轮不读父缓存；后者继承父会话的 system/tools/历史，首轮可读父缓存。
5. **评估** 统一标记对**可观测性**（日志 grep、任务面板归类）的好处——它是约定，不是缓存优化。
6. **规避** 在多语言环境下因翻译或本地化破坏稳定定义的问题。

---

## 生活类比：合唱团的「起调音」

主唱与子歌手若**同一音高起调**，指挥一挥手大家就对齐。  
若每个子歌手用**不同方言喊「开始」**，听众以为换了首歌 —— 缓存键「对不上」。

---

## 统一前缀模式（正确版）

缓存能复用的是**请求的开头**：同一份 system prompt + 同一份按固定顺序序列化的工具定义 + 相同模型。对子代理而言，这意味着「同一类型复用同一份定义」：

```typescript
// 教学示意：同一类型子代理共享同一份稳定前缀（system prompt + tools 定义）
// 注意：这不是往 system 头部拼一句 UI 文案，而是真的复用同一份定义。
const SUBAGENT_DEFS = {
  Explore: { systemPrompt: EXPLORE_SYSTEM, tools: EXPLORE_TOOLS }, // 工具顺序固定
  "general-purpose": { systemPrompt: GENERAL_SYSTEM, tools: GENERAL_TOOLS },
} as const;

function buildSubAgentRequest(
  subagentType: keyof typeof SUBAGENT_DEFS,
  task: string
) {
  const def = SUBAGENT_DEFS[subagentType];
  return {
    system: [
      { type: "text", text: def.systemPrompt, cache_control: { type: "ephemeral", ttl: "5m" } },
    ],
    tools: def.tools, // 逐字节一致，不在会话中途增删
    messages: [{ role: "user", content: task }],
  };
}

// 可观测性约定：任务描述 / 日志用的统一标签前缀——不进入模型请求，不影响缓存
export const SUB_AGENT_PREFIX = "[subagent]";
```

| 要求 | 说明 |
|------|------|
| 固定 UTF-8 编码 | 避免平台默认编码差异 |
| 结尾换行一致 | `\n` vs `\r\n` 会导致前缀不同 |
| 不插入动态时间 | 时间戳应放在前缀之后 |
| 工具定义与顺序固定 | 增删一个工具会让 system/tools 层缓存整体失效 |
| 同一类型复用同一对象 | 定义在会话中途被「润色」两个字，命中就归零 |

```mermaid
sequenceDiagram
  participant Main as 主Agent
  participant Sub as 子Agent
  participant API as API层
  Main->>Sub: 派发任务(subagent_type + prompt)
  Sub->>API: system/tools = 该类型固定定义
  Note over API: 前缀逐字节一致 → 可复用该类型上次写入的缓存
  API-->>Sub: 响应
  Note over Main,API: fork 子代理继承父会话 system/tools/历史，首轮可读父缓存
```

---

## 教学示意（非源码）：主 / 子 会话共享稳定块

> 前提：下面的 `SHARED_STABLE` 必须真的出现在两边请求的最前面且逐字节相同。**普通子代理**的 system prompt 与工具集由 `subagent_type` 决定，通常与主会话不同，不能指望与主会话共享缓存；**fork 子代理**继承父会话的 system prompt、工具与历史，才可以复用父前缀。

```typescript
// 教学示意：共享可缓存的稳定块（必须位于请求最前、逐字节相同）
const SHARED_STABLE = {
  type: "text",
  text: CORPORATE_POLICY + TOOL_CATALOG_MINIMAL,
  cache_control: { type: "ephemeral", ttl: "5m" },
};

function buildMainSystem(extra: string) {
  return [SHARED_STABLE, { type: "text", text: extra }];
}

function buildForkSystem(extra: string) {
  // fork 继承父会话前缀；只在尾部追加可变内容
  return [SHARED_STABLE, { type: "text", text: extra }];
}
```

**关键**：`SHARED_STABLE` 在主、子请求中**逐字节相同**，才最易命中；不同的 `subagent_type` 前缀本就不同，不要在不是同一前缀的请求之间期待缓存命中。

---

## 字节级前缀匹配：工程师自查表

| 项目 | 检查 |
|------|------|
| BOM | 确保文件保存为 **无 UTF-8 BOM** 或全项目一致 |
| 空格 | 全角空格 `　` 与半角 ` ` 不同 |
| Unicode 规范化 | NFC vs NFD 可能不同（如 ä 组合字符） |
| 尾部空格 | 看似相同，实际多一个空格即失效 |

**Node 侧规范化（教学）：**

```typescript
// 文本统一 NFC（注意：这是字符串规范化，不是路径处理）
function toNfc(s: string) {
  return s.normalize("NFC");
}
```

---

## 与「Fork / description」语义的结合

先纠正一个常见误解：`Fork started — processing in background` 是显示在**任务面板 / 子代理面板**里的 `description` 文案，**不进入子代理的模型请求**，因此不会影响缓存命中（详见 10.8）。统一标记的合理用途在 **UX 与可观测性**：

- 用户在任务面板或 Transcript 里按统一标签（如 `SUB_AGENT_PREFIX = "[subagent]"`）过滤子代理任务。
- 告警规则可对带此前缀的 span 单独采样。
- 日志里按 `subagent_type` 归类缓存命中率。

```mermaid
flowchart TB
  subgraph 主会话
    M1[用户指令]
    M2[主Agent思考]
  end
  subgraph 子会话
    S0["子代理定义: system + tools"]
    S1[子任务推理]
    S2[工具调用]
  end
  M2 -->|fork 或 subagent_type| S0
  S0 --> S1 --> S2
```

---

## 排障：为什么没命中？（教学）

| 现象 | 可能原因 |
|------|----------|
| 普通子代理从未命中主会话缓存 | 正常现象：system prompt 与工具集不同 |
| 同一类型子代理偶发命中 | 断点未覆盖该段、TTL 过期；某些机器 `\r\n`、某些 `\n` |
| 升级后命中骤降 | 常量字符串「文案润色」改了两个字；工具定义增删 |
| fork 子代理首次未命中 | 父会话缓存已过期（超过 TTL）或父请求前缀本身变化 |

---

## 与并行预取、懒加载的关系

| 机制 | 子 Agent 场景 |
|------|----------------|
| 并行预取 | 子 Agent 启动时并行拉取其工作副本状态（不耗 token） |
| 延迟加载 | 子代理的 `tools` 由其定义决定；工具集一变，前缀就变 |
| 同一类型复用定义 | 同类型子代理之间可复用前缀（有前提，需实测） |
| fork 子代理 | 继承父会话的 system/tools/历史，首轮可读父缓存 |

合理组合：**快**（预取）+ **省**（前缀复用）。但「子代理缓存」的收益取决于是否真的共享前缀，不要把它当成无条件成立。

---

## 监控查询示例（自建数据仓库，非官方 schema）

Claude Code 官方 `/usage` 的 `Prompt cache (main)` 行只覆盖主对话、不含子代理；要按子代理拆分，需要自己在网关或 SDK 层记录每次请求的 usage 字段，落到自建表里再聚合：

```sql
-- 示意：自建数据仓库的示例表（字段名取自 API 的 usage；表结构并非 Claude Code 官方 schema）
SELECT
  CASE WHEN description LIKE '[subagent]%' THEN 'sub' ELSE 'main' END AS lane,
  SUM(cache_read_input_tokens) AS cache_read,
  SUM(cache_creation_input_tokens) AS cache_write,
  SUM(input_tokens) AS input_full
FROM api_requests
GROUP BY 1;
```

---

## 安全注意

统一前缀**不是认证**：

- 仍应对子 Agent 的 **凭证** 做隔离（最小权限）。
- 前缀可公开，不要在其中放 **密钥**。

---

## 自测

1. 写出两种「肉眼相同但字节不同」的前缀变体。
2. 解释为何要把动态内容放在前缀之后。
3. 普通子代理与 fork 子代理的缓存行为有何不同？`description` 里的 `Fork started — processing in background` 会影响缓存吗？

---

## 扩展阅读（概念）

- Unicode Normalization Forms（Unicode 标准）
- 官方 Prompt Caching 文档中的「Subagents and the cache」一节与缓存失效条件：https://code.claude.com/docs/en/prompt-caching
- [10.8 子代理与 Prompt 缓存](../part10-multi-agent/08-cache-optimization.md)

---

## 术语对照

| 英文 | 中文 |
|------|------|
| Prefix match | 前缀匹配 |
| Ephemeral cache | 短期/会话级缓存（依厂商定义） |
| Fork | 分支/子任务（进程或逻辑） |

---

## 小结

- 缓存只认**请求开头逐字节一致**的前缀；`description` 是 UI 文案，不进入请求——**不要**把它当缓存优化。
- **普通子代理**有自己的 system/tools，首轮不读父缓存；**fork 子代理**继承父会话前缀，首轮可读父缓存（见 10.8）。
- **字节级细节**（换行、规范化、BOM）决定「真命中」还是「假一致」；统一标记只作可观测性约定。

---

*上一节：[04-lazy-loading.md](./04-lazy-loading.md) · 下一节：[06-render-performance.md](./06-render-performance.md)*
