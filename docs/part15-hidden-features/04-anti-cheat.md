# 15.4 Buddy 外观一致性与测试 — 一个设计推演（非已实现机制）

> **版本与来源**：本节是**设计推演（教学模型）**，**不是**对 2026-03 Claude Code v2.1.88 快照的源码还原，也**不代表** Anthropic 已实现任何「反作弊」机制。社区对快照的观察中没有找到此类机制的公开证据；涉及现行产品处已按 2026-12 官方文档核对（https://code.claude.com/docs/en/commands 的 `/buddy` 条目）。本书为非官方独立读本。
>
> **口径说明**：官方只把 `/buddy` 描述为一个显示在消息框旁的**季节性虚拟宠物**。旧稿把「外观反作弊—会话级重算」写成了已实现系统，本版将其降级为**作者提出的备选设计**：讨论「纯客户端彩蛋如何保持外观一致」，并修正了旧稿中「种子绑定 userId 又能防拷贝配置」以及「闪光由会话盐重掷」等自相矛盾之处。**本节所有函数名、文件名、字段名均为教学示意。**
>
> **导航**：[← 15.3 Buddy](./03-buddy-pet.md) · [15.5 深度规划 →](./05-deep-planning.md)

---

## 学习目标

完成本节学习后，你应该能够：

1. **解释** 为何纯客户端彩蛋的「外观一致性」更多是**体验与代码整洁**问题，而不是安全边界（本地客户端没有可信执行环境）。
2. **描述** 「每次会话重新派生外观」这一**备选设计**：以 `userId` 为唯一权威输入重新派生眼睛/帽子/闪光位，并把用户可写偏好与派生展示字段分开。
3. **关联** [15.3](./03-buddy-pet.md) 中的组件规模：**6 眼睛**、**8 帽子**（Common 无帽）、物种与稀有度（**均为社区观察，未经证实**）。
4. **对比** 「持久化缓存」与「会话派生」在 UX 与一致性上的权衡，并说明若改用「会话盐」会带来哪些与其他章节冲突的代价。

---

## 生活类比：游乐园手环 versus 自制贴纸

把 Buddy 外观想象成游乐园入场**手环颜色**：

- 手环颜色由售票系统根据**身份证哈希**决定，不是你进场后自己贴一张彩色贴纸就能改的。
- 每次入园（**新会话**），闸机按身份**重新打印**当日手环——它能擦掉你手写的错误标记；别人复制你的手环样式也没用，因为**他们进场时仍会按自己的身份重算**。
- **Common 无帽**像「基础票不发遮阳帽」：不是歧视，是**稀有度分层**的一部分。

这个类比的边界也要说清：真实世界的闸机有物理防伪，而**纯本地终端彩蛋没有对应的「可信硬件」**——改动本地文件或二进制的人总能绕过任何客户端校验，所以这里的「重算」只是让代码更整洁，不是安全机制。

---

## 配置冲突场景（仅作设计推演，非已实现防御）

| 冲突场景 | 手段示例 | 设计推演中的应对 | 现实评价 |
|----------|----------|------------------|----------|
| 改本地 JSON | 手动把 `hat` 改成传奇款 | 每次会话按 `userId` 重新派生覆盖 | 有效于「防手滑」；改二进制仍可绕过 |
| 改本地外观资源 | 改终端主题/字符渲染（**终端没有 png/svg 贴图**） | 没有资源包可签名；最多重算字符 | 纯客户端无从校验 |
| 内存改值 | 运行时 patch 状态 | 周期性 reconcile 或只信派生函数 | 本地进程内无法真正阻止 |
| 共享配置 | 拷贝「他人宠物档案」 | 种子绑定 `userId`：拷贝的配置在派生时会被忽略/重算 | **不需要会话盐**；拷贝本就不生效 |

> **结论**：这里的「反作弊」措辞是旧稿的夸大说法，本版改称「外观一致性」。它解决的是「本地残留/手改导致显示与派生结果不一致」，不是安全威胁。

---

## Mermaid：会话重算时序（设计推演）

```mermaid
sequenceDiagram
  participant S as SessionStart
  participant C as ConfigLoader
  participant V as Validator
  participant D as DeriveAppearance
  participant U as UIStore
  S->>C: 读取本地偏好（非权威）
  C->>V: 校验版本/字段白名单
  V->>D: userId + rarity（唯一权威输入）
  D->>U: 写入派生眼睛/帽子/闪光
  Note over D,U: 外观始终取派生值；仅 muted 等用户偏好被保留
```

