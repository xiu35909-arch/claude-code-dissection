# 11.7 Vim 模式：键位绑定与状态机

> **路径**：`docs/part11-terminal-ui/07-vim-mode.md`  
> **系列**：拆解 Claude Code · 第 11 篇

---

## 学习目标

完成本节学习后，你应该能够：

1. **描述** Claude Code 官方 Vim 编辑模式的范围：**输入框内**的 NORMAL / INSERT / VISUAL 状态机（经 `/config` → Editor mode 开启，`editorMode: "vim"`）。
2. **解释** 为何键位路由需在 **输入解析之后**、**组件焦点链之前** 做统一仲裁。
3. **列举** 与全局快捷键冲突时的 **优先级** 设计思路。
4. **关联** 11.5：修饰键与终端键盘协议如何影响 `hjkl` 可靠性。

> **范围限定**：官方文档（2026-12）的 Vim 模式作用于**提示词输入框**：支持 NORMAL / INSERT / VISUAL（`v` 字符选择、`V` 行选择；不支持块选择 `Ctrl+V`）、motion / operator / text object、`/` 打开历史搜索、`vimInsertModeRemaps`（如 `jj` 映射为 Esc，1 秒超时）等；命令 `/vim` 已于 v2.1.92 移除，改用 `/config` → Editor mode。**Claude Code 没有 Neovim 式的全屏 Vim、滚动缓冲或 `:` 命令行**；下文凡是超出输入框的扩展（如 `Commandline` 状态、全屏导航）均为**假设性教学设计**，会逐处标注。

---

## 生活类比：汽车档位

**Insert 模式**像 **D 档**：踩油门就走（字符进缓冲区）。  
**Normal 模式**像 **N 档或 P 档**：同样踩「字母键」，车**不会前进**，而是触发**其他机构**（命令）。

Vim 模式就是把键盘从「**打字**」切换成「**导航与编辑命令**」——终端 TUI 同样需要**显式档位**，否则会与 **Agent 输入框** 抢键。

---

## 状态机鸟瞰

```mermaid
stateDiagram-v2
  [*] --> Normal
  Normal --> Insert: i I a A o O
  Insert --> Normal: Esc / Ctrl+[
  Normal --> Visual: v / V
  Visual --> Normal: Esc / v / V
  Normal --> Commandline: :（假设的全屏扩展，非官方输入框行为）
  Commandline --> Normal: Enter或Escape
```

（NORMAL / INSERT / VISUAL 对应官方输入框内 Vim 模式；`Commandline` 是把输入框 Vim 扩展到全屏编辑器的**假设设计**，Claude Code 并未实现。）

---

## 键位路由管线

```mermaid
flowchart TB
  I[原始输入事件]
  C[能力位与规范化]
  G[全局热键层]
  V[Vim控制器]
  F[焦点组件]
  I --> C
  C --> G
  G -->|未消费| V
  V -->|未消费| F
```

| 层级 | 职责 | 示例 |
|------|------|------|
| 全局 | 不随模式变化的安全键 | Ctrl+C 中断 |
| Vim | 模式敏感导航 | `gg` `G` `Ctrl+u` |
| 组件 | 文本框内编辑 | 普通字符输入 |

---

## 教学示意（非源码）：简单路由

```typescript
// 教学示意：模式命名对齐官方输入框 Vim 模式（normal / insert / visual）
type Mode = 'normal' | 'insert' | 'visual';

type VimContext = {
  mode: Mode;
  buffer: string; // 待处理多键序列如 "di"
};

function routeKey(
  ctx: VimContext,
  ev: KeyEvent,
  sink: { vim?: (e: KeyEvent) => boolean; widget?: (e: KeyEvent) => boolean }
): void {
  if (ev.ctrl && ev.key === 'c') {
    /* 全局中断 */ return;
  }
  if (ctx.mode !== 'insert') {
    if (sink.vim?.(ev)) return;
  }
  sink.widget?.(ev);
}
```

---

## 绑定表数据结构

常用 **Trie** 或 **前缀表** 处理多键命令：

| 方案 | 优点 | 缺点 |
|------|------|------|
| 大 switch | 易读 | 组合爆炸 |
| **Trie** | `d` 等待第二键 | 需超时取消 |
| 声明式 JSON | 非程序员可配 | 运行时构建表 |

