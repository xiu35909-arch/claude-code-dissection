# 附录 A · 源码文件索引（教学用模块地图）

> **版本与来源**：本索引是**教学用模块地图**，不是官方源码目录说明。Claude Code 是闭源产品，不存在官方源码仓库；下列目录与规模来自 2026-03 公开流传的 Claude Code v2.1.88 npm 包 Source Map 的社区还原与分析（社区统计口径约 51.2 万行 TypeScript、1903 个文件），**未经 Anthropic 官方确认**，且重建快照未必完整。产品行为与配置路径已按 2026-12-22 官方文档（https://code.claude.com/docs）核对。本书为非官方独立读本。

> **怎么用这份地图**：把下列路径当作「城市功能区」——用于建立阅读大型 Agent/CLI 代码库时的心智模型。若你有社区重建目录或还原后的 `cli.js`，可用 `wc -l`、`cloc` 自行核对；数字只表示**量级**。核心论点不变：**入口薄、循环厚、工具散、权限横切**。

---

## 1. 总览：从入口到一次请求的旅程

```mermaid
flowchart TB
  E["CLI 入口 main.tsx"] --> C["斜杠命令 commands/"]
  E --> Q["主循环 query.ts"]
  Q --> T["工具抽象 Tool.ts"]
  T --> TL["tools/ 具体实现"]
  Q --> S["services/ 横切：认证/配置/MCP/遥测"]
  Q --> CO["coordinator/ 编排与多代理"]
  Q --> CP["components/ 终端 UI"]
  TL --> IO["子进程 / 网络 / 文件"]
  IDE["IDE / Remote Control"] --> BR["bridge/ 桥接子系统"]
  BR --> Q
```

**表 A-1：旅程与典型模块职责**

| 阶段 | 典型模块 | 读者关注点 |
|------|----------|------------|
| 启动 | `main.tsx`（CLI 子命令路由） | 参数解析、配置加载、日志初始化、子命令分发 |
| 会话 | `commands/`、`query.ts`、会话 transcript | 斜杠命令、对话历史、压缩与恢复（`/rewind`） |
| 循环 | `query.ts` | 模型往返、工具选择、终止条件 |
| 执行 | `Tool.ts`、`tools/*` | IO 边界、错误格式、超时、并发安全 |
| 横切 | 权限规则 + 工具门控 + `services/*` | 默认询问、allow/ask/deny、auto 分类器、审计钩子 |
| 界面 | `components/*` | 终端渲染、交互状态机、流式输出 |
| 集成 | `bridge/*`、`plugins/*`、`skills/*` | IDE/远程桥接、扩展点、可复用工作流 |

---

## 2. 核心文件索引（高信号）

**表 A-2：关键源码文件（社区还原口径 + 教学示意）**

| 文件路径 | 规模（社区还原口径，未经官方确认） | 功能描述 |
|----------|------------------------------------|----------|
| `src/main.tsx` | 约 4684 行 | CLI 入口：Commander 子命令路由（`update`、`doctor`、`mcp`、`plugin` 等）、全局初始化、部分 UI 渲染 |
| `src/query.ts` | 约 1730 行 | **核心循环**：模型调用、工具编排、消息准备、重试与终止判断 |
| `src/Tool.ts` | 约 793 行 | 工具抽象：输入 schema 校验、执行入口、权限声明、结果封装 |
| `src/tools/**` | 约 42 个工具（社区口径；2026-12 官方文档已列 50+） | `Read`、`Edit`、`Write`、`Bash`、`Agent`、`WebFetch` 等原子能力 |
| `src/commands/**` | 50+ | 斜杠命令（`/clear`、`/compact`、`/init` 等）实现；**不是** CLI 子命令 |
| `src/bridge/**` | 约 31 | IDE / 远程桥接子系统（见第 12 篇口径说明） |
| `src/components/**` | 约 389 | Ink/React 终端 UI 组件，文件数最多（见第 11 篇） |
| `src/services/**` | 数十 | 横切模块：认证、配置、MCP、遥测、模型接入等 |
| `src/utils/**` | 数十 | 通用函数：字符串、路径、重试、格式化等 |
| `src/coordinator/**` | 若干 | 编排与多代理（社区还原中对应 `COORDINATOR_MODE` 一类内部模式，未经官方确认） |
| `src/assistant/**` | 若干 | 助手 / 实验性交互子系统（具体职责以还原目录为准） |
| `src/buddy/**` | 若干 | 伙伴式交互 / 宠物系统相关（社区观察，未经官方确认） |
| `src/plugins/**`、`src/skills/**` | 若干 | 插件加载与 Skills 机制（见第 16 篇） |
| `src/voice/**`、`src/vim/**`、`src/remote/**` | 若干 | 语音、Vim 编辑模式、远程会话 |

