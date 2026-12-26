# 第13篇：状态管理 · 第5节 History — 会话历史与续接（claude -c）

> 会话历史不仅是聊天记录：**transcript、压缩摘要、文件检查点**共同决定能否可靠 **resume**。本节先按 2026-12 官方文档说明 `claude -c` / `--resume` 的真实存储与续接，再把「会话元数据」「健康检查」等作为教学设计展开。
>
> **定位**：标题里的 History 层是教学抽象；Claude Code 真实会话存储是 `~/.claude/projects/<project>/<session-id>.jsonl` 单文件追加式 JSONL（官方文档 https://code.claude.com/docs/en/sessions ）。文中 `sessions/<id>/meta.json`、`checkpoints/` 等子目录**不是**真实布局，仅作反例或教学设计提及。

---

## 学习目标

| 能力项 | 说明 |
|--------|------|
| **模型** | 区分 transcript、压缩摘要、checkpoint（rewind 文件快照）与会话元数据 |
| **续接** | 解释 `-c` / `--continue`、`--resume`、`--fork-session` / `/branch` 的分工 |
| **压缩** | 长会话下裁剪与摘要策略对 state 的影响 |
| **一致** | 恢复后 `sessionId`、cwd、模型、权限模式的对齐 |
| **排错** | 损坏历史文件或格式变化时的降级路径（`/export`、按 ID 恢复、新建会话） |

---

## 生活类比：电视剧的「上一集回顾」

追剧时点「继续观看」，播放器要知：**哪一季哪一集**、**上次看到第几分钟**、**字幕语言**是否照旧。若云端记录损坏，至少从头播——对应 **无法续接则新开 session**。History 就是这份**播放进度 + 剧情摘要**：全量台词（transcript）太大时，用「前情提要」（压缩摘要）换体积。

---

## 历史数据分层

Claude Code 当前（2026-12 官方文档）把会话记录存成**单文件追加式 JSONL**，没有 `sessions/<id>/meta.json` 或 `checkpoints/` 子目录：

```text
~/.claude/
├── projects/
│   └── <project>/                       # 工作目录路径，非字母数字字符替换为 -
│       ├── <session-id>.jsonl           # 会话 transcript：一行一条记录
│       └── <session-id>/
│           ├── subagents/               # 子代理 transcript（同格式）
│           ├── tool-results/            # 大工具输出 / 超长消息 / MCP 图片的外置文件
│           └── mcp-tasks/               # 可恢复的 MCP 后台任务状态
├── file-history/
│   └── <session-id>/                    # 编辑前文件快照，供 /rewind 的 checkpoint 恢复
├── history.jsonl                        # 你输入过的 prompt 历史（上箭头、Ctrl+R）
└── sessions/                            # 运行中会话的小文件（并发/崩溃检测；退出即移除）
```

| 路径 | 用途 |
|------|------|
| `projects/<project>/<session-id>.jsonl` | transcript：消息、工具调用与结果，以及发给模型的请求内容（system prompt、工具定义、参数等）；每行是内部格式的 JSON 对象，随版本变化 |
| `projects/<project>/<session-id>/subagents/` | 子代理 transcript，格式与主会话一致 |
| `projects/<project>/<session-id>/tool-results/` | 大工具结果外置，避免撑爆 transcript / 上下文 |
| `file-history/<session-id>/` | 文件编辑前快照，用于 checkpoint 回滚（`/rewind`）；保留最近 100 个 checkpoint 的快照 |
| `history.jsonl` | prompt 历史，供上箭头召回与 `Ctrl+R` 搜索 |

> **三个容易混淆的概念**：
> - **transcript**：会话的完整追加记录（`projects/<project>/<session-id>.jsonl`）。
> - **压缩摘要**：`/compact` 或自动压缩后写入会话的摘要；续接时从最近一次压缩摘要 + 未摘要消息 + 之后的新消息继续。
> - **checkpoint**：Claude Code 里的 checkpoint 是 `/rewind` 用的文件快照（`file-history/`），**不是**「消息游标 + 摘要」。

---

## 元数据类型示意

以下是**教学示意（非源码）**：真实 transcript 的行格式是 Claude Code 内部格式、随版本变化；官方建议用 `/export` 或 hooks 收到的 `transcript_path` 等接口处理会话数据，而不是直接解析 jsonl。`SessionMeta` 是把「路径与首行信息可推断出的元数据」收拢成的教学类型，真实存储中并没有独立的 `meta.json`。

