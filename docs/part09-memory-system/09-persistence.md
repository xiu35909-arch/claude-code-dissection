# 9.9 持久化：`claude -c`、会话边界与三层记忆的寿命

> 聊天窗口像沙滩写字，潮水一来就淡；`CLAUDE.md` 像石碑；自动记忆像你家抽屉里的便签——各有时限，各守其位。

---

## 本节学习目标

1. **说明** 会话记忆的边界：会话 transcript 以 JSONL 落盘在 `~/.claude/projects/<project>/<session-id>.jsonl`，默认由 `cleanupPeriodDays` 保留 30 天；新会话不自动携带上文，可用 **`claude -c`** / **`claude -r`** 续接。
2. **对比** 三层记忆的**持久化介质**：会话 transcript vs Git（CLAUDE.md / rules）vs 本地 `~/.claude/projects/<project>/memory/`。
3. **规划** 关键信息迁移：**会话 → 文件或 CLAUDE.md 或审后记忆**。
4. **解释** `.gitignore` 对 `CLAUDE.local.md` 与本地记忆目录的意义。
5. **制定** 备份策略：换机器时迁移哪些目录。

---

## 生活类比：三种笔记本的存档方式

| 类型 | 存档 |
|------|------|
| 草稿纸会话 | 用完即弃 |
| 团队手册 | Git 远程仓库 |
| 私人便签 | 本机备份/加密磁盘 |

---

## Mermaid：数据寿命对比

```mermaid
flowchart LR
  subgraph Volatile["会话（transcript 落盘，可恢复）"]
    S["~/.claude/projects/&lt;project&gt;/&lt;session-id&gt;.jsonl"]
  end
  subgraph Versioned["版本化"]
    G[CLAUDE.md]
  end
  subgraph Local["本地持久"]
    A["~/.claude/projects/&lt;project&gt;/memory/"]
  end
  S -->|"claude -c / -r"| R[继续对话]
  G --> R2[Git 历史]
  A --> B["不随 cleanupPeriodDays 清理；自行备份"]
```

---

## `claude -c`、`claude -r` 与 `--fork-session`

| 命令 | 官方语义 |
|------|----------|
| `claude -c` / `--continue` | 继续**当前目录**最近一次会话（跳过 `claude -p` / Agent SDK 创建的会话） |
| `claude -r` / `--resume` | 打开会话选择器；`--resume <id｜name>` 直接恢复指定会话，也可传 `.jsonl` 的绝对路径 |
| `claude --resume <id> --fork-session` | 恢复时新建会话 ID（分叉），不覆盖原会话 |
| `/resume`（会话内） | 切换到另一个会话 |

- 会话不是「关窗口就丢」：transcript 以单文件 JSONL 追加保存在 `~/.claude/projects/<project>/<session-id>.jsonl`（`<project>` 是工作目录路径把非字母数字字符替换为 `-`）。
- 默认保留 **30 天**（`cleanupPeriodDays`，最小 1）；到期由保留清理任务删除。`claude -p --no-session-persistence` 或环境变量 `CLAUDE_CODE_SKIP_PROMPT_HISTORY` 可不落盘。
- 恢复会话会带回消息、工具调用与结果、模型等；若会话已被压缩，则从最近一次压缩摘要 + 之后的消息继续。
- 恢复后**仍可能被压缩**；`-c` 不是无限磁盘。
- **自动记忆不在清理范围内**：`memory/` 目录下的 `MEMORY.md` 与 topic 文件不会被 `cleanupPeriodDays` 删除，直到你或 Claude 删改。

---

## 表：信息应落何处

| 信息 | 会话 | 自动记忆 | CLAUDE.md | Git 其他文档 |
|------|------|----------|-----------|----------------|
| 当日调试细节 | 是 | 可 | 否 | 可选 |
| 团队命令 | 可 | 否 | **是** | 可 |
| 个人语气 | 可 | 是 | local | 否 |
| 架构决策 | 摘要 | 否 | **是** | ADR |

---

## 示意代码（非源码）：会话结论归档

```bash
#!/usr/bin/env bash
# 将重要结论人工粘贴到 SESSION.md 后执行（教学示意）
git add SESSION.md && git commit -m "chore: archive session notes"
```

- transcript 本身就是本地 JSONL 文件（`~/.claude/projects/<project>/*.jsonl`），但它属于**内部格式**，随版本变化，官方建议用 `/export` 或脚本接口而非直接解析。
- 无论有没有 API，**人工 + 文件**的归档方式永远可用。

---

## Mermaid：迁移决策树

```mermaid
flowchart TB
  Q[会话中有价值事实?] -->|是| T{团队需要?}
  T -->|是| CM[CLAUDE.md PR]
  T -->|否| AM[自动记忆/ local]
  Q -->|否| DROP[不迁移]
```

