# 17.3 并行预取：启动路径上的「不等公交」

> **本节焦点**：在 Agent / IDE 启动阶段，**并行**拉取系统信息、Git 状态、环境检测，避免串行等待造成的秒级甚至十秒级卡顿。

> **与 [3.7 启动流程](../part03-architecture/07-startup.md) 的分工**：3.7 从启动阶段总览讲「为什么并行预取值得单独强调」（含 `main.tsx` 启动阶段与降级原则）；本节是工程化补充——并发池、超时、`AbortSignal`、错误策略与检查清单。两处若表述有差异，以 3.7 的流程骨架与官方文档为准。

---

## 学习目标

1. **对比** 串行 `await A; await B; await C` 与 `Promise.all` 的总耗时模型。
2. **设计** 启动阶段任务 DAG：哪些可并行、哪些必须顺序（例如 Git 状态依赖已确定的**仓库根路径**）。
3. **解释** 并行预取与 **Token 账单** 的关系：主要改善 **延迟与体验**；「减少重试从而省 token」属合理但未测量的推测。
4. **识别** 资源争用风险：磁盘 IO、Git 锁、CPU 密集检测的背压策略。
5. **落地** 可观测性：为每个预取任务打点耗时（衔接第 18 篇）。

---

## 生活类比：出差前的「并行收拾行李」

串行像：**先找袜子 → 再找充电器 → 再订车**，每一步干等。  
并行像：**袜子、充电器、订车同时进行**，最后在一个「汇合点」检查是否齐全。  
前提是：**订车不依赖袜子是否穿好** —— 依赖关系要画清。

---

## 串行 vs 并行：时间线直觉

```mermaid
flowchart TB
  subgraph serial["串行（示意）：约 650ms"]
    S1["系统信息 200ms"] --> S2["Git 状态 300ms"] --> S3["环境检测 150ms"] --> SJ["全部完成"]
  end
  subgraph parallel["并行（示意）：约 300ms"]
    P1["系统信息 200ms"] -.-> PJ["max = 300ms，全部完成"]
    P2["Git 状态 300ms"] -.-> PJ
    P3["环境检测 150ms"] -.-> PJ
  end
```

并行墙钟时间 ≈ **max(200,300,150)=300ms**；串行 ≈ **650ms**。

---

## 教学伪代码（非源码）：并行预取骨架

```typescript
// 教学伪代码（非源码）：启动时并行预取 —— 单任务失败不拖垮整体
type PrefetchResult = {
  sys: SystemInfo | null;
  git: GitStatus | null;
  env: EnvironmentProbe | null;
  failures: string[];
};

// 每个任务各自兜底 + 超时（withTimeout / safe 的定义见下文）
async function prefetchAll(signal: AbortSignal): Promise<PrefetchResult> {
  const [sys, git, env] = await Promise.all([
    safe("sysinfo", getSystemInfo({ signal }), signal, 1500),
    safe("git", getGitStatus({ signal }), signal, 1500),
    safe("env", probeEnvironment({ signal }), signal, 1500),
  ]);
  return {
    sys: sys.ok ? sys.value : null,
    git: git.ok ? git.value : null,
    env: env.ok ? env.value : null,
    failures: [sys, git, env].flatMap((r) => (r.ok ? [] : [r.error])),
  };
}

// 在应用入口
async function bootstrap() {
  const ac = new AbortController();
  const prefetch = prefetchAll(ac.signal);
  renderSplash(); // 不阻塞在空白屏
  const ctx = await prefetch; // 部分失败时用 null + failures 降级
  mountAgentUI(ctx);
}
```

**要点**：

- 统一 **`AbortSignal`**：用户取消启动或超时合并时一并取消子任务。
- **先渲染壳子**再等待数据，改善感知性能。
- **默认容错**：预取失败不应阻塞启动（与 [3.7](../part03-architecture/07-startup.md) 一致）。只有「缺了它就不能工作」的强一致场景，才回到 `Promise.all` 的一败全败语义。

---

## 任务分类表

| 任务 | 典型耗时来源 | 并行安全？ | 备注 |
|------|----------------|-----------|------|
| `uname` / OS 版本 | 进程 spawn | 是 | 注意沙箱权限 |
| `git status` | 仓库大小 | 通常 | 大仓库可加超时 |
| 运行时版本（Bun / Node） | 进程内读取 | 是 | 极快 |
| MCP 启动 / 握手 | 本地进程或网络 | 视情况 | 建议独立超时 |
| 读取超大 `.env` | 磁盘 | 是 | 应限制读取大小 |

