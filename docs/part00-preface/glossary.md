# 术语表：把「行话」变成你能用的口令

> **版本与来源**：本篇是全书术语导览。术语的架构含义基于 2026-03 公开流传的 Claude Code v2.1.88 快照的社区还原与分析，未经 Anthropic 官方确认；产品行为（如权限模式、Hooks、Skills、Plugins）已按 2026-12 官方文档核对（https://code.claude.com/docs）。本书为非官方独立读本。

> **本节学习目标**
>
> - 掌握 **30+** 个本书高频术语，能在对话中正确使用英文原名与中文释义。
> - 通过 **生活类比** 把抽象概念钉在记忆里。
> - 借助 **Mermaid 关系图** 理解术语之间的调用与包含关系。

---

## 使用说明

- 下表按 **概念域** 分组；每组给出 **解释** 与 **生活类比**。  
- 凡涉及 v2.1.88 快照的内部细节，本书以 **教学一致性** 优先并标注「社区还原/未经官方确认」；与社区还原仓库版本有出入处，以你本地 checkout 与官方文档为准。

```mermaid
flowchart TB
  subgraph orchestration["编排层"]
    AL["AgentLoop"]
    QE["QueryEngine"]
    CO["Coordinator"]
  end
  subgraph execution["执行与扩展"]
    TO["Tool"]
    MC["MCP"]
    BR["Bridge"]
    HK["Hooks"]
  end
  subgraph policy["策略与记忆"]
    PM["PermissionMode"]
    CP["Compaction"]
    CM["CLAUDE.md"]
  end
  QE --> AL
  AL --> TO
  TO --> PM
  AL --> CP
  TO --> MC
  QE --> BR
  HK --> AL
  CO --> QE
```

---

## A. Agent 与对话核心

| 术语 | 英文 / 缩写 | 解释 | 生活类比 |
|------|-------------|------|----------|
| **智能体循环** | Agent Loop | 模型在「思考 → 选行动 → 看结果 → 再思考」之间循环，直到任务结束或被打断。 | 餐厅后厨：接单、切配、下锅、尝味、补盐，直到出餐。 |
| **查询引擎** | QueryEngine | 本书对 `query.ts` 中「查询处理管线」的 **教学称呼**：把用户输入、历史消息、系统提示等编排成一次可提交给模型与工具层的查询，再进入循环体（社区还原中核心是 `query()` 与 `queryLoop()` 两个函数，并无同名类）。 | 机场值机柜台：收证件、打登机牌、行李贴条、指引登机口。 |
| **协调器** | Coordinator | 在多模块或多子代理之间分配步骤、合并结果、处理冲突的高层角色。据社区对 v2.1.88 快照的还原，它更像一种内部协调模式（`COORDINATOR_MODE`），**不是**官方内置子代理；详见第 10 篇。 | 电影场记 + 副导演：谁上场、谁先说话、台词错了谁重拍。 |
| **对话压缩** | Compaction | 当上下文过长时，对历史进行 **摘要、裁剪或结构化折叠**，腾出 token 窗口。 | 行李箱装不下时，把厚羽绒服换成真空袋。 |
| **验证子代理** | Verification | 独立于写代码者的对抗式验收角色：Try to break it，强制做 Build / Test / Lint、浏览器自动化、curl 实测与 adversarial probes，给出 PASS / FAIL / PARTIAL（见 10.7；属 v2.1.88 快照社区还原/教学角色，未见官方同名内置子代理）。 | 第三方质检：施工队（Worker）希望尽快交工，质检员按规范泼水、加压、拆检样品。 |

---

## B. 工具、权限与安全

| 术语 | 英文 / 缩写 | 解释 | 生活类比 |
|------|-------------|------|----------|
| **工具** | Tool | 模型可调用的外部能力单元（读文件、跑命令、搜索等），通常有 schema 与实现。 | 瑞士军刀上的每一把小工具。 |
| **权限模式** | Permission Mode | 决定工具调用前是否需要用户确认、默认允许范围的策略集合。2026-12 官方有六种配置值：`default`、`acceptEdits`、`plan`、`auto`、`dontAsk`、`bypassPermissions`（见 7.2）；Bash 沙箱是叠加的第二道防线，不是权限模式本身（见 7.8）。 | 小区门禁：业主卡 / 访客登记 / 装修临时证。 |
| **功能开关** | Feature Flags | 按用户、环境或随机百分比打开/关闭某功能，用于灰度与实验。 | 游乐园「试运营」项目：只有持蓝票的游客能进。 |
| **钩子** | Hooks | 在生命周期的固定点插入自定义逻辑（前后置、审计、改写）。 | Word 文档的「保存前自动跑宏」。 |

