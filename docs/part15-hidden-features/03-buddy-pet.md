# 15.3 Buddy 宠物系统 — 官方 `/buddy` 彩蛋与社区还原的宠物宇宙

> **版本与来源**：本节把**官方可查信息**与**社区对 v2.1.88 快照的观察/推测**分开表述。社区部分基于 2026-03 公开流传的快照还原，**未经 Anthropic 官方确认，不构成使用建议**；产品行为已按 2026-12 官方文档核对（https://code.claude.com/docs/en/commands 、https://code.claude.com/docs/en/buddy）。本书为非官方独立读本。
>
> **口径说明**：截至 2026-12 官方文档，`/buddy` 是一个**季节性虚拟宠物**命令：在 **UTC 12 月 15 日至次年 1 月 3 日**期间可以「孵化或挑选」一只虚拟宠物，显示在**消息框旁边**；需要 **Pro / Max / Ultra** 订阅，终端中还需 **Claude Code v2.1.347 或更高版本**并开启**全屏模式**（`/buddy` 见官方 Commands 参考；更多细节请以线上 buddy 页为准）。而 **18 个物种、稀有度概率、闪光、五维属性、眼睛/帽子数量等**均来自**社区观察与推测，未经官方确认**，可能随版本变化。
>
> **导航**：[← 15.2 Undercover](./02-undercover-mode.md) · [15.4 外观一致性（设计推演）→](./04-anti-cheat.md)

---

## 学习目标

完成本节学习后，你应该能够：

1. **解释** 官方 `/buddy` 的可用条件与呈现位置（消息框旁的虚拟宠物，季节性、订阅与版本门槛），以及社区还原中 `BUDDY` 开关如何被描述为门控整个宠物子系统（社区口径）。
2. **列举** 社区还原的 18 种宠物角色（见下文速查表；**社区观察，未经证实**）。
3. **复述** 社区推测的五档稀有度基准概率（见下文概率表）与**独立 1%**「闪光」层（**均未经证实**）。
4. **理解** 社区对「以 `userId` 为种子的 Mulberry32 PRNG 实现跨会话稳定」的推测，并亲手用可运行的教学代码验证其**确定性**。
5. **描述** 五维属性 **DEBUGGING / PATIENCE / CHAOS / WISDOM / SNARK**（社区观察）及稀有度对**属性下限**的约束意义（教学假设）。

---

## 如何看到 Buddy（2026-12 官方）

| 条件 | 官方说明 |
|------|----------|
| 时间窗口 | **UTC 12 月 15 日至次年 1 月 3 日** |
| 订阅 | 需要 **Pro、Max 或 Ultra** 计划 |
| 版本与终端 | 终端中使用需 **Claude Code v2.1.347+**，并开启**全屏模式** |
| 入口与位置 | 运行 `/buddy`「孵化或挑选」一只虚拟宠物，它显示在**消息框旁边** |
| 窗口期外 | 该命令不可用（季节性功能） |

> 依据：官方 Commands 参考（https://code.claude.com/docs/en/commands 中 `/buddy` 条目）与官方 buddy 页（https://code.claude.com/docs/en/buddy）。**官方文档没有说明**宠物外观由什么派生、是否由 `userId` 决定，也没有公开物种清单；下文这些细节属于社区还原。

---

## 生活类比：固定星座 versus 每日抽签

把社区还原中的 Buddy 系统想象成「**出生证上写死的守护动物**」：

- 不是你的心情每天抽一次盲盒，而是**社区推测**由身份标识（`userId`）决定你对应的那个小生灵。
- **稀有度**像血统证书上的品级：传说级并不改变你写代码的能力，但影响**文案趣味与属性条起点**（属性系统本身是社区观察）。
- **闪光**像 Pokémon 的异色：基础角色不变，多一层**极低概率的视觉/标签修饰**。

因此社区把 Buddy 描述为**确定性娱乐系统**，不是竞技排行榜——这一点与官方「虚拟宠物」的定位一致，但具体概率与算法未获官方确认。

