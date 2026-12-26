# 第 6 篇：工具系统 · 6.1 内置工具全景

> **版本与来源**：本部分架构描述基于 2026-03 公开流传的 Claude Code v2.1.88 快照的社区还原与分析，未经 Anthropic 官方确认；涉及产品行为处已按 2026-12 官方文档核对（https://code.claude.com/docs）。本书为非官方独立读本。

> **导航**：本部分共 12 节。本节为总览；后续各节深入接口、治理流水线、各类工具与工程实践。

> **口径说明**：2026-12 官方 `tools-reference` 列出的内置工具为 **50+ 个**，实际集合随提供商、平台、设置与模型变化；社区对 v2.1.88 快照的统计口径约为 **40+ 个**（旧版常引的「42」即属此类社区口径，不同版本约 40–60 不等）。下文用「几十个」指代这一量级，不把任何一个数字当作硬口径。

---

## 学习目标

完成本节学习后，你应该能够：

1. **枚举** Claude Code 的内置工具族，并按「文件 / 搜索与代码智能 / 执行 / 子代理与任务 / 规划与交互 / 外部与 MCP」归类。
2. **解释** 每类工具在对话中的典型职责，以及为何需要如此拆分（权限、安全、Token 效率）。
3. **对照** 官方工具名（如 `Read`、`Edit`、`Bash`、`Agent`），在文档、权限规则与 Hook matcher 中快速定位能力边界。
4. **预判** 哪些操作会触发权限提示、子进程或网络 I/O，从而在架构设计时预留 Hook 与审计点。
5. **区分** 哪些结论是官方可查的工具行为，哪些只是社区对 v2.1.88 快照的还原细节。

---

## 生活类比：工具箱与专柜

把 Claude Code 的**工具系统**想象成一家**大型五金超市**：

- **文件类**像「档案柜 + 订书机」：只能动你授权范围内的纸张（工作区），改错可版本管理回滚。
- **搜索类**像「索引员 + 放大镜」：不直接改货，只告诉你东西在哪、长什么样。
- **执行类**像「车间里的机床」：能切能焊，但必须戴护目镜（权限与沙箱），误操作代价高。
- **外部类**像「电话与快递」：连到外界（网页、搜索 API、MCP 服务），需要额外信任与配额。

数十个工具不是几十把一模一样的锤子，而是**分工明确的专柜**——柜员（运行时）按流程取货、登记、再交给顾客（模型）结构化结果。

---

## 内置工具域总表（社区口径约 40+；2026-12 官方 50+）

下表按**功能域**归纳内置能力。工具名以 2026-12 官方文档为准。注意：`Glob` 与 `Grep` 在 2026-12 的 macOS / Linux / WSL 默认不提供（Claude 改用 Bash 里的 `find`/`grep` 搜索），在 v2.1.88 快照时期则存在；Windows 默认工具集仍包含二者。

| 功能域 | 代表工具（官方名） | 主要职责 | 典型风险 |
|--------|---------------------|----------|----------|
| **文件** | `Read`、`Edit`、`Write`、`NotebookEdit` | 读文件、精确替换、整文件写、改笔记本单元格 | 覆盖写、路径穿越 |
| **搜索与代码智能** | `Glob`、`Grep`、`LSP`、`ToolSearch` | 路径匹配、内容检索、语言服务、发现延迟工具 | 大仓库扫描耗 Token |
| **执行** | `Bash`、`PowerShell`、`REPL`、`Monitor` | Shell / PowerShell 命令、Code Mode 下运行 JS、后台监视 | 任意命令、数据外泄 |
| **子代理与任务** | `Agent`、`SendMessage`、`TaskCreate`/`TaskGet`/`TaskList`/`TaskUpdate`/`TaskStop`、`TodoWrite`、`Workflow` | 派生子代理、任务清单、后台工作流 | 递归与费用失控、权限扩大 |
| **规划与交互** | `AskUserQuestion`、`EnterPlanMode`、`ExitPlanMode`、`Skill`、`EnterWorktree`/`ExitWorktree` | 澄清需求、计划审批、执行技能、隔离工作树 | 审批绕过、误触技能 |
| **外部与 MCP** | `WebFetch`、`WebSearch`、`ReadMcpResourceTool`、`ListMcpResourcesTool`、`WaitForMcpServers`、`McpEvents` | 抓网页、搜索、读取 MCP 资源与事件 | SSRF、提示注入、隐私 |
| **会话与协作** | `CronCreate`/`CronDelete`/`CronList`、`Artifact`、`PushNotification`、`ReportFindings`、`EndConversation` 等 | 定时提示、发布 artifact、通知、汇报发现 | 外发与持久化副作用 |

