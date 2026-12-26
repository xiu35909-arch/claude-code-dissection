# 10.12 实践：设计多 Agent 工作流

> **系列**：拆解 Claude Code · 第 10 篇

> **口径说明**：本节用到的 `Explore`、`Plan`、`general-purpose` 是 2026-12 官方内置子代理；`worker`、`verifier`、Coordinator 是**教学角色**，需要你在 `.claude/agents/` 中自建或用主 Agent 调度模式承担（见 10.2、10.5、10.7）。Phase 编号沿用 10.1 的统一 Phase 表。

---

## 学习目标

1. **从零设计**一条含 **Explore / Plan / Worker / Verification**（及主 Agent 调度）的完整工作流。
2. **落地** Phase 1 并行、Phase 3 按文件相交关系决定并行/串行，以及 `description` 的可观测性约定。
3. **写出**可执行的 Worker 工单与 Verification **探针列表**。
4. **复盘**失败模式：嵌套失控、模糊指令、无隔离验证。

---

## 生活类比：筹办婚礼

**Explore** 看场地与供应商目录；**Plan** 排出流程表；**Coordinator**（主 Agent 的调度模式）协调并行预定与串行签约；**Worker** 执行每一项采购与布置；**Verification** 像闺蜜团**挑刺**（音响测试、座位表冲突检查）——**不能**由新郎新娘自评「一切完美」。

---

## 实践总流程图

```mermaid
flowchart TB
  U["用户: 业务目标"] --> PA["父 Agent（Coordinator 模式）"]
  PA --> P0["Phase 0 明确目标与验收"]
  P0 --> P1["Phase 1 并行只读探索"]
  P1 --> P2["Phase 2 父 merge（+ 可选 Plan）"]
  P2 --> P3["Phase 3 Worker 修改"]
  P3 --> P4["Phase 4 Verification 独立"]
  P4 --> R{PASS?}
  R -->|否| P3
  R -->|是| DONE[交付]
```

| 步骤 | 动作 | 并行性 | 产出 |
|------|------|--------|------|
| Phase 0 | 主 Agent 明确目标、范围与验收标准 | 串行 | 一句话目标 + 验收命令 |
| Phase 1 | Explore ×2 + 1 个只读搜索并行 | 并行 | 候选路径与行号 |
| Phase 2 | 主 Agent 合并；可选 Plan 出方案 | 串行 | 锁定文件、行号与顺序 |
| Phase 3 | Worker 修改；文件相交或共享契约则串行 | 并行 / 串行 | diff + 摘要 |
| Phase 4 | Verification 独立执行 | 独立 | PASS/FAIL/PARTIAL + 证据 |

交付前检查：

- [ ] 没有失控的嵌套委派（本书建议单层；若嵌套，深度已设上限）
- [ ] 每张工单含路径 + 行号 + 期望 + 验收命令
- [ ] Verification 有可复现命令输出
- [ ] 子代理摘要结构化，便于父 Agent 合并

---

## 练习题 A：为「API 速率限制误伤」设计工作流

**背景**：用户报告正常流量被 429。

| 阶段 | 子 Agent | 关键动作 | description（3-5 词，面板显示） |
|------|----------|----------|----------------------------------|
| Phase 1 | Explore ×2 | 搜 `rate`、`limit`、`429` | `搜限流中间件` / `搜 429 处理` |
| Phase 1 | general-purpose（只读） | 搜中间件注册点 | `定位中间件注册` |
| Phase 2 | 父 | 合并路径，锁定 `middleware/rate.go:<待 Phase 1 确定>` | — |
| Phase 2 | Plan（可选） | 输出两阶段修复+回滚 | `规划限流修复` |
| Phase 3 | Worker（自定义 `worker`） | 按行号调整阈值与 bypass 规则 | `调整限流阈值` |
| Phase 4 | Verification（自定义 `verifier`） | `go test` + `curl` 正常/越界流量 + adversarial | `验证限流行为` |

**参考填法**：假设 Phase 1 的 Explore 返回 `internal/http/middleware/rate.go:88-120`（限流器构造）与 `cmd/api/main.go:12-30`（中间件挂载），则 Phase 2 可锁定「`middleware/rate.go:88-120` 调阈值；`main.go` 加 bypass 路由白名单」。Phase 1 的一次调用示意：

```json
{
  "tool": "Agent",
  "subagent_type": "Explore",
  "description": "搜限流中间件",
  "prompt": "只读搜索：在 internal/ 与 pkg/ 下找 rate/limit/429 相关实现与配置，返回路径+行号；只运行只读命令。"
}
```

**Verification 探针示例**：

| 探针 | 期望 |
|------|------|
| 正常 Header | 200 |
| 超频 | 429 + `Retry-After` |
| 空 UA | 依策略 400 或 200（需文档） |

**判决**：Lint 若红 → 依团队策略 **FAIL** 或 **PARTIAL**（10.7）。

---

## 练习题 B：模板填空（请手写）

```markdown
## 用户目标
（一句话）

## Phase 1 并行（3 次 Agent 调用）
1. description: _______
   subagent_type: _______
   prompt 要点: _______

2. …

3. …

## Phase 2 merge 产出
- 锁定文件与行号: _______

## Phase 3 Worker 工单
- 工人角色提示词（见 10.6 模板）: _______
- 禁止事项: _______
- 验收命令: _______

## Phase 4 Verification
- 必跑命令: _______
- adversarial: _______
- 判决标准 PASS/FAIL/PARTIAL: _______

## 防递归自检
- [ ] 子 Agent prompt 未要求「再派生子代理」
- [ ] 自定义 worker / verifier 的 `tools` 中未包含 `Agent`（需要硬约束时）
```

