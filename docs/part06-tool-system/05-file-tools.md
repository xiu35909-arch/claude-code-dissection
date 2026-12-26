# 6.5 Read / Edit / Write / NotebookEdit — 先读后写与文件工具

> **前置阅读**：[6.1 全景](./index.md) · [6.3 治理流水线](./03-governance-pipeline.md)

> **命名说明**：v2.1.88 快照社区还原里，源码内部常量常写作 `FileRead` / `FileEdit`；当前 CLI 工具名是 `Read` / `Edit` / `Write`，权限规则与 Hook matcher 都用后者。本节统一用官方名，必要时括注旧名。

---

## 学习目标

完成本节学习后，你应该能够：

1. **解释** `Edit` **强制先** `Read`（read-before-edit）的产品与安全理由。
2. **描述**「盲改拦截」在实现上的几种形态：会话内读取记录 + mtime 比对、可选的 ETag / readToken、版本向量。
3. **对比** 文本 `Edit` / `Write` 与 `NotebookEdit` 在字段与冲突处理上的差异。
4. **列举** 路径规范化、`..` 穿越、符号链接跟随等常见校验点。
5. **将** 文件工具接入 PreToolUse / 权限：按扩展名、目录、行数阈值分级。

---

## 生活类比：手术核对清单

**先读后改**像**手术前核对患者手环**：你不能凭记忆动刀。模型在没有**当前文件内容上下文**（或等价的读取记录）时被拒绝编辑，就像**未核对 ID 拒绝麻醉**——麻烦一秒，避免灾难级误切。

**Notebook** 则是「**多部位手术**」：每个单元格有独立 `cell_id`，改错一格不影响整本病历的页码体系（但若结构错乱仍会事故）。

---

## 工具职责表（官方字段）

| 工具 | 主要职责 | 典型输入 | 典型输出 / 行为 |
|------|----------|----------|------------------|
| `Read` | 读文本、图片、PDF、notebook 单元格 | `file_path`, `offset?`, `limit?`（PDF 有 `pages?`） | 带行号的内容；超限时给 `PARTIAL view` 提示或错误 |
| `Edit` | 精确字符串替换 | `file_path`, `old_string`, `new_string`, `replace_all?` | 替换结果；`old_string` 不唯一或不匹配时报错 |
| `Write` | 新建或整文件覆盖 | `file_path`, `content` | 写入结果；部分模型/文件类型要求先读 |
| `NotebookEdit` | 改 `.ipynb` 单元格 | `notebook_path`, `cell_id?`, `new_source`, `cell_type?`, `edit_mode?`（`replace` 默认 / `insert` / `delete`） | 单元格更新；替换代码单元会清空其输出 |

---

## 先读后写：官方规则与实现形态

**官方文档可查（2026-12）**：

- **Read-before-edit 检查**：`Edit` 要求当前会话里先读过该文件，且被 `PARTIAL view` 截断的读不算。
- **模型差异**：Opus 4.6、Haiku 4.5 及更早模型**总是**要求先读；较新模型在「读取不会触发权限提示且 `Read` 工具可用」时可以直接编辑未读文件。
- **`Write`**：对已存在文件有同样的先读要求（新文件不需要）；notebook 与只读过一部分的文件在所有模型上都要求先读。
- **Bash 视图**：用 `cat`、`head`、`tail`、`sed -n 'X,Yp'`、`grep`/`rg` 等无管道地看过单文件，也算「已读」。
- **磁盘变化**：文件在读取后被改，只要 `old_string` 仍能精确且唯一匹配，`Edit` 仍可安全应用，并在结果里提醒重新读取。

**社区对 v2.1.88 快照的还原（未经官方确认）**：会话内维护文件读取状态（记录路径、时间戳，编辑前与文件 mtime / 内容比对），不一致时拒绝并提示重读；**不存在**「Read 返回 readToken、Edit 必须带上」这种显式令牌协议。

