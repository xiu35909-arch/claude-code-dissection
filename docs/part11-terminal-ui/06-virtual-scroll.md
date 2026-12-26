# 11.6 虚拟滚动与 scrollback：长输出的性能护栏

> **路径**：`docs/part11-terminal-ui/06-virtual-scroll.md`  
> **系列**：拆解 Claude Code · 第 11 篇

> **定位说明**：本节讲的是 **TUI 长输出的通用设计模式**（行式虚拟列表），**不是已证实的 Claude Code 实装**。官方文档（2026-12）可查的是：`/tui fullscreen` 使用 alt-screen 无闪烁渲染器，支持鼠标滚轮与 `/scroll-speed`，并宣称长对话下内存稳定；classic 渲染器直接写入终端 scrollback，转录查看器里按 `[` 也可把完整对话写入终端原生 scrollback。Ink 生态的常见做法是用 `<Static>` 把已完成内容写进 scrollback（滚动交给终端）。如果 Claude Code 某处走的是 scrollback 模型，本节的行式虚拟列表公式就不是它的内部算法；请把它当作可迁移到自建 TUI 的工程知识来读。

---

## 学习目标

完成本节学习后，你应该能够：

1. **解释** 虚拟滚动在终端 UI 中的目标：**O(可见行)** 而非 **O(总行数)** 的布局与绘制；并区分**虚拟列表**与 **scrollback** 两种长输出模型。
2. **描述** **窗口、项高、偏移量、缓冲区** 四个核心变量如何联动。
3. **关联** 11.4 流式：追加内容时如何维护 **stick-to-bottom** 与 **用户上翻阅读** 的冲突。
4. **识别** 与 Yoga 布局的切分点：仅对**可见子树**做精细测量或使用**估算高度**。

---

## 生活类比：超市货架可视窗口

仓库里有一万件货（**十万行日志**），但顾客只能透过**一个橱窗**看十几件。店员不必把一万件全摆进橱窗——只需根据**你站的位置**换上**该段的样品**。

虚拟滚动就是**换样品**：滚动时更换「当前窗口对应的数据切片」，而不是渲染全部行。

---

## 核心公式（行定向）

> 单位约定：本节所有位置与高度都使用**行单位**（视觉行 / cell row），不是像素。变高条目的 `height` 也是「占几行」。

设：

- `totalLines`：逻辑总行数（各条目高度之和；若为变高条目，可由前缀和求出）
- `viewportHeight`：可视行数
- `scrollTop`：第一条可见逻辑行的索引
- `end = min(totalLines, scrollTop + viewportHeight)`

则**可见范围**为 `[scrollTop, end)`，仅这些行参与 **TermNode 实例化** 或 **字符串拼接**。

```mermaid
flowchart TB
  subgraph logic [逻辑缓冲]
    L[完整行索引或消息元数据]
  end
  subgraph window [可视窗口]
    V[scrollTop到end]
  end
  subgraph render [渲染]
    R[仅V对应行绘制]
  end
  logic --> window
  window --> render
```

---

## 架构序列

```mermaid
sequenceDiagram
  participant S as 滚动事件
  participant M as ScrollModel
  participant L as 布局缓存
  participant P as 绘制器
  S->>M: 更新scrollTop
  M->>L: 请求可见切片
  L->>P: 提供行内容与样式
  P-->>终端: 局部ANSI或全屏合成
```

---

## 变高行与估算

终端中每行高度常为 **1**，但若支持 **换行消息** 或 **富文本块**，条目高度 **不等**。

| 策略 | 适用 | 代价 |
|------|------|------|
| 固定行高 | 纯日志 | 最简单 |
| **测量缓存** | Markdown 渲染后高度已知 | 需缓存每条目高度 |
| **二分 + 前缀和** | 快速定位 scrollTop | 实现复杂 |
| 懒测量 | 首次进入视口才测 | 滚动时可能 **跳动** |

---

## 教学示意（非源码）：按行单位可见切片

```typescript
type LineRef = { id: string; height: number; render: () => string };

// 行单位：scrollTop 与 viewportHeight 都是「视觉行」，
// line.height 是该条目占用的视觉行数（可变高）。
function visibleSlice(
  lines: LineRef[],
  scrollTop: number,
  viewportHeight: number
): LineRef[] {
  let acc = 0;
  const out: LineRef[] = [];
  const viewEnd = scrollTop + viewportHeight;
  for (const line of lines) {
    const start = acc;
    const end = acc + line.height;
    if (end > scrollTop && start < viewEnd) {
      out.push(line);
    }
    acc = end;
    if (start >= viewEnd) break;
  }
  return out;
}
```

真实实现若行数很多，会用**前缀和数组 + 二分查找**定位 `scrollTop` 对应的首行，避免 O(n) 扫描；`overscan` 见下文。

---

## 与流式输出的协同

| 用户状态 | 策略 |
|----------|------|
| 在底部「跟随」 | 新行追加后 **自动** `scrollTop = Math.max(0, totalLines - viewportHeight)` |
| 向上阅读历史 | **不**自动滚动；可显示「新消息 N 条」提示 |
| 跳转到某工具结果 | `scrollToLineId` **程序化**滚动 |

```mermaid
flowchart LR
  A[appendLine] --> B{stickToBottom}
  B -->|yes| C[滚到底]
  B -->|no| D[保持scrollTop]
```

## stick-to-bottom 锚定（教学示意）

