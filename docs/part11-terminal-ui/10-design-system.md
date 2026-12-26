# 11.10 设计系统与主题：暗色、亮色与语义令牌

> **版本与来源**：官方 `/theme` 的选项（`auto`、light / dark、色盲友好 daltonized、ANSI 主题与自定义主题）按 2026-12-22 官方文档（https://code.claude.com/docs/en/commands ）核对；内部主题文件名、令牌名与「约 389 个组件文件」属社区对 2026-03 v2.1.88 快照的还原/统计口径，**未经官方确认**。本文色值均为**示例，非官方 palette**，代码为**教学示意（非源码）**。本书为非官方独立读本。

> **路径**：`docs/part11-terminal-ui/10-design-system.md`  
> **系列**：拆解 Claude Code · 第 11 篇

---

## 学习目标

完成本节学习后，你应该能够：

1. **描述** 终端 UI **设计系统** 的组成：**设计令牌**、**语义色**、**排版层级**、**间距与边框（字符近似）**。
2. **解释** 主题切换（`auto` / dark / light / daltonized / ANSI / 自定义）如何经由主题表与**能力位**落到终端转义序列。
3. **将** `src/components/` 下的组件样式来源归为「**令牌优先**」而非散落的魔法数字。
4. **关联** Diff（11.8）、超链接（11.9）：语义色在主题切换与色弱模式下仍保持**对比度与非颜色线索**。

---

## 一句话直觉：色卡、语义与版面

**设计令牌**像印刷厂的**色卡**：品牌先定义一套「标准色 + 命名」，版面只引用「标题色」「强调色」这类**语义名**，不直接写色号。换主题时只换色卡，不改版面；若每块版面都手写色值，夜间（暗色模式）就会有人看不清——对应终端里的**对比度崩溃**与品牌感消失。

---

## 令牌层级

```mermaid
flowchart TB
  subgraph raw [原始令牌]
    C1[palette.orange500]
    S1[space.2]
  end
  subgraph sem [语义令牌]
    U1[text.primary]
    U2[ui.bg.panel]
    D1[diff.added.fg]
  end
  subgraph comp [组件]
    P1[MessageBubble]
    P2[StatusBar]
  end
  raw --> sem
  sem --> comp
```

| 层级 | 稳定性 | 例（示例命名） |
|------|--------|-----|
| 原始 | 可随品牌重塑调整 | `palette.orange500` |
| **语义** | 组件应只依赖这层 | `text.primary`、`diff.added.fg` |
| 组件局部 | 极少数例外 | 一次性实验样式 |

---

## 官方主题选项与运行时映射

官方 `/theme`（2026-12）可选：`auto`（跟随终端明暗）、light / dark、色盲友好 **daltonized**、**ANSI**（使用终端自身调色板）以及来自 `~/.claude/themes/` 或插件的**自定义主题**。

```mermaid
flowchart LR
  subgraph themes [主题对象（示意）]
    DK[dark]
    LT[light]
    DL[daltonized]
    AN[ANSI]
  end
  subgraph runtime [运行时]
    R[resolveToken]
  end
  themes --> R
  R --> ANSI[ANSI 转义序列]
```

| 语义 | 暗色直觉 | 亮色直觉 | 备注 |
|------|----------|----------|------|
| 主文字 | 近白 | 近黑 | 对比度 ≥ 4.5:1 为底线 |
| 面板背景 | 深灰 | 浅灰 | 终端透明背景需另做 alpha 假设 |
| 次要文字 | 灰 400 | 灰 600 | 不要只靠颜色表达状态 |
| 链接 | 高饱和蓝/青 | 深蓝 | 遵循终端 16 色或真彩色能力 |
| Diff 增删 | 绿 / 红 | 深绿 / 深红 | daltonized 下改用蓝 / 黄等非红绿对 |