---

## 18 宠物角色速查表（社区还原，未经证实）

| 英文名 | 中文昵称（教学） | 气质联想 |
|--------|------------------|----------|
| duck | 小鸭 | 划水但可爱 |
| goose | 大鹅 | 攻击性幽默 |
| blob | 软泥 | 情绪容器 |
| cat | 猫 | 高冷监工 |
| dragon | 龙 | 架构师脾气 |
| octopus | 章鱼 | 多线程触手 |
| owl | 猫头鹰 | 夜猫子 review |
| penguin | 企鹅 | 冷静排队 debug |
| turtle | 龟 | 慢速稳健 |
| snail | 蜗牛 | 渐进式交付 |
| ghost | 幽灵 | 隐式依赖猎手 |
| axolotl | 美西螈 | 再生力（重写模块） |
| capybara | 水豚 | 情绪稳定 |
| cactus | 仙人掌 | 扎人的直评 |
| robot | 机器人 | 规则至上 |
| rabbit | 兔子 | 快速迭代 |
| mushroom | 蘑菇 | 在阴暗角落找 bug |
| chonk | 圆滚滚 | 重量级 refactor |

> 中文昵称与「气质联想」是为教学方便而起的中文注释，不是官方文案。本节可核对的官方条目只说明活动时间、订阅门槛与呈现位置，未给出物种清单；若你实际用 `/buddy` 孵化出的宠物不在本表，说明社区口径与当前版本有出入——以你看到的产品为准。

---

## 稀有度与概率（社区口径，未经证实）

| 稀有度 | 基准概率（社区口径） | 属性下限倾向（教学假设） |
|--------|----------|----------------------|
| Common | 60% | 下限较低，方差小 |
| Uncommon | 25% | 略抬升 |
| Rare | 10% | 明显抬升 |
| Epic | 4% | 高起步 |
| Legendary | 1% | 顶配起点 |
| Shiny（闪光） | **独立 1%**（与上表正交叠加语义，教学模型） | 视觉层，不改变种子的主物种 |

> **说明**：「独立 1% 闪光」在实现上可建模为二次掷骰或高位掩码——这是**教学模型**；本节强调它与主稀有度滚动分离的趣味层设计。所有概率数字均为社区口径，未获官方确认。

---

## Mermaid：BUDDY 功能门控（社区还原的概念模型）

```mermaid
flowchart TD
  F["读取 Feature: BUDDY（社区还原）"]
  F -->|关闭| Hide["不渲染宠物模块"]
  F -->|开启| Seed["userId → Mulberry32 种子（社区推测）"]
  Seed --> Roll["滚动稀有度 + 物种槽位"]
  Roll --> Attr["生成五维属性（带下限）"]
  Attr --> Vis["组合眼睛/帽子/闪光"]
  Vis --> UI["消息框旁 / 状态区彩蛋 UI"]
```

---

## Mermaid：种子确定性管线（教学示意）

```mermaid
sequenceDiagram
  participant U as userId
  participant P as PRNG Mulberry32
  participant R as RarityRoll
  participant S as SpeciesPick
  participant A as Attributes
  U->>P: hashToSeed(userId)
  P->>R: next() 判定稀有度
  R->>S: next() 映射 18 宠物之一
  S->>A: 依稀有度设下限并填充五维
```

---

## 教学示意：Mulberry32 与滚动（非源码，可直接运行）

> 以下三个模块加一个 `demo.ts` 是**教学示意（非源码）**：`mulberry32` 是公有领域的标准 PRNG 实现；其余哈希、概率与属性函数为配合上文速查表/概率表而写。把它们放在同一目录即可用 `npx tsx demo.ts` 直接运行，验证**确定性**。它们**不对应**真实 `/buddy` 的输出——社区只推测「外观可能与 `userId` 派生有关」。

