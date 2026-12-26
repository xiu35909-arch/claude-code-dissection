# 11.2 Yoga 布局：Flexbox 语义与字符栅格

> **路径**：`docs/part11-terminal-ui/02-yoga-layout.md`  
> **系列**：拆解 Claude Code · 第 11 篇

---

## 学习目标

完成本节学习后，你应该能够：

1. **解释** 为何在终端 UI 中引入 **Meta Yoga** 的 Flexbox 语义；知道「纯 TypeScript 移植」只是社区说法（未经官方确认），而官方 npm `yoga-layout` 为 wasm 构建。
2. **列举** 已覆盖的关键能力：`flex-direction`、主轴/交叉轴对齐、`margin` 与 `padding`。
3. **对比** Web CSS 与「字符栅格」布局：像素变单元格、行高与折行约束。
4. **将** Yoga 计算结果映射到**行/列索引**，为渲染器提供确定性坐标。

---

## 生活类比：方格纸

Web 页面以像素为单位，可以小数级微调；终端更像**方格纸**：每个字符是一个**不可分割的格子**。

Yoga 负责在「**逻辑盒子**」层面说清：A 在 B 左边还是下面、剩余空间怎么分、外边距推开多少。渲染器再把盒子**量化**为整数列宽与行数——就像把设计图**对齐到网格**，避免「半格」停不进去。

---

## 为什么选 Yoga 语义？

| 需求 | Yoga/Flex 模型的收益 |
|------|----------------------|
| 侧栏 + 主内容 | `flex-direction: row` + `flex-grow` 分配剩余列 |
| 顶栏固定、正文滚动 | 交叉轴对齐 + 子树独立测量 |
| 工具卡片栅格 | wrap 与 gap（若实现层支持）类语义可渐进补齐 |
| 与 React 组件树同构 | 每个组件节点挂 **layout props**，树即布局树 |

---

## 实现形态：两种可能，以及证据边界

> **证据边界**：官方 npm 的 `yoga-layout` 包由 C++ 经 emscripten 编译为 wasm/asm 产物。社区对 v2.1.88 快照的还原中，常把 Claude Code 侧的布局实现描述为「**纯 TypeScript 移植/集成**」；但公开讨论里并没有可复核的路径或文件名佐证，**我们无法确认快照里到底是自写 TS 实现、vendored 的 wasm 包，还是二者混合**。下面把两种形态的工程权衡并排列出，供理解设计动机之用，**不构成对实现的断言**；本节讲的布局语义（Flexbox 约束求解 → 字符栅格量化）在两种形态下都成立。

```mermaid
flowchart TB
  subgraph approachA [wasm/原生绑定路径]
    N1[Node原生插件或wasm]
    N2[平台二进制或wasm分发]
    N3[调试跨语言栈]
  end
  subgraph approachB [纯TS实现路径（社区说法，未证实）]
    T1[单仓TypeScript]
    T2[可插桩单步调试]
    T3[与Reconciler类型统一]
  end
  approachA --> CostA[发布与排障成本偏高]
  approachB --> CostB[CPU略增但可控]
```

| 维度 | wasm 构建的 `yoga-layout` | 纯 TS 移植（社区还原说法，未经证实） |
|------|--------------------------|----------------------------------------|
| 分发 | wasm/asm 产物 + JS 胶水 | 仅 JS/TS 产物 |
| 调试 | wasm 栈 + JS 混合栈 | 同语言断点 |
| 性能 | 通常更快 | 终端布局规模下常足够快（待验证） |
| 一致性 | 跟随上游 `yoga-layout` 版本 | 与产品迭代同频（若真为自维护） |

---

## 布局管线（概念）

```mermaid
sequenceDiagram
  participant Tree as 组件树节点
  participant Yoga as Yoga语义布局引擎
  participant Measure as 文本测量
  participant Grid as 栅格化
  Tree->>Yoga: 设置flex与盒模型
  Yoga->>Measure: 询问子内容固有尺寸
  Measure-->>Yoga: 字符宽度/折行行数
  Yoga->>Yoga: 计算最终盒矩形
  Yoga->>Grid: 输出绝对坐标与尺寸
  Grid-->>Tree: 更新绘制缓存
```

---

## 核心属性在终端中的含义

| Yoga/CSS 概念 | 终端侧直觉 |
|---------------|------------|
| `flex-direction: row` | 子节点**横向**排列在字符列上 |
| `flex-direction: column` | 子节点**纵向**占行 |
| `justify-content` | 主轴剩余空间分配（左/中/右或顶/中/底） |
| `align-items` | 交叉轴对齐（例如多行面板在同一高度对齐） |
| `margin` | 在盒子外扩**空格或留白行** |
| `padding` | 盒子内缘与内容之间的**内边距** |

---

## 教学示意（非源码）：布局 props 的形状

以下展示 **TypeScript 侧** 可能如何声明布局 props（教学示意，真实仓库字段名与结构可能不同）：

