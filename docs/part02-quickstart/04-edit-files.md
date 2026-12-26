# 2.4 编辑文件实操

> **本节目标**：让 Claude Code **创建并修改**你磁盘上的文件；理解 **先读后写** 的常见模式；对**权限审批菜单**（Yes / Yes, and don't ask again… / No）有明确判断标准。  
> **安全提醒**：在练习目录操作；涉及删除、批量重写时格外谨慎。

---

## 学习目标

- 能口述：**为什么代理往往要先读文件再编辑**。
- 能完成：创建新文件、修改现有文件、让代理**解释 diff 思路**。
- 看到权限提示时，能判断：**这次允许会不会越界**。

---

## 生活类比：改作文 vs 瞎编

- **不读文件就改** = 没看你作文就重写——容易跑题、覆盖错段落。
- **Read → 再 Edit / Write** = 先通读，再在原稿上批改——**上下文对齐**，冲突更少。  
 （v2.1.88 快照的源码内部常量名常写作 `FileRead` / `FileEdit`；当前 CLI 界面和日志里显示的是官方工具名 `Read`、`Edit`、`Write`。）

Claude Code 内置 **数十个工具**（v2.1.88 快照社区口径约 40+，2026-12 官方文档列出 50+），其中与文件强相关的主要包括：**读取** `Read`、**搜索** `Grep`/`Glob`（2026-12 官方文档：macOS/Linux/WSL 默认由 `Bash` 搜索替代）、**写入/编辑** `Write`/`Edit`、`NotebookEdit` 等。不同版本命名可能略有差异，但**「读→改」**节奏是通用的。

```mermaid
flowchart LR
  R[读取 Read] --> U[理解上下文]
  U --> P[拟定修改]
  P --> E[编辑 Edit/Write]
  E --> V[可选：再读验证]
```

---

## 准备工作：一个最小练习项目

```bash
mkdir -p ~/cc-edit-demo
cd ~/cc-edit-demo
claude
```

在对话里可以说：

```text
请在本目录创建一个 README.md，用中文写项目名称「练习仓」和一句简介，不要写其他文件。
```

---

## 流程拆解：Read → Edit / Write（概念层）

下表用**逻辑名称**描述流程；你终端里看到的工具名是 `Read`、`Edit`、`Write` 等（首次可对照旧内部名 `FileRead` / `FileEdit`），**不必死记拼写**，重在理解顺序。新文件用 `Write`，改已有文件用 `Edit`（精确替换待改片段）。

| 步骤 | 代理在做什么 | 你为什么要在意 |
|------|----------------|------------------|
| 1. 发现目标 | 决定改哪个路径 | 路径错了会改错文件 |
| 2. Read | 拉取当前内容 | 避免覆盖无关部分、对齐编码风格 |
| 3. 计划补丁 | 决定插入/替换哪些片段 | 大改前先看它计划是否合理 |
| 4. Edit/Write | 应用变更 | **此时磁盘会真的变化** |
| 5. 汇报 | 总结改了什么 | 你用 `git diff` 或打开文件核对 |

```mermaid
sequenceDiagram
  participant U as 你
  participant A as 代理
  participant F as 文件系统
  U->>A: 请修改 app.js 增加日志
  A->>F: Read app.js
  F-->>A: 返回内容
  A->>A: 生成修改方案
  A->>F: Apply 编辑
  F-->>A: 成功/失败
  A-->>U: 说明变更点
```

---

## 权限提示（选项菜单）到底在问什么？

当界面出现类似「是否允许写入某路径 / 运行某命令 / 修改某文件」的提示时，它不是 y/n 输入框，而是一个**选项菜单**：

```text
Do you want to proceed?
❯ 1. Yes
  2. Yes, and don't ask again for: ...
  3. No, and tell Claude what to do differently (esc)
```

- 用**方向键或数字**选择、`Enter` 确认；`Esc` 等同于选 **No**（不再说明）。
- 在 **Yes** 或 **No** 上按 `Tab` 可以给 Claude 留一句备注（同意/拒绝的理由）。
- **「Yes, and don't ask again…」** 对 Bash 命令、WebFetch 域名等会保存为规则（写入 git 仓库根目录的 `.claude/settings.local.json`，之后该仓库内长期生效）；对文件修改的「本会话不再问」只持续到会话结束。
- 不是每个提示都提供「不再问」或「顺便切到 auto 模式」，菜单里出现哪几项以当前提示为准。

下表可以帮你快速决策：

| 自检问题 | 若答案为「是」则倾向 |
|----------|----------------------|
| 路径是否在我**本意**的项目内？ | 更安全 |
| 是否是**敏感文件**（.env、密钥、私钥）？ | **先选 No**（或按 `Esc`），改用脱敏示例 |
| 是否会**大面积删除**我看不见的内容？ | **先选 No**，要求「先展示 diff 计划」 |
| 我是否**备份**或已提交 Git？ | 更有底气选 Yes |

> **关于默认模式**：2026-12 官方文档写明，**v2.1.283 及以后**，交互式终端与 VS Code 会话默认从 `auto` 模式起步（由后台分类器做安全检查，常规操作不再逐条问你）。想回到「逐个审批」的学习状态，可随时按 `Shift+Tab` 切到 `default`（界面标示 Manual）或 `acceptEdits`，也可以用 `claude --permission-mode default` 启动。工作目录内的 `Read` 通常不询问；审批菜单主要出现在 `Edit` / `Write`、`Bash`、联网等操作上。

