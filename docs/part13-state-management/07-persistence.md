# 第13篇：状态管理 · 第7节 持久化策略 — 什么该留下、什么该随风

> 并非所有 `AppState` 都值得写入磁盘。**持久化策略**在隐私、性能与可恢复性之间划界：`~/.claude/` 是默认大本营，但子目录职责各不相同。
>
> **定位**：`AppState` 及其 slice 是教学建模（见第 2 节）；下方的目录布局按 2026-12 官方文档《Explore the .claude directory》与 `sessions` 页整理（https://code.claude.com/docs/en/claude-directory ），供备份、清理与排障参考。

---

## 学习目标

| 能力项 | 说明 |
|--------|------|
| **分类** | 列举应持久化 / 会话级 / 纯内存三类状态 |
| **位置** | 默认识别 `~/.claude/` 下各子路径职责 |
| **粒度** | 决定同步写、debounce、退出时 flush |
| **清理** | 缓存与日志轮转策略 |
| **跨机** | 哪些目录可安全同步（Syncthing、dotfiles 仓库） |

---

## 生活类比：行李箱与酒店房卡

**托运大箱** = 持久化配置与长期记忆（回家还要用）。**随身小包** = 会话内临时状态（退房即弃）。**酒店房卡** = 纯内存 token（丢卡可补办，不应复印一份贴墙上）。错误地把房卡复印件存进托运箱，等于把**短期凭证长期化**——安全风险。持久化策略就是：**什么进托运、什么只揣兜里**。

---

## ~/.claude/ 布局总表

以下为 2026-12 官方文档所述的**真实路径**（macOS/Linux；Windows 为 `%USERPROFILE%\.claude`）。设置优先级（高→低）：托管（managed）策略 > 命令行参数 > `.claude/settings.local.json` > `.claude/settings.json` > `~/.claude/settings.json`。

| 路径 | 内容类型 | 典型持久化 | 备注 |
|------|----------|------------|------|
| `~/.claude.json` | 全局配置：账号、项目信任、个人 MCP、UI 开关 | 是 | 与 `~/.claude/settings.json` 是两个文件 |
| `~/.claude/settings.json` | 用户级设置（权限、hooks、模型、env） | 是 | 项目级另有 `.claude/settings.json`、`.claude/settings.local.json`；企业用 managed 设置 |
| `projects/<project>/<session-id>.jsonl` | 会话 transcript | 是 | 单文件追加式 JSONL；默认按 `cleanupPeriodDays`（30 天）清理 |
| `projects/<project>/<session-id>/tool-results/` | 大工具输出/超长消息外置 | 随会话 | 体积大；随 transcript 一起清理 |
| `projects/<project>/memory/` | 自动记忆（`MEMORY.md` + 主题文件） | 是 | **不随保留期清理**；见第 9 篇 |
| `file-history/<session-id>/` | 编辑前文件快照（checkpoint/rewind） | 是（可选） | 保留最近 100 个 checkpoint 的快照 |
| `history.jsonl` | 你输入过的 prompt 历史 | 是 | 上箭头、`Ctrl+R`、`!` 补全 |
| `debug/` | 调试日志（`--debug` / `/debug`） | 否 | 排障用；可删 |
| `shell-snapshots/` | Bash 工具的 shell 快照 | 否 | 正常退出即删 |
| `sessions/` | 运行中会话的小文件 | 否 | 并发/崩溃检测；退出时移除 |
| `plugins/` | 已安装插件与 marketplace | 视安装方式 | 由 `claude plugin` 管理 |
| `cache/changelog.md` | 变更日志缓存 | 否 | 可重建 |
| `todos/`、`statsig/`、`logs/` | 旧版目录 | 否 | 官方标注为 legacy，当前版本不再写入 |
| `~/.claude/.credentials.json` | 登录凭证（Linux/Windows） | 是 | macOS 默认在 Keychain（`Claude Code-credentials`）；**绝不同步** |
| `agent-memory/` | 子代理持久记忆（`memory: user/project`） | 是 | 与主会话 auto memory 分开；见第 10 篇 |
| `plans/`、`tasks/`、`paste-cache/`、`uploads/`、`usage-data/`、`backups/` 等 | 计划文件、任务列表、粘贴/上传缓存、`/insights` 报告、`~/.claude.json` 备份 | 视需要 | 细节与保留规则见官方 `claude-directory` 页；`backups/` 保留最近 5 份 |

---

## AppState slice 持久化矩阵