```typescript
type FlexDirection = 'row' | 'column' | 'row-reverse' | 'column-reverse';

type TerminalBoxStyle = {
  flexDirection?: FlexDirection;
  flexGrow?: number;
  flexShrink?: number;
  flexBasis?: number | 'auto';
  justifyContent?: 'flex-start' | 'center' | 'flex-end' | 'space-between';
  alignItems?: 'stretch' | 'flex-start' | 'center' | 'flex-end';
  margin?: { top?: number; right?: number; bottom?: number; left?: number };
  padding?: { top?: number; right?: number; bottom?: number; left?: number };
};

interface LayoutNode {
  id: string;
  style: TerminalBoxStyle;
  children: LayoutNode[];
  /** 测量：给定最大宽度，返回所需行数与宽度 */
  measure: (maxWidth: number) => { width: number; height: number };
}
```

测量函数通常与 **Unicode 宽度**（全角字符）、**ANSI 脱敏后的可见宽度**、以及 **折行策略** 绑定。

---

## 与 Fiber 的协作点

Yoga **不**直接懂 React。协作方式是（概念示意）：

1. `react-reconciler` 的 host config 为每个宿主节点创建 **layout 影子节点**。
2. `style` 变更标记 **dirty**，在提交阶段 **自顶向下** 或 **脏路径** 重算。
3. 布局结果写入 **终端节点** 的 `frame: { x, y, w, h }`（单位：单元格）。

```mermaid
flowchart LR
  R[React提交] --> D[脏标记]
  D --> L[Yoga计算]
  L --> F[frame写入]
  F --> P[绘制遍历]
```

---

## 调试建议

| 现象 | 可能原因 | 排查方向 |
|------|----------|----------|
| 右侧被裁切 | `flexShrink` 或最大宽度过小 | 检查父链 `maxWidth` 与测量 |
| 垂直错位 | 交叉轴对齐与行高不一致 | `alignItems` 与字体/行高常量 |
| 多余空行 | `margin` 叠加或折行测量偏大 | 单节点最小高度与 padding |
| 抖动 | 每次流式更新全量布局 | 增量脏区与布局缓存 |

---

## 小结

**Yoga 语义（Flexbox 约束求解）** 是终端 UI 布局的基础：关键是把 **flex-direction / 对齐 / margin / padding** 落到 **字符网格**，并与 **测量（文本折行）** 形成闭环。至于底层是 wasm 版 `yoga-layout` 还是社区还原所称的「纯 TS 移植」，目前没有公开证据定论，阅读时请把它当作开放问题（见上文「证据边界」）。下一节聚焦 **`react-reconciler` 的定制 host config** 如何把组件树接到这套布局之上。

---

## 自测清单

1. 说出至少三种 `justify-content` 在终端宽面板中的视觉效果。
2. 解释 `margin` 与 `padding` 在「方格纸」模型中的差异。
3. 画一条从「style 变更」到「ANSI 输出」的数据路径。

**参考答案**：1）`flex-start` 靠左、`center` 居中、`flex-end` 靠右、`space-between` 两端对齐、`space-around` 均匀留白。2）`margin` 是盒子**外部**的空白（推开邻居），`padding` 是盒子**内部**内容与边框之间的空白；在字符网格里两者都量化到整列/整行。3）style 变更 → 标记 dirty → Yoga 约束求解 → 写入 `frame` → 绘制遍历 → 栅格化/ANSI 缓冲 → 输出到终端（增量 diff 或全屏合成）。

---

## Flex 子项常见组合（终端侧）

| 组合 | 典型界面 |
|------|----------|
| `row` + `flex-grow` 主区域 | 左窄侧栏 + 右宽对话流 |
| `column` + `space-between` | 顶工具条 + 底状态条夹中间内容 |
| `align-items: center` | 在固定高度面板内 **垂直居中** 短文本 |
| `margin: { left: 2 }` | 与左侧边框形成 **缩进栏**（类似 IDE gutter） |

---

## 「最小可行布局树」练习

给定三栏：`Sidebar | Main | Inspector`，要求在中等宽度下 **Inspector 折到 Main 下方**，在宽屏恢复三列。用 Yoga 语义思考：

- 外容器 `flexDirection` 由 `columns` **断点**驱动。
- 各子项 `flexBasis` / `flexGrow` 的**相对关系**。

此练习帮助把 **响应式** 从 Web 直觉迁移到 **字符宽度断点**。

---

## 与 Unicode 测量的耦合点

Yoga 询问子节点「你需要多大？」时，终端文本节点必须返回 **显示宽度** 而非 **code point 数**。

| 话题 | 说明 |
|------|------|
| East Asian Width | 全角字符常占 **2 列** |
| 组合字符 | 可能 **1 列** 但多码点 |
| Emoji | 宽度因终端字体而异，常需 **保守估计** |

布局 **确定性** 来自团队内固定的 **测量表版本** 与 **降级规则**。

---

## 参考阅读（外部）

- Yoga 官方文档（Flexbox 属性与布局语义）：https://www.yogalayout.dev/
- Unicode Standard Annex #11（East Asian Width）：https://www.unicode.org/reports/tr11/
- `unicode-width`（npm，终端显示宽度的常用参考实现）：https://www.npmjs.com/package/unicode-width
