# 14.7 特性标志 — 分层来源、灰度与实验

> 大型 CLI/Agent 产品常维护**数十个** **feature flags**：控制新工具、UI、模型路径的**灰度**。**口径说明**：社区对 v2.1.88 快照的统计口径不一（约 22–89 个，常见报道 44 个），**未经官方确认**；官方文档只说明 Claude Code 会"fetch feature flags"（关闭方式见 [env-vars](https://code.claude.com/docs/en/env-vars#features-that-need-feature-flag-fetching)），不公布清单。本节讲**分层来源、合并规则、遥测绑定**与 **A/B 测试**注意点；flag 的分类与检索方法详见 [15.1](../part15-hidden-features/index.md)。下文代码均为**教学示意（非源码）**，示例 key 统一用 `example.*` 命名空间，**不是真实 flag 名**。

---

## 学习目标

| 能力项 | 说明 |
|--------|------|
| **来源** | 区分构建期常量、远程配置、环境变量、本地 settings |
| **合并** | 定义优先级：例如 env > 用户设置 > 远程 > 默认 |
| **类型** | bool / 枚举 / 数值阈值（采样率） |
| **发布** | 渐进发布、kill switch、按用户哈希分桶 |
| **治理** | 命名规范、过期清理、与 migrations 关系 |

---

## Claude Code 的开关分层（与 15.1 对齐）

| 层 | 载体 | 说明 |
|----|------|------|
| **构建期常量** | 打包进发布物的开关表 | 只有发版才能改变；社区还原认为快照里大部分 flag 属于这一层（未经官方确认） |
| **远程 gate / 实验** | 会话启动时拉取的 feature flag 配置 | 灰度、A/B、kill switch；关闭 flag 拉取（如设 `DISABLE_TELEMETRY`、或云平台/第三方 provider 会话）会退回到默认 |
| **环境变量** | 已核实的官方变量如 `DISABLE_TELEMETRY`、`DISABLE_ERROR_REPORTING`、`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`、`CLAUDE_CODE_DISABLE_AUTO_MEMORY` 等；社区还原还提到 `USER_TYPE`（见 [15.6](../part15-hidden-features/06-internal-easter-eggs.md)，未经官方确认） | 用户 / CI 显式覆盖；`CLAUDE_CODE_*` 与 `DISABLE_*` 是官方命名风格 |
| **settings** | `.claude/settings.json` 的 `env` 字段等 | 项目 / 用户 / 企业策略级配置 |

> 社区观察到的 flag 命名风格包括 `tengu_*` 等前缀，来源与可信度见 15.1；本书不把它们当作已证实的现行清单。

---

## 生活类比：游乐园快速通行证开关

游乐园有**总控台**（**远程配置**）：今天雷雨关掉过山车（**kill switch**），VIP 区试运行新项目（**10% 用户**）。你手里的**年卡权益**（**本地 settings**）可能覆盖普通规则；门口告示牌（**环境变量**）写着「今日检修」——**告示优先**。数十个开关就像**每个游乐设施独立闸机**，但**优先级**必须写清楚，否则员工与告示冲突时游客懵。

---

## Flag 定义表（示意，非真实 flag 名）

| key | 类型 | 默认 | 说明 |
|-----|------|------|------|
| `example.mcp.v2transport` | bool | false | 启用新传输（示意） |
| `example.ui.compactmode` | bool | false | TUI 密度（示意） |
| `example.model.routingvariant` | enum | `A` | A/B 路径（示意） |
| `example.telemetry.samplerate` | number | 0.1 | 采样（示意） |

---

## 合并优先级（教学实现）

```typescript
// 教学示意：key 统一为「小写点分字符串」，避免 table 里的 camelCase 与 env 映射对不上
export type FlagMap = Record<string, boolean | string | number>;

export function mergeFlags(layers: FlagMap[]): FlagMap {
  const out: FlagMap = {};
  // 后者覆盖前者：默认 -> 远程 -> 用户 -> 环境
  for (const layer of layers) {
    for (const [k, v] of Object.entries(layer)) {
      if (v === undefined) continue;
      out[k] = v;
    }
  }
  return out;
}

// 教学前缀：真实项目只对文档化过的变量开放 env 覆盖
export function envOverridePrefix(prefix = "CLAUDE_FLAG_"): FlagMap {
  const out: FlagMap = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (!k.startsWith(prefix) || v == null) continue;
    const name = k.slice(prefix.length).toLowerCase().replace(/__/g, ".");
    out[name] = parseEnvValue(v);
  }
  return out;
}

function parseEnvValue(v: string): boolean | string | number {
  if (v === "true" || v === "1") return true;
  if (v === "false" || v === "0") return false;
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v;
}
```

> 治理要求 UI 能展示「这个生效值来自哪层」：实现上让合并结果带 provenance（如 `{ value, source }`），而不是只返回裸值。

---

## 远程获取与缓存

```typescript
// 教学示意：ETag / If-None-Match 协商；失败降级到上次缓存；用超时实现 TTL 上界
export async function fetchRemoteFlags(
  url: string,
  cache: { etag?: string; flags: FlagMap } = { flags: {} }
): Promise<{ flags: FlagMap; etag?: string; source: "remote" | "cache" }> {
  try {
    const res = await fetch(url, {
      headers: cache.etag ? { "if-none-match": cache.etag } : {},
      signal: AbortSignal.timeout(2000), // 防止远程挂死启动
    });
    if (res.status === 304 || !res.ok) {
      return { flags: cache.flags, etag: cache.etag, source: "cache" };
    }
    return {
      flags: (await res.json()) as FlagMap,
      etag: res.headers.get("etag") ?? undefined,
      source: "remote",
    };
  } catch {
    return { flags: cache.flags, etag: cache.etag, source: "cache" };
  }
}
```

| 策略 | 说明 |
|------|------|
| ETag | `If-None-Match` + 304，减少带宽 |
| 失败降级 | 使用上次缓存，而不是空对象 |
| TTL | 请求超时 + 本地缓存过期时间，防止远程挂死启动 |
| 磁盘缓存 | 进程重启后仍能用上次的 flags（与第13篇持久化呼应） |

---

## 合并管线（Mermaid）

```mermaid
flowchart TD
  D[defaults 内置] --> M[merge]
  R[remote gate] --> M
  U[user settings.json] --> M
  E[process.env] --> M
  M --> X[effectiveFlags]
  X --> C[API Client / MCP / UI]
  X --> T[telemetry context]
```

> **分桶（A/B）**：`bucket = hash(salt + user_id) mod 100`，`< 10` 进 B 组、其余进 A 组。`user_id` 必须取稳定 id，`salt` 必须固定——否则同一用户每次进入的组会漂移，实验数据就不可比（见自测第 2 题）。

---

## 与 AppState.config.experimental 映射

| 层级 | 映射 |
|------|------|
| 用户显式 toggles | `config.experimental` |
| 远程实验 | hydrate 时写入只读投影，避免用户误改 |
| 冲突 | 以合并优先级为准，UI 显示「由组织策略锁定」 |

---

## 治理表

| 实践 | 说明 |
|------|------|
| 前缀 | 文档化的 `area.subarea.name`（`example.*` 为示意；真实命名以官方/社区观察为准） |
| 生命周期 | issue 关联移除日期 |
| 文档 | 自动生成 flags 目录页 |
| 测试 | 矩阵测 true/false 关键路径 |

---

## Kill switch 场景（示意）

| 场景 | flag 动作 |
|------|-----------|
| MCP 协议 bug | 关闭 `example.mcp.enabled` |
| 新模型事故 | 路由回旧模型 |
| 遥测风暴 | `example.telemetry.enabled=false` 远程 |

---

## 与遥测（第8节）的衔接

将 **effectiveFlags 子集**（非敏感）附在事件上下文，便于分析「B 组崩溃率」。注意 **GDPR/匿名化**：不传邮箱，仅哈希 user id。采样率与事件 schema 见 [14.8](./08-summary.md)。

---

## 数十个 flags 的管理

| 问题 | 对策 |
|------|------|
| 组合爆炸 | 分类 + 集成测分层 |
| 默认值漂移 | 单源 `defaults.json` |
| 远程与本地不一致 | UI 展示来源列 |
| 旧 flag 残留 | CI 检查无引用键 |

---

## 渐进发布数值示例

| 阶段 | 受众 | 典型做法 |
|------|------|----------|
| dogfood | 内部员工 | `employee` 名单或 org id |
| canary | 1%–5% 用户 | 哈希分桶 |
| GA | 100% | 默认值改为 true，保留 kill switch |

每个阶段应配置**自动回滚**条件（错误率、延迟），与遥测（第8节）联动。

---

## 与 migrations 的边界

| 维度 | migrations | feature flags |
|------|------------|---------------|
| 改变 | 磁盘**形状** | 运行时**分支** |
| 时机 | 启动一次 | 运行中可刷新 |
| 回滚 | 备份文件 | 远程关开关 |

勿用 flag 修补**无效 JSON**——应走第13篇迁移管线。

---

## 小结

特性标志把**发布**从「发版」解耦为「调参」：**多层合并**、**远程 kill**、**分桶实验**是三大支柱。务必维护**优先级文档**与**清理纪律**，否则数十个 flag 很快变债务。

---

## 自测

1. 若 env 与 settings 同时设置同一 bool，谁应胜出？理由？  
2. 分桶用的 user id 为何需要稳定哈希盐？  
3. 远程 flag 拉取失败时，静默用空对象还是旧缓存更安全？

---

## 延伸阅读与动手

- [15.1 隐藏功能总览](../part15-hidden-features/index.md)：社区对 v2.1.88 快照中 Feature Flags 的观察与检索方法
- [14.8 遥测与服务层总结](./08-summary.md)：事件 schema、采样与 opt-out
- [13.x 状态管理与迁移](../part13-state-management/index.md)：磁盘迁移管线
- 官方文档：[Environment variables](https://code.claude.com/docs/en/env-vars)（含 feature flag fetching 相关变量）

---

**上一节**：[06-oauth.md](./06-oauth.md) · **下一节**：[08-summary.md](./08-summary.md)
