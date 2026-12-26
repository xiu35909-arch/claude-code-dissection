# 3.7 启动流程详解：从进程诞生到 Agent 主循环

## 学习目标

完成本节后，你将能够：

1. 按时间顺序复述 **Commander 解析 → 环境预取 → 核心初始化 → 主循环** 四阶段
2. 解释为何 **CPU/内存/OS/Git** 等信息适合 **并行预取**（降低首屏与首 token 前阻塞）
3. 在时序图中标出 **可与 UI 渲染重叠** 的阶段
4. 对接 `08-main-entry.md` 中 `main.tsx` 的分段阅读策略

---

## 3.7.1 生活类比：餐厅开店流程

早上开店时，优秀店长会 **同时** 做几件事：检查水电表（**系统信息**）、确认今日进货单（**Git/项目状态**）、打开收银机（**配置加载**）、布置门面（**首屏 UI**）。**串行**每件事会让第一位顾客等太久；**并行 + 关键路径合并**才是体验。

---

## 3.7.2 启动阶段总览

> 下表是**教学分期**（推断自可观察行为与社区还原，非源码逐行）；对应源码入口见 [08-main-entry.md](./08-main-entry.md)。

| 阶段 | 主要工作 | 用户可感知 |
|------|----------|------------|
| **P0 进程启动** | 运行时装载 `main.tsx` 依赖图（2026-12 官方为原生二进制；v2.1.88 快照的 npm 包为 Node 执行 `cli.js`） | 极短延迟 |
| **P1 Commander** | `argv` 解析、命中子命令、全局 option | `--help` 秒回 |
| **P2 并行预取** | CPU/内存/OS、Git 状态、环境探测 | 缩短「可输入」时间 |
| **P3 核心装配** | services 挂载、日志 sink、特性开关、认证状态 | 错误或 banner |
| **P4 Agent/UI** | Ink 根组件挂载、会话恢复、进入主循环 | 交互就绪 |

```mermaid
flowchart TB
  P0["P0 进程启动"]
  P1["P1 Commander 路由"]
  P2["P2 并行预取"]
  P3["P3 核心装配"]
  P4["P4 UI + Agent 主循环"]

  P0 --> P1
  P1 --> P2
  P2 --> P3
  P3 --> P4
```

---

## 3.7.3 时序图：启动路径（默认交互模式，教学版）

> 下图参与者与消息顺序均为**教学示意**（推断自可观察的启动行为与社区还原，未经官方确认），不是源码逐行时序。

```mermaid
sequenceDiagram
  participant OS as 操作系统
  participant RT as 运行时（原生二进制 / Node）
  participant Main as main.tsx
  participant Cmd as Commander
  participant PF as Prefetch池
  participant Svc as services
  participant UI as Ink应用
  participant AG as Agent循环

  OS->>RT: 创建进程
  RT->>Main: 执行入口模块
  Main->>Cmd: parse argv
  Cmd-->>Main: 命中默认/子命令
  par 并行预取
    Main->>PF: 请求系统信息
    Main->>PF: 请求 Git 状态
    Main->>PF: 环境探测
  end
  PF-->>Main: 聚合结果
  Main->>Svc: 初始化日志/配置/flags
  Svc-->>Main: ready
  Main->>UI: render 根组件
  UI-->>Main: 首屏完成
  Main->>AG: 启动会话循环
  AG-->>UI: 流式输出
```

---

## 3.7.4 为何「并行预取」值得单独强调？

1. **Git 状态**（分支、脏文件、最近提交）常被注入 **系统提示词或上下文卡片**——早拿到早装配。
2. **OS/CPU/内存** 可能用于 **遥测分层、特性开关、错误诊断**（`doctor` 类命令也复用）。
3. **预取失败不应阻塞启动**：应有 **降级**（空值 + 稍后重试），否则 SSH 弱网环境体验崩。
4. **预取与首帧是否可以重叠**：属实现细节、未经证实，本节不画具体时序；设计上「先给出可交互首屏、结果到达后再补齐上下文条」是启动优化的常见位置（见 3.7.9）。

```mermaid
flowchart LR
  subgraph parallel["Promise.all 风格预取"]
    A["sysinfo"]
    B["gitStatus"]
    C["envProbe"]
  end

  MERGE["merge 到 bootstrap context"]
  A --> MERGE
  B --> MERGE
  C --> MERGE
```

**教学伪代码（非源码）**：

