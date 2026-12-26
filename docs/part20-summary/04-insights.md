# 20.4 对开发者的启示：架构、Token 经济学、安全与多 Agent

> **本节目标**：把前文的「产品视角」转译为**个人与团队可执行的成长项**：学习 AI Agent 架构设计、理解 Token 经济学、坚持安全优先、掌握多 Agent 协作模式。

---

## 1. 四个支柱：你真正要升级的「新栈」

```mermaid
flowchart TB
  subgraph 新栈
    A[Agent 架构设计]
    B[Token 经济学]
    C[安全优先设计]
    D[多 Agent 协作]
  end
  A --> B
  B --> C
  C --> D
  D --> A
```

**表 20-4-1：四支柱 → 具体能力映射**

| 支柱 | 3 个月内可验证产出 |
|------|---------------------|
| 架构设计 | 能画出自己的 Agent 数据流与工具边界图 |
| Token 经济学 | 能解释一次任务的 token 主要消耗点 |
| 安全优先 | 能为工具调用分级并写白名单 |
| 多 Agent | 能写一份「领导者-工作者」任务包模板 |

---

## 2. 启示一：学习 AI Agent 架构设计

Agent 架构不是「调用一次模型 API」那么简单（在 Claude Code 里，这一步只是[第 4 篇 4.5 的 Anthropic Messages 流式调用](../part04-queryengine/05-api-streaming.md)），它至少包含：

- **控制循环**：观察 → 计划 → 行动 → 校验。对应[第 4 篇的八步循环（教学归纳）](../part04-queryengine/02-eight-steps.md)与[并行工具执行](../part04-queryengine/11-parallel-executor.md)。
- **工具层**：schema、错误语义、幂等。对应[第 6 篇的 Tool 接口设计](../part06-tool-system/02-tool-interface.md)。
- **状态管理**：会话、检查点、人类在环。对应[第 13 篇的状态管理](../part13-state-management/index.md)与[第 18 篇的进程生命周期](../part18-telemetry-lifecycle/index.md)。

```mermaid
sequenceDiagram
  participant E as 环境_仓库CI
  participant A as Agent 运行时
  participant T as 工具集
  participant V as 校验器
  loop 控制循环
    A->>E: 观察差异与信号
    A->>T: 行动_读写执行
    T-->>A: 结构化反馈
    A->>V: 提交候选变更
    V-->>A: 通过或失败
  end
```

**表 20-4-2：架构学习路径（自学周计划示意）**

| 周次 | 主题 | 实践作业 |
|------|------|----------|
| W1 | 控制循环与状态 | 用伪代码写一个「修 lint」循环 |
| W2 | 工具 schema | 给三个内部脚本写 JSON schema |
| W3 | 校验闭环 | 把单元测试接入「行动后必跑」 |
| W4 | 观测 | 导出一次完整轨迹并复盘 |

---

## 3. 启示二：理解 Token 经济学

Token 不是会计细节，是**性能与成本的联合约束**。按 2026-12-22 官方定价（`https://platform.claude.com/docs/en/about-claude/pricing`；同时见[第 5 篇 5.5](../part05-prompt-engineering/05-token-economics.md) 与[第 17 篇](../part17-performance-cost/08-cost-cheatsheet.md)），先建立三条直觉：

1. **输出比输入贵得多**：Sonnet 5.5 为输入 $2 / 输出 $10（每百万 token），Opus 5.5 为 $4 / $20，Fable 5.2 为 $8 / $40——输出都是输入的 5 倍。让模型少复述、把结果写进文件，比换模型更直接。
2. **重复读是最大浪费**：Prompt Cache 命中只按输入价的 0.05×（Opus 5.5 / Sonnet 5.5）或 0.025×（Fable 5.2）计费，写缓存为 1.25×（5 分钟 TTL）或 2×（1 小时 TTL）；前提是前缀稳定、断点设计正确（[5.4 缓存边界](../part05-prompt-engineering/04-cache-boundary.md)、[17.2 Prompt 缓存策略](../part17-performance-cost/02-prompt-caching.md)）。宁可让缓存命中，也不要每轮重发全文。
3. **结构化便宜**：列表、表格、指针优于散文；工具输出分页、只读必要片段，胜过把整份文件塞进窗口。