```typescript
// history/types.ts — 教学示意（非源码）
export interface SessionMeta {
  sessionId: string;
  projectPath: string;
  cwd: string;
  cliVersion: string;
  model: string;
  createdAt: string;
  updatedAt: string;
  /** 教学字段：分支/fork 场景下的父 session（真实实现用 /branch 或 --fork-session） */
  parentSessionId?: string;
}

export interface TranscriptLine {
  ts: string;
  role: "user" | "assistant" | "tool" | "system";
  /** 工具事件可含 invocation id */
  payload: Record<string, unknown>;
}

/** 教学示意：若自建「续接摘要快照」所需的形状；不等于真实 /rewind checkpoint */
export interface SummaryCheckpoint {
  id: string;
  atMessageIndex: number;
  summary: string;
  /** 大 payload 仅存引用，不内联全文（真实系统对应 tool-results/） */
  artifactRefs?: string[];
}
```

---

## 续接流程（claude -c）

先看真实分工（2026-12 官方文档 `sessions`）：

| 入口 | 真实行为 |
|------|----------|
| `claude -c` / `claude --continue` | 继续**当前目录**最近一次会话 |
| `claude --resume` | 打开会话选择器（picker） |
| `claude --resume <name\|session-id>` | 直接恢复指定名称或 ID 的会话；`--resume <transcript-path>` 可恢复指定 `.jsonl` |
| `/resume` / `/resume <name>` | 在会话内切换到另一个会话 |
| `claude -c --fork-session` / `--fork-session` | 复制会话另起分支（分配新 session ID），原会话保持不变；会话内对应 `/branch` |

续接时恢复的内容包括：对话历史（若压缩过，则为最近一次压缩摘要 + 未摘要消息 + 之后的消息）、模型、终端下的权限模式（有若干例外）、活跃 goal、会话级定时任务等；但 `--add-dir` 等启动参数**不会**被恢复，需要重新传入。官方还提示：两个终端同时续接同一会话会写同一个 transcript，可能丢消息，应改用 `--fork-session`。

下面把「先做健康检查、跳过损坏会话」写成**教学设计（非真实行为）**——真实 `claude -c` 直接续接最近会话，不做健康挑选：

```typescript
// history/resume.ts — 教学示意（非源码）
// 真实行为：claude -c 直接续接当前目录最近一次会话；
// 下面的健康检查与跳过策略是恢复健壮性设计建议，并非 Claude Code 既有实现。
export async function findLatestResumableSession(
  projectRoot: string
): Promise<SessionMeta | null> {
  const sessions = await listSessions(projectRoot);
  const sorted = sessions.sort(
    (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
  );
  for (const m of sorted) {
    if (await isSessionHealthy(m)) return m;
  }
  return null;
}

export async function continueSession(meta: SessionMeta): Promise<LoadResult> {
  const cp = await loadLatestSummaryCheckpoint(meta.sessionId);
  const tail = await readTranscriptTail(meta.sessionId, cp?.atMessageIndex);
  return { meta, summaryCheckpoint: cp, tail };
}
```

---

## Mermaid：续接时序

```mermaid
sequenceDiagram
  participant U as 用户
  participant CLI as claude -c
  participant H as History 层
  participant S as AppState
  U->>CLI: claude -c
  CLI->>H: 解析 project 目录（cwd 路径转写）
  H->>H: 定位最近会话的 jsonl 文件
  H-->>CLI: transcript（含最近压缩摘要）
  CLI->>S: hydrate session slice（sessionId、cwd）
  CLI->>S: 恢复模型 / 权限模式等会话状态
  Note over H: 健康检查与跳过损坏会话为教学设计，非真实行为
```

### 图2：消息流与压缩摘要

```mermaid
flowchart LR
  M0[msg 0] --> M1[msg 1]
  M1 --> M2[msg 2]
  M2 --> CP["压缩摘要（/compact 或自动压缩）"]
  CP --> M3[msg 3 ...]
  M3 --> M4[...]
  CP -.-> RESUME["续接起点：摘要 + 摘要后未压缩消息 + 之后的新消息"]
```

---

## 与 AppState 的映射

| History 字段 | AppState |
|--------------|----------|
| `sessionId`（jsonl 文件名） | `session.sessionId` |
| cwd（记录在 transcript / `~/.claude.json` 项目条目） | `session.cwd` |
| transcript 中记录的模型 | `config.model`（续接时恢复，可被 `--model` 覆盖） |
| 会话的权限模式 | `config.permissionMode`（终端续接时按官方规则恢复） |

