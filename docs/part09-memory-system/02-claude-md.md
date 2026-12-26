# 9.2 CLAUDE.md：层级、拼接与 200 行纪律

> 像建筑规范：总规在市里，细则在地块，装修备注在自己抽屉——叠在一起才好用，但不能互相打架。

---

## 本节学习目标

1. **默写** 官方四类来源与加载顺序：**Managed 策略** → `~/.claude/CLAUDE.md`（用户）→ `./CLAUDE.md` 或 `./.claude/CLAUDE.md`（项目）→ `./CLAUDE.local.md`（本地个人，建议 **gitignore**）；启动时加载 cwd 及其上级目录，子目录文件按需加载。
2. **解释** 「按位置拼接」：所有文件**拼接而非覆盖**，越靠近当前工作目录的规则读得越晚。
3. **遵守** 篇幅纪律：官方建议每个文件 **≤200 行**（作者经验甜区约 50～200 行）：可检索、可审查、可 diff。
4. **区分** 应提交仓库的内容 vs 应留在 **local** 的个人偏好，并会用 `@import` 与 `.claude/rules/` 拆分长内容。
5. **撰写** 一份最小可用模板，覆盖：运行、测试、风格、禁区。

---

## 生活类比：俄罗斯套娃式的「家规」

- **全市物业管理条例**（`~/.claude/CLAUDE.md`）：所有项目默认遵守。
- **小区公约**（仓库根 `CLAUDE.md`）：这个仓库特有。
- **楼栋通知**（子目录 `CLAUDE.md`）：例如 `services/payments/` 下的额外约束。
- **自家便签**（`CLAUDE.local.md`）：只有你喜欢的快捷键、本地路径——**别贴到电梯里**（别 commit）。

---

## 层级表（2026-12 官方，按加载顺序由广到窄）

| 层级 | 路径（典型） | 版本控制 | 受众 |
|------|----------------|----------|------|
| Managed 策略 | macOS：`/Library/Application Support/ClaudeCode/CLAUDE.md`；Linux/WSL：`/etc/claude-code/CLAUDE.md`；Windows：`C:\Program Files\ClaudeCode\CLAUDE.md` | IT/MDM 下发 | 组织内所有用户 |
| 用户（全局） | `~/.claude/CLAUDE.md`（或 `CLAUDE_CONFIG_DIR` 下的 `CLAUDE.md`） | 个人机器 | 你所有项目 |
| 项目 | `<repo>/CLAUDE.md` 或 `<repo>/.claude/CLAUDE.md` | Git | 团队 |
| 目录（子目录） | `<repo>/foo/CLAUDE.md` | Git | 子模块贡献者；**读写该目录文件时按需加载** |
| 个人本地 | `<repo>/CLAUDE.local.md`（仓库根，与 CLAUDE.md 同层） | **gitignore** | 仅你 |

> 另外两类：`.claude/rules/*.md`（可带 `paths:` frontmatter 按路径生效）与 `AGENTS.md`（v2.1.277+ 原生读取），见后文「官方加载规则」与「与 AGENTS.md 共存」。

---

## Mermaid：拼接管线（官方加载顺序）

```mermaid
flowchart TB
  MP["Managed 策略 CLAUDE.md"] --> MERGE["按发现顺序拼接（不覆盖）"]
  G["~/.claude/CLAUDE.md"] --> MERGE
  R["repo/CLAUDE.md 或 repo/.claude/CLAUDE.md"] --> MERGE
  RL["repo/CLAUDE.local.md（紧跟同级 CLAUDE.md）"] --> MERGE
  RM["repo/.claude/rules/*.md（无 paths）"] --> MERGE
  MERGE --> SYS["注入上下文（系统提示之后）"]
  SUB["子目录 CLAUDE.md / 子目录 rules（读写该目录文件时按需加载）"] -.-> SYS
```

---

## 示意代码：拼接顺序（非源码）