> **说明**：`MCP` 本身不是单个工具，而是通过 `mcp__<server>__<tool>` 动态注册的一组工具（见 6.9）。

### 真实名与旧名对照

| 官方工具名（2026-12） | v2.1.88 快照 / 旧书中的写法 | 说明 |
|---|---|---|
| `Read` | `FileRead` | v2.1.88 源码内部常量名常写作 FileRead；当前 CLI 工具名为 Read |
| `Edit` | `FileEdit` | 同上 |
| `Write` | `FileWrite` | 新建或整文件覆盖 |
| `Agent` | `Task` | 启动子代理；旧称 Task |
| `ToolSearch` | `ToolSearchTool` | 延迟工具发现 |
| `ReadMcpResourceTool` | `ReadMcpResource` | 读取 MCP 资源；另有 `ListMcpResourcesTool` |

> 下文代码示例、Hook matcher 与权限规则统一使用**官方工具名**；确需抽象之处会显式标注「示意名」。

---

## 内置工具一览（2026-12 官方口径，50+）

下表按官方 `tools-reference` 列出内置工具及其一句话职责。**具体工具集随提供商、平台、设置与模型变化**，下表不是固定清单；`SendFeedback`（2026-12-07 移除）与 `TaskOutput`（v2.1.277 移除）已从当前清单删除，不再列出。

| 域 | 工具（官方名） | 一句话职责 |
|----|----------------|------------|
| 文件 | `Read` | 读取文件内容（文本、图片、PDF、notebook 单元格） |
| 文件 | `Edit` | 精确字符串替换（先读后写、唯一匹配） |
| 文件 | `Write` | 新建文件或整文件覆盖 |
| 文件 | `NotebookEdit` | 按 `cell_id` 修改 `.ipynb` 单元格（replace / insert / delete） |
| 搜索 | `Glob` | 路径模式匹配（2026-12 macOS/Linux/WSL 默认不提供） |
| 搜索 | `Grep` | 基于 ripgrep 的内容检索（同上） |
| 搜索 | `LSP` | 通过语言服务器做跳定义、找引用、类型信息等代码智能 |
| 搜索 | `ToolSearch` | 启用 tool search 时搜索并加载延迟工具 |
| 执行 | `Bash` | 在当前环境执行 shell 命令 |
| 执行 | `PowerShell` | 原生执行 PowerShell（Windows 默认启用，其它平台 opt-in） |
| 执行 | `REPL` | 在 Code Mode 下运行 Claude 写的 JavaScript（仅 Code Mode 开启时） |
| 执行 | `Monitor` | 后台运行命令或连接 WebSocket，把事件回传给 Claude |
| 子代理与任务 | `Agent` | 启动子代理（旧称 Task）；agent teams 下可启动 teammate |
| 子代理与任务 | `SendMessage` | 给队友、子代理或其它会话发消息；也用于恢复子代理 |
| 子代理与任务 | `ListAgents` | 列出可用 `SendMessage` 联系的 agent 与会话 |
| 子代理与任务 | `TaskCreate` / `TaskGet` / `TaskList` / `TaskUpdate` | 任务清单的增查改列 |
| 子代理与任务 | `TaskStop` | 停止运行中的后台任务 |
| 子代理与任务 | `TodoWrite` | 旧式会话任务清单（默认由 Task 系列取代） |
| 子代理与任务 | `Workflow` | 运行动态工作流：脚本编排多个后台子代理并汇总结果 |
| 规划与交互 | `AskUserQuestion` | 以多选题澄清需求或歧义 |
| 规划与交互 | `EnterPlanMode` / `ExitPlanMode` | 进入计划模式；提交计划请求批准并退出 |
| 规划与交互 | `EnterWorktree` / `ExitWorktree` | 创建/进入隔离 git worktree；退出并保留或移除 |
| 规划与交互 | `Skill` | 执行一个技能（skill） |
| 外部与 MCP | `WebFetch` | 抓取指定 URL，把页面转 Markdown 后按 `prompt` 提炼回答 |
| 外部与 MCP | `WebSearch` | 调用 Anthropic 的搜索后端返回标题与 URL（不抓正文） |
| 外部与 MCP | `ReadMcpResourceTool` | 按 URI 读取 MCP 资源 |
| 外部与 MCP | `ListMcpResourcesTool` | 列出已连接 MCP 服务器暴露的资源 |
| 外部与 MCP | `WaitForMcpServers` | 等待仍在连接的 MCP 服务器（tool search 关闭时出现） |
| 外部与 MCP | `McpEvents` | 列出并订阅 MCP 服务器提供的事件 |
| 会话与协作 | `CronCreate` / `CronDelete` / `CronList` | 会话级定时/一次性任务的管理 |
| 会话与协作 | `ScheduleWakeup` | 为自定节奏的 `/loop` 安排下一次唤醒 |
| 会话与协作 | `Artifact` | 把 HTML 文件发布为 claude.ai artifact（需相应订阅） |
| 会话与协作 | `PushNotification` | 从本地会话发送桌面/手机通知 |
| 会话与协作 | `ReportFindings` | 以结构化列表汇报代码评审发现 |
| 会话与协作 | `EndConversation` | 在滥用或用户明确要求时结束会话 |
| 会话与协作 | `CodeHost` | 在 GitLab / Azure DevOps 等平台提交评论、重跑检查（`/ship`、`/steward` watch 中） |
| 会话与协作 | `RemoteTrigger` | 管理 claude.ai 上的云端定时任务（routines） |
| 会话与协作 | `SendUserFile` | 把会话生成的文件送回 Claude app |
| 会话与协作 | `ShareOnboardingGuide` | 上传 `ONBOARDING.md` 并返回分享链接 |
| 会话与协作 | `SubagentHandback` | 把子代理的最终报告交付给接收方（auto 模式下提供） |
| 插件与技能目录 | `ListPlugins` / `SearchPlugins` / `SuggestPluginInstall` | 列出、搜索、建议 claude.ai 插件 |
| 插件与技能目录 | `ListSkills` / `SearchSkills` / `SuggestSkills` / `propose_skills` | 列出、搜索、建议 claude.ai 技能 |

