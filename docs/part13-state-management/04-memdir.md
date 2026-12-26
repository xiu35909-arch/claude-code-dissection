# 第13篇：状态管理 · 第4节 Memdir — 基于文件系统的记忆目录

> **Memdir** 指一类「把结构化偏好与长期记忆落在磁盘目录」的方案：人类可读、可 diff、可备份，并与 `AppState` / 副作用层松耦合。
>
> **定位**：本节的「Memdir」是**教学命名**的设计模型，不是 Claude Code 的官方模块或实际目录。Claude Code 当前真实的自动记忆（auto memory）位于 `~/.claude/projects/<project>/memory/`（`MEMORY.md` 索引 + 主题文件），见第 9 篇与官方文档 https://code.claude.com/docs/en/memory 。下文用示例根目录 `<memdir>/` 表示这个教学示例目录。

---

## 学习目标

| 能力项 | 说明 |
|--------|------|
| **布局** | 为教学示例的记忆目录 `<memdir>/` 设计多级目录与文件命名规范（真实 auto memory 路径见第 9 篇） |
| **原子性** | 使用临时文件 + rename 保证崩溃下不损坏主文件 |
| **模式** | 区分「键值偏好」「片段记忆」「索引清单」三类文档 |
| **同步** | 与 store 的 `subscribe` 或显式 `flush()` 协调 |
| **隐私** | 用户可整体打包导出或 `.gitignore` 式排除 |

---

## 生活类比：书房抽屉里的分类便签

有人喜欢把所有备忘写在一个巨型 Word 里——**难找、难合并**。Memdir 像是在书房设了**多个贴好标签的抽屉**：「常用联系人」「菜谱」「项目 A 灵感」。每张便签是一张**独立小文件**，搬家时整抽屉端走即可。Agent 读记忆时不必一次加载全部，可按**路径约定**只打开相关抽屉，**降低 token 与延迟**。

---

## 目录结构示意

下面的 `<memdir>/` 是**教学示例目录（非 Claude Code 实际路径）**，根路径由 `Memdir` 构造函数传入；真实 Claude Code 的 auto memory 目录与「`MEMORY.md` 索引 + 主题文件」结构见第 9 篇。

```text
<memdir>/                   # 教学示例根目录（可由构造参数 root 指定）
├── preferences/
│   ├── editor.json
│   └── shortcuts.yaml
├── projects/
│   └── acme-app/
│       ├── context.md
│       └── decisions/
│           └── 2026-04-02-auth.md
└── index.json             # 可选：轻量索引，指向热点文件
```

---

## 读写 API 示意

```typescript
// memdir/Memdir.ts — 教学示意（非源码）
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export class Memdir {
  private readonly root: string;

  constructor(root: string) {
    this.root = path.resolve(root);
  }

  private resolve(rel: string): string {
    if (path.isAbsolute(rel)) throw new Error("path traversal：不接受绝对路径");
    if (rel.includes("\0")) throw new Error("path traversal：非法字符");
    const full = path.resolve(this.root, rel);
    // 用 path.relative 而非 startsWith：避免 /root-evil 被 /root 前缀放行
    const r = path.relative(this.root, full);
    if (r === "" || r.startsWith("..") || path.isAbsolute(r)) {
      throw new Error("path traversal");
    }
    return full;
  }

  async readText(rel: string): Promise<string | null> {
    const target = this.resolve(rel); // 校验放在 try 外：非法路径要抛出，而不是被当成「不存在」
    try {
      return await fs.readFile(target, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  }

  async writeTextAtomic(rel: string, body: string): Promise<void> {
    const target = this.resolve(rel);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const tmp = `${target}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(tmp, body, "utf8");
      await fs.rename(tmp, target);
    } catch (err) {
      await fs.rm(tmp, { force: true }).catch(() => {});
      throw err;
    }
  }

  /** 非原子的读-改-写：并发调用会丢更新，需由外层单写队列或锁文件串行化 */
  async mergeJson(rel: string, patch: Record<string, unknown>): Promise<void> {
    const raw = (await this.readText(rel)) ?? "{}";
    const cur = JSON.parse(raw) as Record<string, unknown>;
    const next = { ...cur, ...patch };
    await this.writeTextAtomic(rel, JSON.stringify(next, null, 2));
  }
}
```

> 路径校验的两个反例应被拒绝：`resolve("../mem-evil/x")`、`resolve("/etc/passwd")`；合法相对路径 `resolve("preferences/editor.json")` 应通过。常见的错误写法 `full.startsWith(this.root)` 是经典前缀绕过——`<root>-evil` 同样以 `<root>` 开头。若目录内可能含不可信符号链接，写入前还应 `fs.realpath` 父目录后再核对一次。

最小单测示意（`node:test` / `vitest` 均可）：

```typescript
test("rejects path traversal", () => {
  const mem = new Memdir("/home/u/mem");
  expect(() => (mem as any).resolve("../mem-evil/x")).toThrow("path traversal");
  expect(() => (mem as any).resolve("/etc/passwd")).toThrow("path traversal");
  expect((mem as any).resolve("preferences/editor.json")).toBe(
    "/home/u/mem/preferences/editor.json"
  );
});
```

---

## 与 AppState 的映射

| AppState 路径 | Memdir 文件 | 说明 |
|---------------|-------------|------|
| （不映射自 `config`） | `<memdir>/projects/<slug>/context.md` | 项目级上下文：长文，按需加载；单向只读投影 |
| （不映射自 `config`） | `<memdir>/preferences/user-notes.md` | 用户显式「记住」的笔记，人工可编辑 |

> **避免双源真相**：`config.experimental` 的唯一真相源保留在 `settings.json` 的配置域（见第 2、3、7 节），不要复制一份到 memdir 文件；index.md 附录的反模式表也警告「settings + mem 同字段 = 双源真相」。若确需在 Memdir 展示它，只做单向只读投影，不写回。

---

## Mermaid：加载与脏写回

```mermaid
flowchart LR
  subgraph Boot["进程启动"]
    L["扫描 memdir/index.json"]
    L --> H[hydrate 进 config / 缓存]
  end
  subgraph Run["运行期"]
    U[用户或 Agent 更新偏好]
    U --> S[store dispatch]
    S --> F[标记 memdir dirty]
    F --> W[debounce flush]
    W --> FS[("memdir/")]
  end
