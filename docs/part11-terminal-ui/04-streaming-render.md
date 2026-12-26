# 11.4 流式渲染：Async Generator 与逐词输出

> **路径**：`docs/part11-terminal-ui/04-streaming-render.md`  
> **系列**：拆解 Claude Code · 第 11 篇

---

## 学习目标

完成本节学习后，你应该能够：

1. **描述** **LLM 流式 token** 到终端 UI **增量更新**的一般模式，以及 Claude Code 官方可观察的流式行为（如 `/tui fullscreen` 的无闪烁渲染器）。
2. **使用** `async generator` 组织「读一块 → 合批 → 提交 reconciler」的流水线。
3. **权衡** 刷新频率与 **CPU/闪屏**：批量、节流、`requestAnimationFrame` 类比。
4. **关联** 虚拟滚动（11.6）：长流式文本如何避免**全量布局**。

---

## 生活类比：听写与板书

老师**口述**课文，学生**往黑板上写**：

- 若每个字都**立刻擦了重写**，黑板会闪、手臂会酸——对应终端 **过度重绘**。
- 合理做法是**一小句一停顿**（**批量**），或**每秒最多擦几次**（**节流**）。

`async generator` 就像**分段听写**：上游说「下一段」，下游决定**何时抄到板上**。

---

## 流式数据路径（鸟瞰）

```mermaid
flowchart LR
  subgraph upstream [上游]
    API[模型流式API]
    Buf[行缓冲与解码]
  end
  subgraph mid [中间层]
    AG[AsyncGenerator]
    Batcher[合批器]
  end
  subgraph ui [终端UI]
    RC[Reconciler更新]
    VS[虚拟滚动可选]
    OUT[stdout ANSI]
  end
  upstream --> mid
  mid --> ui
```

```mermaid
sequenceDiagram
  participant M as 模型通道
  participant G as async generator
  participant B as 合批器
  participant U as UI根setState
  M->>G: chunk
  G->>B: token或子串
  B->>B: 定时或满窗flush
  B->>U: 追加文本节点
  U-->>终端: 局部绘制
```

---

## 为何选 Async Generator？

| 方案 | 优点 | 缺点 |
|------|------|------|
| 回调地狱 | 简单 | 组合难、背压不清晰 |
| Promise 链 | 扁平 | 难表达「无限流」 |
| **Async generator** | **for await**、可中断、可组合 | 需理解迭代器协议 |
| Observable | 丰富算子 | 依赖与团队心智成本 |

---

## 教学示意（非源码）：流式解码、合批与背压

```typescript
type StreamChunk = { text: string; done?: boolean };

// 教学示例：把字节流解码成文本块。真实应用还需解析 Anthropic 流式事件
// （content_block_delta 里的 text_delta / input_json_delta 等，见 4.5 与 14.1）。
async function* parseModelStream(
  body: ReadableStream<Uint8Array>
): AsyncGenerator<StreamChunk> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        const tail = decoder.decode(); // 冲刷解码器缓冲的多字节尾巴
        if (tail) yield { text: tail };
        break;
      }
      const text = decoder.decode(value, { stream: true });
      if (text) yield { text };
    }
  } finally {
    reader.releaseLock();
  }
  yield { text: '', done: true };
}

function createBatchedAppender(
  flush: (slice: string) => void,
  opts: { maxChars: number; maxMs: number }
) {
  let buf = '';
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flushNow = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!buf) return;
    const slice = buf;
    buf = '';
    flush(slice);
  };

  return (piece: string) => {
    buf += piece;
    if (buf.length >= opts.maxChars) flushNow();
    else if (!timer) {
      timer = setTimeout(flushNow, opts.maxMs);
    }
  };
}
```

---

## 与 React 更新的边界

| 实践 | 说明 |
|------|------|
| 单一文本宿主节点 | 长消息尽量挂在**一个** `text` 或容器，减少 Fiber 深度 |
| key 稳定 | 流式段落用**稳定 key**，避免整段卸载重建 |
| 受控高度 | 外层滚动容器固定高度，配合 **11.6 虚拟滚动** |
| 取消与竞态 | 新会话开始时 **abort** 旧流，**丢弃过期 chunk** |

---

## 节流与「伪 rAF」

浏览器有 `requestAnimationFrame`；Node 终端常用：

- `setImmediate` / `queueMicrotask` 微批
- `setTimeout(0)` 合并宏任务
- 与 **屏幕刷新**无关，但与 **stdin 事件循环**协同