```typescript
// 教学示意（非源码）：官方文档 "How CLAUDE.md files load" 的顺序
function loadClaudeMdStack(cwd: string): string[] {
  const parts: string[] = [];
  // 1) 用户级
  parts.push(readIfExists("~/.claude/CLAUDE.md"));
  // 2) 从根目录到 cwd 的每一级（跳过文件系统根）：先 CLAUDE.md，再 CLAUDE.local.md
  //    项目根可写 ./CLAUDE.md 或 ./.claude/CLAUDE.md
  for (const dir of ancestorsFromRootTo(cwd)) {
    parts.push(readIfExists(`${dir}/CLAUDE.md`));
    parts.push(readIfExists(`${dir}/CLAUDE.local.md`));
  }
  // 3) 每个文件里的 @path 导入递归展开（最多 4 跳），随引用它的文件一起加载
  // 4) 子目录 CLAUDE.md 与子目录 .claude/rules/ 不预加载：Claude 读写该目录文件时才加载
  return expandImports(parts.filter(Boolean));
}
```

---

## 官方加载规则（2026-12）

- **启动时**：加载 cwd 及其**上级目录**中的 `CLAUDE.md` 与 `CLAUDE.local.md`（跳过文件系统根）；全部**拼接**，按「全局 → 上层 → 当前目录」读入，同目录内 `CLAUDE.local.md` 紧跟 `CLAUDE.md`。
- **子目录**：子目录里的 `CLAUDE.md` / `CLAUDE.local.md` **不在启动时加载**——当 Claude 读取、写入或编辑该目录中的另一个文件时才加载（对单个文件执行 `cat`/`head` 等也算读取）。可用 `/context all` 的 **Memory files** 核对启动时加载了哪些文件。
- **`@path` 导入**：`@docs/git-instructions.md` 会把文件内容展开进当前 CLAUDE.md；相对路径相对**所在文件**解析；最多 **4 跳**；外部导入（解析到工作目录之外，如 `@~/.claude/xxx.md`）首次启动交互会话时需批准；代码块/行内代码里的 `@` 不解析。
- **`.claude/rules/*.md`**：无 `paths` 的规则随会话加载（优先级同 `.claude/CLAUDE.md`）；带 `paths:` frontmatter 的规则只在 Claude 用 Read/Write/Edit（或等价读取的 Bash）操作匹配文件时加载。
- **其它开关**：`claudeMdExcludes` 按绝对路径 glob 排除；`--add-dir` 默认不加载额外目录的 CLAUDE.md（需 `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1`）；HTML 注释（`<!-- ... -->`）在注入前会被剥离。
- **管理入口**：`/memory`（列出并编辑各层 CLAUDE.md、CLAUDE.local.md 与自动记忆）、`/context all`（Memory files）、`/doctor prompt-audit`（检查过时/冲突指令，v2.1.283+）、`/init`（生成初始 CLAUDE.md）。

```markdown
<!-- CLAUDE.md：导入共享文件 -->
@AGENTS.md

## Claude Code
- API 约定见 @docs/api-conventions.md
```

```markdown
---
paths:
  - "src/api/**/*.{ts,tsx}"
---
# .claude/rules/api.md
- 所有 API 端点必须做输入校验
- 使用统一错误响应格式
```

---

## 为什么控制在 200 行以内

| 行数区间 | 评价 |
|----------|------|
| < 30 | 作者经验：可能缺关键命令 |
| 约 50～200 | 作者经验中的甜区；官方建议每个 CLAUDE.md **≤200 行** |
| > 200 | 官方：占用更多上下文、降低遵循度；应拆到 `.claude/rules/`（可带 `paths`）或 skills |

> 官方并未给出 50 行下限；**`@import` 便于组织文件，但不减少上下文成本**（被导入文件随主文件一起加载）。单个 CLAUDE.md 超过 4 MiB 会被跳过；200K 窗口下，启动时加载的单个文件/规则超过 40,000 字符会在 `/status` 给出警告（1M 窗口为 150,000～200,000 字符，随模型）。

