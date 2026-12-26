# 7.5 dontAsk 与 bypassPermissions

> **本篇定位**：**dontAsk** 服务 CI 与确定性自动化；**bypassPermissions** 是「核弹选项」，**仅**应在隔离容器中使用。本节把边界、风险与合规话术写清楚，事实以 2026-12 官方文档 `permission-modes` 为准。

---

## 学习目标

完成本节学习后，你应该能够：

1. **复述** dontAsk 的核心语义：**本应询问的调用一律拒绝**；工作目录内读取、只读命令、预批准工具与 PreToolUse hook 批准的调用仍会执行；说明为何适合 CI。  
2. **解释** bypassPermissions：**跳过的是交互提示**（包括对受保护路径的写入）；**deny 规则仍然生效**；为何文档与内规应写「仅隔离容器」。  
3. **设计** 一套「预批准命令」清单的粒度：前缀锁定、哈希钉扎、禁止 `bash -c` 泛化。  
4. **向安全团队陈述** 使用 bypassPermissions 的审批材料：威胁模型、时长、网络策略、日志留存。  
5. **对比** dontAsk 与 Auto：前者 **确定性**（清单驱动），后者 **模型参与**。  
6. **识别** 典型事故：共享 runner 上误开 bypass、预批准里写了 `Bash(bash -c *)`。

---

## 生活类比

| 模式 | 类比 |
|-----|------|
| **dontAsk** | **无人值守自动售货机**：只认「编好号的货道」；你塞硬币想买没上架的货 → **直接退币（拒绝）** |
| **bypassPermissions** | **消防演习时拆掉办公楼门禁**：只在封闭演练场有效；若在日常办公楼常态拆除 → **全员失窃风险** |

---

## 核心对照表

| 维度 | dontAsk | bypassPermissions |
|-----|---------|-------------------|
| 用户交互 | **会询问的调用一律拒绝**；无需批准的动作（工作目录内读取、只读命令）与预批准工具仍运行 | **跳过交互提示**（含受保护路径写入 `.git`/`.claude` 等） |
| 适用场景 | 锁定的 CI、脚本、受限环境 | **仅** Docker/K8S/VM **隔离**调试 |
| 确定性 | **高**（清单驱动） | **低**（依赖环境隔离） |
| 配错后果 | 流水线失败（fail-closed 友好） | 主机被一锅端（fail-open 灾难） |
| 与 deny / ask 规则 | deny 生效；显式 ask 规则直接被拒；`AskUserQuestion` 即使 allow 也被拒 | **deny 规则仍生效**；allow 规则无效；显式 ask 规则与关键路径 `rm`/`rmdir` 仍会提示 |
| 启用方式 | `claude --permission-mode dontAsk`（不在 Shift+Tab 循环里） | 仅能在启动时启用：`--permission-mode bypassPermissions` / `--dangerously-skip-permissions` / `--allow-dangerously-skip-permissions` 或用户/托管 `defaultMode`；**不能从中途进入** |

---

## Mermaid：dontAsk 执行流

```mermaid
flowchart TD
    C[CI 发起工具调用] --> Q{在 Manual 下会询问吗?}
    Q -->|否: 工作目录内读取/只读命令等| RUN[执行]
    Q -->|是| AP{allow 规则或 PreToolUse hook 批准?}
    AP -->|是| RUN
    AP -->|否| REJ[拒绝执行]
    REJ --> LOG[记录审计日志]
```

> 例外：`AskUserQuestion` 即使被 allow 也拒绝；关键路径 `rm`/`rmdir`、网络路径读取、connector 首次文件传输、MCP 事件订阅等**任何 allow 规则或 hook 都不能批准**。

---

## Mermaid：bypassPermissions 与容器边界

```mermaid
flowchart LR
    subgraph Host["主机: 禁止 bypass"]
      H1[个人笔记本]
      H2[共享开发机]
    end
    subgraph Iso["隔离容器: 可短时 bypass"]
      C1[一次性构建容器]
      C2[最小网络 profile]
    end
    H1 -.->|误用| BAD[高风险]
    C1 -->|审批+计时| OK[受控排障]
```

---

## dontAsk：预批准清单设计原则

### dontAsk 下仍会运行 / 一定拒绝 / hook 可批准

| 类别 | 例子 |
|-----|------|
| **仍会运行** | 工作目录内的文件读取；内置只读 Bash 命令；`permissions.allow` 规则匹配的工具（如 `Bash(npm test)`、`Read`）；PreToolUse hook 批准且未被 deny/ask 规则覆盖的调用；已安装 mod 可批准部分调用 |
| **一定拒绝** | 匹配显式 `ask` 规则；`AskUserQuestion`（即使 allow）；组织设为 `ask` 的 connector 工具；标记 `requiresUserInteraction` 的 MCP 工具；关键路径 `rm`/`rmdir`；网络路径读取；connector 首次文件传输；MCP 事件订阅 |