---

## 换机清单

| 路径 | 是否迁移 |
|------|----------|
| `~/.claude/CLAUDE.md` | 通常要 |
| `~/.claude/projects/<project>/memory/` | 若要保留自动记忆（个性化） |
| `~/.claude/projects/<project>/*.jsonl` | 可选：要恢复历史会话才需要（体积大） |
| `~/.claude/settings.json`、`~/.claude.json` | 若要保留设置与本地状态 |
| `~/.claude/rules/` | 若用过用户级 rules |
| 仓库内 `CLAUDE.md`（及 `.claude/rules/`） | 已随 Git |
| 根目录 `CLAUDE.local.md` | 私人；自行拷贝（各 worktree 不共享） |

> 若你设置过 `CLAUDE_CONFIG_DIR`，上述 `~/.claude/` 路径以该目录为准。

---

## 练习

1. 列出你本周应升格到 `CLAUDE.md` 的三条信息。  
2. 写一条「团队规范」：会话结束前必须执行什么动作。

---

## FAQ

**Q：Git 会提交自动记忆吗？**  
A：默认在 `~/.claude/projects/<project>/memory/`，**不在仓库**；除非你手动把 `autoMemoryDirectory` 指到仓库内（不推荐）。

**Q：关闭会话后，消息去哪了？**  
A：transcript 落在 `~/.claude/projects/<project>/<session-id>.jsonl`；在项目目录运行 `claude -c` 可继续最近一次会话，`claude -r <id|name>` 可恢复指定会话。

**Q：`-c` 能恢复工具输出吗？**  
A：能带回 transcript 里的工具调用与结果；但若会话已被压缩，只剩最近一次压缩摘要与之后的消息，更早的工具输出不再完整可见（见[第 8 篇](../part08-context-management/index.md)）。

---

## 小结

持久化策略决定你不会「每次重来」：**会话**负责当下（transcript 落盘，`claude -c` / `claude -r` 续接），**CLAUDE.md / rules** 固化团队真相，**自动记忆**保存个人偏好——三者分工明确，**关键事实最终应上 Git**。

---

## 附录：威胁模型简表

| 威胁 | 缓解 |
|------|------|
| 笔记本丢失 | 磁盘加密 |
| 记忆含敏感 | 审计+删除 |
| 仓库泄漏 | 密钥不进任何层 |

---

## 与合规删除

用户行使删除权时：

- 清 `~/.claude/projects/<project>/memory/`（含 `MEMORY.md` 与 topic 文件）；
- 按保留策略清理会话 transcript：`~/.claude/projects/<project>/*.jsonl`；
- 审查是否有云同步、备份或 `/export` 导出的副本。

---

> **删除范围提示**：自动记忆目录**不随** `cleanupPeriodDays` 自动清理；删账号或换机不会自动删除它，需手动处理。

---

## Mermaid：备份频率建议

```mermaid
flowchart LR
  D[每日] --> H[home .claude 增量备份]
  W[每周] --> G[Git push]
```

---

## 反模式

| 反模式 | 后果 |
|--------|------|
| 唯一真相只在聊天 | 人走茶凉 |
| local 提交进远程 | 隐私泄漏 |
| 从不 push CLAUDE.md | 团队不同步 |

---

## 术语

| 英文 | 中文 |
|------|------|
| persistence | 持久化 |
| continue session | 延续会话（`--continue`） |

---

## 与 [9.6 Auto Dream](./06-kairos-dreaming.md)

Auto Dream（社区观察）只在 `memory/` 目录内整理文件；理解目录布局有助于排障。

---

## 多设备同步警示

若记忆目录被云盘双向同步：

- 可能冲突；  
- 优先**单写者**或**最后写入 wins** 策略。

---

## 企业 SSO 场景

更换登录账号（包括企业 SSO 身份）时，先确认登录方式与凭据存放位置（macOS 在 Keychain，Linux/Windows 在 `~/.claude/.credentials.json`）；若组织设置了 `CLAUDE_CONFIG_DIR`，配置、会话与自动记忆都跟随该目录，便于按环境隔离。具体以你的组织策略与官方 [authentication](https://code.claude.com/docs/en/authentication) 文档为准。

---

## 快速命令备忘

```bash
# 查看会话与记忆目录（示意）
ls -la ~/.claude/projects/
ls -la ~/.claude/projects/<project>/memory/

# 搜索敏感词自检
rg -n "sk-|BEGIN RSA|password=" ~/.claude/projects/
```

---

## 与 9.10 练习篇衔接

在练习中你将**模拟一次换机**，列出必须拷贝的路径。