> 说明：Claude Code 的 MCP 以本地 stdio 服务器为主，也有远程 HTTP/SSE 服务器；因此 MCP 行的耗时既可能来自本地进程启动，也可能来自网络。

---

## 依赖 DAG（何时不能并行）

```mermaid
flowchart TD
  A[读取工作区根路径] --> B[Git 状态]
  A --> C[环境变量快照]
  B --> D[合并上下文]
  C --> D
  D --> E["渲染终端 / IDE 状态栏"]
```

若 **B 必须知道根路径**，则 **A 先于 B**；**C 与 B** 在 A 之后可并行。

---

## 进阶：限制并发与优先级

并行不是「无限线程」：

```typescript
async function prefetchWithPool<T>(
  tasks: Array<() => Promise<T>>,
  limit: number
): Promise<T[]> {
  const results: T[] = [];
  let i = 0;
  async function worker() {
    while (i < tasks.length) {
      const idx = i++;
      results[idx] = await tasks[idx]();
    }
  }
  await Promise.all(Array.from({ length: limit }, worker));
  return results;
}
```

适用于：**数十个** MCP 探测或子目录扫描，避免把机器打满。

---

## 与 Token 经济学的关系

| 维度 | 说明 |
|------|------|
| 直接计费 | 预取本地信息通常**不走模型**，不耗 Token |
| 间接影响（推测） | 卡顿 → 用户取消 → 重试 → 可能**重复发送上下文**；属合理推测，未必可测量 |
| 体验 | 快启动直接改善体感；不应把预取当作降 token 手段（见 17.1 的两类优化区分） |

---

## 错误处理：一个失败要不要全失败？

| 策略 | 适用 |
|------|------|
| `Promise.all` 一败全败 | 强一致：缺了它就不能工作 |
| 逐任务包 `safe` + `Promise.all` / `Promise.allSettled` | 默认：可降级，记录 `failures`（见上方骨架） |
| 超时兜底 | 网络类与慢速预取必备 |

```typescript
async function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let to: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, rej) => {
    to = setTimeout(() => rej(new Error(`${label} timeout`)), ms);
  });
  try {
    // 注意：Promise.race 只决定谁先返回，不会取消原 promise；
    // 真正的取消要靠传入的 AbortSignal。
    return await Promise.race([p, timeout]);
  } finally {
    if (to !== undefined) clearTimeout(to);
  }
}

type Settled<T> = { ok: true; value: T } | { ok: false; error: string };

async function safe<T>(
  label: string,
  p: Promise<T>,
  _signal: AbortSignal,
  timeoutMs: number
): Promise<Settled<T>> {
  try {
    return { ok: true, value: await withTimeout(p, timeoutMs, label) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
```

---

## 与懒加载的边界（预告 17.4）

**预取**解决「启动时要已知的全局状态」；**懒加载**解决「工具/schema 不必一次性进上下文」。二者互补：

- 预取：**墙钟时间**优化。
- 懒加载：**上下文体积**优化。

---

## 检查清单

- [ ] 所有预取任务是否支持 **abort**？
- [ ] 是否为 **git / 网络** 设了 **超时**？
- [ ] 是否在 UI 上暴露 **「仍在加载」** 而非白屏？
- [ ] 日志是否带 **任务名 + 耗时**？

---

## 自测

1. 画出一个你熟悉项目的启动 DAG。
2. 解释为何 `Promise.all` 中任一 reject 会导致整体 reject，以及如何用 `safe` 包装或 `allSettled` 做到部分成功。
3. 并行预取会直接降低 Token 成本吗？为什么？它可能通过什么路径**间接**影响账单？

---

## 小结

- **并行预取**把系统信息、Git、环境检测从「串行加法」变成「并行取 max」，是启动性能的基本盘（流程视角见 [3.7](../part03-architecture/07-startup.md)）。
- 配好 **AbortSignal、超时、部分成功** 才能在真实仓库与弱网下站稳。
- 预取是**体验类**优化，不直接省 Token；与缓存、延迟加载等「直接降 token」的杠杆各司其职。

---

*上一节：[02-prompt-caching.md](./02-prompt-caching.md) · 下一节：[04-lazy-loading.md](./04-lazy-loading.md)*
