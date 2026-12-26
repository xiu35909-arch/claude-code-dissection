# 3.6 架构对比：Claude Code、Cursor、Copilot coding agent、Windsurf

> **产品快照：2026-12**。以下对比是截至 2026-12 的架构向观察，各产品能力、形态与计费变化很快，请以各自官方文档为准。「多层门控」「七步管道」等内部细节以本书第 7 篇为准。

## 学习目标

完成本节后，你将能够：

1. 用一张表对比 **执行环境、安全模型、扩展方式、成本结构** 四个维度
2. 用四个一句话隐喻记住：**坐旁边**（Cursor）、**远程虚拟机**（Copilot coding agent）、**本机代理 + 多层门控**（Claude Code）、**编辑器内的 Cascade 流**（Windsurf）
3. 理解「没有绝对最好，只有场景最匹配」的选型逻辑
4. 将 Windsurf 放入「编辑器原生 Agent」谱系中定位

---

## 3.6.1 四个一句话隐喻：你在哪干活？

| 工具 | 一句话隐喻 | 你的电脑角色 |
|------|------------|--------------|
| **Cursor** | 专家**坐你旁边看你操作** | 主战场；AI 深嵌编辑器 |
| **GitHub Copilot coding agent** | 专家在**另一间机房（VM）**折腾 | 你的机器更多是「遥控台」 |
| **Claude Code** | 专家**直接用你的电脑**，但要过 **多层门控**（详见第 7 篇） | 主战场；终端/Bridge 驱动 |
| **Windsurf**（Cognition 旗下） | 编辑器内的 **Cascade** 流 | 主战场；产品化工作流 |

> 截至 2026-12，Claude Code 也提供云端/沙箱会话形态（并可经 `claude remote-control` 接入），但本地终端仍是其主形态；这几类产品的执行形态因此已不是非此即彼。

```mermaid
graph TB
  subgraph local["你的笔记本"]
    CUR["Cursor IDE"]
    CC["Claude Code CLI/Bridge"]
    WIN["Windsurf（Cognition 旗下）"]
  end

  subgraph remote["云端 / 托管环境"]
    CPA["Copilot coding agent VM"]
  end

  YOU["开发者"]

  YOU --> CUR
  YOU --> CC
  YOU --> WIN
  YOU --> CPA
```

---

## 3.6.2 执行方式对比（截至 2026-12）

| 维度 | Claude Code | Cursor | Copilot coding agent | Windsurf |
|------|-------------|--------|---------------|----------|
| **主交互面** | 终端 TUI +（可选）IDE Bridge / Remote Control | IDE 内嵌面板 | 以 Agent 会话为中心（托管） | IDE 内嵌 Cascade |
| **代码访问路径** | 本机工作区直接读写 | 本机工作区（编辑器 API） | 远程克隆/沙箱（产品演进中） | 本机工作区 |
| **云端 / 沙箱形态** | 有（云会话与沙箱，2026-12） | 有（云端/后台 Agent） | 是（主要形态） | 有（演进中） |
| **适合 SSH 远程机** | 强（终端原生） | 中（依赖远程开发链路） | 强（不依赖你本机编译环境） | 中 |
| **批处理 / 脚本化** | 强（`-p` 无头模式、Agent SDK） | 中 | 中 | 弱到中 |

```mermaid
flowchart LR
  subgraph exec["执行拓扑"]
    A["本机直接副作用"]
    B["编辑器 API 中介"]
    C["远程沙箱副作用"]
  end

  CC2["Claude Code"] --> A
  CU2["Cursor"] --> B
  CP2["Copilot coding agent"] --> C
  WS2["Windsurf"] --> B
```

---

## 3.6.3 安全模型对比（重点）

**Claude Code** 常被描述为 **「直接用你电脑，但有多层门控」**：

- **权限门控**：敏感工具需显式允许或用户确认（策略可配置）
- **可见性**：动作发生在你的用户权限下——**与「方便」同源的风险**需靠 UX 与策略缓解
- **审计**：终端日志、Git 状态、部分遥测（视版本与设置）

**Cursor**：

- 深度集成编辑器与 LSP；**凭据与文件访问**通常跟随编辑器工作区信任模型
- 用户感知为「AI 在 IDE 里改」——心理距离近，但**本质仍是本机副作用**

**GitHub Copilot coding agent**：

- **隔离红利**：远程环境可限制对本地机的直接触碰
- **数据出境与代码上传**：企业合规维度需单独评估

**Windsurf**：

- 与本机工作区交互；安全故事与 **IDE 信任边界 + 产品策略** 绑定

