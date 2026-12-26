# 8.10 最佳实践：上下文管理的「日常纪律」

> 像健身计划一样：不靠一次极限冲刺，靠每天 10 分钟的好习惯。

> 说明：本节命令与行为（`/context`、`/compact`、`/clear`、`/resume`、`/cost`、`/autocompact`、`/rewind`、子代理）按 2026-12 官方文档核对；Tier1/2/3 为教学分级，九节摘要来自公开流传的压缩提示词（社区还原，未经官方确认）。

---

## 本节学习目标

1. **整合** Tier1/2/3（教学归纳）、缓存感知、API 层 compaction、手动 `/compact` 与成本意识，形成**可执行清单**。
2. **制定** 个人工作流：从打开会话到收尾归档，上下文**全程可控**。
3. **识别** 高风险习惯（万行日志、整仓 `Read`、永不 compact）并给出替代方案。
4. **对齐** 团队规范：代码审查时同时审查「对话是否可复现」（通过仓库而非聊天）。
5. **复盘** 一次故障：用九节摘要模板（改写自公开流传的压缩提示词）做**事后归档**。

---

## 生活类比：厨房「边做边洗」

大厨炒菜不堆碗：

- **Tier1** 是顺手冲一下砧板；
- **60% 整理**是每两道菜洗一批锅；
- **Tier3** 是打烊大扫除——不应成为日常唯一手段。

---

## 总览：一页纸清单（建议打印）

| 时机 | 动作 | 对应机制 |
|------|------|----------|
| 会话开始 | 明确目标一句话 + 分支名；在开头定好模型与 effort | 降低跑题膨胀、保护缓存前缀 |
| 每 3-5 轮 | 用 `/context` 扫一眼占用分类 | 预警 |
| ~60% | `/compact <焦点>` 或 `/clear` 换题 | 主动治理 |
| 大工具调用前 | 评估返回体积；探索类任务交给子代理 | 预防 |
| 里程碑 | 决策写入 `CLAUDE.md`/README | 记忆外置 |
| 故障 | 九节摘要进 `docs/incidents/` | Tier3 思维人工化 |

---

## 动作 → 真实命令对照表

| 想做什么 | 在 Claude Code 里怎么做 |
|----------|--------------------------|
| 看当前占用与分类 | `/context`（全屏模式下 `/context all` 看逐项列表） |
| 看会话花费与缓存命中 | `/cost`（`Prompt cache` 行：命中率、misses、expected rebuild、TTL 是否 warm） |
| 看订阅用量窗口 | `/usage` |
| 主动压缩并指定保留内容 | `/compact <焦点指令>`（焦点必须同行） |
| 调整自动压缩窗口 | `/autocompact 500k`；`/autocompact auto` 恢复默认；不带参数查看当前窗口 |
| 换题、彻底清空 | `/clear`（可用 `/resume` 找回上一个会话） |
| 只压缩对话的一段 | `/rewind` → 选择消息 → Summarize from here / Summarize up to here |
| 查看自动压缩相关环境变量 | `CLAUDE_CODE_AUTO_COMPACT_WINDOW`（脚本/云端），详见官方 model-config 文档 |

---

## Mermaid：推荐日常工作流

```mermaid
flowchart TB
  S[开始任务] --> G[写清目标与范围]
  G --> L[小步工具调用]
  L --> C{"占用 >= 60%?"}
  C -->|否| L
  C -->|是| K["/compact 或 拆分"]
  K --> L
  L --> D{任务完成?}
  D -->|否| L
  D -->|是| M[归档到仓库/记忆]
```

---

## 实践 1：工具调用「先问体积」

### 反例

```bash
# 不要：直接让助手 cat 巨型日志进聊天
cat full-ci.log
```

### 正例

```bash
# 先定位，再精读
rg -n "FAIL|Error" full-ci.log | head -n 80
sed -n '1200,1280p' full-ci.log
```

---

## 实践 2：分层记忆，不把聊天当数据库

| 信息类型 | 应存何处 |
|----------|----------|
| 命令如何启动服务 | `CLAUDE.md` / README |
| 本次调试临时栈 | 会话（可压缩） |
| 合规审计原始日志 | 对象存储/日志系统 |

---

## 实践 3：焦点提示的标准 Operating Procedure

1. **Must keep**（3 条以内）
2. **Nice to drop**（明确许可摘要器删）
3. **Source of truth**（仓库路径/测试名）

```text
/compact Must keep: failing test name + last green commit hash + migration file list. Nice to drop: early grep dumps. SoT: repo branch feature/x, file packages/api/src/migrate.ts
```

> 一行写完再回车，焦点才会随 `/compact` 一起发送。长期不变的保留要求可写进 `CLAUDE.md` 的 `Compact Instructions` 一节。

---

## Mermaid：团队规范中的「责任边界」

```mermaid
flowchart LR
  DEV[开发者] -->|写入| CM[CLAUDE.md / 文档]
  DEV -->|会话| CHAT[Claude Code 上下文]
  CHAT -->|60% 整理| CHAT2[健康上下文]
  CHAT2 -->|交付| CODE[代码与测试]
  CM -->|长期| CODE
```

---

## 实践 4：与 CI/CD 的接口

| CI 输出 | 建议 |
|---------|------|
| JUnit XML | 只摘失败用例名 |
| Docker build log | 只摘 ERROR 段 |
| E2E 录屏 | 不上传；给链接 |

---

## 实践 5：熔断发生时的 playbook