```typescript
type BindingLeaf = { action: string };
type BindingNode = Map<string, BindingNode | BindingLeaf>;

// 例: "gg" -> jumpTop
```

---

## 与文本选择的协同

官方 Vim 的 **VISUAL 模式**（`v` / `V`）作用在**输入框文本**上：光标与锚点之间形成选区，operator（`d`/`y`/`c` 等）直接作用于选区。至于「与鼠标拖拽（11.9）共享同一套 selection model」——那属于**假设的全屏 TUI 设计**（鼠标拖拽选区、起始/结束 offset、高亮令牌），不是已证实的 Claude Code 行为；在终端里，鼠标拖拽通常由终端自身的复制模式处理。

---

## 超时与「前缀等待」

多键命令（如 `d` + motion、`vimInsertModeRemaps` 里的 `jj`）需要一个 pending 状态：

1. 收到可能开启序列的按键后进入 **pending** 状态，可在状态栏提示  
2. **超时**后按策略处理：`vimInsertModeRemaps` 的官方语义是——1 秒内按下第二个键则删掉已插入的首字并回 NORMAL；超时或按了别的键，则两个字符都保留为普通文本  
3. 设想中的全屏扩展里，还要避免流式输出把**状态栏提示**冲掉不可见（教学讨论）

---

## 可发现性

| 手段 | 说明 |
|------|------|
| `?`（空输入时） | 官方：切换快捷键帮助面板 |
| NORMAL 下 `/` | 官方：打开反向历史搜索（等同 `Ctrl+R`）；空搜索提示里会提示 `Esc` `i` `/` 打开命令菜单 |
| `:` 命令面板 | **假设的全屏扩展**；官方输入框 Vim 模式没有 `:` 命令行 |

---

## 测试矩阵

| 场景 | 期望 |
|------|------|
| Normal + `j` | 光标下移，不插入字符 |
| Insert + `j` | 插入字符 j |
| tmux 下修饰键 | 能力检测降级仍可用 hjkl |
| Bracketed Paste | 粘贴不进 Normal 命令解析 |

---

## 小结

**Vim 模式**本质是**模式敏感的路由层** + **多键绑定表** + **与焦点/选择/流式 UI 的协同**。在 Claude Code 中它由官方限定在**输入框**内（`/config` → Editor mode）；把它推广到全屏缓冲区是常见的教学设计，但不要误读成现有功能。实现质量取决于 **11.5 输入** 的语义是否干净。下一节 **11.8 Diff 展示**。

---

## 与 React 组件的关系（概念示意）

若用 React 实现，建议在根 Provider 注入：

```typescript
type VimApi = {
  mode: Mode;
  dispatch: (cmd: VimCommand) => void;
};
```

子组件用 `useContext` 只读模式，避免 **props 钻透**。

---

## 常见命令映射（摘自官方 interactive-mode 文档，2026-12；非全量）

| 按键 | NORMAL 行为 |
|------|-------------|
| `h` `j` `k` `l` | 左下上右；`Space` 向右 |
| `0` `^` `$` | 行首 / 首非空 / 行尾 |
| `gg` `G` | 输入开头 / 最后一行开头 |
| `w` `e` `b`、`f{char}` `t{char}` `%` | 词间移动、行内查找、配对括号跳转 |
| `v` `V` | 字符级 / 行级可视选择（不支持块选择 `Ctrl+V`） |
| `d` `c` `y` + motion/text object | 删除 / 修改 / 复制（如 `dd`、`dw`、`ci"`） |
| `x` `r` `s` `p` `P` `u` `.` | 删字符、替换、替换并入插入、粘贴、撤销、重复 |
| `/` | 反向历史搜索（等同 `Ctrl+R`） |

—— 官方文档：https://code.claude.com/docs/en/interactive-mode#vim-editor-mode

---

## 自测

1. 官方 Vim 模式下，NORMAL 中按 `/` 是什么行为？在 INSERT 中手打 `:` 又会怎样？
2. 设计一个避免 `d` 前缀永久挂起的超时策略。

**参考答案**：1）NORMAL 下 `/` 打开反向历史搜索（等同 `Ctrl+R`），不是 Vim 的命令行；INSERT 下 `:` 就是普通字符（可用于 emoji shortcode 等），官方输入框 Vim 没有独立 Commandline 模式。2）为 pending 前缀设一个短超时（如 800ms–1s），超时后按明确策略把已积累的键当普通文本吐出并清空状态；命中完整命令时 `clearTimeout`；出现既非命令也非前缀的键时先 flush 前缀再递归处理当前键（见上节代码）。

