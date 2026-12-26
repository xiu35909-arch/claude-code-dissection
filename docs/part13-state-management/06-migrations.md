# 第13篇：状态管理 · 第6节 Migrations — 配置文件版本迁移

> 用户目录里的 `settings.json`、`feature` 清单、Memdir 索引会随 CLI 版本演进。**Migration** 在启动早期把旧格式抬升到当前 `schemaVersion`，避免「新代码读旧文件」静默出错。
>
> **定位**：本节的迁移管线是**教学模型**（通用设计范式），不是 Claude Code v2.1.88 源码的实测实现。`schemaVersion`、`Migration`、`runMigrations`、`CURRENT_SCHEMA_VERSION` 等都是教学命名；Claude Code 的真实配置形状与兼容策略以官方文档为准（https://code.claude.com/docs/en/settings ）。

---

## 学习目标

| 能力项 | 说明 |
|--------|------|
| **版本** | 在配置根上维护单调递增 `schemaVersion` |
| **管线** | 实现 `runMigrations(raw, migrations, target)` 链式或阶梯式升级 |
| **幂等** | 同一版本重复运行不产生差异 |
| **回滚** | 区分「不可回滚」字段与用户显式备份 |
| **测试** | fixture 覆盖 v1→v2→v3 全路径 |

---

## 生活类比：户籍系统升级

一代身份证换二代，不是让办事员**脑内兼容**两种底卡，而是**集中换发**：旧数据读入 → 按规则补全字段 → 写入新卡 → 更新「档案版本号」。若某人已经二代证，窗口**不应再打孔换一遍**——对应迁移的**幂等**。若新系统发现字段非法，应**拒绝启动并提示备份路径**，而不是写半个文件。

---

## 迁移记录结构

```typescript
// migrations/types.ts — 教学示意（非源码）
export type Migration = {
  /** 应用此迁移后应达到的版本 */
  version: number;
  /** 人类可读说明 */
  description: string;
  /** 必须是纯函数：返回新对象，不就地修改入参 */
  up: (raw: unknown) => unknown;
};

export const migrations: Migration[] = [
  {
    version: 2,
    description: "教学示例：rename theme -> appearance",
    up: (raw) => {
      const o = { ...(raw as Record<string, unknown>) };
      if (typeof o.theme === "string" && o.appearance == null) {
        o.appearance = o.theme;
        delete o.theme;
      }
      return o;
    },
  },
  {
    version: 3,
    description: "教学示例：把旧版扁平 flags{} 收拢到 experimental{}",
    up: (raw) => {
      const o = { ...(raw as Record<string, unknown>) };
      if (o.experimental != null && typeof o.experimental === "object") return o;
      const legacy = o.flags;
      if (legacy == null || typeof legacy !== "object") return o;
      const experimental: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(legacy as Record<string, unknown>)) {
        experimental[k] = Boolean(v);
      }
      delete o.flags;
      return { ...o, experimental };
    },
  },
  // ... 递增（字段名仅为演示，不代表 Claude Code 真实配置）
];

/** 当前版本从迁移表末尾推导，避免在代码里散落魔法数 */
export const CURRENT_SCHEMA_VERSION =
  migrations[migrations.length - 1]?.version ?? 1;
```

---

## 运行器

```typescript
export function runMigrations(
  raw: unknown,
  migrationsSorted: Migration[],
  targetVersion: number
): { value: unknown; from: number; to: number } {
  // 运行时校验有序且不重复，防止调用方传入乱序数组
  for (let i = 1; i < migrationsSorted.length; i++) {
    if (migrationsSorted[i].version <= migrationsSorted[i - 1].version) {
      throw new Error("migrations must be strictly ascending");
    }
  }

  const input =
    raw && typeof raw === "object"
      ? (raw as Record<string, unknown>)
      : ({} as Record<string, unknown>);
  const originalFrom = Number(input.schemaVersion ?? 1);
  const from = Number.isFinite(originalFrom) ? originalFrom : 1;
  if (from > targetVersion) {
    throw new Error(
      `配置版本 ${from} 高于当前支持的 ${targetVersion}：请升级 CLI，或检查/恢复备份`
    );
  }

  let cur: Record<string, unknown> = input;
  let version = from;
  for (const m of migrationsSorted) {
    if (m.version <= version) continue;
    if (m.version > targetVersion) break;
    // 先克隆再交给 up：即使 up 忘了保持纯净，也不会污染调用方对象或备份
    const next = m.up(structuredClone(cur)) as Record<string, unknown>;
    cur = { ...next, schemaVersion: m.version };
    version = m.version;
  }
  if (version !== targetVersion) {
    throw new Error(`migration chain incomplete: ${version} -> ${targetVersion}`);
  }
  return { value: cur, from, to: version };
}
```

---

## Mermaid：启动时迁移顺序