> **版本口径**：v2.1.88 社区快照的工具注册表里没有上表后段这些云会话/协作类工具，数量约 40+；这也是「42 个工具」一类说法与当前官方 50+ 的差异来源。

---

## Mermaid：工具全景与数据流

下列流程图展示**用户意图 → 模型选工具 → 治理层 → 工具实现 → 结构化回传**的粗粒度关系（节点 ID 无空格，标签用引号包裹中文）。

```mermaid
flowchart LR
  subgraph userLayer["用户层"]
    U["用户消息"]
  end
  subgraph modelLayer["模型层"]
    M["工具选择与参数"]
  end
  subgraph govLayer["治理层"]
    P["解析与校验"]
    H["Pre与Post Hook"]
    A["权限决策"]
  end
  subgraph toolLayer["工具层"]
    F["文件族"]
    S["搜索族"]
    E["执行族"]
    X["外部族"]
  end
  U --> M
  M --> P
  P --> H
  H --> A
  A --> F
  A --> S
  A --> E
  A --> X
  F --> H
  S --> H
  E --> H
  X --> H
```

---

## 教学示意（非源码）：工具注册伪代码

下列伪代码展示「工具名 → 实现 → Schema」的常见组织方式，便于你在阅读社区还原材料时对照；**它不是泄露源码的摘录**。

```typescript
// 教学示意（非源码）：工具注册表（Registry）
type ToolName =
  | "Read"
  | "Edit"
  | "Write"
  | "Bash"
  | "Glob"
  | "Grep"
  | "WebFetch"
  | "Agent"
  | `mcp__${string}__${string}`;

interface ToolDefinition<I, O> {
  name: ToolName;
  description: string;
  inputSchema: ZodSchema<I>;
  outputSchema?: ZodSchema<O>; // 可选：并非所有实现都做输出校验
  isReadOnly: boolean;
  isConcurrencySafe: boolean;
  validateInput?(input: I, ctx: unknown): Promise<{ ok: boolean; reason?: string }>;
  call(input: I, ctx: unknown): Promise<O>;
}

const registry = new Map<ToolName, ToolDefinition<unknown, unknown>>();

function registerTool<I, O>(def: ToolDefinition<I, O>) {
  registry.set(def.name, def as ToolDefinition<unknown, unknown>);
}
```

要点：

- **名称**既是模型可见的 capability，也常作为遥测与权限策略的键（权限规则与 Hook matcher 都用官方短名）。
- **Schema**在运行前约束参数，减少「胡编字段」导致的失败。
- **布尔标记**参与 fail-closed 默认值（详见 6.10）。
- `description` 与 `prompt` 负责「教模型何时用、怎么用」，是工具选择质量的关键。

---

## 与后续章节的映射