```

### 图2：多进程与文件锁（概念）

```mermaid
sequenceDiagram
  participant P1 as 进程A
  participant P2 as 进程B
  participant FS as memdir/preferences/editor.json
  P1->>FS: atomic write
  P2->>FS: read 合并意图
  Note over P1,P2: 生产可加重试 / lockfile / 单写者进程
```

---

## 结构化存储：Markdown + frontmatter

```markdown
---
id: decision-auth-20260402
project: acme-app
tags: [auth, oauth]
---

# 决策：采用 OAuth2+PKCE

原因：……
```

解析时先读 YAML 头，正文供人类与 Agent 共读。

---

## 表：Memdir vs 单一大 JSON

| 维度 | Memdir 多文件 | 单文件 JSON |
|------|---------------|-------------|
| 合并冲突 | 文件级，较易手工解决 | 整文件冲突 |
| 部分读取 | 易 | 需解析全量 |
| 备份 | rsync 友好 | 单点 |
| 一致性 | 需索引或约定 | 天然单快照 |

---

## 副作用集成片段

按「文件路径 → 待写任务」做 per-key debounce：每次调用可写不同文件（如 `preferences/editor.json`、`preferences/user-notes.md`、`index.json`），写成功后才清除待写标记，失败则保留以便下次变更或退出时重试。

```typescript
// memdir/flush.ts — 教学示意（非源码）
type Job = { timer: NodeJS.Timeout; getBody: () => string };
const pending = new Map<string, Job>();

export function scheduleMemdirFlush(
  mem: Memdir,
  rel: string,
  getBody: () => string,
  delayMs = 400
): void {
  const prev = pending.get(rel);
  if (prev) clearTimeout(prev.timer);
  const timer = setTimeout(async () => {
    const job = pending.get(rel);
    if (!job) return;
    try {
      await mem.writeTextAtomic(rel, job.getBody());
      pending.delete(rel); // 只有写成功才清除
    } catch (err) {
      // 失败时保留 pending：下次同路径变更或调用 flushMemdir 时重试
      console.error("[memdir] flush failed", rel, err);
    }
  }, delayMs);
  pending.set(rel, { timer, getBody });
}

/** 退出前或需要强一致时调用：忽略 debounce，立即写完全部待写文件 */
export async function flushMemdir(mem: Memdir): Promise<void> {
  for (const [rel, job] of [...pending]) {
    clearTimeout(job.timer);
    await mem.writeTextAtomic(rel, job.getBody());
    pending.delete(rel);
  }
}
```

> 可测点：连续两次对同一路径调用只应产生 1 次写盘；写盘抛错后 `pending` 仍在，重试成功才清除。

---

## 隐私与合规

| 项 | 建议 |
|----|------|
| 路径 | 默认在用户 home，不进入项目仓库 |
| 导出 | 提供「导出记忆包」显式勾选范围 |
| 清理 | 真实 Claude Code 用 `claude purge [path]` 按项目清理 transcript、自动记忆等（官方命令，见 https://code.claude.com/docs/en/claude-directory#clear-local-data ）；**不存在** `claude mem purge --older-than` 这类命令。自建 Memdir 可另写导出/清理脚本，并注明非官方。 |

---

## 小结

Memdir 用**文件系统当数据库**：扩展性好、可人工审计、与 Git 式工作流相容。关键是 **原子写、路径净化、脏标记 + debounce**，以及与 `AppState` 的**单向数据流**（state 为源，磁盘为投影）。再次强调：本节是教学设计，真实 Claude Code auto memory 的路径与格式以第 9 篇和官方文档为准。

---

## 自测

1. 为何 `writeTextAtomic` 要先写临时文件再 `rename`？  
2. `<memdir>/index.json` 与真实文件不同步时如何修复？  
3. 多机器同步 Memdir 时有哪些冲突解决策略？

---

**上一节**：[03-side-effects.md](./03-side-effects.md) · **下一节**：[05-history.md](./05-history.md)