> `session.resumedFromCheckpoint` 是教学字段；真实 Claude Code 没有它。`tools.registryVersion` 同样是教学字段，真实续接以 CLI 版本与当前可用工具集为准。

---

## 压缩与裁剪策略

| 策略 | 优点 | 风险 |
|------|------|------|
| 固定窗口保留 N 条 | 实现简单 | 丢早期上下文 |
| 压缩摘要（`/compact`、自动压缩） | 体积小 | 摘要失真 |
| 工具结果外置（真实：`tool-results/`） | transcript 轻、上下文省 token | 引用失效需检测 |
| 用户手动 `/compact [instructions]` | 可控，可指定保留重点 | 需用户理解压缩行为 |

---

## 表：健康检查 isSessionHealthy（恢复健壮性设计建议，非真实实现）

| 检查项 | 失败处理 |
|--------|----------|
| 会话文件可读 | 跳过 |
| transcript 尾部 JSON 合法 | 尝试截断修复或跳过 |
| 摘要索引 ≤ 消息数 | 丢弃无效摘要快照 |
| 磁盘只读 | 提示无写权限，禁止写模式续接 |

---

## 教学示意（非源码）：追加 transcript

```typescript
// history/append.ts — 教学示意（非源码）
export async function appendTranscriptLine(
  transcriptPath: string,
  line: TranscriptLine
): Promise<void> {
  await fs.appendFile(transcriptPath, JSON.stringify(line) + "\n", "utf8");
}
```

真实文件位于 `~/.claude/projects/<project>/<session-id>.jsonl`，每行是 Claude Code 内部格式的 JSON 对象，格式会随版本变化；若要写脚本消费会话数据，官方建议用 `/export`、hooks 收到的 `transcript_path`、`claude -p --output-format json` 或 Agent SDK，而不是直接解析 jsonl。生产环境可配合 **文件锁** 或 **单写队列** 避免并发 CLI 实例撕裂 jsonl。（单行追加 `< PIPE_BUF` 时 POSIX 通常原子，但并非跨平台保证。）

---

## 多实例与锁

较新版本的 Claude Code 会在 `~/.claude/sessions/` 放置运行中会话的小文件，用于检测并发会话与崩溃残留；下面是等价的通用**教学示意**：

```typescript
// 教学示意：advisory lock 文件（非源码）
type FileHandle = Awaited<ReturnType<typeof fs.open>>;

export async function withSessionLock<T>(
  lockDir: string,
  sessionId: string,
  fn: () => Promise<T>,
  staleMs = 10 * 60 * 1000
): Promise<T> {
  const lockPath = path.join(lockDir, `${sessionId}.lock`);
  let fd: FileHandle | null = null;
  try {
    fd = await fs.open(lockPath, "wx");
  } catch (err) {
    // 只有 EEXIST 才说明被占用；父目录不存在 / 无权限等应原样抛出
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    const st = await fs.stat(lockPath).catch(() => null);
    if (st && Date.now() - st.mtimeMs > staleMs) {
      await fs.rm(lockPath, { force: true }); // 清理疑似崩溃残留的过期锁
      fd = await fs.open(lockPath, "wx");
    } else {
      throw new Error("session busy");
    }
  }
  if (!fd) throw new Error("session busy");
  await fd.writeFile(JSON.stringify({ pid: process.pid, at: Date.now() }));
  try {
    return await fn();
  } finally {
    await fd.close();
    await fs.rm(lockPath, { force: true }).catch(() => {});
  }
}
```

---

## 小结

History 让 **时间维度** 成为一等公民：`transcript` 保真、压缩摘要换空间、`file-history` 快照支撑 `/rewind` 回滚。`claude -c` / `--resume` 是「从磁盘把会话 hydrate 回内存 AppState」的用户可见入口；**追加写入与健壮性设计**决定体验是否可靠（文中的健康检查是设计建议，非真实实现）。

---

## 自测

1. 续接时若模型从 A 换成 B，应在哪一层提示用户？  
2. 若自建摘要 checkpoint，`atMessageIndex` 与 jsonl 行号如何对齐（含 system 行）？  
3. 为何工具大结果适合外置 artifact 而非内联 transcript？

---

**上一节**：[04-memdir.md](./04-memdir.md) · **下一节**：[06-migrations.md](./06-migrations.md)