```mermaid
flowchart TB
  C[chunk到达]
  Q[入队/追加到缓冲]
  T{累计≥maxChars或距首块≥maxMs}
  T -->|否| Q
  T -->|是| F[flush到React]
  F --> L[布局]
  L --> P[绘制ANSI]
  C --> Q
  Q --> T
```

---

## 错误与降级

| 场景 | 策略 |
|------|------|
| 解析半包 JSON | **增量解析器**或状态机，不 `JSON.parse` 全串 |
| 编码异常 | `TextDecoder` `fatal: false`，替换字符 |
| 用户 Ctrl+C | `AbortSignal` 贯通 generator |
| 极长单条消息 | 强制**切块显示**或折叠，避免 O(n) 全量 diff |

---

## 性能检查清单

1. **每帧**（每次 flush）是否触发布局子树过大？
2. 是否在 flush 中做 **同步文件 IO**？（应移出热路径）
3. **ANSI 拼接**是否可缓存样式前缀？
4. 与 **Diff**（11.8）同时开启时，是否**互斥重绘**？

---

## 小结

**Async generator** 为模型输出提供**自然的异步迭代抽象**；**合批**把细粒度 token 变成**粗粒度 UI 提交**，是终端流畅度的关键。下一节 **11.5** 讲解 **输入处理**：终端键盘协议（如 Kitty 键盘协议）、能力检测与多路复用器差异。

---

## 自测

1. 写出一个会导致「竞态重复段落」的流式 bug 场景及修复思路。
2. 解释 `maxChars` 与 `maxMs` 两个维度如何共同约束刷新。

**参考答案**：1）例如会话切换后旧请求的 chunk 仍到达并追加到新消息上，造成段落重复；修复：每次请求绑定 `AbortController`，在新会话开始时 abort 旧流，并给每个 chunk 带上 requestId/epoch，UI 层丢弃过期 chunk。2）`maxChars` 限制单次提交的体量，避免大块同步渲染卡顿；`maxMs` 给稀疏流兜底延迟，避免只有少量字符时长时间不刷新——两者共同决定「最早何时刷、最晚多久刷」。

---

## 附录：与 npm Ink 的差异点（概念）

| npm Ink 的典型模式 | 定制栈可能增强的方向（社区还原，未经官方确认） |
|------------------|----------------------------|
| 面向组件树整体重渲染（spinner 等动态更新也走重渲染） | 流式场景下按块**合批**、只提交变更子树 |
| 通用组件 | **Agent 专用**卡片与工具态 |
| 布局由 `yoga-layout` 承担，内部细节是黑盒 | 若真为社区还原所称的 TS 版 Yoga，则可单仓调试（待核实，见 11.2） |

---

## 术语对照

| 英文 | 中文表述 |
|------|----------|
| backpressure | 背压 |
| flush | 刷盘/刷新到 UI |
| chunk | 数据块 |
| reconciler | 协调器 |

---

## 延伸阅读（概念）

- MDN：`AsyncGenerator`（https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/AsyncGenerator）
- Anthropic Messages API 流式响应（官方文档）：https://platform.claude.com/docs/en/build-with-claude/streaming
- React 18 并发特性在自定义渲染器中的**可选**启用策略（视宿主支持而定）

---

## 实战思考题

某用户在 SSH + tmux 中运行，网络延迟高，chunk 稀疏。若仅按 `maxChars` 合批，会出现「半天无输出」的错觉。应如何调整策略？

**提示**：引入 **时间优先** flush、或 **首个 token 立即显示** 的「冷启动例外」。

---

## 与虚拟滚动的接口

流式追加时，列表/滚动模型需获知：

- **总行数**变化
- **锚定状态**（用户是否手动上滚阅读历史）

`ScrollModel` 的字段与 `onStreamAppend` 的单一数据源写法统一放在 **11.6「stick-to-bottom 锚定」** 一节，这里只保留一句交叉引用：流式追加必须通知滚动模型，且不要在两处各存一份 `scrollTop`。

---

## 版本演进备忘

事件流早已从纯文本扩展到 **结构化事件**（工具调用开始/结束、权限询问、状态条更新等已存在于当前产品中）；generator 可产出 **discriminated union**（教学示意，非源码）：

```typescript
type UiEvent =
  | { kind: 'text'; value: string }
  | { kind: 'tool'; name: string; status: 'start' | 'end' };
```

UI 层 `switch (e.kind)` 分别更新子树——在约 389 个组件文件（社区口径）的规模下，这是典型的扩展点。