| 安全维度 | Claude Code | Cursor | Copilot coding agent | Windsurf |
|----------|-------------|--------|---------------|----------|
| **默认信任面** | 本机用户权限 | 本机 + 插件 | 托管环境边界 | 本机 |
| **隔离强度** | 中（进程内 + 策略） | 中 | 高（相对本地） | 中 |
| **用户可感知确认** | 强（工具批准 UX） | 中到强 | 中 | 中到强 |
| **企业治理** | 依赖本地策略与网络 | 依赖 IDE 策略 | 易推「不上本地」叙事 | 依赖供应商 |

```mermaid
flowchart LR
  REQ["工具调用请求"] --> RULE["配置与策略：deny → ask → allow 规则"]
  RULE --> CHECK["工具级检查：参数校验 / Bash 命令分析 / 可选沙箱"]
  CHECK --> ASK["用户确认（ask 或未命中规则时）"]
  ASK --> RUN["执行器"]
  RULE -->|deny| DENY["拒绝 + 说明"]
```

> 说明：上图只是 **抽象的多层门控**，用来建立「不是裸 exec」的直觉；不是源码里的函数编号。完整的评估流程见第 7 篇 [7.6 七步权限评估管道](../part07-permissions/06-evaluation-pipeline.md)（教学归纳），六种权限模式见 [7.2 六种权限模式](../part07-permissions/02-six-modes.md)；本节不复述编号。

---

## 3.6.4 扩展性对比（截至 2026-12）

| 扩展机制 | Claude Code | Cursor | Copilot coding agent | Windsurf |
|----------|-------------|--------|---------------|----------|
| **MCP** | 原生服务端/客户端生态位 | 支持 MCP（宿主侧） | 视产品与版本 | 视产品与版本 |
| **插件 / Rules** | Plugins、Skills、`.claude/rules/*.md`、`CLAUDE.md` | Rules、MCP、扩展 | 生态在 GitHub 侧演进 | 规则/工作流产品化 |
| **可编程嵌入** | CLI `-p` 无头模式 + Agent SDK（独立 npm 包，子进程驱动） | 有后台/云端 Agent，可编程接口有限 | 以 GitHub 平台为中心 | 产品内工作流为主 |
| **源码可得性（非授权）** | 闭源；教学用源码来自社区依据 `cli.js.map` 的重建，**无官方许可** | 闭源 | 闭源 | 闭源 |

```mermaid
graph TB
  subgraph axis["扩展性 × 集成深度 示意（非严格坐标）"]
    CC3["Claude Code<br/>扩展高 / 集成中高"]
    CU3["Cursor<br/>集成很高"]
    CP3["Copilot coding agent<br/>托管集成"]
    WS3["Windsurf<br/>工作流集成"]
  end
```

> 上图仅为 **定性示意**；精确产品能力请以官方文档为准。

---

## 3.6.5 成本与计费心智（截至 2026-12）

计费模型随时间与套餐变化极大，本节只给 **架构视角**（具体价格以官方定价页为准，Claude Code 的订阅与 API 两套计费见第 2 篇与第 17 篇）：

| 角度 | Claude Code | Cursor | Copilot coding agent | Windsurf |
|------|-------------|--------|---------------|----------|
| **算力在哪** | 调用模型 API（你或组织的密钥/套餐） | 供应商打包 | 常与 Copilot 订阅绑定 | 供应商打包 |
| **本机成本** | CLI 进程 + 工具执行 | IDE 常驻 | 本地较轻 | IDE 常驻 |

**类比**：Claude Code 像 **自己加油的车**（API/用量可见）；部分 IDE Agent 像 **共享汽车会员**（套餐打包，单价不透明）。

---

## 3.6.6 选型决策树（零基础友好）

```mermaid
flowchart TD
  Q1["你是否主要在 SSH/服务器上开发？"]
  Q1 -->|是| A1["优先考虑 Claude Code 终端形态"]
  Q1 -->|否| Q2["你是否要最少迁移成本？"]
  Q2 -->|是| A2["Cursor / Windsurf 类 IDE 原生"]
  Q2 -->|否| Q3["你是否强需求隔离执行？"]
  Q3 -->|是| A3["评估 Copilot coding agent 类托管"]
  Q3 -->|否| A4["评估 Claude Code + 权限策略"]
```

---

## 3.6.7 综合对比总表（截至 2026-12）