### 推荐做法

| 原则 | 说明 |
|-----|------|
| **前缀锁定** | `Bash(npm run test *)` 固定脚本名，避免自由拼接；`*` 放在子命令之后 |
| **禁止泛化 shell** | 不写 `Bash(sh -c *)` / `Bash(bash -c *)` 通配——等于放行任意代码 |
| **哈希钉扎** | 对辅助脚本 `sha256sum` 校验后再执行 |
| **环境变量最小化** | CI secret 仅注入必要键 |
| **分环境清单** | `ci-frontend` / `ci-backend` 分离的 settings 文件或 `--allowedTools` |

### 真实 JSON 片段（可直接使用）

```json
{
  "permissions": {
    "allow": [
      "Bash(pnpm -s test)",
      "Bash(pnpm -s lint)",
      "Bash(git diff --stat)",
      "Read"
    ]
  }
}
```

配合非交互运行：

```bash
claude -p "run the test suite" --permission-mode dontAsk --allowedTools "Bash(npm test)" "Read"
```

> 注意：`dontAsk` **不在** Shift+Tab 循环里，只能用 `--permission-mode dontAsk` 或设置项指定；云会话（claude.ai/code）会忽略设置文件里的 `defaultMode: "dontAsk"`。另外有一个与模式正交的键 `permissions.denyInsteadOfPrompting: true`：无论当前处于哪种模式，把任何会询问的调用自动拒绝，适合完全无人值守的会话。

---

## bypassPermissions：何时「理论上可用」

仅当同时满足：

1. **进程在隔离文件系统内**（容器 rootfs，不包含宿主 `$HOME`）。  
2. **网络策略**默认拒绝或严格 egress allowlist。  
3. **生命周期短**：排障结束立即销毁容器。  
4. **审批与 ticket**：谁、何时、为何、如何验证无数据渗出。  
5. **日志外送**到公司 SIEM（若合规要求）。

### 伪代码：双重门禁（教学示意，非产品功能）

```typescript
// 教学示意（非源码）：组织自建的启动前检查
function assertBypassAllowed(ctx: RuntimeContext) {
  if (ctx.permissionMode !== "bypassPermissions") return;

  if (!ctx.isolatedContainer) {
    throw new SecurityError("bypassPermissions requires isolated container");
  }
  if (!ctx.approvalTicketId) {
    throw new SecurityError("missing approval ticket");
  }
  // 仍可叠加：在托管设置里用 permissions.disableBypassPermissionsMode: "disable" 封死
}
```

### 启用方式与限制（2026-12 官方）

- **启动时启用**：`claude --permission-mode bypassPermissions` 或等价的 `--dangerously-skip-permissions`；`--allow-dangerously-skip-permissions` 只把该模式加入 Shift+Tab 循环而不立即启用。首次交互式启用会弹出警告对话框要求接受责任（同意后写入 `skipDangerousModePermissionPrompt: true` 到 `~/.claude/settings.json`）。  
- **不能中途进入**：普通会话里无法切到 bypass；项目 `.claude/settings.json` / `.claude/settings.local.json` 里的 `bypassPermissions` 不生效（需用户级、托管设置或命令行）。  
- **被拒绝的场景**：`--restricted` 会话拒绝 bypass；Linux/macOS 下以 root 或 `sudo` 运行会被拒；后台会话需要先在用户或托管设置中记录接受；云会话忽略设置文件里的 bypass。  
- **仍然生效的限制**：**所有 deny 规则**；显式 ask 规则；关键路径 `rm`/`rmdir`（终端会提示）；`AskUserQuestion` 等需要用户交互的工具；`Remove-Item`/`cmd` 的系统路径删除拒绝；`permissions.blockReadsOutsideWorkingDirectories` 开启时的目录外只读命令；跨会话消息防护等。  
- **管理员封禁**：`permissions.disableBypassPermissionsMode: "disable"`（通常放托管设置，也可在任意作用域生效）。

---

## dontAsk vs Auto（给架构师的表）

|  | dontAsk | Auto |
|--|---------|------|
| 决策主体 | 规则 + 工具特定检查（确定性） | 规则 + **分类器**（模型参与） |
| CI 可重复性 | 优 | 中（模型输出需约束，且按 token 计费） |
| 灵活性 | 低 | 高 |
| 误配风险类型 | 清单过宽 | 规则 + 模型双误差；连续阻断暂停 |

**经验**：**CI 用 dontAsk**，**人机协作用 Manual / Auto**。

---

## 合规话术模板（提交给安全审批）

