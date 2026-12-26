# 8.5 Tier3 完全压缩：九节摘要与压缩边界

> 搬家时只能带走集装箱：把散件按装箱单归类，草稿纸不带进新卷宗，只留签字版结论。

> 说明：Tier3 是本书的教学分级（社区还原中常称 **reactive compact**）。官方文档中自动压缩与 `/compact` 走同一条摘要链路，并不存在独立的「Tier3」机制；本节把「压力极高或手动 `/compact` 时的结构化摘要」作为教学上的第三档。九节取自**公开流传的 Claude Code 压缩摘要提示词**（据社区对 v2.1.88 快照的还原，未经官方确认），不是官方 API 模板。

---

## 本节学习目标

1. **定义** Tier3「完全压缩」：**最后手段**，在极端压力下重构上下文为**结构化骨架**。
2. **复述并应用** **九节摘要** 的信息架构：主要请求与意图、关键技术概念、文件与代码段、错误与修复、问题解决、全部用户消息、待办任务、当前工作、可选的下一步。
3. **解释** 压缩的边界：思考块不会随摘要保留；项目根 `CLAUDE.md`、规则、auto memory、技能描述等会在压缩后从磁盘重载。
4. **对照** Tier3 与 Tier1/Tier2：何时规则不够、何时自动摘要不够。
5. **实操** 能根据九节模板**手工**重建一段「将死会话」的连续性。

---

## 生活类比：庭审卷宗 vs 律师草稿纸

诉讼结束时：

- **卷宗**（Tier3 产物）必须包含：当事人意图、争议焦点、关键证据目录、未决事项、下一步程序——像**九节目录**。
- 律师的**演算草稿**（类似模型的思考块）可以销毁或归档到不允许带入庭审的文件盒：不是「没发生过」，而是**不应再占用主卷宗的页数**。

---

## 九节摘要：字段说明表

| 节 | 名称（公开流传的压缩提示词） | 应回答的问题 |
|----|------|----------------|
| 1 | Primary Request and Intent（主要请求与意图） | 用户最终要什么交付物？原始意图是什么？ |
| 2 | Key Technical Concepts（关键技术概念） | 有哪些术语/约束/技术选型必须统一？ |
| 3 | Files and Code Sections（文件与代码段） | 哪些路径与代码段是「主战场」？ |
| 4 | Errors and fixes（错误与修复） | 现在卡住的失败是什么？修过什么？如何复现？ |
| 5 | Problem Solving（问题解决） | 已尝试哪些方案？排除了哪些假设？ |
| 6 | All user messages（全部用户消息） | 用户哪些原话/消息必须保留？ |
| 7 | Pending Tasks（待办任务） | TODO 列表与完成定义？ |
| 8 | Current Work（当前工作） | 压缩前正在做什么？ |
| 9 | Optional Next Step（可选的下一步） | 下一步最小动作是什么，且与用户最近的请求一致？ |

> 这九节来自公开流传的 Claude Code 压缩摘要提示词（社区对 v2.1.88 快照的还原，未经官方确认）。注意它**没有**独立的「环境」节，也没有「CoT 剥离」一节：git 状态、`CLAUDE.md`、auto memory 等会在压缩后由 Claude Code 从磁盘重新加载；思考块也不会原样带入摘要后的上下文（Anthropic API 文档：`compaction` block 之前的 thinking blocks 不继续传递）。官方 Messages API 的默认摘要提示词只要求把状态、下一步、经验教训等包在 `<summary></summary>` 中，并不强制这九节。

---

## Mermaid：Tier3 的输入—输出变换

```mermaid
flowchart LR
  IN["原始长对话 + 工具输出"] --> P[结构化摘要]
  P --> OUT[九节摘要文本]
  IN --> CT[思考块/中间推理]
  CT -.->|不随摘要保留| ARCH["外部归档（可选）"]
  OUT --> CTX2[新上下文核心]
  CTX2 --> RL["重载：CLAUDE.md / 规则 / auto memory / 最近 5 个修改文件路径"]
```

---

## 教学示意（TypeScript）：把对话折叠为九节（非源码）

```typescript
type CompactionSummary = {
  primaryRequestAndIntent: string;
  keyTechnicalConcepts: string[];
  filesAndCodeSections: { path: string; note: string }[];
  errorsAndFixes: { title: string; repro: string; fix?: string }[];
  problemSolving: string[];
  allUserMessages: string[];
  pendingTasks: { id: string; done: boolean; text: string }[];
  currentWork: string;
  optionalNextStep: string;
};

function buildNineSectionSummary(longThread: string): CompactionSummary {
  // 教学示意：真实实现由模型按摘要提示词生成，而非这套 extract* 规则函数
  return {
    primaryRequestAndIntent: extractIntent(longThread),
    keyTechnicalConcepts: extractConcepts(longThread),
    filesAndCodeSections: extractFiles(longThread),
    errorsAndFixes: extractErrors(longThread),
    problemSolving: extractProblemSolving(longThread),
    allUserMessages: extractUserMessages(longThread),
    pendingTasks: extractTasks(longThread),
    currentWork: extractCurrentWork(longThread),
    optionalNextStep: extractNextStep(longThread),
  };
}
```

---

## 压缩边界：思考块与重载内容

**思考块不是「被剥离」，而是根本不随摘要传递。** 公开流传的九节里没有「CoT 剥离」这一项：Claude Code 的摘要请求本身就是让模型产出一份面向未来上下文的摘要；Anthropic Messages API 的文档也明确，`compaction` block 之前的 thinking blocks 不会继续传递。与其说「剥离」，不如说「摘要之后的上下文里只剩摘要」。

