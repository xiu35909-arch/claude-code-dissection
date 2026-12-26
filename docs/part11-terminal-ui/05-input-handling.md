# 11.5 输入处理：终端键盘协议与能力检测

> **路径**：`docs/part11-terminal-ui/05-input-handling.md`  
> **系列**：拆解 Claude Code · 第 11 篇

---

## 学习目标

完成本节学习后，你应该能够：

1. **列举** 终端输入源：**键盘**、**鼠标**、**粘贴**、**焦点** 等在不同仿真器中的表示差异。
2. **说明** **Kitty 键盘协议** 这类现代终端键盘协议的价值（扩展键、组合键、释放事件），以及官方文档中可观察到的相关行为。
3. **设计** 一层 **能力检测**：区分 iTerm2、xterm.js、tmux/screen 等多路复用场景。
4. **将** 原始转义序列解析为**语义化输入事件**，供 Fiber 事件系统消费。

---

## 生活类比：多国插座与转接头

你的笔记本插头（**物理按键**）到了不同国家（**终端仿真器**），插孔形状不同。Kitty 协议像 **USB-C 统一标准**：尽量**一种转义格式**描述更多键位。

能力检测则是**旅行前查电压**：能不能用 110V？要不要变压器？——对应「**支不支持修饰键报告**」「**是否在 multiplexer 内**」。

---

## 输入栈分层

```mermaid
flowchart TB
  subgraph raw [原始字节]
    STDIN[stdin字节流]
  end
  subgraph parse [解析层]
    ESC[CSI与OSC解析]
    KKP[Kitty键盘扩展]
    BRK[BracketedPaste等]
  end
  subgraph sem [语义层]
    EVT[KeyPress Mouse Paste Resize]
  end
  subgraph app [应用]
    HM[快捷键表]
    VIM[Vim模式路由]
  end
  raw --> parse
  parse --> sem
  sem --> app
```

---

## Kitty 键盘协议（要点）

| 能力 | 无扩展时 | Kitty 扩展后 |
|------|----------|--------------|
| 组合键 | 常丢失或映射混乱 | **显式修饰位** |
| 功能键 F1-F12 | 各终端不一 | **参数化 CSI** |
| 释放事件 | 常无 | **press/release 区分**（若启用） |

启用通常通过 **特定 DSR/模式序列** 与终端握手；具体序列以**实现与版本**为准，代码中常集中在一处 **capability negotiation** 模块。

> **与 Claude Code 的关系（2026-12 官方文档）**：官方文档在说明 Vim 编辑模式时明确提到「使用 Kitty 键盘协议的终端」（例如 `Ctrl+[` 退出到 NORMAL 在这些终端上需 v2.1.242+），并说明 `Shift+Enter` 在 iTerm2、Kitty、Warp、Windows Terminal 1.25+ 等终端原生可用、其他终端可用 `/terminal-setup` 写入键位配置。这说明产品**会处理**这类终端的上报差异；但「是否主动协商启用 Kitty 协议、是否处理 release 事件」没有官方说明，本节其余内容属于**通用终端协议知识 + 社区推测**，不应读成已证实的 Claude Code 实现。

---

## 能力检测矩阵（教学用）

| 环境 | 典型特征 | 注意事项 |
|------|----------|----------|
| **iTerm2** | 丰富键鼠、真彩色 | 部分序列与 xterm 兼容子集 |
| **xterm.js**（VS Code 等） | Web 技术栈 | 粘贴、焦点与桌面终端不同 |
| **tmux** | 包裹序列 | **外层与内层**能力可能剥离 |
| **screen** | 老协议 | 高级键位常降级 |
| **纯 SSH** | 取决于远端 TERM | `TERM=xterm-256color` 仍非能力全集 |

```mermaid
flowchart LR
  TERM[TERM变量]
  DA[设备属性查询]
  MUX[多路复用探测]
  CAP[能力位图]
  TERM --> CAP
  DA --> CAP
  MUX --> CAP
```

---

## 教学示意（非源码）：输入状态机

```typescript
type KeyEvent = {
  type: 'key';
  key: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  // action 为教学示意：并非所有终端都会上报 repeat / release
  action: 'press' | 'repeat' | 'release';
};

type ParseState =
  | { kind: 'ground' }
  | { kind: 'escape' }
  | { kind: 'csi'; buf: string }
  | { kind: 'osc'; buf: string };

class InputParser {
  private state: ParseState = { kind: 'ground' };

  feed(byte: number, emit: (e: KeyEvent) => void) {
    // 真实实现需处理 UTF-8 多字节与非法续字节
    const ch = String.fromCodePoint(byte);
    // ... CSI/SS3 分支、Kitty 协议解析、退格与回车 ...
  }
}
```

---

## 窗口尺寸与 SIGWINCH

| 信号/事件 | 行为 |
|-----------|------|
| `SIGWINCH` | 终端尺寸变化，需重读 `ioctl` |
| 备用 | 部分环境用 **CSI t** 报告 |
| UI | 触发 **根容器** `columns/rows` 更新 → Yoga **重新布局** |

---

## Bracketed Paste 与安全性

**括号粘贴**模式把粘贴内容包在 **转义序列** 内，应用可区分「用户手打」与「整段粘贴」——对 **Vim 模式**与 **命令行注入** 防护有意义。