```text
申请事项：在隔离构建容器内短时启用 bypassPermissions
时间窗口：2026-04-02 14:00–16:00 UTC（以工单为准，到期由值班人手动切回）
原因：复现仅当权限全放行时触发的工具链 bug
隔离证明：镜像 digest sha256:<IMAGE_DIGEST>，无宿主挂载，egress 仅 registry 白名单
数据：仓库不含 PII；构建日志脱敏后上传 bucket <BUCKET_NAME>
制度性兜底：组织托管设置默认 defaultMode=default 且 disableBypassPermissionsMode=disable，
            仅在窗口内由管理员临时下发放行策略
回滚：销毁容器；值班人按工单手动恢复 dontAsk
```

> 注意：Claude Code **没有**「时间盒到期自动回退」的产品功能；到期回退是靠值班流程与托管设置实现的组织要求。

---

## 与七步管道的关系

- **deny 规则永不因模式消失**：在 `default`、`acceptEdits`、`plan`、`auto`、`dontAsk`，以及 **`bypassPermissions`** 下都生效。  
- **bypassPermissions 跳过的是交互提示**：包括对 `.git`、`.claude` 等受保护路径的写入；`allow` 规则在 bypass 下不起作用（因为已经跳过了提示逻辑）。  
- **显式 ask 规则与关键路径 `rm`/`rmdir` 在 bypass 下仍会提示**（除官方提供的额外关闭开关外）。  
- 企业可在托管设置中禁用 bypass，或叠加沙箱/容器作为 OS 层边界（7.8）。

教学上请记住：**bypass 跳过的是「用户交互」，不是「策略与 OS 边界」**——但它也**不是**安全边界，不能替代隔离环境。

---

## 网络命令与策略提醒

- **没有内置的 `curl`/`wget` 全局黑名单**。若组织要硬禁，可写 `permissions.deny: ["Bash(curl *)", "Bash(wget *)"]`，但 Bash 规则不是安全边界（`/usr/bin/curl`、`sh -c 'curl …'` 不会匹配），需配合沙箱网络白名单或 PreToolUse hook。  
- **dontAsk** 下把 `Bash(curl *)` 写进 `allow` 属于高风险决定，应在 code review 阶段拒绝合并。  
- **bypass** 在容器内也不应成为下载任意脚本的借口；优先使用镜像预装与私有 registry。

---

## 小结

| 模式 | 一句话 |
|-----|--------|
| dontAsk | **会问的一律拒绝**；只跑无需批准与清单上的——CI 之友 |
| bypassPermissions | **跳过询问的核弹**；deny 规则仍在，但**只配待在隔离容器里** |

---

## 自测

1. 为什么 `"allow": ["Bash(bash -c *)"]` 几乎等于放弃 dontAsk？  
2. 在 bypassPermissions 下，哪些限制仍然成立？哪些不再成立？（提示：deny 规则、`blockWritesOutsideWorkingDirectories`、受保护路径写入）  
3. 若 CI 需要 `curl` 下载依赖，更安全的替代方案是什么？（提示：缓存层、镜像预装、私有 registry）

---

## 故障排查

| 现象 | 可能原因 |
|-----|---------|
| dontAsk 下全失败 | 命令与 `allow` 规则字符串不完全一致（空格/参数/子命令）；或使用了 `--allowedTools` 之外的写法 |
| dontAsk 在云会话里没生效 | 云会话忽略设置文件里的 `defaultMode: "dontAsk"` |
| bypass 仍弹窗 | 有显式 ask 规则；关键路径 `rm`/`rmdir`；组织设为 `ask` 的 connector；`AskUserQuestion`；PowerShell 命令无法完全检查；设置了 `blockReadsOutsideWorkingDirectories` |
| bypass 启动被拒 | 用 root/sudo 启动；`--restricted` 会话；后台会话未记录接受；或管理员已设 `disableBypassPermissionsMode` |
| CI 间歇通过 | Auto 与 dontAsk 混用 |

---

## 时间盒（Time-boxing）实践

对 **bypassPermissions** 建议强制 **时间盒**（这是组织流程，不是产品内建功能）：

| 字段 | 示例 |
|-----|------|
| 开始 UTC | 2026-04-02T14:00:00Z |
| 结束 UTC | 2026-04-02T16:00:00Z |
| 审批人 | security@example.com |
| 容器镜像 digest | `sha256:<IMAGE_DIGEST>` |
| 回退方式 | 值班人按工单手动切回 `default` / `dontAsk`；管理员用托管设置强制 `defaultMode` 并设 `disableBypassPermissionsMode: "disable"` |

到期后由值班人**手动**按工单切回，必要时用托管设置收口，避免「临时绕过」变成永久配置。Claude Code 没有到期自动回退机制。

---

## 相关章节

- 官方文档：[Choose a permission mode](https://code.claude.com/docs/en/permission-modes)  
- Hooks 与权限：[16.2 PreToolUse](../part16-hooks-skills-plugins/02-pre-tool-use.md)  
- 沙箱：[7.8](./08-sandbox.md)

---

*上一篇：[7.4 Auto 模式](./04-auto-mode.md) · 下一篇：[7.6 七步管道](./06-evaluation-pipeline.md)*