**生活类比**：装修工要拆一面墙，**先让你签字**——选 Yes 不是「随便你」，而是「我确认这面墙可以拆」。

---

## 实操示例 1：创建新文件

**你说：**

```text
新建 src/greet.ts，导出一个函数 greet(name: string): string，
返回 `Hello, ${name}!`，并加一行注释说明用途。
```

**期望结果**：

- 代理可能先确认目录结构（`Bash` 的 `ls` 等），再调用 `Write` 写入文件。
- 若需创建 `src/`，第一次写文件时会看到**权限审批菜单**：`Yes` / `Yes, and don't ask again…` / `No`。

**你本地验证：**

```bash
cat src/greet.ts
```

---

## 实操示例 2：修改现有文件

先手动建一个「有瑕疵」的文件：

```bash
mkdir -p src
printf "export function add(a,b){return a+b}\n" > src/math.ts
```

**你说：**

```text
给 src/math.ts 里的 add 补上 TypeScript 类型标注，并格式化得更易读，不要改函数行为。
```

**期望观察点**：

- 是否出现 **Read** 再 **Edit**（`Edit` 通常要求先读过该文件——2026-12 官方文档：较新模型在读取无需审批且 `Read` 可用时可直接编辑未读文件；待替换的字符串必须唯一，否则会报错并要求扩大上下文）。
- 改完后运行（若你环境有 `tsc`）：

```bash
npx tsc --noEmit 2>/dev/null || echo "若无 tsconfig 可忽略"
```

---

## 改前 vs 改后（教学示意，非源码）

**改前 `src/math.ts`：**

```typescript
export function add(a,b){return a+b}
```

**改后（示意，非唯一正确答案）：**

```typescript
/** 返回两数之和 */
export function add(a: number, b: number): number {
  return a + b;
}
```

在对话里你可以追加一句：

```text
请用要点列表说明：你改了哪些 token，为什么不会改坏行为。
```

这能训练你**读代理的解释**，而不是盲信。

---

## 实操示例 3：拒绝与纠正

若代理提议写入错误路径，直接说：

```text
不要写在 src/math.ts，请改为 src/utils/math.ts，其他要求不变。
```

若你已批准（选了 **Yes**）但发现不对：

- **立即**用 Git 回滚（若已 `git init`）：

```bash
git checkout -- src/math.ts
# 或
git restore src/math.ts
```

- 若之前有检查点，也可以在会话里输入 `/rewind`（或输入为空时连按两次 `Esc`）把代码与对话回退到修改前。

这衔接下一篇 [2.6 Git 工作流](./06-git-workflow.md) 的安全习惯。

---

## 与「工具 / 权限模式」的关系

- **工具多** ≠ 一次全用上；与文件相关的几次调用就会拼出完整故事。
- **权限模式**决定：哪些操作免询问、哪些需要逐条批准。工作目录外的**写入**默认是「请求批准」而非「直接禁止」；想扩展可访问的目录，用 `/add-dir` 或 settings 里的 `additionalDirectories`，而不是「信任某个子目录」。入门阶段建议**偏保守**：用 `default`（Manual）或 `plan` 多确认；熟练后再用 `/permissions` 写 allow 规则、或切到 `acceptEdits` / `auto`。六种模式的完整对照见 [2.7 命令速查表](./07-cheatsheet.md) 与 [第 7 篇 7.2 六种权限模式](../part07-permissions/02-six-modes.md)。

```mermaid
flowchart TB
  subgraph 保守["入门推荐：偏保守"]
    B1[逐条审批：default 或 plan]
    B2[敏感路径写进 deny 规则]
    B3[重要改动前 git status]
  end
  subgraph 激进["熟练后再考虑：更高效"]
    C1["/permissions 写 allow 规则"]
    C2[切到 acceptEdits 或 auto]
  end
  保守 --> 激进
```

---

## 故障排查

| 现象 | 可能原因 | 建议 |
|------|----------|------|
| 提示无写权限 | 目录只读或沙箱 | 检查目录权限；换到有写权限的路径 |
| 改完编码乱码 | 原文件非 UTF-8 | 说明编码；必要时先统一 UTF-8 |
| 与本地编辑器冲突 | 同时手改同一文件 | 一方改时另一方先停 |

---

## 本节练习清单

- [ ] 创建一个新文件并通过 `cat` 验证。
- [ ] 修改一个已有文件并理解代理的**读→改**顺序。
- [ ] 故意给错路径，观察代理如何纠正或询问。
- [ ] 至少一次在审批菜单里选 **No**（或按 `Esc`），看代理是否给出替代方案。

---

## 小结

- **文件编辑**是代理最有力的能力之一，也是**最需要你盯紧**的能力。
- **Read → Edit / Write** 是为减少「瞎改」的标准节奏。
- **审批菜单**是你的签字权；不确定就选 **No**（或按 `Esc`），并要求**先展示计划或 diff**。

上一章：[2.3 第一次对话 ←](./03-first-chat.md) · 下一章：[2.5 运行命令 →](./05-run-commands.md)
