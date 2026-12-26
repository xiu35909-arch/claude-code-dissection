# 4.2 八步循环：QueryEngine 的「主菜流水线」

> **本节学习目标**
>
> - 用 **8 步速记模型** 复述一轮对话循环的顺序与职责，并能用自己的话解释。
> - 通过 **Mermaid 流程图** 建立「数据—控制流」双视角。
> - 用 **厨师做菜** 类比，把抽象步骤映射到可感知场景。

---

## 口径声明：八步是教学归纳，不是源码编号

> **口径声明**：下面的 8 步是本书为讲解方便做的 **教学切分**。据社区对 v2.1.88 快照的还原（未经官方确认），源码中对应的是 `while` 循环里的「准备消息 → 请求 → 流式收集 → 工具派发 → 回写」主干，加上错误恢复与退出分支；**并没有编号 1–8 的 8 个步骤**，本书也没有给出逐步的函数名/行号锚点。把它当作地图，而不是源码目录。

## 八步速记

1. **准备消息**（压缩如需）  
2. **调用 API**（streaming）  
3. **收集响应 + 工具请求**（顺带拿到 `stop_reason`）  
4. **处理错误**（静默修复）  
5. **无工具则退出**（正常完成）  
6. **检查预算与轮次**（教学检查点）  
7. **执行工具**  
8. **写回 `tool_result`，继续循环**  

下面这张表是「职责—产出」速查。

| 步骤 | 核心动作 | 主要产出 | 若失败常见后果 |
|------|----------|----------|----------------|
| 1 | 组装 `messages[]` 与顶层 `system` 参数，触发压缩 | 可发送的上下文窗口 | 压缩熔断、上下文爆炸 |
| 2 | `stream: true` 调 Messages API | SSE / 事件流 | 网络错误 → 进入步骤 4 |
| 3 | 解析 `content` 块、累积 `assistant` 消息 | 文本 + `tool_use` 列表 + `stop_reason` | 解析异常 → 重试或降级 |
| 4 | 分类错误、退避、重试 | 恢复后的流或终止决策 | 用户无感或温和提示 |
| 5 | 判断本轮是否还有 `tool_use`（并核对 `stop_reason`） | 无工具 → 正常终止；有工具 → 继续 | `max_tokens` 截断 → 续写或提示 |
| 6 | 检查 token 窗口、轮次、费用（**教学检查点**） | `continue` / `break` | **硬停止** |
| 7 | 并行/串行执行工具 | `tool_result` 块 | 权限拒绝、工具超时 |
| 8 | 把工具结果追加进历史 | 下一轮 `messages` | 历史不一致 |

> 关于步骤 5 的规范判据：Messages API 用 `stop_reason` 表示模型为何停下。`tool_use` → 还有工具要执行，继续循环；`end_turn` / `stop_sequence` → 正常完成；`max_tokens` → 输出被截断，需要续写或提示用户，**不能当作正常完成**。

---

## 总览流程图（控制流）

```mermaid
flowchart TB
  START(["进入 queryLoop 一轮迭代"])
  S1["1 准备消息 含压缩判断"]
  S2["2 调用 API streaming"]
  S3["3 收集 assistant 消息与 tool_use"]
  S4{"4 本轮 API 是否出错?"}
  S4R["静默修复 重试 退避"]
  S5{"5 是否存在 tool_use?"}
  S6{"6 预算与轮次是否通过?"}
  S7["7 执行工具 并行或串行"]
  S8["8 写回 assistant 与 tool_result 继续 while"]
  DONE(["5 无工具 组装最终结果 退出循环"])
  FAIL(["预算或致命错误 终止"])

  START --> S1 --> S2 --> S3 --> S4
  S4 -->|是| S4R --> S2
  S4 -->|否| S5
  S5 -->|否| DONE
  S5 -->|是| S6
  S6 -->|否| FAIL
  S6 -->|是| S7 --> S8 --> START
```

---

## 数据流视角：消息袋如何变重又变轻