| Slice | 持久化 | 理由 |
|-------|--------|------|
| `config` | 是 | 用户显式选择应跨会话保留（`settings.json` 等） |
| `session` | 部分 | `sessionId`/cwd 由 transcript 路径与内容体现；瞬时指针不必 |
| `tools.active` | 否 | 进程内队列；续接时重建 |
| `tools.registryVersion` | 否 | 教学字段；续接时由当前 CLI 版本与工具集重新确定 |
| `ui.theme` | 是 | 用户偏好 |
| `ui.modalStack` | 否 | 会话 UI 瞬态 |
| `tools.lastError` | 否 | 提示后即消 |

---

## 策略代码示意

```typescript
// persistence/policy.ts — 教学示意
export const PERSIST_DEBOUNCE_MS = 400;

export function shouldPersistConfig(prev: AppState, next: AppState): boolean {
  return prev.config !== next.config;
}

export function shouldTouchSessionMeta(prev: AppState, next: AppState): boolean {
  return (
    prev.session.sessionId !== next.session.sessionId ||
    prev.session.cwd !== next.session.cwd
  );
}

/** 仅内存、不落盘的字段（点分路径，与上方持久化矩阵一一对应） */
export const EPHEMERAL_FIELDS = [
  "tools.active",
  "tools.registryVersion",
  "tools.lastError",
  "ui.modalStack",
] as const;
```

> `shouldTouchSessionMeta` 中的「meta」是教学叫法；真实 Claude Code 没有单独的 `meta.json`，会话身份由 `projects/<project>/<session-id>.jsonl` 的文件名与内容承载。

---

## Mermaid：数据落盘决策树

```mermaid
flowchart TD
  Q[状态变更] --> A{敏感凭证?}
  A -->|是| T["不进配置：由凭证存储管理（Keychain / .credentials.json 600），不同步"]
  A -->|否| B{用户显式配置?}
  B -->|是| P[settings.json（用户 / 项目 / 本地）]
  B -->|否| C{会话恢复需要?}
  C -->|是| H["projects/{project}/{session-id}.jsonl 追加"]
  C -->|否| D{可重建缓存?}
  D -->|是| X[cache — 可丢]
  D -->|否| M[内存瞬态 — 不落盘]
```

### 图2：写入时序

```mermaid
sequenceDiagram
  participant S as store
  participant Q as persist queue
  participant FS as ~/.claude
  S->>Q: config 变更
  Q->>Q: debounce
  Q->>FS: atomic write settings.json
  S->>FS: append transcript（独立高频通道）
```

---

## 丢弃策略

| 数据 | 丢弃时机 | 实现 |
|------|----------|------|
| 内存 tool 队列 | 进程退出 | 自然 GC |
| cache | 磁盘配额 / TTL | LRU（如 `cache/changelog.md` 可重建） |
| 旧会话 | `cleanupPeriodDays`（默认 30 天）自动清理，或 `claude purge [path]` 按项目清理 | 官方保留策略 |
| 实验性 UI 状态 | 每次启动 | 不 hydrate |

---

## 环境变量与覆盖

| 变量 / 开关 | 作用 | 来源 |
|------|------|------|
| `CLAUDE_CONFIG_DIR` | 替换 `~/.claude` 根（设置、会话历史、插件与 `.claude.json`） | 官方 |
| `CLAUDE_CODE_PROJECT_DIR_NAME` | 自定义 `projects/<project>` 目录名 | 官方 |
| `CLAUDE_CODE_SKIP_PROMPT_HISTORY` | 不写 transcript 与 prompt 历史 | 官方 |
| `--no-session-persistence` | 单次 `claude -p` 运行不落盘 | 官方 CLI 参数 |

> 本节不使用 `XDG_CONFIG_HOME`、`CLAUDE_NO_PERSIST` 这类非官方变量；若自建实现需要类似开关，请自行命名并明确标注为教学命名，不要冒充 Claude Code 行为。

---

## 安全基线

```typescript
export async function ensurePrivateDir(dir: string) {
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
}
```

| 项 | 建议 |
|----|------|
| settings | `chmod 600` |
| token 文件 | 避免 world-readable |
| 日志 / transcript | 默认不含 API key；过滤 env；注意 transcript 为明文存储（工具读过的 `.env`、命令输出都会写入 jsonl） |

> **凭证单独说明**：OAuth 登录凭证不存入 `settings.json`。macOS 默认存 Keychain（`Claude Code-credentials`）；Linux / Windows 存 `~/.claude/.credentials.json`（建议权限 `600`）。凭证不应纳入 dotfiles / Syncthing 同步，也不要提交到仓库。