```typescript
// mulberry32.ts（公有领域标准 PRNG 实现）
export function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
```

```typescript
// attributes.ts（教学示意，非源码）
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

export type BuddyAttrs = {
  debugging: number;
  patience: number;
  chaos: number;
  wisdom: number;
  snark: number;
};

// 教学示例值：稀有度越高，属性下限越高
const RARITY_FLOORS: Record<Rarity, number> = {
  common: 10,
  uncommon: 18,
  rare: 28,
  epic: 40,
  legendary: 55,
};

export function rollAttributes(
  rng: () => number,
  rarity: Rarity
): BuddyAttrs {
  const floor = RARITY_FLOORS[rarity];
  const pick = () => floor + Math.floor(rng() * (100 - floor));
  return {
    debugging: pick(),
    patience: pick(),
    chaos: pick(),
    wisdom: pick(),
    snark: pick(),
  };
}
```

```typescript
// buddy-roll.ts（教学示意，非源码）
import { mulberry32 } from './mulberry32';
import { rollAttributes, type Rarity } from './attributes';

// 教学用：把 userId 字符串哈希为 32 位种子（FNV-1a 变体）。
// 社区推测种子与 userId 有关，但真实哈希函数未知。
export function hashUserIdToSeed(userId: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < userId.length; i++) {
    h ^= userId.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// 社区口径（未经证实）：60 / 25 / 10 / 4 / 1
const RARITY_TABLE: Array<[Rarity, number]> = [
  ['common', 0.6],
  ['uncommon', 0.25],
  ['rare', 0.1],
  ['epic', 0.04],
  ['legendary', 0.01],
];

export function rollRarity(rng: () => number): Rarity {
  let r = rng();
  for (const [rarity, p] of RARITY_TABLE) {
    if (r < p) return rarity;
    r -= p;
  }
  return 'legendary';
}

// 与上文「18 宠物角色速查表」一致（重复列出是为了让代码可独立运行）
export const SPECIES = [
  'duck', 'goose', 'blob', 'cat', 'dragon', 'octopus', 'owl', 'penguin', 'turtle',
  'snail', 'ghost', 'axolotl', 'capybara', 'cactus', 'robot', 'rabbit', 'mushroom', 'chonk',
] as const;

export function rollBuddy(userId: string) {
  const rng = mulberry32(hashUserIdToSeed(userId));
  const rarity = rollRarity(rng);
  const species = SPECIES[Math.floor(rng() * SPECIES.length)];
  const shiny = rng() < 0.01; // 社区口径：独立 1% 闪光（未经证实）
  const attrs = rollAttributes(rng, rarity);
  return { species, rarity, shiny, attrs };
}
```

```typescript
// demo.ts（把上面三个文件放在同一目录后运行 `npx tsx demo.ts`）
import { rollBuddy } from './buddy-roll';

for (const userId of ['alice', 'bob', 'demo-user']) {
  const b = rollBuddy(userId);
  console.log(userId, b.species, b.rarity, b.shiny, b.attrs);
}
```

预期输出（由本文教学实现决定，重复运行应完全一致）：

| userId | species | rarity | shiny | attrs（debugging / patience / chaos / wisdom / snark） |
|--------|---------|--------|-------|------|
| `alice` | chonk | epic | false | 75 / 67 / 59 / 89 / 57 |
| `bob` | turtle | common | false | 89 / 60 / 46 / 40 / 50 |
| `demo-user` | ghost | uncommon | false | 41 / 93 / 68 / 72 / 91 |

---

## 五维属性与文案钩子（社区观察，未经证实）

| 属性 | 含义（教学） | UI 可能用法 |
|------|--------------|-------------|
| DEBUGGING | 找 bug 积极性 | 失败重试提示语气 |
| PATIENCE | 对长任务的容忍 | 进度条旁白 |
| CHAOS | 随机玩梗频率 | 彩蛋密度 |
| WISDOM | 「架构师腔」浓度 | 建议条风格 |
| SNARK | 吐槽锋利度 | 代码 smell 评论 |