```mermaid
sequenceDiagram
  participant U as User
  participant Q as QueryEngine
  participant A as AgentLoop
  participant T as Tool
  participant P as PermissionMode
  U->>Q: 输入请求
  Q->>A: 组装上下文
  A->>P: 即将调用工具?
  P-->>A: 允许或拦截
  A->>T: 执行工具
  T-->>A: 返回观测
  A-->>Q: 更新状态
```

---

## C. 协议、桥接与项目记忆

| 术语 | 英文 / 缩写 | 解释 | 生活类比 |
|------|-------------|------|----------|
| **模型上下文协议** | MCP | 一种让 AI 应用以标准方式连接外部数据源与工具生态的协议（Anthropic 推动）。 | USB-C：不同厂家设备用同一接口充电传数据。 |
| **桥** | Bridge | CLI 进程与 IDE（VS Code / Cursor / JetBrains 等）之间的双向桥接通道，用于共享上下文、统一认证与多会话并发（第 12 篇）。社区对 v2.1.88 `src/bridge` 的还原把它描述为 IPC / 协议 / JWT / 会话 runner 等一组组件（未经官方确认）；MCP 的传输是另一回事，见第 14 篇。 | 连接两栋楼的连廊：过桥的人要刷卡、登记、分楼前往。 |
| **CLAUDE.md** | CLAUDE.md | 项目根或约定路径下的 **持久说明文件**，给模型提供风格、命令、目录约定等长期记忆。 | 新同事入职文件夹里的「我们团队怎么协作」。 |

---

## D. 工程与构建相关

| 术语 | 英文 / 缩写 | 解释 | 生活类比 |
|------|-------------|------|----------|
| **Source Map** | `.map` | 将压缩/打包后的 JS 映射回原始 TS 源的文件，便于调试。 | 翻译书里的「边注」：英文版页码对照中文版段落。 |
| **npm 包** | npm package | 发布到 npm registry 的 tarball，内含 `package.json` 声明的入口与文件列表。 | 超市货架上的「预制菜包装盒」。 |
| **.npmignore** | `.npmignore` | 告诉 npm **不要** 打包哪些路径；若配置失误，可能把不该上传的文件打进包。 | 搬家纸箱上写「此箱勿封」却还是被胶带封死了。 |
| **Stub 模块** | Stub | 仅占位、返回空实现或最小实现的模块，用于让 TypeScript 编译通过。 | 电影拍摄时的「替身站位」，后期再换真演员。 |
| **`coordinator/` 目录** | coordinator/ | 源码树中与「协调 / 编排」相关的目录名，与 A 组的 Coordinator 概念相关但不等同（具体以社区还原目录为准）。 | 交响乐团指挥台附近的乐谱架区。 |

---

## E. 产品与社区语境

| 术语 | 英文 / 缩写 | 解释 | 生活类比 |
|------|-------------|------|----------|
| **Claude Code** | Claude Code | Anthropic 的终端 AI 编程代理产品，负责在本地/远程环境中辅助开发。 | 住在终端里的「结对程序员」。 |
| **客户端编排层** | client orchestration | 相对「模型推理服务」而言，运行在用户侧的调度、工具、UI、配置逻辑。 | 外卖 App：店家做饭是云端，骑手调度是客户端周边系统。 |
| **泄露 vs 入侵** | leak vs breach | 泄露常指 **误发布** 敏感产物；入侵强调 **未授权访问**。二者法律评价不同。 | 把日记本落在公交上 vs 有人撬锁进你家偷日记。 |
| **社区重建** | community reconstruction | 爱好者根据泄露或公开片段 **恢复可浏览源码树** 的努力，常缺构建脚本。 | 用碎瓷片拼出花瓶形状，但可能缺几块。 |

---

## F. 其他常用术语（按文件 / 组件）