| 项目 | Claude Code | Cursor | GitHub Copilot coding agent | Windsurf（Cognition 旗下） |
|------|-------------|--------|----------------------|----------|
| **执行拓扑** | 本机终端/Bridge（另有云端/沙箱形态） | 本机 IDE（另有云端/后台 Agent） | 托管为主 | 本机 IDE |
| **交互范式** | 对话式 Agent + 工具 | 编辑中辅助 + Agent | Agent 任务流 | Cascade 工作流 |
| **安全直觉** | 本机权限 + 显式门控 | 本机 IDE 信任边界 | 远程沙箱隔离 | 本机 IDE 信任边界 |
| **扩展** | MCP、Plugin、Skill、Agent SDK | MCP、Rules | GitHub 生态 | 产品内工作流 |
| **源码可得性（非授权）** | 闭源；教学用重建快照，无官方许可 | 闭源 | 闭源 | 闭源 |
| **典型人群** | 多仓库、脚本化、终端派 | 前端/全栈日常 IDE 用户 | GitHub 中心化团队 | 追求 IDE 一体化体验 |

---

## 3.6.8 Windsurf 补充：「编辑器原生 Agent」谱系

Windsurf 已于 2025-07 被 Cognition 收购（产品仍保留 Cascade 品牌，截至 2026-12）。它通常被放在 **深度 IDE 集成** 象限：强调 **工作流一体化**（编辑、索引、Agent 面板、文档跳转）。与 Claude Code 的 **终端优先** 形成互补：

| 维度 | Windsurf | Claude Code |
|------|----------|-------------|
| **主战场** | 编辑器内 | 终端 +（可选）Bridge |
| **心智入口** | Cascade / 面板 | CLI / SDK |
| **脚本化自动化** | 相对弱 | SDK 强 |

```mermaid
graph LR
  WS["Windsurf"] --> IDE1["IDE 内核能力"]
  CC4["Claude Code"] --> TERM["终端与工具链"]
  IDE1 --> USER["开发者"]
  TERM --> USER
```

---

## 3.6.9 企业场景下的四条「治理问题」

| 治理问题 | Claude Code | Cursor | Copilot coding agent | Windsurf |
|----------|-------------|--------|---------------|----------|
| **代码是否离开本机** | 取决于 API 与配置 | 取决于供应商与模式 | 常见上传至托管侧 | 取决于供应商 |
| **审计日志** | CLI + 服务可组合 | IDE 生态 | 平台侧为主 | 平台侧为主 |
| **最小权限** | 工具级策略 | 工作区信任 | 沙箱边界 | 工作区信任 |
| **源码可得性（非授权）** | 闭源；教学用重建快照，无官方许可 | 闭源 | 闭源 | 闭源 |

> 表格为 **架构向提问清单**，不是合规结论；真实采购需法务与信息安全评估。

---

## 3.6.10 迁移成本：团队已经在用 X，怎么办？

```mermaid
flowchart TD
  M0["现状：团队主力工具 X"] --> M1["识别最大痛点"]
  M1 --> P1["需要终端 SSH"]
  M1 --> P2["需要 IDE 深度"]
  M1 --> P3["需要托管隔离"]

  P1 --> S1["评估 Claude Code"]
  P2 --> S2["评估 Cursor/Windsurf"]
  P3 --> S3["评估 Copilot coding agent"]
```

**建议**：先做 **2 周试点**，用同一批任务（重构、修 bug、写测试）记录 **完成时间、返工次数、事故数**，再谈「信仰」。

---

## 3.6.11 第二幅对比心智图：「谁握着鼠标？」

```mermaid
graph TB
  subgraph cursorLike["IDE Agent"]
    U1["人"] --> IDEH["IDE 事件循环"]
    IDEH --> AI1["AI 建议/改写"]
  end

  subgraph ccLike["终端 Agent"]
    U2["人"] --> CLIH["CLI 会话"]
    CLIH --> AI2["AI 工具执行"]
    AI2 --> FS2["本机文件/Shell"]
  end
```

**读图**：不是「谁更 AI」，而是 **交互循环绑定在哪种系统调用接口上**。

---

## 3.6.12 本篇自检清单

- [ ] 我能用 **1 句话**区分 Cursor 与 Claude Code 的 **执行面**  
- [ ] 我能解释 **托管 Agent** 的安全 **红利与代价**  
- [ ] 我知道 **Windsurf** 在表格中处于 **IDE 原生** 位置，而非终端工具  

完成以上三点，对比篇即可 **过关**。

---

## 本节小结

- **执行环境**决定风险轮廓：**本机直连** vs **远程托管** 没有绝对优劣；截至 2026-12，两者也开始互相渗透（各自都有云端/沙箱形态）。
- Claude Code 的差异点 = **终端原生 + 可编程 SDK + MCP + 显式工具权限链**。
- 对比表应随产品发布更新；架构维度比「功能 checkbox」更耐久。

**上一节**：[05-tech-stack.md](./05-tech-stack.md) · **下一节**：[`07-startup.md`](./07-startup.md)