```mermaid
flowchart LR
  subgraph step1["步骤1 备料"]
    M0["system（顶层参数）+ user/assistant 历史"]
    C0["可选 compaction 瘦身"]
  end
  subgraph step2_3["步骤2-3 烹饪与试味"]
    API["模型流式输出"]
    ACC["累积 assistant message"]
    TU["提取 tool_use blocks"]
  end
  subgraph step7_8["步骤7-8 加料再炒"]
    TR["tool_result 块"]
    M1["历史 += assistant + tool_result"]
  end
  M0 --> C0 --> API
  API --> ACC --> TU
  TU --> TR --> M1
  M1 --> M0
```

**厨师类比**：

- **步骤 1**：开餐前清点食材（历史），冰箱塞不下就做 **真空压缩**（Compaction）。
- **步骤 2～3**：开火炒菜，师傅边做边尝（streaming），同时记下「要去冷库取哪几样配料」（`tool_use`）。
- **步骤 7～8**：小工取回配料（工具执行），把新配料倒进锅（`tool_result`），**同一道菜继续炒**（下一轮循环）。

---

## 逐步详解（与厨师流水线对照）

### 步骤 1：准备消息（压缩如需）

- **做什么**：把 `State` 里的会话历史整理成 API 接受的 `messages` 数组（只含 `user` / `assistant`），并准备顶层 `system` 参数；若上下文占用接近自动压缩阈值（官方按模型/配置而定，常见约 **80%**；旧书常记 87%，快照还原常引 167K/200K≈83.5%），触发 **自动压缩**。
- **厨师类比**：备菜台只那么大，先把 **切好的半成品** 装进统一规格的保鲜盒（摘要），腾出台面。

详见：[4.4 消息准备与历史](./04-message-preparation.md)。

### 步骤 2：调用 API（streaming）

- **做什么**：向 Anthropic **Messages** 端点发起 **流式** 请求（SSE）；`system` 作为顶层参数单独传入，不放进 `messages[]`。
- **厨师类比**：师傅炒菜时 **不断翻动**（chunk），而不是炒完一整锅才端出来。

详见：[4.5 API 调用与流式响应](./05-api-streaming.md)。

### 步骤 3：收集响应 + 工具请求

- **做什么**：在流式解析器里拼接完整 `assistant` 消息；扫描 `content` 中的 **`tool_use`** 块，收集 `id`、`name`、`input`；同时记录 `message_delta` 里的 `stop_reason` 与用量。
- **厨师类比**：师傅一边炒一边 **写小纸条**：「需要去冷库取 X、Y」。

详见：[4.6 工具请求收集](./06-tool-collection.md)。

### 步骤 4：处理错误（静默修复）

- **做什么**：对 **429 速率限制**、**5xx**、**网络抖动** 等做 **退避 + 重试**；尽量不让用户看到堆栈。
- **厨师类比**：油烟机突然响了（API 咳嗽），师傅 **关火等两秒再开**（backoff），客人只感觉「火候稳」。

详见：[4.7 静默错误修复](./07-silent-error-handling.md)。

### 步骤 5：无工具则退出

- **做什么**：若本轮 **未请求工具** 且 `stop_reason` 为 `end_turn` / `stop_sequence`，说明推理闭环已闭合，组装最终结果并 `return`；若 `stop_reason` 为 `max_tokens`，说明输出被截断，需要续写或提示用户，而不是当作正常完成。
- **厨师类比**：菜已装盘，**关火收工**。

详见：[4.9 循环终止条件](./09-termination.md)。

### 步骤 6：检查预算与轮次（教学检查点）

- **做什么**：在这一步对照 **Token 窗口**（按模型 200K 或 1M）、**轮次上限**、**费用上限**。需要说明：这是本教学模型里的检查点，真实实现中预算/轮次检查不一定固定在 query 循环内部这一处；公开文档中 `--max-turns` 与 `--max-budget-usd` 均只在 print 模式生效。
- **厨师类比**：餐厅打烊前要看 **煤气表、食材成本单、今日接单次数**。

详见：[4.8 预算与护栏](./08-budget-checks.md)。

### 步骤 7：执行工具