```mermaid
flowchart TD
  A[读取 ~/.claude/settings.json] --> B{schemaVersion?}
  B -->|缺失| C[视为 v1]
  B -->|存在| D[解析为 from]
  C --> E[runMigrations]
  D --> E
  E --> F{"to < CURRENT?"}
  F -->|是| G[顺序执行 up]
  G --> H[写回磁盘 原子]
  F -->|否| I[直接进入 hydrate]
  H --> I
```

> 图中 `schemaVersion`、`from`、`CURRENT` 均为教学字段/概念，不是 Claude Code 公开配置项。

### 图2：多文件迁移（Memdir + settings，教学示意）

```mermaid
flowchart LR
  S[settings.json] --> MS[migrate settings]
  M["memdir/index.json（教学扩展）"] --> MM[migrate mem index]
  MS --> V[统一 CURRENT_SCHEMA_VERSION]
  MM --> V
```

---

## 表：迁移 vs 运行时 patch

| 维度 | Migration（启动） | dispatch `config/PATCH` |
|------|-------------------|-------------------------|
| 触发 | 进程启动一次 | 任意时刻 |
| 用户感知 | 可打日志「已升级配置」 | 即时 |
| 回滚 | 备份旧文件 | 内存级 undo 栈（可选） |
| 失败 | 阻断启动或降级默认 | 提示错误，保持旧 config |

---

## 备份策略

```typescript
export async function migrateWithBackup(
  filePath: string,
  targetVersion: number,
  keepBackups = 3
): Promise<void> {
  const rawText = await fs.readFile(filePath, "utf8");
  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch (err) {
    // 解析失败：保留损坏原件供人工修复，拒绝写入
    const corrupt = `${filePath}.corrupt.${Date.now()}`;
    await fs.writeFile(corrupt, rawText, "utf8");
    throw new Error(
      `配置无法解析，原文件已保存到 ${corrupt}，请修复后重试：${(err as Error).message}`
    );
  }

  await fs.copyFile(filePath, `${filePath}.bak.${Date.now()}`); // 迁移前先备份
  const { value } = runMigrations(raw, migrations, targetVersion);
  await atomicWriteJson(filePath, value);

  // 轮转：只保留最近 keepBackups 份 .bak.<timestamp>
  const dir = path.dirname(filePath);
  const prefix = `${path.basename(filePath)}.bak.`;
  const backups = (await fs.readdir(dir))
    .filter((f) => f.startsWith(prefix))
    .sort()
    .reverse();
  for (const f of backups.slice(keepBackups)) {
    await fs.rm(path.join(dir, f), { force: true });
  }
}
```

| 策略 | 说明 |
|------|------|
| 时间戳备份 + 轮转 | 简单；按 `keepBackups` 只保留最近 N 份，避免磁盘无限增长 |
| 单备份 `.bak` | 覆盖；节省空间 |
| 跳过迁移 | 不提供官方开关；若自建实现需要，建议用显式 CLI 参数（教学命名），不要依赖环境变量 |

---

## 测试 fixture 示例

```typescript
describe("migrations", () => {
  it("v1 -> v2 renames theme to appearance without mutating input", () => {
    const raw = { theme: "dark" };
    const { value } = runMigrations(raw, migrations, 2);
    expect((value as any).appearance).toBe("dark");
    expect((value as any).theme).toBeUndefined();
    expect(raw).toEqual({ theme: "dark" }); // 入参不被污染
  });
});
```

---

## 与 Feature Flags 的交界

| 情况 | 处理 |
|------|------|
| 旧文件含已删除 flag | 迁移 `up` 里 strip，并记录日志 |
| 新 flag 默认值 | 在 reducer `initialState` 合并，而非迁移硬编码业务默认值 |
| A/B 与 schema | schema 只描述**形状**；实验由 flags 层控制 |

> 真实 Claude Code 的 feature flags 来源、数量口径（社区统计不一）与 `config.experimental` 的讨论见第 14 篇 7 节与第 15 篇 1 节；本节只借用它说明「迁移负责形状、flags 负责行为」的分工。

---

## 小结

Migrations 是**时间旅行中的护栏**：通过 `schemaVersion` 与有序 `up` 函数，把「用户磁盘上的过去」安全映射到「当前代码的现在」。**备份 + 原子写 + 幂等**是生产三件套。请记住这是通用设计模型，不是 Claude Code 的源码还原。

---

## 自测

1. 为何 `up` 不应依赖网络或读取全局单例？  
2. 若用户手动把 `schemaVersion` 改大，代码应如何防御？（参考 `runMigrations` 中 `from > targetVersion` 分支）  
3. 分支版本 hotfix 与 migration 版本号如何协调（git vs schema）？

---

**上一节**：[05-history.md](./05-history.md) · **下一节**：[07-persistence.md](./07-persistence.md)