---

## 术语

| 英文 | 中文 |
|------|------|
| chord | 组合键序列 |
| pending prefix | 前缀等待 |
| text object | 文本对象（如 `iw`、`i\"`） |

---

## 安全注意

官方文档列出的 Claude Code Vim 模式**不包含宏（`q` 录制）与寄存器执行类能力**；若未来扩展这类能力，在 AI 终端中可能**放大误操作**，应默认关闭或二次确认。这是设计提醒，不是现状描述。

---

## 性能注意

每次按键全树 reconciler 更新状态栏会贵；优先 **局部 context** 或 **命令总线**（概念建议）。

---

## 与 389 组件的落点

> 以下组件名均为**示意名称**（社区还原并未给出这些文件名）：`VimStatusBar`、`ScrollableBuffer`、`InputPrompt`、`SelectionLayer` 若存在，可理解为「状态栏 / 可滚动缓冲 / 输入框 / 选择层」四类职责。官方可查的只是输入框内的 Vim 编辑模式；把状态机扩展到全屏缓冲区属于假设设计。

---

## 扩展阅读

- Vim 官方文档（`:help` 与 motion / operator / text object）：https://www.vim.org/docs.php
- Claude Code 官方 Interactive mode（Vim editor mode、快捷键）：https://code.claude.com/docs/en/interactive-mode
- Readline / Emacs 编辑模式（与 Vi 模式互斥的用户预期）

---

## 模式冲突解决

若用户同时使用 **IDE 快捷键** 与 **终端 Vim**，需要自行在工具文档中标明按键优先级——这是通用集成建议；第 12 篇已说明「IDE 同步主题/按键映射」一类说法缺乏官方出处。

---

## 伪代码：pending 超时（教学示意）

```typescript
// 教学示意：多键前缀（如 "di" 与 "d" 的等待）的状态机写法
// 官方 `vimInsertModeRemaps` 的真实超时为 1 秒：第二个字符超时未到则两字都保留为普通文本
const PENDING_TIMEOUT_MS = 800;

let pending = '';
let pendingTimer: ReturnType<typeof setTimeout> | null = null;

function resetPending() {
  pending = '';
  if (pendingTimer) clearTimeout(pendingTimer);
  pendingTimer = null;
}

function onKey(k: string, dispatch: (cmd: string) => void, onLiteral: (text: string) => void) {
  const candidate = pending + k;
  if (!pending) {
    // 首键：可能是多键命令的开头（示例：d / g / 数字前缀）
    if (k === 'd' || k === 'g' || /^[1-9]$/.test(k)) {
      pending = candidate;
      pendingTimer = setTimeout(() => {
        const literal = pending;
        resetPending();
        onLiteral(literal); // 超时策略：当普通文本处理（教学选择）
      }, PENDING_TIMEOUT_MS);
      return;
    }
    dispatch(k);
    return;
  }

  // 已在前缀中：尝试匹配完整命令
  if (isCompleteCommand(candidate)) {
    resetPending();
    dispatch(candidate);
    return;
  }
  // 未命中且有更长前缀：继续等待并重置超时
  if (hasLongerPrefix(candidate)) {
    pending = candidate;
    if (pendingTimer) clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => {
      const literal = pending;
      resetPending();
      onLiteral(literal);
    }, PENDING_TIMEOUT_MS);
    return;
  }
  // 既非完整命令也非前缀：按策略把已积累的键当普通文本吐出，再处理当前键
  const literal = pending;
  resetPending();
  onLiteral(literal);
  onKey(k, dispatch, onLiteral);
}

// 由绑定表实现：isCompleteCommand / hasLongerPrefix
declare function isCompleteCommand(seq: string): boolean;
declare function hasLongerPrefix(seq: string): boolean;
```

---

## 复盘清单

- [ ] Normal 下不向 stdin 发送可打印字符到错误目标  
- [ ] Insert 与中文输入法兼容（IME 事件若存在）  
- [ ] 大小写与 `shift` 组合在支持扩展键盘协议的终端下正确  

---

## 结语

好的 Vim 模式不是「照搬 Neovim」，而是在 **Agent 工作流** 中提供 **可预测的导航与编辑肌肉记忆**。