- **做什么**：按工具对本次输入的并发安全判定（`isConcurrencySafe`，教学名）决定 **并行** 或 **串行**；与权限系统交互后真正执行。
- **厨师类比**：洗生菜和烧开水 **可同时进行**；但「切生肉」与「拌沙拉」可能要 **分开台面**（串行）。

详见：[4.11 并行工具执行器](./11-parallel-executor.md)。

### 步骤 8：写回结果继续循环

- **做什么**：把本轮 `assistant` 消息与每个 `tool_use` 对应的 `tool_result` 按 API 规范塞回 `messages`，`continue` 外层循环。
- **厨师类比**：小工把取回的配料 **交回灶台**，师傅 **继续炒同一道菜**。

---

## 序列图：一轮迭代中的「时间顺序」

```mermaid
sequenceDiagram
  participant QE as queryLoop
  participant Prep as 消息准备
  participant API as Messages API
  participant Parse as 流解析器
  participant Tools as 工具执行器
  participant Bud as 预算与轮次检查

  QE->>Prep: 1 准备消息
  Prep-->>QE: messages[] + system
  QE->>API: 2 streaming 请求
  API-->>QE: 事件流
  QE->>Parse: 3 累积 assistant + tool_use
  Parse-->>QE: 完整消息 + 工具列表 + stop_reason
  alt API 错误
    QE->>QE: 4 静默重试 / 退避
  end
  alt 无 tool_use
    QE->>QE: 5 结束 返回
  else 有 tool_use
    QE->>Bud: 6 预算与轮次检查
    alt 预算失败
      Bud-->>QE: 终止
    else 预算通过
      QE->>Tools: 7 执行工具
      Tools-->>QE: tool_result[]
      QE->>QE: 8 注入结果 继续下一轮
    end
  end
```

---

## 「while(true)」并不可怕：退出条件分布在 1 / 4 / 5 / 6 与任意两次 yield 之间

初学者看到 `while (true)` 会紧张。实际上 **出口** 由多类条件共同把守：

| 出口类型 | 典型触发 | 在哪一步最密集 |
|----------|----------|----------------|
| 正常完成 | 无 `tool_use`（`end_turn` / `stop_sequence`） | 步骤 5 |
| 预算耗尽 | token / 轮次 / 费用 | 步骤 6 |
| 用户中断 | 信号 / UI 取消 | 任意 `yield` 间可协作取消 |
| 致命错误 | 不可恢复、压缩熔断 | 步骤 1 或 4 |

```mermaid
stateDiagram-v2
  [*] --> Preparing: 进入一轮
  Preparing --> Streaming: 消息 OK
  Streaming --> Collecting: chunk 结束
  Collecting --> Done: 无 tool_use (5)
  Collecting --> Budget: 有 tool_use (6)
  Budget --> Tooling: 通过 (7)
  Budget --> Aborted: 超限
  Tooling --> Preparing: 回写结果继续 (8)
  Streaming --> Retry: 可恢复错误 (4)
  Retry --> Streaming: 退避后
```

---

## 与异步生成器的结合点

八步循环 **不是** 一次性跑完再返回；而是在 **步骤 2～3** 持续 `yield`：

```typescript
// 教学伪代码：步骤 2-3 与 yield 交织
for await (const chunk of apiStream) {
  const partial = parser.push(chunk);
  if (partial?.type === "content_block_delta") {
    yield { kind: "stream", delta: partial }; // UI 实时显示
  }
}
const finalAssistant = parser.finalize();
const toolUses = extractToolUses(finalAssistant);
```

这解释了为何 **心脏** 必须用生成器：**步骤与可观测性** 同构。

---

## 小结

- **8 步** 是 QueryEngine 的 **主节拍（教学模型）**：准备 → 问模型 → 收工具意图 → 容错 → 没工具就停 → 算账 → 动手 → 回写再转一圈。
- **厨师做菜** 类比帮助记忆：**备料—翻炒—写配料单—处理灶火不稳—装盘或取料—看成本—回锅**。
- 下一篇将把这套教学模型 **映射回 `query.ts` 的骨架**：[4.3 query.ts 逐段走读](./03-source-walkthrough.md)。