1. **停**：不要疯狂重试同一 compact 路径。
2. **存**：`git stash` 或 commit WIP。
3. **写**：九节摘要到文件（公开流传的九节，见 [8.5](./05-full-compaction.md)）。
4. **开**：新会话（或 `/clear`）携带摘要路径。
5. **缩**：缩小工具范围复现。

---

## 表：习惯红榜 vs 黑榜

| 红榜 | 黑榜 |
|------|------|
| 分段读文件 | 反复全文 `Read` |
| 失败先最小复现 | 一次并行 10 个重工具 |
| 60% compact | 等到模型卡顿才慌 |
| 换题就 `/clear` | 一路带着旧话题越聊越长 |
| 指针代替粘贴 | 把二进制当文本塞聊天 |

---

## 教学示意（TypeScript）：超阈值提醒（非源码）

```typescript
// 教学示意：在本地包装层提示「超过 60% 建议阈值」。
// 这不是 Claude Code 的源码或官方 hook API；真实项目可用 hooks（如 UserPromptSubmit）或状态栏脚本读取上下文信息（见第 16 篇）。
function warnIfOverBudget(estimatedInputTokens: number, windowTokens: number) {
  if (estimatedInputTokens > windowTokens * 0.6) {
    ui.warn("已超过 60% 建议阈值：考虑 /compact 或拆分任务");
  }
}
```

---

## 实践 6：代码审查中的「可复现性检查」

审查者问：

1. 若聊天丢失，能否靠 README 跑起来？
2. 关键环境变量是否记录在 `.env.example`？
3. 迁移步骤是否写进 `docs/`？

---

## 实践 7：探索交给子代理，主会话只收蒸馏结果

把搜索、读大文件、多轮排查交给**子代理**（`Agent` 工具，旧称 Task，见[第 10 篇 多 Agent](../part10-multi-agent/index.md)）：子代理在自己的上下文窗口里工作，工具调用和大文件内容都留在它的上下文里，主会话只收到它返回的摘要。官方文档也把「Delegate large reads」列为上下文管理的推荐手段之一。

注意两点：

- 子代理的上下文是**独立的**，不会自动继承你主会话的全部讨论——开场要把目标、约束和验收标准讲清楚；
- 子代理的调用本身也要花 token（它有自己的输入与输出），只适合「读得多、结论短」的任务。

---

## 与第 9 篇的接口

| 本篇 | [第 9 篇 记忆系统](../part09-memory-system/index.md) |
|------|---------|
| 控制热上下文体积 | `CLAUDE.md` 提供冷约束 |
| `/compact` 丢细节 | 自动记忆/项目记忆补长期偏好 |

注意：**记忆注入也耗 token**——记忆不是免费午餐。

---

## 复盘模板（事后）

```markdown
## Incident Context Archive（改写自公开流传的九节压缩摘要，非官方模板）

1. Primary Request and Intent: ...
2. Key Technical Concepts: ...
3. Files and Code Sections: ...
4. Errors and fixes: ...
5. Problem Solving: ...
6. All user messages: ...
7. Pending Tasks: ...
8. Current Work: ...
9. Optional Next Step: ...

Artifacts:
- logs/2026-04-02-api-timeout.zip
```

---

## 练习

1. 写你的「个人上下文 SLO」三条。  
2. 与同伴交换 `/compact` 焦点模板，互相挑刺。

---

## FAQ

**Q：小团队也要这么正式吗？**  
A：最小集：**60% + 日志不外灌 + 决策进 README** 就赢过大多数人。

**Q：会不会过度优化？**  
A：当你周账单或卡顿让你不爽时，就不是过度。

---

## 小结

最佳实践 = **预防（工具体积） + 节奏（60%） + 外置（文档/记忆） + 急救（九节/新会话）**。把上下文管理当职业习惯，九节急救会很少打扰你。

---

## 附录：本篇速查卡

```text
Tier1（microcompact）: 无模型，清旧工具结果，留最近若干条（教学 5）
Tier2（autocompact）: 客户端估算 → 调模型摘要 → 写回；阈值约 80%（随模型/设置；1M 模型 auto 约 400K）；3 连失败熔断为教学取值
Tier3（reactive，教学分级）: 九节摘要（社区还原）
缓存: 前缀逐字节匹配；客户端原地改写会失配；服务端 context edit 才可能保缓存
API: anthropic-beta: compact-2026-01-12 + context_management.edits[].type=compact_20260112（trigger 默认 150K，最小 50K）
手动: /compact <焦点>（同行）；/autocompact 调窗口；/context 看占用；/clear 换题
成本: 有效输入 = 未命中 × 输入价 + 命中 × 缓存读价；Sonnet 5.5 $2/$10，Opus 5.5 $4/$20（2026-12）
介入: 60% 窗口占用
```

---

## 免责声明

本篇机制描述用于**教学**；具体阈值、头字段名与模型能力以你所用版本的官方说明为准（2026-12 核对自 https://code.claude.com/docs 与 https://platform.claude.com/docs）。本书为非官方独立读本，与 Anthropic 无隶属或授权关系。

---

## 最后一图：本篇一图速览

```mermaid
mindmap
  root((上下文管理))
    预算
      W（200K/1M）
      60%
      有效输入成本
    压缩
      Tier1 microcompact
      Tier2 autocompact
      Tier3 reactive（教学）
    工程
      前缀匹配
      context edit
      API compaction
    操作
      /compact 焦点
      /context
      /clear
    外置
      仓库文档
      CLAUDE.md
      子代理
```
