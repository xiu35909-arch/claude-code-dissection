# 10.3 Explore 探索专家（只读）

> **系列**：拆解 Claude Code · 第 10 篇

> **口径说明**：官方内置子代理 `Explore` 的只读并非「`Bash` 白名单只有 `ls` / `git status`」，而是**工具集不含 `Edit` / `Write` / `NotebookEdit`**，同时**保留 `Bash` 与 MCP 工具**（2026-12 官方 https://code.claude.com/docs/en/sub-agents ）。本节据此修订：把「Bash 只能跑两条命令」改为「工具层禁写 + 任务层约定只读命令」。

---

## 学习目标

1. **陈述** Explore 的**只读**语义：工具集不含写文件工具，不得创建、修改、移动文件。
2. **列举** 适合 Explore 的只读 Bash 命令（如 `ls`、`find`、`rg`、`git status` / `log` / `diff`、`wc`）及设计理由，并知道哪些命令应禁止。
3. **设计**适合派给 Explore 的任务描述模板，使父 Agent 能**合并**蒸馏结果。
4. **对比** Explore 与 `general-purpose`：何时必须用只读工具集以避免副作用。

---

## 生活类比：博物馆导览员

Explore 像**导览员**：可以带你走遍展厅、指给你看展品编号与动线，但**不能**触碰展品、更不能把展品换位置。代码库就是展馆：**读**是本职工作，**写**属于「布展队」（Worker）的事。

---

## Explore 在蜂群中的位置

```mermaid
flowchart LR
  P[父 Agent] -->|"Agent 调用 subagent_type=Explore"| X[Explore]
  X -->|"Read / 搜索 / Bash 只读命令"| R[仓库只读视图]
  X -->|"工具集不含"| W[Edit / Write / NotebookEdit]
  X -->|"蒸馏"| O[路径与符号清单]
  O --> P
```

```mermaid
sequenceDiagram
  participant Parent
  participant Explore
  participant FS as 文件系统
  Parent->>Explore: 任务：定位所有调用点
  Explore->>FS: Read / 搜索工具
  Explore->>FS: Bash: git status / ls / rg
  Explore-->>Parent: 候选文件列表 + 证据片段
```

---

## 能力/限制总表

| 类别 | Explore 行为 | 说明 |
|------|--------------|------|
| 读文件 | 允许（通过 Read 等工具） | 核心能力 |
| 创建文件 | **禁止** | 工具集排除 `Write` / `Edit` / `NotebookEdit` |
| 修改文件 | **禁止** | 同上 |
| 移动/重命名 | **禁止** | 同上 |
| Bash | **可用**（工具集中含 Bash 与 MCP 工具）；按任务约定只跑只读命令 | 官方无两命令白名单；靠 prompt 与自定义代理约定约束 |
| 子 Agent | 默认可以再派生（官方最多三层）；建议在自定义代理的 `tools` 中省略 `Agent` | 见 10.9 |

> 补充：2026-12 官方文档说明，macOS / Linux / WSL 上主会话默认不提供 `Glob` / `Grep`（由 Bash 搜索替代）；子代理可以在自己的 `tools` 中列出 `Glob` / `Grep` 获得它们。v2.1.88 快照时期（社区还原）搜索工具更常见。写作时以你所用版本为准。

---

## 典型用途清单

| 场景 | 派 Explore 的价值 | 父 Agent 下一步 |
|------|-------------------|-----------------|
| 新人接手仓库 | 快速得到模块地图 | Plan 或 Worker 分阶段切入 |
| Bug 定位前宽搜 | 收敛相关文件集合 | 明确行号后派 Worker |
| 重命名影响分析 | 列举引用点 | 设计迁移顺序 |
| 合规审计只读 | 不产生写审计噪音 | 输出报告 |

---

## 任务描述模板（推荐给父 Agent）

```markdown
【目标】列出所有引用 `package auth` 中 `ValidateToken` 的位置。

【约束】
- 只读：不得创建、修改、删除或移动任何文件；不要用重定向或临时脚本落盘。
- Bash 仅用于只读命令：git status/log/diff、ls、find、rg、wc 等；
  不要运行构建、安装、测试或任何有副作用的命令。

【输出格式】
1. 文件路径列表（按目录分组）
2. 每文件一行摘要：函数名或调用上下文
3. 若不确定，标注「需人工确认」而非猜测修改
```

> 旧稿建议在描述顶部统一写 `Fork started — processing in background` 并称其利于缓存——这个字符串**与缓存无关**：`description` 只是显示在任务面板的短描述，不进入子代理的模型请求（详见 10.8）。若团队确实需要统一日志前缀，可把它当作**可观测性约定**使用，但不要指望它带来缓存命中。

---

## 调用示意：Agent 工具调用（2026-12 官方入参）

```json
{
  "tool": "Agent",
  "subagent_type": "Explore",
  "description": "定位 ValidateToken 调用点",
  "prompt": "只读探索：…（粘贴上文模板）",
  "model": "haiku"
}
```

> - `model` 是本次调用的**模型别名**（`haiku` / `sonnet` / `opus` 等）；旧稿的 `model: "fast"` 不是有效别名。
> - 官方也支持用自定义的 `Explore` 子代理覆盖内置 Explore 并设 `model: haiku`，让所有探索默认走低价模型。
> - `readonly: true` 不存在；只读由 `Explore` 的工具集提供（旧稿此写法已删除）。

---

