# 第13篇：状态管理 · 第8节 架构全景 — 状态流转总图

> 本节串联第1–7节：**createStore → AppState → 副作用 → Memdir / History → Migrations → 持久化**，形成一张可贴在墙上的**状态架构全景**。全篇是**设计方法与教学推演**（见 index.md 的版本与来源声明）；磁盘路径与产品行为已按 2026-12 官方文档核对。

---

## 学习目标

| 能力项 | 说明 |
|--------|------|
| **口述** | 三分钟讲清「一次用户输入到磁盘落点」全链路 |
| **绘图** | 独立画出主数据流与次要 I/O 流 |
| **权衡** | 解释为何 reducer 保持纯、副作用外置 |
| **运维** | 指出备份 `~/.claude` 与 `~/.claude.json` 时最小必要集 |
| **扩展** | 新增 slice 时检查清单 |

---

## 生活类比：城市供水排水一张图

**水厂**（配置与长期记忆）经**主干管**（`dispatch`）送到**小区水箱**（`AppState`）。住户开水龙头（UI）只是**末端读取**。用水后**污水**经另一套管网排出（副作用：日志、遥测、写盘）——**绝不能**让污水倒灌进水厂处理前的清水池（reducer）。全景图就是**清水系统与污水系统分色标注**，应急时知道关哪道阀。

---

## 一张总表：模块 × 职责

| 模块 | 职责 | 典型 I/O |
|------|------|----------|
| createStore | 状态容器 API（教学内核） | 无 |
| AppState | 四域结构（教学建模） | 无 |
| 副作用同步 | 投影到世界 | FS、TUI、网络 |
| Memdir | 结构化用户记忆（教学扩展；真实 auto memory 见第9篇） | FS 目录树 |
| History | 会话续接 | `projects/<project>/<session-id>.jsonl`、`file-history/` 快照 |
| Migrations | 配置版本（教学模型） | 读改写 settings |
| 持久化策略 | 决策何时写 | 调度 debounce |

---

## Mermaid：状态流转全景（主图）

```mermaid
flowchart TB
  subgraph Disk["磁盘（~/.claude/ 与 ~/.claude.json）"]
    ST["settings.json / .claude.json"]
    MEM["projects/{project}/memory/"]
    PRJ["projects/{project}/{session-id}.jsonl"]
  end
  subgraph Boot["启动"]
    MIG[migrations]
    HY[hydrate config + memory]
  end
  subgraph Runtime["运行期"]
    UI[用户 / TUI]
    D[dispatch]
    R[reducers]
    AS[(AppState)]
    FX[effects: persist / telemetry / tui]
    UI --> D
    D --> R
    R --> AS
    AS --> FX
  end
  ST -.->|读取| MIG
  MIG -.->|升级后写回| ST
  ST -.->|读取| HY
  MEM -.->|读取| HY
  Boot --> Runtime
  FX -->|写| ST
  FX -->|写| MEM
  FX -->|追加| PRJ
  PRJ -.->|claude -c / --resume| HY
```

---

## Mermaid：续接与日常双模式（辅图）

```mermaid
stateDiagram-v2
  [*] --> ColdStart
  ColdStart --> Migrated: runMigrations（教学）
  Migrated --> FreshSession: 无 -c
  Migrated --> ResumeSession: claude -c / --resume
  FreshSession --> Running
  ResumeSession --> Running
  Running --> Running: effects flush（落盘是动作，不是状态）
  Running --> Running: /compact 写入压缩摘要
  Running --> ExitFlush: SIGINT / 正常退出
  ExitFlush --> [*]
```

---

## 端到端序列：用户改主题

```typescript
// 教学示意（非源码）：仅叙事用伪代码串联
dispatch({ type: "ui/SET_THEME", payload: "dark" });
// 1) uiReducer 返回新 state
// 2) subscriber: repaintTUI
// 3) subscriber: persistConfig 若 theme 镜像在 config（依产品设计）
// 4) debounce 写 ~/.claude/settings.json（或项目 .claude/settings.local.json）
```

| 步骤 | 纯 / 副作用 |
|------|-------------|
| reducer 计算 | 纯 |
| TUI 绘制 | 副作用 |
| 写 settings | 副作用 |

---

## 扩展检查清单（新增 slice）

| # | 检查项 |
|---|--------|
| 1 | 是否属于 session/tools/ui/config 之一？否则新建顶层 key 需迁移 |
| 2 | reducer 是否纯？ |
| 3 | 是否需要 Memdir 投影？避免与 settings 双写 |
| 4 | 是否进入 transcript？工具类事件注意脱敏 |
| 5 | 默认持久化矩阵中打勾 |
| 6 | 增加 migration 若磁盘形状变化 |

---

## 备份最小集（用户视角）

| 包含 | 说明 |
|------|------|
| `~/.claude/settings.json` | 恢复用户级偏好 |
| 项目 `.claude/settings.json`（及需保留的 `settings.local.json`） | 项目级设置 |
| `~/.claude.json` | 项目信任、个人 MCP、UI 开关（含账号信息，谨慎保管） |
| `~/.claude/projects/<project>/memory/` | 自动记忆 / 长期笔记 |
| `~/.claude/projects/<project>/*.jsonl` | 续接对话（可选，体积大且为明文） |
| 不含 `cache/`、`debug/`、`shell-snapshots/` | 可重建或临时 |
| **绝不含** `~/.claude/.credentials.json` / Keychain | 凭证不同步 |

---

## 与第14篇的接口

| 本篇输出（教学字段） | 第14篇消费 |
|----------|------------|
| 稳定 AppState 形状 | API 客户端错误态写入 `tools.lastError`（教学字段） |
| effect 管线 | 遥测 batch 发送 |
| config.experimental | feature flags 默认值（真实 flag 体系见第14篇 7 节；**不含凭证**） |

> OAuth 凭证由独立的凭证存储管理（macOS Keychain / 其余平台 `~/.claude/.credentials.json`），**不进入 AppState、config 或日志**（另见第 2 节脱敏表与第 7 节安全基线）。

---

## 表：读本篇各节顺序建议

| 读者背景 | 顺序 |
|----------|------|
| 前端 Redux 经验 | 1 → 2 → 3 → 8 → 4–7 |
| 运维 / 用户 | 7 → 5 → 4 → 8 |
| 贡献者 | 1 → 2 → 3 → 6 → 5 → 4 → 7 → 8 |

---

## 小结

工具型 CLI / Agent 应用的状态架构可概括为：**纯内核（store + reducer）+ 脏边缘（effects）+ 分层磁盘（settings / memory / transcript）+ 启动护栏（migrations）**。记住一句：**状态先真，世界后追**；全景图即是这句的工程展开。

---

## 自测

1. 画出「API 错误」从第14篇进入本篇 state 再反映到 UI 的路径。  
2. 若移除所有副作用，应用还能否「技术上运行」？缺什么？  
3. `claude -c` 在全景图中跨越了哪些子系统？

---

**上一节**：[07-persistence.md](./07-persistence.md) · **返回索引**：[index.md](./index.md)

---

> 本篇附录（术语索引、反模式速查、延伸阅读）已移至 [index.md 末尾](./index.md)。