> 行数为**教程标注量级**，用于表达「何处最厚」，非精确审计。表中没有 `src/permissions/**`、`src/mcp/**`、`src/config/**`、`src/ui/**` 等一级目录——这些职责在还原口径中分散在 `tools/`、`services/`、`commands/`、`components/` 等目录里，请不要按旧版路径去找。

---

## 3. 按模块分组的大表

### 3.1 CLI 与启动链

| 路径模式 | 职责 |
|----------|------|
| `src/main.tsx` | CLI 子命令注册与分发（`update`、`install`、`doctor`、`mcp`、`plugin`、`agents`、`remote-control` 等）；启动初始化 |
| `src/services/**`（认证、配置加载相关模块） | 登录凭据读取、`settings.json` 合并、托管设置、环境变量解析 |
| `src/utils/**` | 参数规范化、日志与脱敏、通用格式化 |

> 提醒：CLI 里**没有** `claude chat` 子命令；交互式会话就是直接运行 `claude`。斜杠命令 `/…` 在 `src/commands/`，不要和 CLI 子命令混为一谈（见 3.3 与第 16 篇）。

### 3.2 会话与上下文

| 路径模式 | 职责 |
|----------|------|
| `src/query.ts` | 消息准备、上下文拼装、模型往返与工具结果回填 |
| `src/commands/`（`/compact`、`/clear`、`/rewind`、`/resume` 等相关命令） | 手动压缩、开新会话、回退检查点与会话恢复入口 |
| `src/services/**`（会话、压缩相关模块） | 会话状态、transcript 落盘、摘要调用编排（社区还原中可按 `compact`、`summarize`、`transcript` 等关键词检索；具体文件名未证实） |
| 本地数据（非源码） | `~/.claude/projects/<encoded-cwd>/<session-uuid>.jsonl`、`~/.claude/file-history/`、`~/.claude/projects/<project>/memory/` |

### 3.3 模型与供应商

| 路径模式 | 职责 |
|----------|------|
| `src/services/**`（模型 / API 客户端相关模块） | Anthropic Messages 客户端、流式 SSE 解析、重试与错误分类 |
| `src/services/**`（第三方提供商相关模块） | Amazon Bedrock、Google Cloud Agent Platform、Microsoft Foundry、自定义网关等接入 |
| `src/utils/**`（token 估算相关） | 上下文占用估算、usage / 成本统计支撑 |

> 模型 ID、别名与定价以 2026-12 官方 `model-config` / `pricing` 为准；还原目录里的内部常量名不要当成官方 API。

### 3.4 工具系统

| 路径模式 | 职责 |
|----------|------|
| `src/Tool.ts` | 工具接口、输入 schema 校验、结果与错误封装（`is_error` 等）、并发安全声明 |
| `src/tools/**`（文件类） | `Read`、`Edit`、`Write`、`NotebookEdit`：先读后写、编码处理、冲突检测 |
| `src/tools/**`（执行与检索类） | `Bash`（含命令解析与超时）、`PowerShell`、`Glob`/`Grep`（历史版本，2026-12 在 macOS/Linux/WSL 默认由 Bash 搜索替代）、`LSP` |
| `src/tools/**`（委派与外部能力） | `Agent`（旧称 `Task`，子代理）、`WebFetch`（GET → markdown）、`WebSearch`、`AskUserQuestion`、`Skill`、`TodoWrite`、任务工具族等 |
| `src/tools/**`（MCP 工具） | 通过 `mcp__<server>__<tool>` 动态注册的远程工具 |

```mermaid
classDiagram
  class Tool {
    +name: string
    +inputSchema: JSONSchema
    +run(input): ToolResult
    +isConcurrencySafe: boolean
  }
  class ReadTool
  class WriteTool
  class BashTool
  Tool <|-- ReadTool
  Tool <|-- WriteTool
  Tool <|-- BashTool
```