```typescript
// 教学用：表达「并行 + 容错」意图
async function prefetchBootstrapContext(cwd: string) {
  const [sys, git, env] = await Promise.all([
    safe(() => readSystemSummary()),
    safe(() => readGitSummary(cwd)),
    safe(() => probeEnvironment()),
  ]);
  return { sys, git, env, partialFailures: ... };
}
```

---

## 3.7.5 Commander 子命令的「早退」路径

并非所有启动都进入 Agent 主循环：

| 子命令类型 | 典型行为 | 是否进入 TUI |
|------------|----------|----------------|
| `--version` / `--help` | 打印后 `exit(0)` | 否 |
| `doctor` | 打印只读的安装与配置诊断后退出 | 否 |
| `mcp`（如 `claude mcp serve`） | 进入 MCP 服务模式 | 否（另一主循环） |
| `update` / `setup-token` / `plugin` / `auth` 等 | 执行管理动作后退出 | 否 |
| 默认（`claude` 或 `claude -p "..."`） | 交互式 CLI / 无头一次性任务 | 交互式是；`-p` 否 |

```mermaid
flowchart TB
  START["argv"] --> CMD{"子命令?"}
  CMD -->|help/version| EXIT1["立即退出"]
  CMD -->|doctor| DOC["自检后退出"]
  CMD -->|mcp| MCP["MCP 服务循环"]
  CMD -->|update / setup-token / plugin 等| EARLY["管理类早退子命令"]
  CMD -->|default| TUI["Ink + Agent"]
```

> 注意：没有 `claude init` 子命令；`/init` 是会话内斜杠命令（生成 `CLAUDE.md`），首次运行 `claude` 的登录/信任目录引导只是 onboarding（见 [02-four-entries.md](./02-four-entries.md) 3.2.4）。

---

## 3.7.6 初始化顺序：小心「循环依赖」

以下是**通用工程建议**，不代表本项目逐一如此实现：大型 `main.tsx` 的常见风险是 **import 副作用顺序** 导致难以调试的循环依赖。常见对策：

- **analytics / 日志** 模块 **延迟 attach sink**（零依赖 + 启动晚期接线的模式见 3.9.6；具体实现以源码为准）
- **重型单例** 延迟到 **已知子命令路径** 再加载
- **动态 import** 按子命令路径切分重型模块（如 MCP 服务路径）

```mermaid
graph TB
  L["轻量模块：类型/常量"]
  M["中等：Commander 注册表"]
  H["重量：Ink/模型客户端"]

  L --> M
  M --> H
```

---

## 3.7.7 与「数据流篇」的衔接点

启动结束时，预取得到的 `bootstrap context` 会在上下文装配阶段被合并（教学示意，对应 3.4.4 的四来源表）：

```mermaid
flowchart LR
  BOOT["bootstrap context"] --> CTX["ContextBuilder"]
  CTX --> SYS["system prompt 拼接"]
  SYS --> API["首次模型请求"]
```

---

## 3.7.8 故障排查清单（零基础）

| 现象 | 可能阶段 | 排查方向 |
|------|----------|----------|
| 卡在首屏很久 | P2 预取 | Git 超大仓库、网络卷延迟 |
| 一启动就报错退出 | P3 服务 | 认证、配置路径、权限 |
| UI 花屏/闪烁 | P4 Ink | 终端兼容、TERM、字体宽度 |
| 子命令找不到 | P1 Commander | argv、别名、安装版本 |

---

## 3.7.9 预取与 UI 是否重叠：一个实现细节

早期版本曾在此画过「先挂载骨架屏 → 再 hydrate 上下文条」的时序图，但该流程没有任何可核实的出处，属于对实现细节的推测，这里不再画具体时序，以免误导。

可以保留的只是**设计取向**：如果实现允许，让 **首帧渲染** 与 **部分预取** 重叠，是缩短「可输入时间」的常见优化方向；是否重叠、重叠多少，属于 **实现细节**，以源码与实测为准（对照第 17 篇的并行预取讨论）。

---

## 本节小结

- 启动 = **路由（Commander）** + **情报（并行预取）** + **装配（services）** + **呈现与循环（Ink + Agent）**。
- **并行预取**是操作系统式软件常见的 **hide latency** 技巧。
- 阅读 `main.tsx` 时，用 **子命令** 与 **import 深度** 两轴切片，避免淹没在单行文件中。

**上一节**：[06-comparison.md](./06-comparison.md) · **下一节**：[`08-main-entry.md`](./08-main-entry.md)