| 机制 | 做法 | 优点 | 缺点 | 性质 |
|------|------|------|------|------|
| 会话读取记录 + mtime | 近期 `Read` 记录 path + mtime/hash | 实现快、无感 | 会话外不共享 | 产品可观察行为 / 社区还原 |
| 显式 `readToken` | Read 返回 token，Edit 必须带上 | 强一致 | API 冗长 | **可选增强设计**（非源码） |
| 版本号 / ETag | 文件 mtime / content hash | 可检测并发修改 | 时钟/缓存问题 | **可选增强设计**（非源码） |

---

## 教学示意（非源码）：盲改拦截（概念）

> 下面按「会话内读取记录 + mtime 比对」的形态写，**不是泄露源码**；`readToken` 只作为进阶思路在注释里提及。

```typescript
import fs from "node:fs/promises";

interface ReadRecord {
  filePath: string;
  mtimeMs: number;
  contentHash: string;
  readAt: number;
}

// 会话级读取记录（教学简化：一个会话一个 Map）
const recentReads = new Map<string, ReadRecord>();

async function readTool(input: { file_path: string }): Promise<{ content: string; mtimeMs: number }> {
  const stat = await fs.stat(input.file_path);
  const content = await fs.readFile(input.file_path, "utf8");
  recentReads.set(input.file_path, {
    filePath: input.file_path,
    mtimeMs: stat.mtimeMs,
    contentHash: sha256(content),
    readAt: Date.now(),
  });
  return { content, mtimeMs: stat.mtimeMs };
}

async function editTool(input: { file_path: string; old_string: string; new_string: string }) {
  const snap = recentReads.get(input.file_path);
  if (!snap) {
    return { error: "read_before_edit_required", hint: "请先使用 Read 读取该文件" };
  }
  const stat = await fs.stat(input.file_path);
  if (stat.mtimeMs !== snap.mtimeMs) {
    return { error: "stale_read", hint: "文件已变化，请重新读取" };
  }
  // 校验 old_string 在当前内容中精确且唯一出现，再替换；……应用编辑
}
```

> 进阶设计（非源码）：若需要跨会话/跨进程的强一致，可让 `Read` 返回签名的 `readToken`，`Edit` 必须带回。这比会话缓存更强，但公开产品不是这么做的。

---

## NotebookEdit：结构化编辑

Notebook 是 JSON，编辑应尽量避免「整文件字符串替换」；官方工具按 `cell_id` 定位单个单元格，支持三种模式：

```typescript
// 教学示意：NotebookEdit 的主要字段（对应官方文档描述）
const NotebookEditInput = z.object({
  notebook_path: z.string(),
  cell_id: z.string().optional(),      // insert 时可省略，表示插到最前
  new_source: z.string(),
  cell_type: z.enum(["code", "markdown"]).optional(), // insert 时必填
  edit_mode: z.enum(["replace", "insert", "delete"]).default("replace"),
});
```

**补充**：改幻灯片某一页的备注，不应重排整份 PPTX 的 XML——应定位到 `slideId`。替换代码单元会清空其执行计数与保存的输出，需要时得重跑。

---

## Mermaid：先读后写状态机

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> ReadDone: Read成功
  ReadDone --> EditOk: Edit（有读取记录且文件未变）
  ReadDone --> Stale: 磁盘文件变更
  Stale --> ReadDone: 重新Read
  EditOk --> Idle: 会话清理可选
  Idle --> BlockedEdit: Edit无先读
  BlockedEdit --> Idle: 返回错误提示
```

```mermaid
flowchart LR
  R["Read"]
  REC["读取记录（mtime / hash）"]
  E["Edit"]
  W["Write"]
  NB["NotebookEdit"]
  R --> REC
  REC --> E
  REC --> W
  R -->|"同会话已读"| NB
