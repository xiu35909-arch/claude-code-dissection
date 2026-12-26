# 17.6 终端渲染性能：Fiber 更新粒度、脏行合并与虚拟滚动

> **本节焦点**：Claude Code 是**终端应用**，渲染链是 **React 组件树 → 自定义 Fiber 协调器 → Yoga 布局 → 字符栅格 / ANSI 输出**（第 11 篇）。本节从性能视角看长会话 Transcript 的渲染成本：更新粒度、布局测量边界、脏行合并与双缓冲、虚拟滚动、流式合批。

> **口径说明**：终端渲染栈的内部实现多来自**社区对 v2.1.88 快照的还原**（未经官方确认），具体以实际版本为准；证据边界见 [11.1 架构总览](../part11-terminal-ui/index.md)。相关章节：[11.2 Yoga](../part11-terminal-ui/02-yoga-layout.md)、[11.3 Fiber](../part11-terminal-ui/03-react-fiber.md)、[11.4 流式渲染](../part11-terminal-ui/04-streaming-render.md)、[11.6 虚拟滚动](../part11-terminal-ui/06-virtual-scroll.md)。

---

## 学习目标

1. **画出** 终端渲染四层链路，并说明每层的主要开销（Fiber diff、Yoga measure、ANSI 写出）。
2. **解释** Fiber 更新粒度：子树隔离、批量提交、脏矩形如何减少无谓 commit。
3. **描述** Yoga 的测量边界：为什么只应对**可见子树**做精细测量，以及估算高度 + 测量缓存的作用。
4. **说明** 虚拟滚动（11.6）的四个核心变量：窗口、项高、偏移量、缓冲区（overscan），以及 `scrollTop` 单一数据源。
5. **解释** 流式追加时如何合批（时间窗 / 伪 rAF），并区分**体验优化**与**直接省 Token**。

---

## 生活类比：白板只擦一行

在终端里记账，像用一块**固定大小的白板**：

- **全屏重绘**：每改一个数就把整块白板擦掉重写——又慢又闪。
- **脏行合并**：只擦掉真正变了的那一行，其余保留——看得见的才重画。

虚拟滚动则是：白板只那么大，**只抄当前这一屏**需要的内容，其余留在仓库里。

---

## 渲染栈与三类开销

| 层 | 关键手段 | 解决什么 | 见节 |
|----|----------|----------|------|
| React 组件层 | `memo` 边界、稳定 `key`、条件渲染 | 避免无关子树进入 diff | [11.3](../part11-terminal-ui/03-react-fiber.md) |
| Fiber 协调层 | 子树隔离、批量提交、脏矩形 | 合并高频小更新，减少 commit 次数 | [11.3](../part11-terminal-ui/03-react-fiber.md) |
| Yoga 布局层 | 只测可见子树、估算高度、测量缓存 | 避免 O(总行数) 的 `measure` | [11.2](../part11-terminal-ui/02-yoga-layout.md)、[11.6](../part11-terminal-ui/06-virtual-scroll.md) |
| 字符栅格 / 输出层 | 脏行合并、双缓冲、虚拟滚动 | 只重绘变更行，避免整屏重写 ANSI | [11.6](../part11-terminal-ui/06-virtual-scroll.md) |

```mermaid
flowchart LR
  C["React 组件树"] --> F["自定义 Fiber 协调器"]
  F --> Y["Yoga 布局（只测可见子树）"]
  Y --> T["字符栅格 / ANSI 输出（脏行合并）"]
  T --> S["终端屏幕"]
```

**三类开销**：**diff**（组件树比较）、**layout**（Yoga 测量与排版）、**paint**（拼接 ANSI 并写出）。优化的目标都是让这三件事只发生在**真正变化且当前可见**的部分。

---

## 教学示意（非源码）：可见窗口与行高缓存