| 本节概念 | 深入章节 |
|----------|----------|
| Zod 与 Tool 接口 | [6.2 工具接口设计](./02-tool-interface.md) |
| 解析→Hook→权限 | [6.3 治理流水线（核心 11 步 + 3 类扩展）](./03-governance-pipeline.md) |
| Bash / Shell | [6.4 BashTool](./04-bash-tool.md) |
| 先读后写 | [6.5 Read / Edit / Write / NotebookEdit](./05-file-tools.md) |
| Glob / Grep / LSP | [6.6 搜索工具族](./06-search-tools.md) |
| 子代理 | [6.7 Agent 工具（旧称 Task）](./07-agent-tool.md) |
| Web | [6.8 外部工具](./08-external-tools.md) |
| MCP | [6.9 MCP 集成](./09-mcp-tools.md) |
| 默认不安全 | [6.10 Fail-closed](./10-fail-closed.md) |
| ToolSearch / prompt.ts | [6.11 延迟加载](./11-lazy-loading.md) |
| 自建工具 | [6.12 实践](./12-practice.md) |

---

## 小结

- **几十个内置工具**（2026-12 官方 50+；v2.1.88 社区口径约 40+）可按 **文件 / 搜索与代码智能 / 执行 / 子代理与任务 / 规划与交互 / 外部与 MCP** 理解，核心是**权限、安全与 Token 经济**的平衡。
- **总图**帮助你把「模型选工具」放到「治理流水线」之下，避免把工具当成裸 API。
- 下一节将聚焦 **Tool 接口与 Zod Schema**，说明输入输出如何成为**可校验的契约**。

---

## 自测题

1. 为何「执行类」与「文件类」通常要分开治理？
2. `ToolSearch` 更靠近「搜索」还是「元工具」？它解决什么问题？
3. MCP 工具命名空间化（如 `mcp__...`）对权限策略有什么好处？
4. 为什么本书约定在权限规则与 Hook matcher 中使用 `Read` / `Edit`，而不是 `FileRead` / `FileEdit`？

---

## 术语速查

| 术语 | 解释 |
|------|------|
| Tool | 模型可调用的原子能力，含 schema 与实现 |
| Schema | 用 Zod/JSON Schema 描述的入参出参契约 |
| Hook | Pre/Post 注入点，可拒绝、改写同一工具入参或审计 |
| Fail-closed | 信息不足时选更保守默认（如非并发安全） |
| 延迟加载 | 把工具的完整定义推迟到需要时再载入上下文（见 6.11） |
| MCP | 第三方工具与资源的插件协议 |

---

## 常见问题（FAQ）

**问：为什么工具数量在不同资料里对不上（42 / 40+ / 50+）？**  
答：口径不同。42 是社区对 v2.1.88 快照的工具数口径（不同版本约 40–60 不等）；2026-12 官方 `tools-reference` 列出 50+ 个，且随提供商、平台与会话类型增减。**架构方法**比精确个数重要。

**问：为何执行类工具特别少但风险最高？**  
答：Shell/子进程/子代理的 **blast radius** 大，产品侧往往用**更少工具 + 更强策略**而非堆数量。

**问：模型选错工具怎么办？**  
答：靠 **描述质量**、`prompt`（社区还原中的 `prompt.ts`）、**ToolSearch**、以及 **Schema 错误可恢复** 四件事一起兜。

**问：内置工具与 MCP 工具能混排吗？**  
答：可以，但必须在 UI 与策略上**区分信任级别**（见 6.9、6.10）。

---

## 版本与实现差异（阅读建议）

| 你手中的产物 | 建议对照 |
|--------------|----------|
| 社区对 v2.1.88 快照的还原/重建 | `tools/` 目录与注册表初始化文件（注意是社区还原，非官方开源） |
| 当前 CLI / IDE 扩展 | 官方 [Tools reference](https://code.claude.com/docs/en/tools-reference) |
| 企业私有化 | 内部策略包：允许的工具子集 |

学习路径推荐：**6.1 → 6.2 → 6.3** 建立骨架，再按兴趣跳读 **Bash / 文件 / MCP**。

---

## 延伸阅读（与本部分其他节）

| 主题 | 章节 |
|------|------|
| Zod 校验与可选双端校验 | [6.2](./02-tool-interface.md) |
| PreToolUse 顺序 | [6.3](./03-governance-pipeline.md) |
| 出站命令治理 | [6.4](./04-bash-tool.md) · [6.8](./08-external-tools.md) |
| 先读后写 | [6.5](./05-file-tools.md) |
| ToolSearch | [6.6](./06-search-tools.md) · [6.11](./11-lazy-loading.md) |

---

**下一节**：[6.2 Tool 接口设计（Zod 校验、输入输出 schema）](./02-tool-interface.md)