---

## 与鼠标追踪协同

鼠标事件常以 **SGR 1006** 等格式上报。输入层解析后产出：

```typescript
type MouseEvent = {
  type: 'mouse';
  button: 'left' | 'middle' | 'right' | 'wheelUp' | 'wheelDown';
  x: number;
  y: number;
  modifiers: { shift: boolean; alt: boolean; ctrl: boolean };
};
```

上层 **11.9** 负责命中测试与 OSC 8 超链接。

---

## 多路复用器下的陷阱

| 问题 | 成因 | 缓解 |
|------|------|------|
| 修饰键丢失 | tmux 过滤 | 检测后降级快捷键 |
| 颜色不对 | palette 重映射 | 能力位 + 主题回退 |
| 延迟感 | 网络 + 缓冲 | 本地 echo 策略（慎用） |

---

## 测试建议

1. **矩阵测试**：同一构建在 iTerm2、Terminal.app、Windows Terminal、web 终端跑**按键表**。
2. **录制 stdin**：捕获字节 golden file，解析器回归。
3. **fuzz**：随机字节流不崩溃。

---

## 小结

**输入层**是终端 UI 的感官入口：把混乱的字节流变成 **Key/Mouse/Paste/Resize** 事件。终端键盘协议与**能力检测**让高级交互在**支持的环境**发光，同时在不支持时**优雅降级**。下一节 **11.6 虚拟滚动** 解决**长输出**的性能问题。

---

## 快捷键路由表（示例，按 2026-12 官方文档核对）

| 上下文 | 按键 | 行为 |
|--------|------|------|
| 全局 | `Ctrl+C` | 中断当前响应 / 取消 |
| 全局 | `Ctrl+L` | 重绘屏幕（恢复花屏） |
| 全局 | `Shift+Tab` | 循环切换权限模式（`dontAsk` 不在循环里） |
| 输入框（空） | `Esc` `Esc` | 打开 rewind 菜单（有草稿时先清空并保存草稿） |
| 全局 | `Ctrl+O` | 打开转录查看器 |
| 输入框 | `Ctrl+V` / `Cmd+V`（iTerm2）/ `Alt+V`（Windows、WSL） | 粘贴剪贴板**图片**（插入 `[Image #N]`）；文本粘贴走终端自身的粘贴快捷键（bracketed paste），平台差异较大 |
| 输入框 | `Shift+Enter` / `Ctrl+J` / `Option+Enter`（macOS，需 Option as Meta）/ `\`+`Enter` | 多行输入（见官方 interactive-mode） |
| Vim（NORMAL） | `j` / `k` | 上下移动（见 11.7） |

---

## 与 Reconciler 的事件挂钩

宿主可把语义事件投递到 **根 Fiber 的 onKeyDown** 等价钩子，或走**命令总线**：

```mermaid
flowchart LR
  P[InputParser] --> B[EventBus]
  B --> H[HotkeyRegistry]
  B --> V[VimController]
  B --> W[WidgetFocus链]
```

---

## 自测

1. 解释为何在 tmux 内 `DA` 查询结果可能与「直连终端」不同。
2. Bracketed Paste 如何帮助防止「粘贴即执行」类事故？

**参考答案**：1）设备属性（DA）等查询需要穿过 tmux 的终端转发层，tmux 往往以自身仿真的能力回应或过滤部分序列，且可能剥离外层终端的扩展能力，所以结果可能与直连终端不同。2）Bracketed Paste 用转义序列把粘贴内容整体包起来，应用能区分「用户手打」与「整段粘贴」，于是可以把粘贴内容当作纯文本插入而不是逐键解释为命令/快捷键，从而降低粘贴内容被当成指令执行的风险。

---

## 术语

| 英文 | 中文 |
|------|------|
| CSI | Control Sequence Introducer |
| OSC | Operating System Command |
| multiplexer | 多路复用器 |
| bracketed paste | 括号粘贴 |

---

## 自查清单（对照你所用终端与官方文档）

- [ ] UTF-8 解码与非法序列恢复  
- [ ] CSI 参数解析（分号分隔数字）  
- [ ] 终端键盘协议差异的处理（例如 Kitty 协议终端下的 `Ctrl+[`）  
- [ ] 鼠标 SGR 模式启用/关闭配对  
- [ ] `SIGWINCH` 与初始 `ioctl` 尺寸读取  
- [ ] 能力位写入 `HostCtx` 供子组件只读  

---

## 延伸阅读

- xterm 控制序列参考：https://invisible-island.net/xterm/ctlseqs/ctlseqs.html
- Kitty 键盘协议文档：https://sw.kovidgoyal.net/kitty/keyboard-protocol/
- Claude Code 官方「配置你的终端」（Shift+Enter、tmux、主题、Vim 模式）：https://code.claude.com/docs/en/terminal-config

---

## 常见问答

**问**：为何不全用 `readline`？  
**答**：全屏 TUI 需要**非规范模式**、**原始字节**与**自定义焦点**，`readline` 面向行编辑而非画布。

**问**：Web 终端与本地终端输入最大差异？  
**答**：**焦点模型**、**浏览器快捷键抢占**、以及 **WebSocket 延迟** 对合批策略的影响。