| 术语 | 简要解释 |
|------|----------|
| **Assistant** | 仅见于目录结构的对话侧模块名（1.2 的目录走读）；本书未单独展开，以社区还原目录为准。 |
| **Buddy** | `BUDDY` flag 门控的宠物子系统（15.3）：18 种宠物、稀有度、以 userId 为种子的 Mulberry32 等细节属 **社区对 v2.1.88 快照的观察，未经官方确认**。 |
| **Plugins** | 插件机制：在核心外加载扩展命令、工具或 hooks（16.4）。manifest 在 `.claude-plugin/plugin.json`；可用 `/plugin` 或 `claude plugin` 管理。 |
| **Commands** | 斜杠命令的实现目录（如 `src/commands` 一类，社区还原口径）；自定义命令已并入 skills，旧的 `.claude/commands/*.md` 仍兼容（16.6）。 |
| **Services** | 长生命周期服务：API 客户端、MCP、LSP、OAuth 等（`src/services`，第 14 篇）。 |
| **Utils** | 通用工具函数集合，避免业务目录臃肿。 |
| **main.tsx / main.ts** | CLI 或 UI 入口之一，常体积巨大，是阅读锚点。 |
| **query.ts** | 与查询/会话管线强相关的核心文件之一（第 4 篇）。 |
| **Tool.ts** | 工具抽象定义可能出现的位置（第 6 篇）。 |
| **R2** | Cloudflare R2 对象存储；本书语境中是对「发布产物存储桶」的猜测（社区说法，未经官方确认），可理解为「CDN/桶」代称。 |
| **Bun** | 高性能 JS 运行时/工具链；社区有「Bun 默认产出 Source Map 导致入包」的猜测（未经官方确认；`bun build` 实际需 `--sourcemap` 才输出 map），详见 3.1 与 setup 的说明。 |
| **TypeScript** | 带类型的 JavaScript 超集；本书源码主线语言。 |
| **Registry** | 工具/命令的注册表模式：名字到实现的映射。 |
| **Telemetry** | 匿名或脱敏的使用数据上报（若实现存在，应以隐私政策为准，第 18 篇）。 |
| **Sandbox** | 限制文件/网络/子进程的执行环境（Bash 沙箱默认关闭，需 `/sandbox` 或设置开启；macOS Seatbelt / Linux bubblewrap，见 7.8）。 |

---

## G. 关系速查：谁包含谁？

```mermaid
flowchart TB
  CC["ClaudeCode产品"]
  CC --> ORC["编排层客户端"]
  ORC --> QE2["QueryEngine"]
  ORC --> AL2["AgentLoop"]
  AL2 --> TL["Tools"]
  TL --> MCP2["MCP"]
  ORC --> BR2["Bridge_CLI_IDE"]
  ORC --> HK2["Hooks"]
  ORC --> FF["FeatureFlags"]
  ORC --> PM2["PermissionMode"]
  QE2 --> CP2["Compaction"]
  ORC --> CMD["Commands"]
  ORC --> PLG["Plugins"]
```

---

## H. 易混淆对比表

| 对比组 | A | B | 记忆口诀 |
|--------|---|---|----------|
| 协议 vs 实现 | MCP | Bridge | MCP 是「插座标准」（AI 接外设），Bridge 是「CLI 与 IDE 之间的连廊」。 |
| 循环 vs 引擎 | Agent Loop | QueryEngine | Loop 像「心跳」，Engine 像「血液循环系统」。 |
| 压缩 vs 权限 | Compaction | Permission Mode | 一个管「记不记得住」，一个管「让不让做」。 |
| 钩子 vs 插件 | Hooks | Plugins | Hooks 像「事件」，Plugins 像「配件包」。 |

---

## I. 关键源码「指路牌」（教学示意片段）

下列代码 **仅为教学示意**（非源码），帮助你把术语和「可能在源码里长什么样」联系起来：

```typescript
// PermissionMode: 六种配置值（2026-12 官方口径；CLI 中 manual 是 default 的别名）
type PermissionMode =
  | "default"
  | "acceptEdits"
  | "plan"
  | "auto"
  | "dontAsk"
  | "bypassPermissions";

// Tool: 名字 + 入参 schema + 执行体（示意）
interface ToolDefinition {
  name: string;
  description: string;
  execute: (input: unknown) => Promise<unknown>;
}

// Compaction: 可能在对话历史过长时触发（示意）
async function maybeCompactThread(thread: Message[]): Promise<Message[]> {
  if (estimateTokens(thread) > SOFT_LIMIT) return summarize(thread);
  return thread;
}
```

---

## J. 推荐阅读顺序（针对术语表）

1. 先扫 **A、B** 两组（Agent + 工具权限）。  
2. 再读 **C**（MCP / CLAUDE.md）。  
3. 遇到构建新闻时回到 **D**（Source Map / npm）。  
4. 写读书报告前复习 **H**（易混表）。

---

术语表会随全书更新而增补。若你在社区还原材料里发现 **同名不同义** 的文件（例如两个 `Tool.ts`），以 **路径前缀** 区分，并在笔记本里画一张「同名文件地图」——这是阅读超大仓库的必备习惯。下一节：[`setup.md`](./setup.md) 把环境一次配稳。