---

## Mermaid：维护生命周期

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> Review: PR
  Review --> Stable
  Stable --> Drift: 架构变更
  Drift --> Update: 修订 CLAUDE.md
  Update --> Stable
```

---

## 模板 A：最小可用 `CLAUDE.md`

```markdown
# 项目：example-api

## 运行
- `pnpm i && pnpm dev` — 本地 API :8080

## 测试
- `pnpm test` — 单元
- `pnpm test:e2e` — 需 Docker

## 代码风格
- TypeScript strict；禁止 `any` 除非附理由

## 禁区
- 勿改 `legacy/v1` 除非 ticket LEGACY-xxx

## 架构速览
- `src/domain` 纯逻辑；`src/http` 适配层
```

---

## 模板 B：`CLAUDE.local.md`（个人，放在仓库根目录）

```markdown
# 本地偏好（勿提交）

- 默认使用简体中文回复我
- 本地 DB 连接串见 `~/.config/...`（勿写入仓库）
```

`.gitignore` 追加：

```gitignore
CLAUDE.local.md
```

> 官方文档：`CLAUDE.local.md` 与 `CLAUDE.md` 同层，放在**项目根目录**（不是 `.claude/` 下），加载时紧跟同级 `CLAUDE.md`。多个 git worktree 之间它不共享；要跨 worktree 复用个人说明，可在 CLAUDE.md 里导入家目录文件：`@~/.claude/my-project-instructions.md`（外部导入首次需批准）。

---

## 表：内容放置决策

| 内容 | 放根 CLAUDE.md | 放目录 CLAUDE.md | 放 local |
|------|----------------|------------------|----------|
| 团队测试命令 | 是 | 若仅子包 | 否 |
| 个人语气偏好 | 否 | 否 | 是 |
| 支付模块额外规范 | 可摘要 | **是** | 否 |
| 秘密密钥 | **永不** | **永不** | **永不**（用密钥管理） |

---

## 冲突排查（官方：拼接，不是覆盖）

| 情况 | 官方行为与建议 |
|------|----------------|
| 根与目录矛盾 | 全部按「全局 → 上层 → 当前目录」顺序**拼接**，没有「更具体目录优先」的正式覆盖规则；两条指令矛盾时 Claude 可能任选其一 → 删改冲突条目 |
| 全局与项目矛盾 | 同样是拼接：项目说明读得更晚，但不自动覆盖用户级说明；矛盾应由你消除 |
| local 与团队矛盾 | `CLAUDE.local.md` 紧跟同目录 `CLAUDE.md` 之后加载，仍是拼接；个人项不要写反团队约定 |

> 官方建议定期审计 CLAUDE.md、子目录 CLAUDE.md 与 `.claude/rules/`，删除过时或冲突的指令；可用 `/doctor prompt-audit` 让 Claude 帮你找出来（只报告，不自动改）。

---

## 示例：子目录 CLAUDE.md（按需加载）

`services/billing/CLAUDE.md`：

```markdown
# Billing 子系统