> 说明：官方主题列表是 **auto / light / dark / daltonized / ANSI / 自定义**，没有独立的「highContrast」主题；如需高对比方案，可通过[自定义主题](https://code.claude.com/docs/en/terminal-config#create-a-custom-theme)或终端自身调色实现。社区还原材料中的 `dark.json` / `light.json` 等文件名是示意，不代表官方文件布局。

---

## 教学示意：令牌解析（非源码）

```typescript
// 教学示意（非源码）：示例色值，非官方 palette
type ThemeName = 'dark' | 'light' | 'daltonized' | 'ansi';

type TokenTable = Record<string, string>; // '#RRGGBB'、'ansi256(n)' 或逻辑名

const dark: TokenTable = {
  'text.primary': '#e6e6e6',
  'diff.added.fg': '#56d364',
  'diff.removed.fg': '#ff7b72',
};

const light: TokenTable = {
  'text.primary': '#1f2328',
  'diff.added.fg': '#1a7f37',
  'diff.removed.fg': '#cf222e',
};

const daltonized: TokenTable = {
  'text.primary': '#e6e6e6',
  'diff.added.fg': '#6cb6ff', // 蓝 / 黄替代红 / 绿
  'diff.removed.fg': '#e3b341',
};

const themes: Record<ThemeName, TokenTable> = { dark, light, daltonized, ansi: dark };

function resolveToken(theme: ThemeName, key: string, fallback = '#ffffff'): string {
  return themes[theme][key] ?? themes.dark[key] ?? fallback;
}

function toAnsiFg(hex: string, trueColor: boolean): string {
  // 真彩色 CSI 或 256 色降级
  return trueColor ? ansiTrueColorFg(hex) : ansi256Fallback(hex);
}

declare function ansiTrueColorFg(hex: string): string;
declare function ansi256Fallback(hex: string): string;
```

---

## 与能力位联动

| 能力 | 主题策略 |
|------|----------|
| 真彩色（24-bit） | 直接用 hex |
| 256 色 | **最近色**映射表 |
| 仅 16 色 / ANSI 主题 | **粗粒度**语义桶，尊重终端调色板 |
| 无色 / 纯文本 | 只用字符层级（强调、缩进、符号）表达状态 |

---

## 组件治理（约 389 个组件文件的口径）

> **口径说明**：「389」来自社区对 v2.1.88 快照 `src/components/` 的统计（约 389 个文件，含业务与基础组件；见 [3.3 目录结构](../part03-architecture/03-directory-structure.md)），不是官方数字，也不是「389 个 React 组件实例」的严格计数。这里只借它说明组件规模带来的治理问题。

| 实践 | 说明 |
|------|------|
| **禁止**组件内写死 `#rrggbb` | 除调试开关 |
| **lint** | CI 检查裸色值 |
| 双主题快照 | 组件变更时同时渲染 dark / light（有条件再加 daltonized） |
| 语义命名审查 | 新令牌先问「它表达的是角色还是颜色」 |

```mermaid
flowchart LR
  subgraph inventory [组件清单]
    N["src/components/ 约 389 个文件（社区口径）"]
  end
  subgraph rules [规则]
    L[裸色值 lint]
    T[令牌单测]
  end
  inventory --> rules
```

---

## 排版与间距（终端特化）

终端是**等宽单字号网格**，没有 Web 的 `font-size` / `rem` 体系，但仍有层级与节奏：

| Web 概念 | 终端近似 |
|----------|----------|
| 字号刻度 | 单一等宽字号 + 层级手段：**加粗 / 暗色（dim）/ 反显 / 缩进 / 分隔线** |
| `line-height` | 行高即行数：紧凑列表 1 行、正文段落间留 1 空行 |
| 间距档位 | 以字符为单位：`0 / 1 / 2` 个空格的固定档位，不随手写 |
| `border-radius` | 无原生圆角：用**方框字符**（`┌─┐│└─┘`）或**背景色块**模拟 |
| 阴影 / 渐变 | 一般不用；层级靠亮度、反显与留白 |

---

## 状态色与工具态

Agent UI 常见（示例语义令牌）：

| 状态 | 语义令牌示例 |
|------|----------------|
| 运行中 | `agent.status.running` |
| 成功 | `agent.status.success` |
| 失败 | `agent.status.error` |
| 只读探索 | `agent.mode.explore` |
| 需确认 | `agent.status.needsApproval` |

---

## 可访问性

| 检查 | 方法 |
|------|------|
| 对比度 | WCAG 公式对 hex 校验（正文 ≥ 4.5:1，大字/图形 ≥ 3:1） |
| 色盲 | **非颜色线索**（图标前缀 `✓` `✗` `!`）+ 官方 daltonized 主题 |
| 终端背景透明 | 主题需**alpha 合成**假设，或禁用混色 |
| 键盘可达 | 焦点环可见；鼠标交互（11.9）必须有键盘等价路径 |

---

## 小结

**设计系统**让大量组件在迭代中仍保持**视觉一致、主题可切换、Diff / 链接 / 状态**语义稳定。令牌化 + 能力降级 + 非颜色线索，是终端产品的**工程纪律**。第 11 篇至此从 **渲染栈 → Yoga → Fiber → 流式 → 输入 → 滚动 → Vim → Diff → 交互 → 主题** 形成闭环。

---

## 本篇复盘表

| 小节 | 关键词 |
|------|--------|
| 11.1 | 证据边界、渲染栈 |
| 11.2 | Yoga 布局、Unicode 测量 |
| 11.3 | host config、终端「DOM」 |
| 11.4 | async generator、合批 |
| 11.5 | 终端键盘协议、能力检测 |
| 11.6 | 虚拟滚动 / scrollback |
| 11.7 | Vim 输入模式 |
| 11.8 | Diff 层次与色弱线索 |
| 11.9 | 鼠标、OSC 8、剪贴板 |
| 11.10 | 令牌、主题与可访问性 |

---

## 自测

1. 为什么组件应消费**语义令牌**而非 `palette` 原始色？
2. 真彩色不可用时，如何保证 `diff.added` 仍可辨？daltonized 主题下又该如何改？

<details>
<summary>参考答案</summary>

1. 原始色表达「是什么颜色」，语义令牌表达「承担什么角色」；换主题或做 daltonized 时只改语义映射，组件无需改动，也便于统一审计对比度。
2. 真彩色不可用时按能力位降级到 256 色最近色或 16 色语义桶；同时加非颜色线索（`+` / `-` 符号、前缀标记、背景反显）。daltonized 下把红 / 绿对换成蓝 / 黄等色盲可区分的组合，并保留符号差异。

</details>

---

## 术语

| 英文 | 中文 |
|------|------|
| design token | 设计令牌 |
| semantic color | 语义色 |
| daltonized theme | 色盲友好主题 |
| ANSI theme | 沿用终端调色板的主题 |

---

## 与第 12 篇衔接

主题偏好保存在本地 CLI（`/theme` 或 `/config theme=...`）；IDE 扩展有自己的主题，本版未证实存在「IDE 与 CLI 互相同步主题」的机制，[第 12 篇](../part12-bridge/index.md)也不展开此项。官方可查的跨界面配色行为是：Remote Control 连接时 `/color` 的会话颜色会同步到 claude.ai/code。

---

## 实战题

官方已有 `auto / light / dark / daltonized / ANSI` 与自定义主题。若你想增加一套 **highContrast** 主题，要求**不改动**组件代码，仅新增主题定义——如何设计令牌继承与覆盖？

---

## 教学示意：主题继承（非源码）

```typescript
function mergeTheme(base: TokenTable, override: TokenTable): TokenTable {
  return { ...base, ...override };
}

// 例：基于 dark 扩展 highContrast，只覆盖需要加强的语义令牌
const highContrast: TokenTable = mergeTheme(dark, {
  'text.primary': '#ffffff',
  'text.muted': '#d0d0d0',
  'ui.bg.panel': '#000000',
});
```

---

## 组件作者清单

发布新组件前：

- [ ] 所有颜色来自 `resolveToken`  
- [ ] 焦点环可见（键盘导航）  
- [ ] dark / light 快照通过（有条件加 daltonized）  
- [ ] diff / 代码块使用**等宽**令牌  
- [ ] 状态不只靠颜色表达  

---

## 扩展阅读

- [Claude Code 终端配置与自定义主题](https://code.claude.com/docs/en/terminal-config#create-a-custom-theme)
- [Claude Code 命令参考：`/theme`、`/config`](https://code.claude.com/docs/en/commands)
- W3C WCAG 2.2 对比度（1.4.3 / 1.4.11）

---

## 结语

终端 UI 的「美」来自**约束中的秩序**：在字符网格里，**令牌化**比「随意调色」更接近**专业工具**的长期可维护性。
