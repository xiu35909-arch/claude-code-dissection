# 3.2 四个独立入口：同一颗「大脑」，四条「大门」

> **口径说明**：本节描述的是**接入形态**（交互式 CLI / MCP Server / Agent SDK / IDE Bridge）。2026-12 官方文档中，Claude Code 以原生可执行文件 `claude` 为主体（首选 Native Install），另提供 IDE 扩展、Remote Control（`claude remote-control`）与 Agent SDK 等接入面；原文中的「初始化入口」并不是入口，已改写为「首次运行引导（onboarding）」。

## 学习目标

完成本节后，你将能够：

1. 说出 Claude Code 的 **CLI（含 `-p` 无头）、MCP Server、Agent SDK、IDE Bridge** 四种接入面各自解决什么问题
2. 在脑图中定位「用户从哪进来」与「核心 Agent 循环在哪汇合」
3. 理解为什么「多入口」是操作系统式软件的特征，而不是简单的「多子命令」
4. 为后续阅读 `main.tsx`、Bridge、MCP 传输层文档预留接口认知

---

## 3.2.1 为什么需要四个入口？

**生活类比**：同一栋写字楼（核心能力），可以：

- **正门刷卡**（CLI：开发者日常终端交互，也含 `-p` 无头模式）
- **外卖与物流通道**（MCP：外部客户端通过标准协议「投递任务」）
- **物业 API**（Agent SDK：把能力嵌入你自己的脚本、CI 或内部平台）
- **与相邻楼宇的连廊**（IDE Bridge / Remote Control：编辑器或远程端接入同一会话）

若只有单一的交互式终端入口，就像办公楼只开一扇门——**流量形态**和**集成方式**会被迫扭曲。多入口的本质是 **deployment profile（部署剖面）分离**。

> 另请注意：首次运行 `claude` 时的引导（登录、信任工作目录）只是 **onboarding**，不是独立入口；`/init` 则是会话内的 **斜杠命令**（生成 `CLAUDE.md`），不是 CLI 子命令。

---

## 3.2.2 四入口一览表

| 入口 | 典型触发方式 | 主要用户 | 核心价值 |
|------|----------------|----------|----------|
| **CLI（含 `-p`）** | 终端执行 `claude`；无头用 `claude -p "..."` | 日常开发者、CI 脚本 | 全功能 TUI、交互、调试；`-p` 适合批处理 |
| **MCP 模式** | `claude mcp serve` | IDE / 编排器 / 第三方 | 标准协议互操作 |
| **Agent SDK** | 安装 `@anthropic-ai/claude-agent-sdk`，在代码中调用 | 工具作者、自动化 | 可编程、可测试、可嵌入 |
| **IDE Bridge / Remote** | IDE 扩展、`claude remote-control` | 编辑器内工作流、远程端 | 把同一会话接到编辑器或浏览器/手机 |

```mermaid
flowchart TB
  subgraph entries["四个接入面"]
    E1["CLI main.tsx（含 -p 无头）"]
    E2["MCP Server 模式（claude mcp serve）"]
    E3["Agent SDK（独立包，子进程）"]
    E4["IDE Bridge / Remote Control"]
  end

  subgraph router["路由与装配层"]
    R["Commander 子命令 / 模式开关"]
    CFG["配置与环境检测"]
  end

  subgraph core["共享核心"]
    AGENT["Agent 主循环"]
    TOOLS["工具系统"]
    SVC["services/"]
  end

  E1 --> R
  E2 --> R
  E3 -->|子进程 + stream-json| E1
  E4 --> R
  R --> CFG
  CFG --> AGENT
  AGENT --> TOOLS
  AGENT --> SVC
```

---

## 3.2.3 CLI 入口（`main.tsx` + Commander）

**CLI** 是最直观的入口：用户在 shell 中启动进程，**参数解析 → 子命令分发 → 启动 Ink 应用或一次性任务**。

```mermaid
sequenceDiagram
  participant Shell as shell
  participant Main as main.tsx
  participant Cmdr as Commander
  participant App as Ink应用或任务

  Shell->>Main: 进程启动
  Main->>Cmdr: 解析 argv
  Cmdr->>App: 命中子命令 handler
  App-->>Shell: 输出 / 退出码
```

**关键直觉**：`main.tsx` 体量极大（社区还原口径常引用约 **4684 行** 量级，未经官方确认），它不仅是 `main()`，更是**命令注册表 + 全局副作用初始化**的聚集地。精读时宜按「子命令文件」切片，而非通读。

**教学伪代码锚点（非源码）**：

```typescript
// 教学用伪代码：展示「入口 = 注册 + 解析 + 派发」
// 真实子命令以 `claude --help` 与官方 CLI reference 为准：doctor、update、mcp、plugin、setup-token…
import { Command } from "commander";

const program = new Command();
program.command("mcp").action(runMcpServerExample); // 示意名
program.command("doctor").action(runDoctorExample); // 示意名
// default: 进入交互式 CLI
program.parse(process.argv);
```

### 非交互 / 无头模式（`-p` / `--print`）

除交互式 TUI 外，CLI 还有一个对工程化最实用的形态：`claude -p "..."`（`--print`）。它把结果打印到 stdout 后退出，同样走 **Agent 主循环与工具/权限语义**，只是没有 Ink 界面层；SDK、CI 与脚本化调用在底层大多也走这条路径。

```bash
claude -p "解释这个函数"
cat logs.txt | claude -p "总结错误"
claude -c -p "继续刚才的任务"
claude -r "<session>" "接着做这件事"
```

---

## 3.2.4 首次运行引导（onboarding）与 `/init`：都不是入口