```

---

## 路径与安全校验清单

| 检查项 | 说明 |
|--------|------|
| `path.resolve` + `path.relative` | 防 `..` 逃逸；**不要**用 `startsWith(root)` 做前缀判断（`/repo-evil` 会蒙混过关） |
| 符号链接 | 用 `fs.realpath` 解析后再判断是否仍在仓库根内 |
| 二进制大文件 | 读时截断或拒绝；`Edit` 不处理非 UTF-8 文件 |
| `.env` / 密钥文件 | 更高权限或脱敏展示 |
| 行尾与编码 | 统一 `LF` / `utf8` 减少伪冲突 |
| 工作目录外写入 | 默认**请求批准**而非禁止；可用 `additionalDirectories` 扩展，或用 `permissions.blockWritesOutsideWorkingDirectories` 硬阻断 |

---

## PreToolUse 钩子示例（伪代码）

> Hook 输出按官方 `PreToolUse` 协议简化（`hookSpecificOutput.permissionDecision`，见第 16 篇）。

```typescript
// 教学示意（非源码）：PreToolUse 对 Edit 的敏感路径拦截
hooks.preToolUse = async ({ tool, tool_input }) => {
  if (tool === "Edit" || tool === "Write") {
    const p = (tool_input as { file_path?: string }).file_path ?? "";
    if (p.endsWith(".pem") || p.includes(".ssh/")) {
      return {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason: "敏感路径需人工模式",
        },
      };
    }
  }
  return {}; // 不表态：交给后续权限规则处理
};
```

---

## 与 Glob / Grep 的协作

| 步骤 | 工具 |
|------|------|
| 发现候选文件 | `Glob`（或 Bash 的 `find`） |
| 确认内容上下文 | `Grep` / `Read` |
| 小范围修改 | `Edit` |
| 整文件重写 / 新建 | `Write` |
| 笔记本实验 | `NotebookEdit` |

---

## 冲突与合并（概念表）

| 场景 | 策略 |
|------|------|
| 同时编辑 | 读取记录不匹配 → 要求重读 |
| `old_string` 不匹配 | 返回匹配失败原因，提示重读 |
| `old_string` 多次出现 | 要求更长上下文，或 `replace_all: true` |
| Notebook cell 删除 | `cell_id` 不存在 → 明确错误 |

---

## 遥测建议

| 事件（建议观测项） | 字段 |
|------|------|
| `file_read` | `bytes`, `truncated`, `offset`, `limit` |
| `file_edit` | `replace_all`, `applyResult` |
| `read_before_edit_blocked` | `path` 哈希化 |
| `notebook_edit` | `edit_mode` |

---

## 常见反模式

| 反模式 | 后果 |
|--------|------|
| 允许无读直接写 | 覆盖他人变更、模型幻觉 patch |
| 整文件覆盖大仓库 | 费用与审查困难 |
| Notebook 当纯文本改 | JSON 结构损坏 |
| 用 `startsWith` 做路径前缀校验 | 同前缀兄弟目录绕过 |

---

## 小结

- **`Read`** 是 **`Edit` / `Write`** 的前置条件；**盲改拦截**把「幻觉式修改」变成**可恢复错误**。
- **NotebookEdit** 应以 **cell 身份**（`cell_id`）为第一公民。
- **路径与敏感文件**策略应落在 **`validateInput` / PreToolUse / 权限规则**；路径校验用 `path.relative` + `realpath`。
- **工作目录外写入**默认是请求批准，不是硬禁止。

---

## 自测题

1. 「会话内读取记录 + mtime 比对」与「显式 `readToken`」各自的优劣是什么？为什么公开产品更接近前者？
2. 若多进程并发写同一文件，仅靠会话缓存是否足够？
3. Notebook 输出区（outputs）在替换代码单元时会发生什么？是否应默认清空以防泄露旧图？
4. 为什么 `resolved.startsWith(repoRoot)` 不是安全的路径校验？

**上一节**：[6.4 BashTool](./04-bash-tool.md) · **下一节**：[6.6 搜索工具](./06-search-tools.md)