<details>
<summary>示例填写结果（供对照）</summary>

```markdown
## 用户目标
修复「正常流量被 429」：默认阈值内的请求全部放行，超频请求返回 429 + Retry-After。

## Phase 1 并行（3 次 Agent 调用）
1. description: 搜限流中间件
   subagent_type: Explore
   prompt 要点: 只读搜索 rate/limit 实现与配置，返回路径+行号
2. description: 搜 429 响应构造
   subagent_type: Explore
   prompt 要点: 找出返回 429 的位置与 Retry-After 生成逻辑
3. description: 定位中间件注册
   subagent_type: general-purpose
   prompt 要点: 只读，找出中间件在 main.go 的挂载顺序

## Phase 2 merge 产出
- 锁定文件与行号: internal/http/middleware/rate.go:88-120；cmd/api/main.go:12-30

## Phase 3 Worker 工单
- 工人角色提示词: 你是被派来执行具体任务的工人子代理，不是经理……（10.6 模板）
- 禁止事项: 不得修改 go.mod；不得改动返回 200 的正常路径
- 验收命令: go test ./internal/http/... -run TestRateLimit

## Phase 4 Verification
- 必跑命令: go test ./...；golangci-lint run ./...
- adversarial: 空 UA、伪造 X-Forwarded-For、并发突发 100 请求
- 判决标准: 约定检查全绿 = PASS；核心红 = FAIL；仅 Lint 黄 = PARTIAL

## 防递归自检
- [x] 子 Agent prompt 未要求「再派生子代理」
- [x] verifier 的 tools 为 Read, Grep, Bash（不含 Agent）
```

</details>

---

## 练习题 C：找出错误工作流

下面工作流错在哪？

1. Worker prompt：「不确定就再派一个 Explore。」  
2. Plan：「我会直接改 `go.mod` 升级依赖。」  
3. Verification：「我阅读了 Worker 的总结，PASS。」  
4. Phase 3：两 Worker **同时**改 `config.yaml` 不同键但**同一 merge 热点**且无锁。

| 序号 | 错误类型 | 改正 |
|------|----------|------|
| 1 | 委派越界 | 扁平 + 父派 Explore（或先给足上下文） |
| 2 | 只读违反 | 交给 Worker / general-purpose |
| 3 | 未执行检查 | 跑命令 + 探针，附证据 |
| 4 | 冲突风险 | **串行**或单 Worker（共享配置键/merge 热点） |

---

## 评分 rubric（自评用）

| 项目 | 满分标准 |
|------|----------|
| 角色覆盖 | 至少用到 Explore + Worker（或 general-purpose）+ Verification |
| 工单质量 | 路径+行号+期望+验收命令 |
| 并行策略 | Phase 1 并行；Phase 3 按文件相交关系与共享契约决断 |
| 隔离 | Verification 独立 Agent 调用 / 自定义 `verifier` |
| 可观测性 | `description` 简短可辨认；子代理返回结构化摘要（统一前缀不作硬性要求） |
| 防递归 | 默认扁平；若允许嵌套，写明深度上限与禁止委派 |

---

## 进阶：与 CI/CD 对齐

| 层级 | 多 Agent | CI |
|------|----------|-----|
| 本地 Verification | 快速探针 | 全量矩阵 |
| 证据格式 | Markdown 摘要 | JUnit/XML |

设计工作流时，注明：**Agent 内 Verification ⊂ CI**，避免误以为本地 PASS 等于生产免疫。

---

## 复盘清单（项目结束后）

- [ ] 是否出现 **重复搜索**？→ Phase 1 提示更窄或加 Explore-only  
- [ ] 是否 **FAIL** 多？→ 反查是否 **模糊派工**  
- [ ] token 成本？→ 蒸馏是否过冗长；`/tasks` 里是否有任务卡在后台或重复启动  
- [ ] 人为介入点是否前置？→ Plan **开放问题**是否提前抛出  

---

## 参考速查链接（本篇内）

- [10.2 六类角色](./02-six-agents.md)  
- [10.5 Coordinator](./05-coordinator.md)  
- [10.6 反偷懒](./06-anti-lazy.md)  
- [10.7 Verification](./07-verification-agent.md)  
- [10.8 缓存](./08-cache-optimization.md)  
- [10.9 防递归](./09-anti-recursion.md)  
- [10.10 消息路由](./10-message-routing.md)  
- [10.11 Swarm 与 Coordinator](./11-swarm-vs-coordinator.md)  

---

## 小结

- 实践 = **角色 × 阶段 × 结构化协议 × 独立验证**。  
- 用 **模板** 与 **rubric** 固化习惯。  
- **并行宽搜 → 集中调度 → 独立验证** 是默认优解。

---

## 最后一题

为你当前真实项目写一条 **Phase 1 三次并行 Agent 调用**的 `subagent_type` 与 `description`（每个 3-5 词），并说明哪一路是只读探索、哪一路是通用搜索、为什么。

---

*上一节：[10.11 Swarm 与 Coordinator](./11-swarm-vs-coordinator.md) · 返回：[10.1 索引](./index.md)*