> 上图为**教学示意**：字段名用于说明契约，不代表源码中的真实类成员。

### 3.5 权限与策略

| 路径模式 / 机制 | 职责 |
|-----------------|------|
| `src/tools/**` 与工具执行门控 | 执行前检查：工具级规则匹配（`allow` / `ask` / `deny`）、工作目录边界、只读限制 |
| `src/services/**`（权限、会话授权相关模块） | 读取 `settings.json` 的 `permissions`、持久化「Yes, and don't ask again」选择 |
| auto 模式分类器（社区还原：`dangerousPatterns.ts` / `yoloClassifier.ts`） | 正则快路径 + AI 分类器慢路径，仅用于 `auto` 模式（社区对 v2.1.88 的还原，未经官方确认） |
| Bash 沙箱（`/sandbox`，macOS Seatbelt / Linux bubblewrap） | 进程级隔离，**默认关闭**，只约束 Bash/PowerShell/Monitor 启动的进程 |

> 权限规则的真实格式在 `settings.json` 的 `permissions` 键（`allow` / `ask` / `deny` / `defaultMode` / `additionalDirectories`）；不要按旧版「permissions 目录」去还原仓库里找一级目录——v2.1.88 的社区还原口径中未见该一级目录。

### 3.6 协调与多 Agent

| 路径模式 | 职责 |
|----------|------|
| `src/coordinator/**` | 多代理编排、任务拆分与结果合并（社区还原中对应 `COORDINATOR_MODE` 一类内部模式，**不是官方内建子代理**） |
| `src/assistant/**` | 助手 / 实验性子系统（具体职责以还原目录为准） |
| `src/tools/**`（`Agent` 工具相关） | 子代理启动、上下文隔离、结果回收；官方内置子代理为 `Explore`、`Plan`、`general-purpose`、`claude`、`statusline-setup`、`claude-code-guide`、`web-fetch` |

> 官方子代理定义在 `.claude/agents/*.md`（用户级 `~/.claude/agents/*.md`），不存在固定的 `**/handoff*.ts` 或 `**/agent*.ts` 目录约定；按 `subagent_type`、`Agent` 等关键词检索比记文件名可靠。

### 3.7 终端 UI、Bridge 与扩展

| 路径模式 | 职责 |
|----------|------|
| `src/components/**` | 约 389 个 Ink/React 终端 UI 组件（社区统计口径）：消息流、对话框、输入框、状态栏等 |
| `src/bridge/**` | 约 31 个文件：IDE / 远程通信的协议、会话与传输（第 12 篇；细节属社区还原/教学模型） |
| `src/plugins/**`、`src/skills/**` | 插件与技能的加载、匹配与渐进披露（第 16 篇） |
| `src/voice/**`、`src/vim/**`、`src/remote/**` | 语音输入、Vim 编辑模式、远程会话相关 |

### 3.8 测试与夹具

| 路径模式 | 职责 |
|----------|------|
| `**/__tests__/**`、`*.test.ts(x)` | 单元与集成测试（若你的还原快照保留了测试；社区重建未必完整） |
| `**/fixtures/**` | 测试样例与夹具 |
| `e2e/` | 端到端测试（若存在） |

> 读测试的价值是看「作者认为的正确行为」；快照若缺失测试目录，可回到第 6/7/16 篇的官方文档核对行为契约。

---

## 4. 「模块数量口径」在索引中的读法

社区统计口径是 **1903 个文件、约 51.2 万行 TypeScript**（见 1.2）。传播中曾出现「4756 个模块」一类数字，但它与这一口径对不上、也没有公开的统计脚本与定义，**本书不采用**（详见 1.2 与 1.4 的说明）。

教学上可把「模块」理解为：**每一个可独立失败、需要独立版本策略的单元**——不仅指文件数，也指 npm 包、动态加载插件、MCP 服务器进程。索引的价值是让你知道 **该从哪里下刀**：

| 症状 | 优先翻的目录 / 入口 |
|------|---------------------|
| 工具调用失败 | `tools/*` + `Tool.ts` + MCP 服务器日志（`/mcp`） |
| 权限弹窗异常 | `settings.json` 的 `permissions`、工具执行门控、auto 分类器（社区还原）、`/permissions` |
| 循环卡住 / 重复 | `query.ts` + 会话压缩（`/compact`、`/context`） |
| 界面卡顿 / 渲染问题 | `components/*` + 第 11 篇（终端渲染栈） |
| IDE 连不上 / 远程控制异常 | `bridge/*` + 官方 IDE 扩展、`claude remote-control` 文档 |
| MCP 连不上 | `services/*` 的 MCP 客户端 + `.mcp.json` / `~/.claude.json` + `claude --debug='mcp'` |