- 所有价格以「分」整数存储
- 禁止直接调用第三方支付 SDK；走 `BillingPort`
```

> 该文件不在启动时加载：只有当 Claude 读取、写入或编辑 `services/billing/` 下的文件时才会加载（届时终端会显示一行 `Loaded`）。子目录中按需加载的文件有更小的单文件字符上限（200K 窗口 40,000 字符；1M 窗口 150,000～200,000 字符），超出部分只会读到开头。

---

## 与自动记忆的分工

| CLAUDE.md | 自动记忆（见 [9.3](./03-auto-extraction.md)） |
|-----------|----------|
| 显式、可 PR | 模型观察生成 |
| 团队共识 | 个人化沉淀 |
| 稳定条款 | 可能随习惯演变 |
| 官方：CLAUDE.md 已写的内容，自动记忆不会重复记 | 官方：写在 `~/.claude/projects/<project>/memory/` |

---

## 练习

1. 给你当前仓库写一版 **80 行内** `CLAUDE.md` 草稿。  
2. 列出应放进 `CLAUDE.local.md` 的三项。

---

## FAQ

**Q：每个子目录都要 CLAUDE.md 吗？**  
A：不必须；只在**边界清晰**的子系统加，避免碎片化。

**Q：子目录 CLAUDE.md 什么时候加载？**  
A：启动时只加载 cwd 及其上级目录；子目录文件在 Claude 读写该目录文件时按需加载（见上文「官方加载规则」）。

**Q：能用中文写吗？**  
A：可以；团队统一即可。

---

## 小结

`CLAUDE.md` 是项目记忆的**脊柱**：各层文件**按发现顺序拼接**（不是覆盖），官方建议每个文件 **≤200 行**（作者经验 50～200 行）保持可读与可维护，把个人项隔离到**仓库根目录的 `CLAUDE.local.md` 并 gitignore**。

---

## 附录：目录布局示例

```text
myapp/
  CLAUDE.md
  CLAUDE.local.md        # 仓库根目录，gitignored
  .claude/
    rules/
      testing.md         # 可选：按主题拆分的规则（可带 paths frontmatter）
  packages/
    web/
      CLAUDE.md          # 前端特有（读写 web 文件时按需加载）
    api/
      CLAUDE.md          # 后端特有（读写 api 文件时按需加载）
```

---

## Mermaid：多包 monorepo 的加载时机

```mermaid
flowchart TB
  ROOT["根 CLAUDE.md（启动时加载）"] --> CTX[上下文]
  WEB["packages/web/CLAUDE.md（首次读写 web 文件时加载）"] --> CTX
  API["packages/api/CLAUDE.md（首次读写 api 文件时加载）"] --> CTX
```

---

## 审查清单（Code Review）

- [ ] 无密钥与内部 URL 泄露  
- [ ] 命令可在 CI/新同事机器复现  
- [ ] 与 README 不重复冗长（可互链）  
- [ ] 过期段落已删或标注日期  

---

## 与 `AGENTS.md` 共存策略

Claude Code 自 **v2.1.277** 起**原生读取** `AGENTS.md`（不再是社区约定）。官方默认行为：

| 仓库里有 | 官方默认读什么 |
|----------|----------------|
| `AGENTS.md`，且 cwd 或其上层没有 `CLAUDE.md` / `.claude/CLAUDE.md` / `CLAUDE.local.md` | 读 `AGENTS.md` |
| `AGENTS.md` 和上述任一 CLAUDE 文件 | 只读 `CLAUDE.md` 系列 |
| `CLAUDE.md` 里写了 `@AGENTS.md` 导入 | 读 `CLAUDE.md`，并经由导入包含 `AGENTS.md` |

想同时读两者：在 `/config` 把 **Project instructions** 设为 `claude-md-and-agents-md`（也可在 `~/.claude/settings.json` 的 `pluginConfigs["cc-plugin-agents-md@builtin"]` 里设置）；注意 `CLAUDE.local.md` 也算「有 CLAUDE 文件」，会阻止直接读取 `AGENTS.md`。仓库层面的建议不变：

| 文件 | 建议 |
|------|------|
| `CLAUDE.md` | Claude Code 专用细节（可 `@AGENTS.md` 导入共享内容） |
| `AGENTS.md` | 跨工具通用代理说明 |
| 重复内容 | **单点维护** + 另一方 `@` 导入或链接 |

---

## 反模式

| 反模式 | 后果 |
|--------|------|
| 把聊天全文贴进 CLAUDE.md | 不可维护 |
| 复制粘贴大段第三方文档 | 版权与更新问题 |
| local 提交进 Git | 泄漏个人路径 |

---

## 术语

| 英文 | 中文 |
|------|------|
| stack / merge | 拼接栈 |
| scoped rules | 目录级规则 |