**测量模板**（比任何示意百分比都可靠）：选 3 个同类任务，分别记录输入 tokens（含缓存读/写）、输出 tokens、工具返回字节数、返工轮次。`/cost`（API 计费）与 `/usage`（订阅用量窗口）给出会话级读数，`/context` 给出当前上下文占用。注意订阅（Pro/Max/Ultra/Team/Enterprise）与 API 是两套计费口径。

**表 20-4-3：降本手段优先级（一般情况）**

| 优先级 | 手段 | 说明 |
|--------|------|------|
| P0 | 去重与缓存 | 常立竿见影；先看缓存读/写比例与前缀是否稳定 |
| P1 | 分层加载 | 控制噪声（`CLAUDE.md`、按需读文件、`/context`） |
| P2 | 工具输出分页 | 避免巨型 JSON，只看必要片段 |
| P3 | 换更强模型 | 最后手段；模型越强单价可能越高 |

---

## 4. 启示三：安全优先设计（默认不信任）

安全优先不是「不用 Agent」，而是 **默认最小权限 + 可审计 + 可回滚**：

- **工具白名单**：从只读开始，逐步放开。
- **秘文治理**：.env、密钥、令牌不进窗口或脱敏。
- **供应链**：插件来源固定、版本锁定。

```mermaid
flowchart TD
  S[开始接入 Agent] --> R[只读工具集]
  R --> W[受限写盘]
  W --> X[执行命令_沙箱]
  X --> N[网络访问_审批]
  N --> P[生产变更_双人复核]
```

**表 20-4-4：风险分级示例**

| 等级 | 示例动作 | 建议策略 |
|------|----------|----------|
| L0 | 搜索只读 | 自动 |
| L1a | 新增测试、夹具与文档 | 自动 + CI |
| L1b | 修改或删除既有断言 | **必须人工评审**，禁止降低断言语义 |
| L2 | 改业务核心 | 评审 |
| L3 | 改密钥或权限 | 强审批 + 审计 |

> **CI 绿不等于正确**：合并前必须审测试 diff，防止 Agent 用「删断言 / 跳过测试」凑绿（反面案例见 [20.5 的 Flaky 测试治理](./05-learning-path.md)）。Claude Code 的[六种权限模式](../part07-permissions/02-six-modes.md)可视为这套分级的产品化：`acceptEdits` 覆盖常规编辑，`plan` 先出计划再批准，`bypassPermissions` 仅限隔离容器/VM；`deny` 规则在所有模式都生效。

---

## 5. 启示四：多 Agent 协作模式

多 Agent 的价值不在「人多势众」，而在**角色分离减少认知污染**：

- **领导者**：拆任务、定验收、合并结果。
- **工作者**：实现、跑测、迭代。
- **审查者**：威胁建模、边界条件、测试缺口。

Claude Code 的产品化对应：`Agent` 工具（旧称 `Task`）与内置子代理 `Explore` / `Plan` / `general-purpose` 等见[第 10 篇 10.2](../part10-multi-agent/02-six-agents.md)；书中的 `Coordinator` 与 `Verification` 角色属于 v2.1.88 快照社区还原中的内部模式（未经官方确认），可作为教学角色，见 [10.5](../part10-multi-agent/05-coordinator.md) 与 [10.7](../part10-multi-agent/07-verification-agent.md)。

```mermaid
flowchart LR
  L[领导者] -->|任务包| W[工作者]
  W -->|PR 草稿| R[审查者]
  R -->|必改项| W
  R -->|可合并| L
```

**表 20-4-5：任务包最小字段（模板）**

| 字段 | 内容 |
|------|------|
| 目标 | 一句话可验证目标 |
| 约束 | 不可触碰模块/接口 |
| 验收 | 测试命令与期望 |
| 上下文指针 | 文件路径、符号、commit |
| 风险 | 已知坑 |

---

## 6. 与职业阶段的关系

| 阶段 | 侧重点 |
|------|--------|
| 初级 | 会用工具 + 会写清晰任务包 |
| 中级 | 会设计校验闭环 + 会控成本 |
| 高级 | 会定团队规范 + 会评估供应商方案 |
| 专家 | 能造内部平台 + 能做安全与合规映射 |

---

## 7. 常见误区

| 误区 | 实际情况 |
|------|----------|
| 「会 Chat 就会 Agent」 | 缺工具与闭环难落地 |
| 「模型越强越省钱」 | 可能更贵且更难控 |
| 「开源=安全」 | 配置错误同样危险 |

---

## 8. 团队层面的最小制度包