---

## Mermaid：外观派生状态机（设计推演）

```mermaid
stateDiagram-v2
  [*] --> ColdStart
  ColdStart --> Deriving: 载入 userId
  Deriving --> Reconciled: 按 userId 计算 eyes/hat/shiny
  Reconciled --> Active: 渲染 UI
  Active --> Deriving: 新会话
  Reconciled --> Quarantine: 磁盘字段与派生不符
  Quarantine --> Deriving: 丢弃磁盘外观，重算派生值
```

---

## 设计示意：派生与覆盖（非源码）

> 以下三段为**教学示意（非源码）**，文件名为虚构。它们合在一起才自洽：`Rarity`、`mulberry32`、`hashUserIdToSeed`、`rollBuddy` 均来自 [15.3 的教学模块](./03-buddy-pet.md)。

```typescript
// appearance.ts（设计示意，非源码）
import { mulberry32 } from './mulberry32';
import { hashUserIdToSeed, rollBuddy } from './buddy-roll';
import type { Rarity } from './attributes';

export type BuddyAppearance = {
  eyeVariant: number; // 0..5（社区口径：6 种眼睛）
  hatVariant: number | null; // 0..7 or null if common without hat（社区口径：8 种帽子）
  shiny: boolean;
};

// 设计选择：外观**只**由 userId 与 rarity 派生（与 15.3「跨会话稳定」一致）。
// 不引入会话盐——否则同一用户每次会话外观都会变，与 15.3 的社区口径冲突。
export function deriveAppearance(input: {
  userId: string;
  rarity: Rarity;
}): BuddyAppearance {
  const rolled = rollBuddy(input.userId); // 物种/稀有度/闪光的滚动以 15.3 为准
  // 为眼睛/帽子单独起一条派生流，避免与物种滚动争抢调用顺序
  const rng = mulberry32(hashUserIdToSeed(input.userId + ':appearance'));
  const eyeVariant = Math.floor(rng() * 6);
  const hatVariant =
    input.rarity === 'common' ? null : Math.floor(rng() * 8);
  return { eyeVariant, hatVariant, shiny: rolled.shiny };
}
```

```typescript
// session-bootstrap.ts（设计示意，非源码）
import { rollBuddy } from './buddy-roll';
import { deriveAppearance } from './appearance';

export function bootstrapBuddyUiState(ctx: {
  userId: string;
  ui: { buddy?: unknown };
}) {
  const rolled = rollBuddy(ctx.userId); // 15.3 的教学模块
  const canonical = deriveAppearance({
    userId: ctx.userId,
    rarity: rolled.rarity,
  });
  // 本地文件里的外观字段一律以 canonical 为准；用户偏好（muted）另行保留
  ctx.ui.buddy = { ...rolled, appearance: canonical };
}
```

```typescript
// integrity-check.ts（设计示意，非源码）
import type { BuddyAppearance } from './appearance';

export type StoredBuddyPrefs = {
  appearance?: Partial<BuddyAppearance>; // 只读展示：写入后下次会话会被派生值覆盖
  muted?: boolean; // 可写的用户偏好示例：静音彩蛋显示
};

function telemetryDebug(event: string, payload: Record<string, unknown>) {
  // 教学示意：真实遥测字段未知；仅为让示例自洽
  void event;
  void payload;
}

export function reconcileStoredBuddyPrefs(
  disk: StoredBuddyPrefs | undefined,
  canonical: BuddyAppearance
): { appearance: BuddyAppearance; muted: boolean } {
  const muted = disk?.muted ?? false;
  const a = disk?.appearance;
  const consistent =
    !!a &&
    a.eyeVariant === canonical.eyeVariant &&
    a.hatVariant === canonical.hatVariant &&
    a.shiny === canonical.shiny;

  if (consistent && a) {
    // 磁盘字段与派生结果一致：直接复用磁盘上的外观对象
    return { appearance: a as BuddyAppearance, muted };
  }
  if (a) {
    // 不一致：丢弃磁盘外观，记一条调试日志，改用派生值
    telemetryDebug('buddy_prefs_reset', { reason: 'mismatch' });
  }
  return { appearance: canonical, muted };
}
```

---

## 眼睛 × 帽子 × 稀有度（社区观察，未经证实）