---

## 与 History / Memdir 的协同

| 模块 | 持久化角色 |
|------|------------|
| History | 大块：`projects/<project>/<session-id>.jsonl` transcript 与 `file-history/` 快照 |
| Memdir / auto memory | 中块：真实 auto memory 在 `projects/<project>/memory/`（`MEMORY.md` + 主题文件） |
| settings | 小块：用户 / 项目 / 本地 / 托管 settings 与 `~/.claude.json` |
| 冲突 | Memdir 与 settings 勿重复存同一真相源 |

---

## 表：同步到多台机器

| 目录 | 适合 dotfiles | 风险 |
|------|---------------|------|
| `~/.claude/settings.json` | 高 | 模型默认值可能不同机不同 |
| 项目 `.claude/settings.json` | 高（随仓库提交） | 个人覆盖放 `settings.local.json`，不要提交 |
| `~/.claude.json` | 中 | 含账号与项目信任信息，谨慎同步 |
| `projects/<project>/memory/` | 中 | 冲突需人工合并 |
| `projects/` 下 transcript | 低-中 | 体积大，且为明文（可能含工具输出中的密钥） |
| `file-history/` | 否 | 仅本地回滚用，体积大 |
| `~/.claude/.credentials.json` / Keychain | **绝不同步** | 凭证泄露风险 |
| `cache/`、`debug/`、`shell-snapshots/` | 否 | 可重建或临时 |

---

## 小结

持久化策略回答三个问题：**要不要存、存哪、何时写**。`config` 与 `ui` 偏好进 settings；**会话真相**进 `projects/<project>/<session-id>.jsonl`（长期笔记进 `projects/<project>/memory/`）；**工具运行时队列**留在内存；**缓存**随时可牺牲；**凭证**独立存放、绝不同步。统一根目录 `~/.claude/` 降低支持成本。

---

## 自测

1. 为何 transcript 适合 append，而 settings 适合全量原子写？  
2. debounce 与「进程被 kill -9」如何折中（退出钩子）？  
3. `CLAUDE_CONFIG_DIR` 改变后 History 旧路径如何迁移或提示？

---

## 退出钩子与 fsync 策略

| 信号 | 行为 |
|------|------|
| `SIGINT` / `SIGTERM` | 清空 debounce 队列并同步 flush |
| `uncaughtException` | 尽力写 `crash.json`；避免复杂逻辑 |
| `kill -9` | 无法捕获；依赖原子写与下次启动修复 |

```typescript
// 教学示意：仅适合 CLI 进程退出场景；库代码不要注册全局信号处理
export function registerExitFlush(flush: () => Promise<void>, timeoutMs = 2000) {
  let flushing = false;
  const run = (signal: NodeJS.Signals) => {
    if (flushing) return; // 重复收到信号只 flush 一次
    flushing = true;
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, timeoutMs));
    void Promise.race([
      flush().catch((e) => console.error("[exit-flush]", e)),
      timeout, // flush 卡死时也能退出
    ]).finally(() => {
      // 保留信号语义：SIGINT → 130，SIGTERM → 143（不要无条件 exit(0)）
      process.exit(signal === "SIGINT" ? 130 : 143);
    });
  };
  process.once("SIGINT", () => run("SIGINT"));
  process.once("SIGTERM", () => run("SIGTERM"));
}
```

生产环境可酌情对关键文件 `fsync`，在**延迟**与**崩溃丢失窗口**之间取舍。

---

## 配额与轮转（日志 / cache）

| 类型 | 建议上限 / 清理方式 | 动作 |
|------|----------|------|
| 单会话 transcript | 无固定上限；默认按 `cleanupPeriodDays`（30 天）清理；`-p`/SDK 可用 `CLAUDE_CODE_TRANSCRIPT_LOCAL_GC` 限制增长 | 定期 `/compact` 或 `/clear`；大输出已外置到 `tool-results/` |
| 自动记忆 `MEMORY.md` | 前 200 行 / 25KB 载入；超出会被提醒精简 | 用 `/memory` 整理、拆分主题文件 |
| 全局 cache | 例如 2GB（自建实现） | LRU |
| 诊断日志 | 按日 + 总大小 | 压缩归档或删除 |

---

**上一节**：[06-migrations.md](./06-migrations.md) · **下一节**：[08-overview.md](./08-overview.md)
