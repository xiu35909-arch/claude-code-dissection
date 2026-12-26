# 3.9 模块依赖关系：从「依赖图」理解演进边界

## 学习目标

完成本节后，你将能够：

1. 读出 **核心模块依赖图** 的主干方向（UI → 编排 → 服务 → 工具）
2. 解释为何要 **隔离 analytics、配置、错误处理** 以避免循环依赖
3. 将社区还原口径的 **60+ npm 依赖**（待核验）按职能 **分桶**（CLI、React、网络、协议、工具库）
4. 识别 **「内部实现」**（如定制 Ink 渲染层）与外部 npm 的边界

---

## 3.9.1 生活类比：城市供水管网

应用模块像建筑，**依赖**像水管。**循环依赖**等于 **A 楼用水要经过 B 楼，B 又要经过 A**——一旦爆管，全城停水。工程上通过 **水厂（services）**、**分区阀门（接口层）** 把网拓扑变成 **有向无环图（DAG）** 倾向。

---

## 3.9.2 核心内部模块依赖图（概念 DAG）

```mermaid
flowchart TB
  subgraph presentation["呈现层"]
    CMP["components/"]
    INKDIR["定制渲染层（社区还原）"]
  end

  subgraph app["应用层"]
    CMD["commands/"]
    COO["coordinator/"]
    AST["assistant/"]
  end

  subgraph domain["领域层"]
    TLS["tools/"]
    PLG["plugins/"]
    SKL["skills/"]
  end

  subgraph infra["基础设施层"]
    SVC["services/"]
    UTL["utils/"]
    BR["bridge/"]
  end

  CMD --> CMP
  CMD --> COO
  COO --> TLS
  COO --> AST
  TLS --> SVC
  TLS --> UTL
  CMP --> INKDIR
  BR --> SVC
  PLG --> TLS
  SKL --> TLS
```

**读图规则**：**自上而下**通常更安全；**底向上**引用呈现层 = 红色警报（多数情况下应避免）。

---

## 3.9.3 第二幅图：Agent 回合内的「动态依赖」

静态 import 图之外，**运行时**还有 **每轮对话** 的数据依赖：

```mermaid
sequenceDiagram
  participant UI as components
  participant OR as coordinator
  participant API as model client
  participant TL as tools
  participant SVC as services

  UI->>OR: user message
  OR->>SVC: auth/config/flags
  OR->>API: request
  API->>TL: tool_calls
  TL->>SVC: optional network
  TL-->>OR: tool_result
  OR->>UI: stream + state
```

---

## 3.9.4 npm 依赖分桶（社区还原口径「60+ 包」，待核验）

> 社区对 v2.1.88 快照的还原提到约 60+ 个 npm 依赖，但**重建快照缺 `package.json`**（见 1.2），下表的分桶与包名多为**推断候选**，不应当作已核实清单。拿到 `package.json` 后可用 `bun pm ls` 或解析 lockfile 复核。

| 分桶 | 候选/推断包（未核实） | 在 Claude Code 中的角色 |
|------|----------------|-------------------------|
| **CLI 与进程** | `commander`、`which`、`execa` 等（候选） | 参数路由、子进程 |
| **React 生态** | `react`、`react-reconciler`（候选） | 终端组件 |
| **终端与样式** | `chalk`、`ansi-*`、`wrap-ansi` 等（候选） | 输出与测量 |
| **网络与 API** | `ws` 等（候选） | 模型与远程服务 |
| **协议与数据** | `zod` 等（候选） | 校验与序列化 |
| **Git 与 diff** | 自研或第三方库（未核实） | 仓库操作与展示 |
| **测试与构建** | `vitest` / `eslint` 等 devDeps（候选） | 质量保障 |

```mermaid
graph LR
  subgraph ext["外部 npm"]
    E1["CLI"]
    E2["React"]
    E3["Net"]
    E4["Util"]
  end

  subgraph src["src/ 内部模块"]
    CORE["业务核心"]
  end

  E1 --> CORE
  E2 --> CORE
  E3 --> CORE
  E4 --> CORE
```

**学习策略**：不要背 60 个包名；遇到报错再 **定位到桶**，查文档效率更高。