```typescript
// 教学示意（非源码）：按行高求可见窗口（行高来自测量缓存或估算）
type Row = { id: string; role: "user" | "assistant"; text: string; height: number };

function visibleRange(rows: Row[], scrollTop: number, viewport: number, overscan = 8) {
  let y = 0;
  let start = -1;
  let end = rows.length;
  for (let i = 0; i < rows.length; i++) {
    const next = y + rows[i].height;
    if (start === -1 && next > scrollTop) start = i;
    if (y >= scrollTop + viewport) { end = i; break; }
    y = next;
  }
  start = Math.max(0, (start === -1 ? 0 : start) - overscan);
  return { start, end: Math.min(rows.length, end + overscan) };
}
```

**注意**：

- 行高可变时，必须维护 **测量缓存**：首次用估算高度，渲染后回填实测高度；否则滚动条会跳（见 [11.6](../part11-terminal-ui/06-virtual-scroll.md)「变高行与估算」）。
- `scrollTop` 应是**单一数据源**：滚动、Stream 追加的 stick-to-bottom 都从它派生，避免状态互相打架。
- 不要用 `react-window` 之类的浏览器 DOM 库来理解终端：终端没有真实 DOM，只有字符栅格；对应实现见 11.6 的「可见切片（示意）」。

---

## memo 与稳定 props

`memo` / `useMemo` 是 React 自身的能力；在自定义协调器下（若实现了 bailout）语义相同，用来避免无关子树进入 diff。

```tsx
// 组件名仅示意；真实组件命名与宿主节点见第 11 篇
import { memo } from "react";

const MessageBubble = memo(function MessageBubble({ row }: { row: Row }) {
  return (
    <Box flexDirection="column">
      <Text color="gray">{row.role}</Text>
      <Text>{row.text}</Text>
    </Box>
  );
});
```

**失效场景**：

| 情况 | 结果 |
|------|------|
| 父组件每次 `inline` 新对象 `{row}` | memo 无效 |
| `new Date()` 作 prop | 每次都是新值 |
| 子组件消费的 Context 频繁变 | memo 挡不住 |
| 协调器未对子树做 bailout（实现细节） | memo 可能不生效，需实测 |

**对策**：`useCallback` / 拆分 Context / selector 库（如 zustand、`use-context-selector`）；以及把流式文本封在**子树隔离**的边界内（见 11.3「流式场景下的 Fiber 策略」）。

---

## 条件渲染：工具调用折叠

```tsx
// 教学示意：折叠态只渲染一行摘要，展开才挂载重组件
function ToolCallCard({ call }: { call: ToolCall }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return <Text onPress={() => setOpen(true)}>{call.name}（回车展开参数）</Text>;
  }
  return <HeavyJsonViewer value={call.args} />;
}
```

- **HeavyJsonViewer** 仅在展开时挂载，避免成百上千个工具调用的 JSON 格式化与语法高亮拖垮终端渲染。

```mermaid
flowchart TD
  A[消息列表] --> B{是否可见区域?}
  B -->|否| C[折叠为单行摘要]
  B -->|是| D[完整 Markdown + 代码高亮]
```

---

## useMemo 用于昂贵派生

```tsx
function Stats({ rows }: { rows: Row[] }) {
  const charCount = useMemo(
    () => rows.reduce((s, r) => s + r.text.length, 0), // 只数「字符数」，不是 Token
    [rows]
  );
  return <Text>{charCount.toLocaleString()} 字符（精确 Token 以 usage 为准）</Text>;
}
```

避免每次父级无关 state 变化都 **O(n)** 扫描。

> **不要用 `字符数 / 4` 估 Token**：英文约 4 字符/token，中文约 1–2 字/token，差异可达数倍（见 17.8「常见数字陷阱」）。演示里的 token 数应直接读 API `usage` 字段（见 17.2）。

---

## 与流式输出的协同（衔接 17.7）

流式追加文本时（传输侧见 [17.7](./07-streaming-pipeline.md)，渲染侧见 [11.4](../part11-terminal-ui/04-streaming-render.md)）：