| 守则 | 原因 |
|------|------|
| 结论必须可独立成立 | 摘要之后模型只能看到摘要，丢了因果就找不回来 |
| 关键数字/路径写进正文 | 避免「我记得大概是」 |
| 未验证假设不得写死 | 防止错误固化成「事实」 |
| 外部证据可外置到文件 | 需要审计时仍可追溯 |

### 片段：压缩前后对照（示意）

```text
# 压缩前（节选）
我先猜是路由问题…… 不对，再看 middleware……
哦日志里 403 来自 authz…… 所以应该改 policy……

# 压缩后（应写入第 4 节 Errors and fixes / 第 9 节 Optional Next Step）
错误：403 来自 authz policy X。
下一步：修改 policy X 并补集成测试。
```

---

## Mermaid：九节之间的依赖关系

```mermaid
flowchart TB
  I["1 主要请求与意图"] --> T["7 待办任务"]
  C["2 关键技术概念"] --> F["3 文件与代码段"]
  E["4 错误与修复"] --> CW["8 当前工作"]
  PS["5 问题解决"] --> CW
  M["6 全部用户消息"] --> I
  T --> CW
  CW --> NS["9 可选的下一步"]
```

---

## Tier3 使用时机（判断表）

| 场景 | 是否倾向 Tier3 |
|------|----------------|
| 自动压缩连续失败（熔断）+ 仍超高占用 | 是（手动 `/compact <焦点>` 或 `/clear`） |
| 用户明确要「重置但不断任务」 | 是 |
| 仅需删旧工具输出 | 否（Tier1） |
| 中等占用、可接受自动处理 | 优先自动压缩（Tier2） |

---

## 手工演练：从混乱对话生成九节

假设对话主题是「把 Express 迁移到 Fastify」：

```markdown
### 1. Primary Request and Intent
完成 Express → Fastify 迁移，并通过现有集成测试；保持对外 API 不变。

### 2. Key Technical Concepts
- 中间件签名差异
- 请求生命周期钩子映射

### 3. Files and Code Sections
- `src/server.ts` — 入口替换
- `src/routes/*` — 路由注册方式
- `src/middleware/auth.ts` — 鉴权中间件改写

### 4. Errors and fixes
- 测试 `auth.test.ts` 超时：待复现日志；已排除路由层，疑似插件 await 链

### 5. Problem Solving
- 尝试过先迁移路由再迁中间件：因鉴权顺序变化导致 3 个测试失败，已回退
- 结论：先迁插件初始化顺序，再迁路由

### 6. All user messages
- 「保持对外 API 不变」

### 7. Pending Tasks
- [ ] 迁移入口
- [x] 对齐 middleware 签名
- [ ] 修复 auth 测试

### 8. Current Work
Node 22，pnpm，分支 `feat/fastify`。正在定位 `auth.test.ts` 超时是路由还是插件初始化导致。

### 9. Optional Next Step
在 `src/server.ts` 打印 Fastify 插件注册顺序，确认 `auth` 插件是否在路由前 await 完成。
```

---

## 与手动 `/compact` 的关系

官方文档中自动压缩与 `/compact` 走同一条摘要链路；`/compact [instructions]` 允许你用**焦点提示**影响摘要保留什么。你可以把焦点提示看成「用户版的九节权重」——例如强调哪几节更重要。见 [8.8 手动 `/compact`](./08-manual-compact.md)。

---

## 风险与缓解

| 风险 | 缓解 |
|------|------|
| 九节写错导致后续全偏 | 关键事实附 **文件路径 + 命令** |
| 过度折叠丢证据 | 大日志放文件，摘要里留指针 |
| 团队字段不一致 | 固定模板提交到仓库 `docs/` |

---

## 练习

1. 找一段你自己的长会话线程，手工填九节，看能否在 **1500 汉字**内说清。  
2. 标出哪些句子必须来自「用户原话」（第 6 节 All user messages）。

---

## FAQ

**Q：九节必须严格九个吗？**  
A：九节来自公开流传的压缩摘要提示词，是**信息完备性的 checklist**；官方 API 的默认摘要提示词并不强制这九节，只要求写出状态、下一步、经验教训等并包在 `<summary></summary>` 中。教学模板可以合并字段，但别丢维度。

**Q：Tier3 会不会删掉我还没同意的修改？**  
A：压缩处理的是**对话上下文**，不是 Git；但模型可能**遗忘**未落地变更的意图——所以要及时 `commit` 或写 `CLAUDE.md`。

---

## 小结

Tier3 完全压缩用**九节摘要**把「散乱的对话—工具证据」变成**可续写的项目状态机**；思考块不随摘要传递，而 `CLAUDE.md`、规则与 auto memory 会在压缩后从磁盘重载。掌握这套装箱单（并记住它是社区还原的教学结构），你就不怕长会话「物理上还在、逻辑上散了」。

---

## 附录：九节模板（纯 Markdown，可复制）

> 改写自公开流传的压缩摘要提示词（社区还原），非官方模板。

```markdown
## Compaction Summary

1. Primary Request and Intent:
2. Key Technical Concepts:
3. Files and Code Sections:
4. Errors and fixes:
5. Problem Solving:
6. All user messages:
7. Pending Tasks:
8. Current Work:
9. Optional Next Step:
```
