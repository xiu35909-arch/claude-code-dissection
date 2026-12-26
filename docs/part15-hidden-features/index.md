# 15.1 隐藏功能总览 — Feature Flags 的检索方法论与社区口径

> **版本与来源**：本部分基于社区对 2026-03 公开流传的 Claude Code v2.1.88 快照的观察与推测，**未经 Anthropic 官方确认，不构成使用建议**；涉及现行产品行为处已按 2026-12 官方文档核对（https://code.claude.com/docs/en/commands 、https://code.claude.com/docs/en/env-vars）。本书为非官方独立读本。

> **导航**：本部分共 6 节。本节从**特性开关（Feature Flags）**总览入手；后续各节分别讲解 Undercover Mode 传闻、Buddy 宠物、外观一致性与测试（设计推演）、深度规划（设计推演）与内部测试开关传闻。

> **口径说明**：旧稿标题曾声称有「90 多个」Feature Flags，这个数字**没有统一出处**——社区不同统计口径从约 **22 到 89** 个不等，常见报道约 **44 个**，均为未经官方确认的社区说法；不同版本的开关数量也会变化。因此本节把重点放在**检索方法论**，而不是一份很快过时的「开关电话簿」。另：从「产品特性标志」视角的同一主题见 [14.7 特性标志](../part14-services/07-feature-flags.md)，本节聚焦**隐藏/实验子集**与源码检索方法，两者互为补充。

---

## 学习目标

完成本节学习后，你应该能够：

1. **理解** Feature Flag 在 Claude Code 类客户端中的角色：灰度发布、实验能力、合规与差异化构建。
2. **归类** 在源码审计中常见的 Flag 类型（环境变量覆盖、构建期常量、远程配置、用户/会话派生状态）。
3. **解释** 社区为什么对「开关总数」口径不一（22–89 个，常见 44 个），以及官方文档里可观察到的「feature flag fetching」意味着什么。
4. **建立** 阅读源码时的检索习惯：`FEATURE_`、`ENABLE_`、`BUDDY`、`UNDERCOVER` 等关键词、集中注册表（registry）模式，以及社区还原中常见的 `tengu_*` 命名风格。

---

## 生活类比：大楼里的「配电盘」

把**数十个 Feature Flags**想象成一栋智能写字楼地下室的**配电盘**：

- 每一格开关对应一条**电路**（某段逻辑、某块 UI、某种模型策略）。
- 物业（发布系统）可以**只给某几层通电**（灰度用户），而不必拆掉整栋楼重装。
- 有些开关连着**消防与合规**（例如公开场景下去标识化——这是社区对个别开关的推测，见 15.2），平时你看不到灯亮，但一直在工作。
- 偶尔有一两路是**装饰灯带**（彩蛋、宠物、内部演示），不影响承重结构，但让体验更有趣。

学 Flag 不是背几十个名字，而是学会**找到总闸、读懂标签、推断电流走向**。

---

## 为何源码里会有数十个开关？

| 动因 | 说明 | 对读者的启示 |
|------|------|----------------|
| **持续交付** | 主干开发 + 按需点亮功能，避免长期分支 | 同一版本二进制可能包含未启用路径 |
| **风险控制** | 高危能力默认关闭，事故时可快速切断 | 文档未写 ≠ 代码不存在 |
| **A/B 与实验** | 采样、对照组、内部员工差异 | 行为「不一致」有时是刻意的 |
| **合规与场景** | 公开仓库、企业租户、地域策略 | 据传存在环境变量开关（见 15.2，未经证实） |
| **性能与缓存** | 延迟加载、工具注册、索引构建 | 与 ToolSearch / 延迟加载等机制联动（第十六部分） |

### 官方可观察到的「feature flag fetching」