- **粘底**：由 `scrollTop` 单一数据源驱动 stick-to-bottom，用户手动上翻时暂停跟随。
- **合批**：终端渲染栈没有浏览器 `requestAnimationFrame`，常用时间窗、`setImmediate`、`setTimeout(0)` 或微任务把多次 chunk 合并成一次提交（11.4「节流与伪 rAF」）。
- **稳定 key**：流式段落用稳定 key，避免整段卸载重建。

```typescript
import { useEffect, useRef } from "react";

// 教学示意：按时间窗合批（最多每 windowMs 提交一次最新值；终端无 rAF）
function useBatchedUpdate<T>(value: T, flush: (v: T) => void, windowMs = 32) {
  const cbRef = useRef(flush);
  cbRef.current = flush; // 始终调用最新回调，不把 cb 放进依赖
  const latest = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  latest.current = value;

  useEffect(() => {
    if (timer.current !== null) return; // 窗口内已有待提交任务：只更新 latest
    timer.current = setTimeout(() => {
      timer.current = null;
      cbRef.current(latest.current);
    }, windowMs);
  }, [value, windowMs]);

  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
  }, []);
}
```

> 若想「固定节流 + 尾部补发」（leading + trailing），可在 flush 后检查窗口期间是否又有新值；关键是别让每来一个 token 都触发一次 commit。

---

## 性能检查清单

- [ ] 每次流式 flush 是否只影响流式文本所在的子树（而不是整树 commit）？
- [ ] 不可见子树是否仍参与 Yoga 测量或绘制？是否只对可见窗口做精细测量？
- [ ] 是否只重绘变更行（脏行合并 / 双缓冲），而不是整屏重写 ANSI？
- [ ] 长会话内存：行对象 / 历史缓冲是否无限增长？是否有淘汰策略？
- [ ] Markdown 解析与代码高亮是否落在渲染热路径上？
- [ ] 滚动与 stick-to-bottom 是否由单一 `scrollTop` 数据源驱动？

---

## 与 Token 成本的因果链

```mermaid
flowchart LR
  UI卡[UI 卡顿] -.->|推测| 误点[用户重复发送]
  误点 -.->|推测| 重复上下文[重复 API 调用]
  重复上下文 -.-> 账单[Token 上升]
```

这条链路是**合理但未经测量的推测**：渲染性能是**体验类优化**，不直接减少 token（见 17.1 的两类优化区分）；它的主要价值是让长会话可读、可操作、少误触。

---

## 自测

1. 说明 `memo` 与 `useMemo` 分别缓存什么；在自定义终端协调器里 `memo` 生效的前提是什么？
2. 虚拟列表 `overscan` 增大有何利弊？变高行为什么必须做测量缓存？
3. 为什么流式输出时要合批（节流 / 防抖）而不是每个 token 提交一次？

---

## 常见坑

| 坑 | 修复 |
|----|------|
| 列表 key 用 index | 重排时状态错乱，用稳定 id |
| 不可见子树仍调用 Yoga `measure` | 虚拟化 + 估算高度 + 测量缓存（11.6） |
| 每来一个 token 就 commit | 时间窗合批（11.4、17.7） |
| 每次流式都全屏重写 ANSI | 脏行合并 / 双缓冲 |
| 全局主题 Context 变更导致全树重绘 | 拆分子树或 memo + 拆分 Provider |
| 长会话保留全部原始节点 | 对象池 / 只保留最近 K 条完整内容（11.6） |

---

## 小结

- 终端渲染的三类开销是 **diff / layout / paint**；优化方向是**只处理变化且可见的部分**：Fiber 更新粒度、Yoga 测量边界、脏行合并与双缓冲。
- **虚拟滚动**治理长 Transcript 的 O(总行数) 成本，关键是 `scrollTop` 单一数据源、变高测量缓存与 overscan。
- 与 **流式合批** 搭配，可把「跟手」做到极致。
- 流畅 UI 属于体验优化；「减少误操作重试从而省 Token」是推测，不是已证实的降费手段。

---

*上一节：[05-sub-agent-cache.md](./05-sub-agent-cache.md) · 下一节：[07-streaming-pipeline.md](./07-streaming-pipeline.md)*