```typescript
type ScrollModel = {
  totalLines: number;      // 逻辑总行数（视觉行）
  viewportHeight: number;  // 可视行数
  scrollTop: number;       // 第一条可见行索引
  stickToBottom: boolean;
};

function onStreamAppend(m: ScrollModel, deltaLines: number) {
  m.totalLines += deltaLines;
  if (m.stickToBottom) {
    m.scrollTop = Math.max(0, m.totalLines - m.viewportHeight);
  }
}

// 用户手动上滚超过一个小阈值（如 2 行）时置 stickToBottom = false；
// 用户滚回底部（距底 <= 阈值）时重新置 true。
```

**判定阈值**：把「轻微上滚」（如 1–2 行，多为滚轮惯性/重排抖动）与「明确上翻阅读」（如 >= 3 行）区分开，可以避免流式追加时与用户抢滚动条。

---

## 与 Fiber 更新粒度

| 做法 | 说明 |
|------|------|
| 整屏重绘 | 实现简单，CPU 可能高 |
| **脏行合并** | 仅变更行写缓冲 |
| 双缓冲 | 前台缓冲展示，后台合成 |

---

## 内存与对象池

长会话中，反复创建字符串与数组会加压 GC。可考虑：

- **行对象池**（注意内容失效）
- **Rope/大块缓冲**（降低拼接次数）
- **淘汰策略**：仅保留最近 K 条 **完整** 内容，更早的只保留 **摘要**（产品决策）

---

## 无障碍与可搜索性

虚拟滚动可能导致「屏幕阅读器/复制全文」困难。可选：

- 「导出完整会话」命令
- 专用 **全缓冲视图** 模式（性能换功能）

---

## 小结

**虚拟滚动**把终端 UI 从「**无限向下增长**」变成「**恒定窗口成本**」，是 **Agent 长输出** 的必要护栏之一；另一种常见模型是把已完成内容交给终端 **scrollback**（Ink 的 `<Static>`，或官方全屏渲染器按 `[` 写入原生 scrollback）。实现虚拟列表的要点是 **scrollTop 单一数据源**、**变高测量缓存**、以及与 **流式 stick-to-bottom** 的协同。下一节 **11.7 Vim 模式**。

---

## 性能预算（经验值）

| 指标 | 目标直觉 |
|------|----------|
| 单次滚动帧 | 布局+绘制在**一帧内**完成，体感无明显延迟（终端/复用器的刷新节奏各不相同，并非固定 60Hz） |
| 可见行数 | 通常 < 终端行数，留 status bar |
| 缓存命中率 | 高度前缀和 O(log n) 查询 |

---

## 与 Diff 视图冲突时的策略

同时展示 **Diff**（11.8）与 **对话流** 时，建议 **分面板** 各自滚动模型，避免一个 `scrollTop` 驱动两套逻辑。

---

## 自测

1. 变高条目下，为何「仅按行号滚动」会错位？
2. `stickToBottom` 与「用户轻微上滚」如何区分（阈值像素/行）？

**参考答案**：1）因为第 n 条条目的起始视觉行 = 前 n-1 条高度之和；只按「条目序号」滚动会把滚动位置和视觉位置混为一谈，必须维护高度前缀和（或测量缓存）来换算。2）用一个很小的滞后阈值：用户上滚距离底部超过阈值（如 2–3 视觉行）才置 `stickToBottom = false`；滚回距底 <= 阈值时恢复 `true`。阈值用于过滤重排/惯性抖动造成的 1 行级偏差。

---

## 术语表

| 英文 | 中文 |
|------|------|
| viewport | 视口 |
| overscan | 过扫描（上下多渲染几行防闪烁） |
| stick to bottom | 粘底 |

---

## overscan 示意

多渲染上下各 `overscan=2` 行，滚动快速时减少 **空白闪动**：

```typescript
const start = Math.max(0, scrollTop - overscan);
const end = Math.min(totalLines, scrollTop + viewportHeight + overscan);
```

---

## 调试技巧

- 在 dev 模式打印 `visibleCount / totalLines` 比例。  
- 人为注入 1e5 行假数据压测。  
- 若你在维护自建列表容器，确认 **key** 不抖动（社区还原口径下 `src/components/` 约 389 个组件文件，见 3.3）。

---

## 常见 bug

| 现象 | 原因 |
|------|------|
| 滚动条跳 | 高度测量前后不一致 |
| 空白洞 | slice 区间 off-by-one |
| 内存仍涨 | 逻辑缓冲无限增长无淘汰 |

---

## 与 Yoga 的边界

虚拟滚动是 **数据面** 优化；Yoga 仍可对**可见容器**做 flex。避免对不可见子树调用昂贵 `measure`。

---

## 延伸阅读

- TanStack Virtual（前端虚拟列表概念）：https://tanstack.com/virtual
- `react-window`（经典固定/可变行高虚拟列表）：https://github.com/bvaughn/react-window
- Ink `<Static>` 组件（把内容写入终端 scrollback 的 Ink 惯例）：https://github.com/vadimdemedes/ink#static
- Claude Code 官方 Fullscreen rendering 文档：https://code.claude.com/docs/en/fullscreen

---

## 实战题

设计一个策略：当 `totalLines` 超过 100 万时，如何在**不丢失可检索性**的前提下控制内存？

**提示**：分段归档文件 + 索引 + 视窗只映射文件 offset。