---

## 外观系统预告（与 15.4 联动）

| 组件 | 规模（社区观察） | 备注 |
|------|------|------|
| 眼睛样式 | 6 种 | 与种子派生索引 |
| 帽子 | 8 种 | **Common 稀有度无帽**（教学口径） |
| 闪光 | 二元 | 独立 1% |

以上规模与规则均为**社区观察/教学口径，未经官方确认**；Claude Code 是终端 TUI，外观以字符、emoji 与 ANSI 渲染呈现，不存在 png/svg 贴图资源。

具体**每次会话重算**的一致性设计（那是一个**设计推演，不是已实现机制**）见 [15.4](./04-anti-cheat.md)。

---

## 使用边界与隐私提醒

| 话题 | 说明 |
|------|------|
| **定位** | 官方把它定位为显示在消息框旁的**虚拟宠物**；不影响主任务流，也不改变模型能力。 |
| **季节性** | 官方只在 UTC 12/15–1/3 提供 `/buddy`；窗口期外不可用。 |
| **付费门槛** | 官方要求 Pro / Max / Ultra 订阅；第三方 API、Bedrock 等环境下是否可用以官方 buddy 页为准。 |
| **隐私** | 是否有与宠物相关的身份派生或数据上传，官方未说明；请以 Anthropic 官方隐私政策为准，不要假定「纯客户端」。 |

---

## 调试与复现建议

| 操作 | 目的 |
|------|------|
| 用固定测试 userId 跑上面的 `demo.ts` | 验证同一输入跨机器得到相同结果（教学实现） |
| 在窗口期内用 `/buddy` 实际观察 | 看官方呈现位置与交互（需订阅、v2.1.347+、全屏模式） |
| 对照不同版本 / changelog | 确认物种、概率等社区口径是否随版本变化 |

> 不确定如何在你的环境中使用命令？可查阅官方 Commands 参考（https://code.claude.com/docs/en/commands）与 buddy 页（https://code.claude.com/docs/en/buddy）。

---

## 常见问题 FAQ

| 问题 | 回答方向 |
|------|----------|
| 换账号会变吗？ | **社区推测**：会，种子可能来自 userId；官方未说明。 |
| 能「刷」传说宠吗？ | **社区推测**：确定性种子下不能靠重 Roll；官方未说明。 |
| 宠物影响模型能力吗？ | 不影响：官方定位是虚拟宠物，未见任何影响模型行为的说明。 |
| 为什么我这里没有 `/buddy`？ | 先看官方条件：时间窗口（UTC 12/15–1/3）、Pro/Max/Ultra 订阅、v2.1.347+、全屏模式；任一不满足都可能看不到。 |

---

## 小结

- 官方可查：`/buddy` 是**季节性虚拟宠物**（UTC 12/15–1/3，Pro/Max/Ultra，v2.1.347+，全屏模式），显示在消息框旁。
- 社区还原：**BUDDY** 开关门控一个**确定性宠物宇宙**——18 物种 × 稀有度 × 独立闪光 × 外观组件（均**未经证实**）。
- **Mulberry32(userId)** 只是社区推测的派生思路；用上面的教学代码可以验证「固定种子 → 固定结果」的确定性。
- **五维属性**服务文案与个性，**稀有度**主要抬升**下限**，不是 PVP 数值。

---

## 课后自测

1. 手写伪代码：给定固定 seed，连续调用 `mulberry32` 10 次，输出应可复现。
2. 解释「闪光 1%」与「Legendary 1%」在概率论上的独立性含义。
3. 若 Common 无帽，对终端 UI 的**条件渲染**与**终端宽度适配**各有什么工程影响？（提示：不是打包 png/svg 资源）

---

**上一节**：[15.2 Undercover Mode](./02-undercover-mode.md)  
**下一节**：[15.4 外观一致性与测试（设计推演）](./04-anti-cheat.md)