早期材料把「初始化流程」列为入口，这里更正：**Claude Code 没有 `claude init` 这个 CLI 子命令**。与之相关的真实机制有三件事：

- **首次运行 `claude` 的 onboarding**：打开浏览器登录（Claude 订阅 / Console / 云平台等，见第 2 篇），并询问是否信任当前工作目录。
- **`/init` 斜杠命令**：在会话中运行，用于分析项目并生成 `CLAUDE.md` 初稿（属于会话内命令，不是 CLI 子命令）。
- **一次性 CLI 子命令**：`claude setup-token`（生成长时 token）、`claude update`（升级）、`claude doctor`（自检）等，执行完即退出。

```mermaid
flowchart LR
  A["首次运行 claude"] --> B["浏览器登录 / 选择账号或 API Key"]
  B --> C["信任当前工作目录"]
  C --> D["进入会话"]
  D --> E["/init 生成 CLAUDE.md（斜杠命令）"]
```

**类比**：这不是「买咖啡」（单次交易），而是「办会员卡 + 录入口味偏好」——之后每次 CLI 启动都更顺滑。它影响的是「这台机器、这个仓库、这位用户」三元组的首次契约。

---

## 3.2.5 MCP 服务模式入口

**MCP（Model Context Protocol）** 模式下，Claude Code 作为 **Server**，对外暴露能力；客户端（可能是 Cursor、自建编排器等）通过协议与之对话。官方对应的命令是 `claude mcp serve`；MCP 的传输标准为 `stdio` 与 Streamable HTTP（`http`，推荐远程），旧的 `sse` 已弃用。

```mermaid
graph LR
  CLIENT["MCP 客户端"] --> TRANS["JSON-RPC / stdio 等传输"]
  TRANS --> MCPH["MCP Handler"]
  MCPH --> CORE["核心 Agent / 工具"]
  CORE --> MCPH
  MCPH --> TRANS
  TRANS --> CLIENT
```

**价值**：把「终端里的代理」变成 **可插拔的后端服务**。同一套 `tools/` 与权限逻辑可被多种宿主复用。

**阅读延伸**：`src/services/` 下与 MCP 传输、会话相关的模块（具体文件名随版本变化，抓住 **transport / session** 关键词即可）。

---

## 3.2.6 Agent SDK 接入面

SDK 面向 **「我想在自己的脚本里驱动 Claude Code」**：

- 官方形态是 **独立的 npm 包** `@anthropic-ai/claude-agent-sdk`，而不是 `main.tsx` 里的一条 import 分支
- 内部以 **子进程** 方式调用 `claude` CLI，用流式 JSON（stream-json）收发消息
- 与 CLI 共享的是 **工具、权限与会话语义**，不是进程内模块；适合 CI、批处理、内部平台集成
- SDK 不绕过权限：权限模式、规则与 hooks 照常生效

```mermaid
flowchart TB
  subgraph host["宿主应用"]
    APP["你的 Node/TS 项目"]
  end

  subgraph sdk["Agent SDK（独立包）"]
    API["query() 等编程式 API"]
    PROC["子进程 + stream-json"]
  end

  subgraph cli["claude CLI（无头路径）"]
    LOOP["Agent 循环"]
    T["tools/"]
  end

  APP --> API
  API --> PROC
  PROC --> LOOP
  LOOP --> T
```

**类比**：CLI 是「去餐厅吃饭」；SDK 是「订外卖到你家厨房」——**菜还是同一套后厨标准**，只是取餐接口不同。

---

## 3.2.7 四入口如何「汇合」到同一核心？

无论哪条门进入，最终都希望在 **同一套**：

- **工具定义与执行管线**
- **权限与确认策略**
- **上下文与系统提示词构建**
- **流式响应解析与 tool_use**

上汇合，否则会出现「MCP 能做的事 CLI 不能做」的 **语义分叉**，维护成本爆炸。

```mermaid
graph TB
  CLI["CLI（含 -p）"]
  MCP["MCP（claude mcp serve）"]
  SDK["Agent SDK（外部宿主 → 子进程）"]
  BR["IDE Bridge / Remote"]

  CLI --> HUB["共享核心：Agent 循环"]
  MCP --> HUB
  SDK -->|子进程调用 claude| CLI
  BR --> HUB

  HUB --> CTX["上下文构建"]
  HUB --> API["模型 API"]
  HUB --> TL["工具层"]

  TL --> FS["文件系统"]
  TL --> SH["Shell"]
  TL --> GIT["Git"]
```

---

## 3.2.8 常见误解

| 误解 | 澄清 |
|------|------|
| 「MCP 是另一个 Claude Code」 | 它是 **同一核心的不同传输与宿主** |
| 「SDK 会绕过权限」 | 策略由 **配置与实现** 决定；SDK 不等于无门禁 |
| 「`claude init` 是初始化子命令」 | 没有这个子命令；`/init` 是会话内斜杠命令，首次运行只是 onboarding |
| 「源码是官方开源仓库」 | Claude Code 是闭源产品；教学用源码来自社区依据 `cli.js.map` 的重建，无官方许可 |

---

## 本节小结

- **四入口** = 四种 **接入形态**（CLI 含 `-p`、MCP Server、Agent SDK、IDE Bridge），不是四个无关程序。
- Commander 在 CLI 路径上扮演 **前台路由**；MCP/SDK 是 **侧门与货梯**（SDK 靠子进程而非进程内 import）。
- 读懂「汇合点」后，阅读 `main.tsx` 时就知道 **哪些代码是入口特化，哪些是共享心脏**。

**上一节**：[index.md](./index.md) · **下一节**：[`03-directory-structure.md`](./03-directory-structure.md)