| 稀有度 | 帽子 | 眼睛 | 闪光 |
|--------|------|------|------|
| Common | **无**（`null`） | 6 选 1 | 独立 1% |
| Uncommon | 8 选 1 | 6 选 1 | 独立 1% |
| Rare | 8 选 1 | 6 选 1 | 独立 1% |
| Epic | 8 选 1 | 6 选 1 | 独立 1% |
| Legendary | 8 选 1 | 6 选 1 | 独立 1% |

> 规模数字同为社区口径，详见 [15.3 外观系统预告](./03-buddy-pet.md)。

---

## 与「仅 userId 种子」方案的区别

| 方案 | 优点 | 缺点 |
|------|------|------|
| **仅 userId 种子**（本指南采用、与 15.3 一致） | 极简、跨会话稳定；改本地配置无法改变派生结果 | 每次会话外观不变，没有轮换乐趣 |
| userId + 会话盐（备选设计） | 同一用户每次会话外观可变化 | 与 15.3「跨会话稳定」的社区口径冲突；**不能**阻止复制配置（种子已绑定 userId） |
| userId 唯一权威 + 本地可写偏好 | 派生展示与用户偏好分离（如 `muted`） | 需要维护「可写字段白名单」 |

> **本指南教学口径**：采用「**userId 唯一权威**」——每次会话按 `userId` 重算外观，**不以磁盘为最终真相源**；会话盐只作为一个需要权衡 UX 代价的备选方案讨论。

---

## 遥测与隐私（设计示意）

| 事件 | 是否应含 PII | 说明 |
|------|----------------|------|
| `buddy_prefs_reset` | 否 | 事件名为教学示意；真实遥测字段未知 |
| 外观哈希 | 可 | 仅用于崩溃聚合；真实实现未知 |

---

## 测试用例矩阵（节选，用于验证设计推演）

| 用例 | 输入 | 期望 |
|------|------|------|
| T1 | 删配置文件 | 回退到由 `userId` 派生的 canonical 外观，`muted` 默认 `false` |
| T2 | `hatVariant` 改非法索引（如 99） | 重置为派生值；`common` 强制 `null` |
| T3 | `common` + 非 `null` 的帽 | 强制 `null` |
| T4 | 连续两次 SessionStart | 外观**稳定**（`userId` 唯一权威，无会话盐） |
| T5 | 用户设置 `muted: true` | 下次启动仍保留 `muted: true`，外观不被偏好覆盖 |

---

## 与 Feature Flag 的交互

| Flag（示意名） | 影响 |
|------|------|
| `BUDDY` off（社区还原名） | 跳过派生与 UI，防无谓计算 |
| 固定种子的调试开关 | 截至 2026-12 官方文档未见此类开关；社区还原也未给出公开证据 |

---

## 常见问题 FAQ

| 问题 | 回答方向 |
|------|----------|
| 这是安全机制吗？ | **不是**。它只是体验一致性/代码整洁的设计推演；纯本地客户端没有可信执行环境。 |
| 会影响性能吗？ | 派生为 O(1) 计算，可忽略相对 LLM 延迟。 |
| 官方有这套机制吗？ | 没有公开证据。官方文档只把 `/buddy` 描述为显示在消息框旁的虚拟宠物，未提到外观派生或校验。 |
| 终端主题会冲突吗？ | 终端配色/主题由终端与 Claude Code 设置控制，与宠物外观无公开关联。 |

---

## 小结

- 本节的「外观一致性」= **配置篡改/残留无效化**的设计推演，通过**每次会话按 `userId` 重算 canonical 外观**实现；**不是**已实现的安全机制。
- **6 眼 / 8 帽 / Common 无帽**（社区观察）应在派生函数中硬编码约束，而非只信 UI；终端中没有 png/svg 资源可「打包签名」。
- 与 15.3 的设定保持一致：**物种、稀有度、闪光、外观都由 `userId` 唯一决定、跨会话稳定**；会话盐是另一种需要权衡的备选设计。

---

## 课后自测

1. 写出一个「磁盘偏好」结构体，并标注哪些字段是「只读展示（派生）」、哪些是「可写用户设置」（如静音彩蛋）。
2. 若改用「userId + 会话盐」，会付出什么 UX 代价？请结合 15.3「跨会话稳定」的设定说明，并解释为什么它**不能**阻止复制他人配置。
3. 绘制测试矩阵中 T3 的断言伪代码。

---

**上一节**：[15.3 Buddy 宠物](./03-buddy-pet.md)  
**下一节**：[15.5 深度规划（设计推演）](./05-deep-planning.md)