## Explore 不应做的事（反模式）

| 反模式 | 后果 | 修复 |
|--------|------|------|
| 「顺手修一下格式」 | 违反只读职责 | 另开 Worker / `general-purpose` |
| 运行 `npm test`、`go build` | 非只读命令，产生副作用 | 交给 Verification 或自定义 verifier |
| 用 `>` 重定向写临时文件 | 绕过只读约定 | 只输出文字结论 |
| 没有输出结构 | 父 Agent 难以合并 | 强制表格/Markdown 结构 |
| 猜测不存在路径 | 误导后续 | 标注置信度与搜索范围 |

---

## 与 Plan 的边界

| 维度 | Explore | Plan |
|------|---------|------|
| 重心 | **在哪、有哪些** | **怎么拆、风险是啥** |
| 典型工具 | 搜索、目录、读片段 | 读 + 结构化推理 |
| 只读方式 | 工具集不含写文件工具 | 同左 |
| Bash | 可用；靠任务约定只跑只读命令 | 同左 |
| 产出 | 清单、地图 | 阶段、里程碑、回滚 |

正确流水线：**Explore 给地图 → Plan 给路线图 → Worker 施工 → Verification 验收**。

---

## 深入：如何给只读子代理写 Bash 约束清单

官方对 `Explore` 的工具集只做一件事：**排除写文件工具**；`Bash` 仍在，所以一条 `echo x > file` 或 `rm` 并不会被工具层拦截。要把「只读」落到实处，需要在任务说明（或自定义代理的系统提示）里写清命令边界：

| 类别 | 允许（举例） | 禁止（举例） |
|------|--------------|--------------|
| 查看状态 | `git status`、`git log --oneline`、`git diff`、`git blame` | `git commit`、`git checkout -- <file>`、`git reset` |
| 列目录/找文件 | `ls`、`find . -name …`、`tree` | `mkdir`、`touch`、`mv`、`cp`、`rm` |
| 搜索内容 | `rg`、`grep -rn`、`wc -l` | 任何重定向写入（`>`、`tee`） |
| 构建/执行 | ——（只读探索不需要） | `npm install`、`go build`、`make`、`pytest`、启动服务 |

理由是三条（教学归纳）：

1. **最小权限**：Explore 的目标是**观测**，不是**操作环境**。
2. **可复现**：`git status` / `git diff` 提供变更面快照，利于与 CI 对齐。
3. **防偷懒**：避免 Explore 用一行脚本「代替思考」，绕过结构化搜索。

> 若要更强的硬约束，可以为项目定义同名的自定义 `Explore` 子代理，在 frontmatter 中用 `tools` / `disallowedTools` 收窄工具——但注意官方说明：在 `tools` 中**列出** `Bash` 只是授予整个 Bash 工具，不能按命令白名单过滤；命令级约束仍需 prompt 或权限规则（`permissions.deny`）配合。

---

## 父 Agent 合并 Explore 结果的检查表

- [ ] 每条路径是否**真实存在**（抽样 Read 验证）
- [ ] 是否混入了**需要写操作**才能验证的假设
- [ ] 是否遗漏 **测试目录** / **生成代码** 目录（应要求 Explore 显式说明搜索范围）
- [ ] 输出是否可直接转化为 **Worker 派工单**（路径 + 行号 + 期望）

---

## 案例简叙：慢查询定位的只读前哨

1. **Explore**：只读列出报表查询构造、SQL 模板与索引迁移文件，标出可疑的 `ORDER BY` + 全表扫描位置。
2. **父 Agent**：从报告中圈定 `repo/report.go:210-260` 与 `migrations/2026_add_idx_report.sql`。
3. **Worker**：在圈定范围内改查询并补索引声明。
4. **Verification**：跑基准测试 + 对比查询计划（`EXPLAIN`），并回归旧报表结果一致。

若在步骤 1 就让 Explore「顺手加个索引试试」，会破坏**证据链**且越过只读职责。

---

## 小结

- Explore = **只读 GPS**：工具集不含写文件工具，**Bash 仍可用**，须靠约定只跑只读命令。
- 产出应**结构化**，便于父 Agent **派工**与 **Verification** 对照。
- 与 **Plan** 分工：**地图 vs 路线图**。

---

## 自测

1. 为何 Explore 不能靠工具层禁止 `echo > file`？应当如何约束？  
2. 给出两个适合 Explore 的任务标题（`description`，3-5 词）。  
3. Explore 输出中最重要的三列应是什么？

<details>
<summary>参考答案</summary>

1. 官方 Explore 只排除 `Edit` / `Write` / `NotebookEdit`，`Bash` 仍可用；应在任务 prompt 中列明只读命令清单并禁止重定向/写入/构建，必要时配合 `permissions.deny`。  
2. 例：「定位 ValidateToken 调用点」「列出 auth 包路由入口」。  
3. 文件路径、行号范围、符号/上下文（再加备注列更好）。

</details>

---

## 附录：Explore 输出字段示例（可复制）

| 文件路径 | 行号范围 | 符号/上下文 | 备注 |
|----------|----------|-------------|------|
| `internal/auth/jwt.go` | 45-78 | `ParseToken` | 核心解析 |
| `cmd/api/main.go` | 12-30 | 中间件挂载 | 需与 Worker 对齐 |

---

*上一节：[10.2 六类角色](./02-six-agents.md) · 下一节：[10.4 Plan](./04-plan-agent.md)*