在 2026-12 官方文档中，Claude Code 的行为大量依赖「**feature flag fetching**」：会话启动时向 Anthropic 拉取一份开关集合；不拉取开关的会话（例如经由第三方提供商，或设置了 `DISABLE_TELEMETRY`）在 `/status` 的 **Features** 行会显示相关提示，部分能力（提示词建议、MCP skills 等）也随之不可用。详见官方文档 [Features that need feature flag fetching](https://code.claude.com/docs/en/env-vars#features-that-need-feature-flag-fetching)。

- **可核验的**：客户端确实存在「从服务端拉取开关」的机制，且有 kill switch 式的远端控制效果。
- **不可核验的**：快照内部的具体开关键名、本地合并函数与完整数量——这属于社区还原，社区推断其中不少键沿用 `tengu_*` 命名风格（例如回忆系统里被广泛讨论的 `tengu_onyx_plover`，见 [9.6 Auto Dream](../part09-memory-system/06-kairos-dreaming.md)），但**没有官方清单**。

---

## Mermaid：Feature Flag 决策流（概念模型）

下列流程图是**概念模型（非源码实现）**，展示一次请求或会话初始化时，典型客户端如何**叠加**多层 Flag 决策；真实的合并顺序与函数名以社区还原/官方文档为准，本节不另起一套优先级（见 [14.7](../part14-services/07-feature-flags.md)）。

```mermaid
flowchart TD
  subgraph build["构建期"]
    B["编译时常量 / tree-shaking 提示"]
  end
  subgraph env["环境层"]
    E["进程环境变量（如 DISABLE_TELEMETRY）"]
  end
  subgraph remote["远程层"]
    R["Anthropic feature flag fetching / Kill Switch"]
  end
  subgraph context["上下文层"]
    C["仓库可见性 / 用户类型 / 会话 ID"]
  end
  subgraph merge["合并策略"]
    M["优先级解析与最终 FeatureSet"]
  end
  B --> M
  E --> M
  R --> M
  C --> M
  M --> Out["运行时行为分支"]
```

---

## Mermaid：Flag 分类思维导图（教学用）

```mermaid
mindmap
  root((Feature Flags))
    合规与隐私
      公开仓库相关（传闻）
      去标识化输出（传闻）
    体验与彩蛋
      Buddy 宠物（官方 /buddy）
      主题与动画
    模型与规划
      长任务规划（设计推演）
      内部测试开关（传闻）
    工具与集成
      MCP 相关
      延迟加载 / ToolSearch
    工程与调试
      诊断日志
      性能采样
```

---

## 教学示意：集中注册与布尔判断（非源码）

下列 TypeScript 片段为**教学示意（非源码）**，展示工程中常见的「注册表 + 守卫函数」写法；键名与变量名仅用于演示，**不代表**社区还原或官方文档中的真实键。真实的开关拉取见上文「feature flag fetching」。

```typescript
// feature-flags.ts（教学示意，非源码）
// 示例命名空间 example.*：不是真实 flag 名；社区还原中常见的是 tengu_* 风格前缀（见 14.7）。
export const FeatureRegistry = {
  BUDDY: 'example.buddy',
  DEEP_PLANNING: 'example.deep_planning',
  UNDERCOVER_HINT: 'example.undercover_hint',
  // ... 数十项，按域分组
} as const;

export type FeatureKey = (typeof FeatureRegistry)[keyof typeof FeatureRegistry];

// 默认值（教学示意）：全部默认关闭
const DEFAULT_FLAGS: Record<FeatureKey, boolean> = {
  'example.buddy': false,
  'example.deep_planning': false,
  'example.undercover_hint': false,
};

export function isFeatureEnabled(
  key: FeatureKey,
  ctx: { env: NodeJS.ProcessEnv; remoteFlags?: Record<string, boolean> }
): boolean {
  // 1) 远程拉取（对应官方的 feature flag fetching）
  const remote = ctx.remoteFlags?.[key];
  if (remote !== undefined) return remote;
  // 2) 环境变量覆盖（教学示意：命名无官方出处）
  const envKey = `CLAUDE_FLAG_${key.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`;
  if (ctx.env[envKey] !== undefined) return ctx.env[envKey] === '1';
  // 3) 默认值 + 构建期注入
  return DEFAULT_FLAGS[key] ?? false;
}
```

```typescript
// usage-example.ts（教学示意，非源码）
// 示意调用：renderBuddyStatusLine 与 ctx 为示意名，仅说明调用点应集中在开关守卫之后
if (isFeatureEnabled(FeatureRegistry.BUDDY, ctx)) {
  renderBuddyStatusLine(petRollup);
}
```

---

## 数十个 Flag 如何分组阅读？（速查表）

下表为**学习方法论**，不是完整清单。完整枚举应以你能够合法获得的版本/公开资料为准；社区口径的数量差异（22–89）本身就说明「数一遍」必须写明版本与去重规则。

| 分组 | 检索关键词示例 | 典型文件/符号模式 | 本节关联 |
|------|----------------|-------------------|----------|
| **合规/隐私** | `undercover`, `public_repo`, `redact` | `*privacy*`, `*compliance*` | [15.2 Undercover](./02-undercover-mode.md) |
| **彩蛋/UX** | `buddy`, `pet`, `rarity` | `*easter*`, `*cosmetic*` | [15.3 Buddy](./03-buddy-pet.md) |
| **一致性/校验** | `session`, `checksum`, `recompute` | `*verify*`, `*reconcile*` | [15.4 外观一致性（设计推演）](./04-anti-cheat.md) |
| **规划/任务** | `deep_plan`, `planner`, `timeout` | `*planning*` | [15.5 深度规划](./05-deep-planning.md) |
| **内部差异** | `USER_TYPE`, `ant`, `internal` | `*employee*`, `*staff*` | [15.6 内部开关传闻](./06-internal-easter-eggs.md) |

---

## 审计清单：自己数一遍有多少个开关

| 步骤 | 命令/动作 | 目的 |
|------|-----------|------|
| 1 | `rg -n "feature.?flag\|FeatureFlag\|isFeature" src/` | 找集中判断入口 |
| 2 | `rg -n "process\\.env\\.CLAUDE_"` | 找环境变量型开关 |
| 3 | `rg -n "UNDERCOVER\|BUDDY\|DEEP_PLAN\|tengu_"` | 找本部分关键词与社区常见命名风格 |
| 4 | 导出唯一键到文件 `sort -u` | 去重后统计数量级，并**记录版本与规则** |
| 5 | 对照发行说明 / 配置 schema | 区分「存在」与「对外承诺」 |

> **提醒**：不同社区统计的 22–89（常见 44）差异，多半来自「是否计入 `tengu_*` 实验键」「是否按文件还是按值去重」「是否含已下线键」等口径差异。报告数量时务必连同版本、日期与去重规则一起写。

---

## 常见误解澄清

| 误解 | 实际情况 |
|------|------|
| 「Flag 多 = 产品不稳定」 | 多数开关用于渐进发布与实验，主干保持可回滚。 |
| 「我关了某选项，源码路径就不存在」 | 可能只是默认 `false`，代码仍在二进制中。 |
| 「公开文档没写 = 没有」 | 隐藏功能可能**故意**不宣传（合规、趣味、内部）。但「没写」也意味着**未经证实**，不要当成事实。 |
| 「环境变量万能」 | 变量名与语义随版本变化；多数「强制开关」只是社区传闻，需以官方文档/变更为准。 |
| 「开关数有 90 多个」 | 没有统一出处；社区口径约 22–89 个，常见 44 个（均未经官方确认）。 |

---

## 与本指南其他部分的衔接

| 概念 | 延伸阅读（第十六部分及他处） |
|------|------------------------------|
| 特性标志（产品视角） | [14.7 特性标志](../part14-services/07-feature-flags.md)：分层来源、合并优先级与灰度发布 |
| 生命周期 Hook | `SessionStart` / `PreToolUse` 可在 Flag 变化时做审计（[16.1 Hooks](../part16-hooks-skills-plugins/index.md)） |
| Skills / Plugins | 重型扩展与轻量工作流对「工具可用性」另有约束 |
| MCP | 动态指令注入改变模型上下文，与 Flag 正交 |
| 延迟加载 / ToolSearch | 工具延迟加载与特性开关共同影响首包时延（[16.7](../part16-hooks-skills-plugins/07-defer-loading.md)） |

---

## 小结

- **数十个 Feature Flags** 是工程现实：把复杂度从「分支爆炸」迁移到「可配置矩阵」；具体数量口径不一（22–89，常见 44，未经官方确认）。
- 学习顺序建议：**先找 registry → 再跟环境变量/远程拉取 → 最后读调用点**。
- 本部分后续章节挑选与**隐私、趣味、一致性、规划、内部差异**相关的子集深入，且都会如实标注「官方可查 / 社区观察 / 教学推演」，避免把文档写成不可维护的「开关电话簿」。

---

## 课后自测

1. 说出至少三种 Flag 来源（构建期、环境、远程、上下文）及其典型优先级思路，并说明官方 `feature flag fetching` 在其中的位置。
2. 为什么「公开仓库」是否会自动触发某类模式，目前只能写成未经证实的社区推测？请举出两个你认为可以核验它的公开渠道。
3. 列出你将如何在团队中建立「Flag 变更审查」规范（命名、文档、回滚）。

---

## 附录：Feature Flag 命名反模式（避坑表）

| 反模式 | 症状 | 改进 |
|--------|------|------|
| `enableNewThing` 无域前缀 | 半年后无人敢删 | `ui_enable_new_sidebar` |
| 同一语义双开关 | `USE_V2` 与 `DISABLE_LEGACY` 并存 | 合并为单一枚举状态 |
| 远程与本地同名不同义 | 预发与生产行为漂移 | 配置 schema 版本化 |
| 字符串拼写敏感 | `true`/`1`/`on` 混用 | 统一解析层 |

---

## 附录：与本部分各节映射速查

| 节 | 文件 | 一句话 |
|----|------|--------|
| 15.2 | `02-undercover-mode.md` | 公开仓库提交的元数据卫生（社区观察，未经证实） |
| 15.3 | `03-buddy-pet.md` | 官方 `/buddy` 彩蛋与社区还原的宠物宇宙 |
| 15.4 | `04-anti-cheat.md` | 外观一致性：设计推演（非已实现机制） |
| 15.5 | `05-deep-planning.md` | 长任务规划：设计推演与社区观察 |
| 15.6 | `06-internal-easter-eggs.md` | 内部测试开关传闻与伦理边界 |

---

**下一节**：[15.2 Undercover Mode — 公开仓库提交的「元数据卫生」](./02-undercover-mode.md)