---

## 3.9.5 关键内部实现：定制的终端渲染层

| 类别 | 位置 | 备注 |
|------|------|------|
| **定制终端渲染** | 社区还原中的 `ink/` 目录（示例路径，未经官方确认，以实际还原目录为准） | 与 npm `ink` 不等价，见第 11 篇的证据边界 |
| **布局** | Yoga TS 相关绑定（社区还原） | 与 `components/` 协同 |
| **Bridge 协议** | `bridge/` TS 模块 | IDE 通信与 Remote Control 相关（社区还原） |

```mermaid
flowchart TB
  NPM["npm: react"] --> INK["内部 ink reconciler"]
  INK --> YOGA["Yoga TS"]
  YOGA --> CMP2["src/components"]
```

---

## 3.9.6 循环依赖治理：案例式理解

### analytics 零依赖模式（概念）

```typescript
// 教学示意（非源码）：analytics 模块不 import 其他业务模块，
// 通过 attachSink 在启动晚期接线——一种通用的循环依赖治理模式

let sink: Sink | null = null;

export function attachAnalyticsSink(s: Sink) {
  sink = s;
  flushQueue();
}

export function logEvent(name: string, meta: object) {
  if (!sink) enqueue(name, meta);
  else sink.send(name, meta);
}
```

```mermaid
flowchart LR
  ANY["任意模块"] --> ANA["analytics"]
  ANA -.->|"不反向 import"| ANY
  BOOT["bootstrap"] --> ANA
  BOOT --> SINK["attach sink"]
```

**类比**：**单向门**——谁都能投递事件，但 analytics **不回调**业务。

---

## 3.9.7 `tools/` 对 `services/` 的依赖原则

| 允许 | 谨慎 | 避免 |
|------|------|------|
| 读配置、日志 | 重量级单例 | 工具 import UI 组件 |
| 调用网络客户端 | 隐式全局可变状态 | 工具间横向 import 成网 |

---

## 3.9.8 `bridge/` 依赖特点（据社区还原）

- **强依赖** `services/`（会话、配置、日志）
- **弱耦合** `components/`（消息驱动 UI 更新，而非直接 new 组件）
- 与 **远程模式**、**IDE 能力协商** 交叉

```mermaid
graph TB
  IDE["IDE 进程"] --> BRG["bridge transport"]
  BRG --> SESS["session runner"]
  SESS --> COO2["coordinator"]
  COO2 --> TLS2["tools"]
```

---

## 3.9.9 依赖健康度自检清单

| 问题 | 工具建议 |
|------|----------|
| 谁引用了谁？ | `madge`、`skott`、或 ripgrep `from \"../` |
| 循环依赖？ | `madge --circular` |
| 包体积异常？ | `bun pm` / bundle 分析（若适用） |
| 重复依赖？ | `npm ls` / lockfile 审查 |

---

## 3.9.10 与「技术栈篇」的交叉对照

| 栈层 | 主要外部依赖 | 主要内部模块 |
|------|----------------|----------------|
| CLI | Commander | `main.tsx`、`commands/` |
| UI | React + 定制 Ink 渲染层（社区还原） | `components/`、定制渲染层 |
| 模型 | HTTP 客户端库 | `services/` 内客户端封装 |
| 工具 | 各类 util | `tools/` |

---

## 3.9.11 小结图：依赖 = 约束未来的力

```mermaid
flowchart TB
  D["依赖边"] --> F["功能复用"]
  D --> R["重构成本"]
  D --> S["安全边界"]
  F --> T["团队速度"]
  R --> T
  S --> T
```

---

## 本节小结

- **内部依赖图**以 **services/tools/coordinator** 为枢纽；**外部 npm** 以 **分桶**理解即可。
- **防循环**是大型 TS 项目的隐形架构；analytics 模式是经典教科书案例。
- 社区重建仓库请始终以 **lockfile + madge** 为准（若缺 lockfile，以 `package.json` 与实测为准），文档只提供 **导航语义**。

**上一节**：[08-main-entry.md](./08-main-entry.md) · **下一节**：[`10-philosophy.md`](./10-philosophy.md)