---

## 5. 阅读顺序建议（8 小时版）

| 小时 | 文件/目录 | 目标 |
|------|-----------|------|
| 1 | `main.tsx`（CLI 入口） | 知道命令如何落到会话与斜杠命令 |
| 2–3 | `query.ts` | 理解主循环与工具调度 |
| 4 | `Tool.ts` + 2 个具体工具（如 `Read`、`Bash`） | 理解契约与结果封装 |
| 5 | 权限：`settings.json` 规则 + 工具执行门控 + auto 分类器 | 理解默认询问、deny 优先与升级路径 |
| 6 | `coordinator/` + `assistant/`（对照第 10 篇） | 理解多 Agent 编排 |
| 7 | `bridge/`（对照第 12 篇口径说明） | 理解 IDE / 远程桥接子系统 |
| 7–8 | `components/` 抽查 + 测试夹具 | 看终端组件树与「作者认为的正确行为」 |

---

## 6. 与本书正文的映射

| 正文主题 | 索引锚点 | 对应篇节 |
|----------|----------|----------|
| CLI 子命令与启动 | `main.tsx` | 第 3 篇 |
| 主循环 | `query.ts` | 第 4 篇 |
| 提示词与缓存边界 | system prompt 组装相关模块 | 第 5 篇 |
| 工具治理 | `Tool.ts`、`tools/*` | 第 6 篇 |
| 权限 | `settings.json` 规则、门控、auto 分类器、沙箱 | 第 7 篇 |
| 上下文压缩 | `query.ts`、`commands/`、会话模块 | 第 8 篇 |
| 记忆 | `services/` 记忆相关模块 + `~/.claude/projects/<project>/memory/` | 第 9 篇 |
| 多 Agent | `coordinator/*`、`tools/` 中的 `Agent` | 第 10 篇 |
| 终端 UI | `components/*` | 第 11 篇 |
| IDE / 远程桥接 | `bridge/*` | 第 12 篇 |
| 扩展机制 | `plugins/*`、`skills/*` | 第 16 篇 |

---

## 7. 自助生成索引命令（读者可执行）

```bash
# 按行数列出前 30 个 TypeScript 文件（示例；在你的还原目录根下运行）
find . -name "*.ts" -not -path "*/node_modules/*" -print0 | xargs -0 wc -l | sort -nr | head -n 30
```

```bash
# 按目录统计文件数，核对第 3.3 节的量级（示例）
for d in tools commands bridge components services utils; do
  printf "%-12s %s\n" "$d" "$(find "src/$d" -type f 2>/dev/null | wc -l | tr -d ' ')"
done
```

---

## 8. 变更追踪建议

| 实践 | 说明 |
|------|------|
| 锁版本 tag | 对照 release note / changelog 记录你正在读的版本（如 v2.1.88 还原快照） |
| 记 diff | 升级后重跑「8 小时阅读」中的关键路径 |
| 维护团队私有索引 | 在 `docs/internal/` 放一页「我们读的版本与差异」 |
| 以官方文档校正行为 | 源码还原只解释「怎么实现」；权限、Hooks、Skills 等产品行为以 2026-12 官方文档为准 |

---

## 9. 小结

- **入口**薄：**CLI**（`main.tsx` + `commands/`）。
- **心脏**厚：**query.ts**（主循环）。
- **手脚**散：**tools/**。
- **交规**横切：**权限与策略**（`settings.json` 规则 + 工具门控 + auto 分类器）。
- **车队**可选：**coordinator/**（社区还原的内部模式）。
- **门面**双翼：**components/**（终端 UI）与 **bridge/**（IDE / 远程）。

---

## 10. 图表索引

| 图 | 类型 |
|----|------|
| 图 A-1 | flowchart 总览 |
| 图 A-2 | classDiagram 工具类（教学示意） |

---

*附录 A · 教学用模块地图 · 路径与行数为社区还原口径（未经官方确认），请以你的还原目录与 2026-12 官方文档为准*