1. **Agent 变更同样走 PR**（除非明确豁免清单）。
2. **CI 必须通过**才能合并，且要审测试 diff（见 §4）。
3. **秘文扫描**与依赖审计不降级。
4. **重大工具权限**需要登记与审批——写进 `CLAUDE.md` / `.claude/rules/` 只是「软约束」，真正的硬约束用 [Hooks 的 PreToolUse](../part16-hooks-skills-plugins/02-pre-tool-use.md) 或 [permissions.deny](../part07-permissions/10-practice.md) 落成运行时规则。

---

## 9. 个人层面的每日习惯

- 开始任务前写 5 行「验收标准」。
- 结束任务后记录「token/耗时/返工原因」各一行。
- 每周复盘一次「最大浪费上下文」。

---

## 10. 本节与全书技能树的对应

四个支柱不是凭空总结，而是直接来自本书拆解过的机制：架构 ← [第 4 篇](../part04-queryengine/index.md) / [第 6 篇](../part06-tool-system/index.md) / [第 13 篇](../part13-state-management/index.md)；成本 ← [第 5 篇](../part05-prompt-engineering/index.md) / [第 8 篇](../part08-context-management/index.md) / [第 17 篇](../part17-performance-cost/index.md)；安全 ← [第 7 篇](../part07-permissions/index.md) / [第 16 篇](../part16-hooks-skills-plugins/index.md)；协作 ← [第 10 篇](../part10-multi-agent/index.md)。按角色与周次的完整路线见 [20.5 学习路径](./05-learning-path.md)。

---

## 11. 案例骨架（课堂可用）

**背景**：修复一个 flaky 测试。  
**错误做法**：让 Agent 直接改生产逻辑凑绿，或反复重跑直到碰巧通过。  
**更好做法**：任务包要求先复现、再加最小隔离测试、最后改实现。  
**安全点**：禁止扩大网络权限去「抓外部数据凑数」，也不允许删除或跳过断言（见 [20.5 §3.2 的 Flaky 测试治理](./05-learning-path.md)）。

---

## 12. 度量建议

| 指标 | 用途 |
|------|------|
| tokens/合并 PR | 成本趋势 |
| 返工轮次 | 任务包质量 |
| CI 失败率 | 闭环可靠性 |
| 秘文告警数 | 安全基线 |

---

## 13. 过渡到 20.5

本节回答「该学什么」；下一节 [20.5 学习路径](./05-learning-path.md) 给出**按角色划分的学习路径**与推荐资源，便于你把启示落到时间表。

---

## 14. 小结背板

- **架构**：循环 + 工具 + 校验 + 观测。
- **Token**：先治理上下文与 Prompt Cache，再考虑换模型；输出单价约为输入 5 倍（2026-12 定价）。
- **安全**：默认拒绝，逐步放权，全程可审计。
- **多 Agent**：用角色分离降低认知噪声，靠任务包对齐。
- **测试**：CI 绿不等于正确，必须审测试 diff。

---

## 15. 自测题

1. 控制循环四步各举一例工具调用。
2. 说出一个「P0 降本」手段及适用条件。
3. 解释为何 L3 风险需要双人复核。
4. 任务包五字段缺一会怎样？
5. 为什么「修改既有断言」不能与「新增测试」归入同一自动化档位？

---

## 16. 术语

| 英文 | 中文 |
|------|------|
| human-in-the-loop | 人类在环 |
| least privilege | 最小权限 |

---

## 17. 延伸阅读钩子

详见 [20.5 学习路径](./05-learning-path.md) 与 [附录 D · 推荐阅读与外部资源](../appendix/further-reading.md)；成本数字见[第 17 篇省钱速查表](../part17-performance-cost/08-cost-cheatsheet.md)。

---

## 18. 图表索引

| 类型 | 主题 |
|------|------|
| flowchart | 四支柱 |
| sequence | 控制循环 |
| flowchart | 权限渐进 |
| flowchart | 多 Agent 协作 |

---

## 19. 结语句

> Agent 时代工程师的核心竞争力，是**把不确定性关进系统**，而不是把希望寄托在模型的「自觉」上。

---

## 20. 修订说明

本节涉及的定价与缓存倍率按 **2026-12-22 官方文档**核对（`https://platform.claude.com/docs/en/about-claude/pricing`）；产品迭代后请以官方页面与 `/cost`、`/usage` 的实际输出为准。

---

*《拆解 Claude Code》· 第 20 篇 20.4 · 2026-12 修订版*
