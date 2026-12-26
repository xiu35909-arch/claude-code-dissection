# 12.8 IDE 集成实践：lockfile 发现、authToken 与 WebSocket MCP

> **路径**：`docs/part12-bridge/08-ide-integration.md`  
> **系列**：拆解 Claude Code · 第 12 篇

> **本节口径**：**IDE 集成 ≠ Bridge（Remote Control）**。官方可观察的是 VS Code 扩展与 JetBrains 插件、`/ide`（管理 IDE 集成并显示状态）、`claude --ide`（启动时若恰好有一个有效 IDE 则自动连接）；官方 MCP 文档也把「IDE servers」列为一类 MCP 服务器。**社区对 v2.1.88 快照的还原**认为：IDE 侧启动本地 WebSocket MCP 服务器并写 `~/.claude/ide/<port>.lock`（含 `pid`、`workspaceFolders`、`ideName`、`transport: "ws"`、`runningInWindows`、`authToken`），CLI 扫描 lockfile 并按规则选择；这些具体字段与优先级**未经官方确认**。原书「Cursor 内置适配层」「`claude.start` 命令」「Gradle 任务」「`--bridge-debug`」均为虚构，已删除。

---

## 学习目标

完成本节学习后，你应该能够：

1. **区分** IDE 集成（本机 lockfile + WebSocket MCP）与 Remote Control（云端桥）两条路径。
2. **描述** 社区还原的 lockfile 发现流程：扫描目录、校验 pid 存活与祖先进程、按优先级选择候选 IDE。
3. **列举** 官方可观察的 IDE 能力：内联 diff、@ 提及、计划审阅、会话历史、选区上下文等。
4. **解释** `authToken` 在本地 WebSocket 连接中的作用，以及陈旧 lockfile / WSL / `CLAUDE_CONFIG_DIR` 等已知坑。

---

## 生活类比：同一台车，两把钥匙

**核心引擎**仍是本机的 Claude Code CLI，但 **钥匙形状**不同：

- **VS Code 系**（VS Code、Cursor、Windsurf 等）：**标准扩展 API** 钥匙  
- **JetBrains**：**IntelliJ Platform** 插件钥匙  

而 IDE 写下的 **lockfile**，像一张 **停车位小票**：上面写了「车停在哪（端口）、谁停的（pid）、哪个区域（workspaceFolders）、凭条密码（authToken）」。CLI 拿着小票找车，找不到对应车位就换一个，凭条不对就不让上车。

---

## 集成架构对比

```mermaid
flowchart TB
  subgraph vscode["VS Code 系扩展（VS Code / Cursor / Windsurf）"]
    E1["Extension Host"]
  end
  subgraph jb["JetBrains 插件"]
    E3["Plugin（在 IDE 终端里跑 CLI）"]
  end
  subgraph local["本机"]
    WS["本地 WebSocket MCP 服务器（IDE 侧）"]
    LOCK["~/.claude/ide/<port>.lock"]
    CLI["Claude Code CLI"]
  end
  E1 <--> WS
  E3 <--> WS
  WS -->|"写入 pid / workspaceFolders / authToken 等"| LOCK
  CLI -->|"/ide 或 --ide 扫描 lockfile"| LOCK
  CLI <-->|"WebSocket MCP + authToken（社区还原）"| WS
```

| 维度 | VS Code 系扩展 | JetBrains 插件 |
|------|----------------|----------------|
| API | `vscode.*` / Extension API | IntelliJ Platform SDK |
| 运行形态 | 扩展宿主 + 本地 MCP 服务器（社区还原） | 插件 + 在 IDE 终端里运行 CLI（官方） |
| 分发 | VS Code Marketplace（Cursor / Windsurf 沿用） | JetBrains Marketplace |
| 典型能力 | 内联 diff、@ 提及、计划审阅、会话历史 | 交互式 diff、选区上下文共享 |

> 原书把 **Cursor** 写成有「内置适配层、与 IDE 同发版」是错误说法：Cursor、Windsurf 走的是 VS Code 扩展兼容路径。

---

## VS Code 扩展路径（概念步骤）

1. 安装 Claude Code CLI（扩展本身不是 CLI 的替代品）。  
2. 扩展启动（或按需启动）本地 **WebSocket MCP 服务器**，暴露编辑器能力为 MCP 工具（社区还原）。  
3. 把连接信息写入 `~/.claude/ide/<port>.lock`（社区还原字段：`pid`、`workspaceFolders`、`ideName`、`transport: "ws"`、`runningInWindows`、`authToken`）。  
4. `claude` 会话里用 `/ide` 管理集成并查看状态；或启动时加 `claude --ide`（官方：恰好有一个有效 IDE 时自动连接）。  
5. 连接后，CLI 通过 MCP 工具调用 IDE 的能力（如打开文件、查看选区）。

> 社区还原的候选优先级：`CLAUDE_CODE_SSE_PORT` 指定端口 → 端口与 lockfile 匹配 → 当前目录（cwd）与 `workspaceFolders` 匹配；并校验 `pid` 存活与祖先进程，避免连到陈旧或冒名进程。

```mermaid
sequenceDiagram
  participant U as 用户
  participant VS as VS Code 扩展
  participant LK as ~/.claude/ide/<port>.lock
  participant CLI as Claude Code CLI
  U->>VS: 打开工作区 / 启用扩展
  VS->>LK: 写入 pid、端口、workspaceFolders、authToken
  CLI->>LK: /ide 或 --ide：扫描 lockfile
  CLI->>CLI: 校验 pid 存活 / 祖先进程，按优先级选择
  CLI->>VS: WebSocket 连接 + authToken（社区还原）
  VS-->>CLI: MCP 工具列表与调用结果
```

> 原书提到的 `claude.start` 命令并不存在；IDE 的原生命令与菜单以各扩展自身发布为准。

---

## Cursor / Windsurf：走 VS Code 扩展

| 特点 | 说明 |
|------|------|
| **复用 VS Code 扩展** | Cursor、Windsurf 等 VS Code 衍生编辑器通过兼容的扩展机制接入 |
| 版本跟随扩展 | 不是一个「与 IDE 同发版的私有协议」 |
| 调试 | 与 VS Code 路径相同：查 lockfile 与 `/ide` 状态 |

---

## JetBrains 插件路径

| 特点 | 说明 |
|------|------|
| **在 IDE 终端里运行** | 官方：JetBrains 插件在 IDE 集成终端中运行 Claude Code，权限模式切换与 CLI 相同（`Shift+Tab`） |
| **交互式 diff 与选区上下文** | 官方概览列出的插件能力 |
| **多 IDE** | IntelliJ IDEA、PyCharm、WebStorm 等；需要单独安装 Claude Code CLI |
| **VirtualFile 体系** | 打开文件、定位选区时要处理路径与模块根（社区还原中的实现细节） |

原书的「Gradle task」是虚构说法，已删除。

---

## 共享：客户端调用模式（教学示意）

如果你要为自己的编辑器写一个本地适配器，**通用**的请求-响应写法如下（注意 **先登记 pending，再 send**，并设超时；这只是教学示意，不是 IDE 的真实协议，IDE 的真实接口是 MCP）：

```typescript
// 教学示意（非源码）：带超时与竞态修复的本地请求-响应客户端
type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };
const pending = new Map<string, Pending>();

export class LocalClient {
  constructor(private sendRaw: (line: string) => Promise<void>, private timeoutMs = 10_000) {}

  call<T>(method: string, params: unknown): Promise<T> {
    const id = crypto.randomUUID();
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`timeout: ${method}`));
      }, this.timeoutMs);
      // 先登记，再发送：避免响应比 send 的 Promise 更快到达
      pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v as T); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.sendRaw(JSON.stringify({ type: 'request', id, method, params }) + '\n')
        .catch((e) => {
          pending.delete(id);
          clearTimeout(timer);
          reject(e instanceof Error ? e : new Error(String(e)));
        });
    });
  }

  onInbound(msg: { id?: string; result?: unknown; error?: { message: string } }) {
    if (!msg.id) return;
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message));
    else p.resolve(msg.result);
  }
}
```

> 真实 IDE 集成用的是 **MCP**（官方 MCP 文档里明确提到 IDE servers），不是自定义 JSON-RPC 方法；原书的 `openFile` / `showDiff` / `setStatus` / `focusPanel` 方法表属于教学虚构，不应作为协议依据。

---

## UX 映射表（官方可观察）

| 能力 | VS Code 扩展 | JetBrains 插件 | 备注 |
|------|--------------|----------------|------|
| 内联 diff | 官方列出 | 交互式 diff（官方列出） | 审阅改动的主要入口 |
| @ 提及 | 官方列出 | — | 把文件/上下文带入对话 |
| 计划审阅（plan review） | 官方列出 | — | 与 plan 模式配合 |
| 会话历史 | 官方列出 | — | 在编辑器里恢复历史对话 |
| 选区上下文共享 | — | 官方列出 | 把编辑器选区作为上下文 |
| 集成管理 | `/ide`（通用） | `/ide`（通用） | 官方：管理 IDE 集成并显示状态 |

---

## 安全与权限

| 点 | 说明 |
|----|------|
| **lockfile 是敏感文件** | 社区还原中它含 `authToken`；注意文件权限，不要提交到仓库或贴到日志 |
| **authToken 校验** | 社区还原：没有 authToken 的 WebSocket 升级请求会被以 **400** 拒绝 |
| **陈旧 lockfile** | 校验 `pid` 是否存活、必要时检查祖先进程；否则会连到已死端口或冒名进程 |
| **工作区信任** | VS Code 的 Trust 闸门、项目级设置与 hooks 的可信规则仍然适用（见第 7、16 篇） |
| **路径校验** | 打开文件/写文件前做根目录限制与 `path.relative` 校验，防目录穿越 |
| **命令执行** | 与其他入口共用同一套权限系统；Remote Control 连接时 hook 仍能拦截（官方 hooks 文档） |

---

## 小结

**IDE 集成**是 **本机** 的桥：IDE 起一个本地 MCP 服务器，写 lockfile；CLI 扫 lockfile、验 pid、凭 authToken 连上；之后能力通过 MCP 工具暴露。它与 Remote Control 的 **云端桥** 是两套东西。下一节 **12.9 BoundedUUIDSet**。

---

## 自测

1. 为何扩展侧宜用 **secrets / 带权限的文件** 而非 `settings.json` 存 token？  
2. 如何判断一个 lockfile 是陈旧的？（给出至少两条判据）

---

## 分发与版本

| 策略 | 说明 |
|------|------|
| **独立发版** | IDE 扩展与 CLI 独立更新；lockfile 里的 `ideName` / `runningInWindows` 等字段帮助 CLI 兼容不同 IDE（社区还原） |
| **能力发现** | 连接后以 MCP 工具列表为准，而不是硬编码「能力位」 |

---

## 术语

| 英文 | 中文 | 说明 |
|------|------|------|
| extension host | 扩展宿主进程 | VS Code 运行扩展的进程 |
| lockfile | 锁文件 | `~/.claude/ide/<port>.lock`（社区还原） |
| authToken | 认证令牌 | lockfile 中的本地连接令牌（社区还原） |
| workspaceFolders | 工作区文件夹 | lockfile 中记录的工作区路径（社区还原） |
| MCP | Model Context Protocol | IDE 向 CLI 暴露能力的协议（官方 MCP 文档提及 IDE servers） |

---

## 调试清单

- [ ] `/ide` 查看当前 IDE 集成与状态（官方命令）  
- [ ] `claude --ide` 启动时自动连接唯一有效 IDE（官方 flag）  
- [ ] 检查 `~/.claude/ide/*.lock` 里的 `pid` 是否仍存活、端口是否在监听  
- [ ] 用 `--debug` / `--debug-file` 查看连接日志（官方调试入口；**不存在** `--bridge-debug`）  
- [ ] 需要抓本地 WebSocket 时只用本地开发构建与自签证书，不要在共享/生产环境做明文中间人（MITM）  

**已知坑（社区报告）**

| 场景 | 现象 | 参考 |
|------|------|------|
| WSL | lockfile 可能落在 Windows 侧，CLI 在 WSL 里找不到 | 社区报告的 GitHub issue（如 #34800） |
| `CLAUDE_CONFIG_DIR` | 自定义配置目录时，IDE lockfile 路径可能未跟随 | 社区报告的 GitHub issue（如 #96790） |

---

## 实战题

Remote SSH 场景：扩展跑 **远端**，CLI 应跑 **远端还是本地**？权衡 **文件系统**（工具要改的是远端文件）与 **延迟**（模型调用在本地还是远端），并说明 lockfile 与端口转发在此场景下会遇到什么问题。

---

## 与终端 UI 第 11 篇

IDE 用户可能 **不打开 TUI**：VS Code 扩展提供内联 diff、@ 提及、计划审阅与会话历史；JetBrains 插件在 IDE 终端里运行 CLI，并提供交互式 diff 与选区上下文——两个前端并存，而不是谁取代谁。（原书「IDE 可同步主题到终端」未找到出处，已删除。）

---

## 用户文档建议

为每种 IDE 提供 **三步上手**：安装 CLI → 安装扩展/插件并登录 → 打开面板或运行 `/ide`。

---

## 发布与遥测（产品向）

| 话题 | 建议 |
|------|------|
| 崩溃报告 | **脱敏** 路径、工作区名与 token |
| 功能开关 | `settings.json` / 注册表统一前缀；社区还原中 IDE 相关开关由服务端下发 |
| 灰度 | 先以 MCP 工具列表的增删做能力协商，再启用新行为 |

---

## 本地化与可访问性

- 状态栏字符串走 **i18n 资源**，避免硬编码英文。  
- 关键操作提供 **键盘快捷方式** 与 **屏幕阅读器** 标签（平台允许范围内）。

---

## 结语

集成工作 **琐碎但关键**：用户感知的是 **按钮与光标**，不是 **lockfile 与 MCP 帧**。把发现（lockfile）、认证（authToken）、能力（MCP 工具）三件事做稳，IDE 集成就成功了一大半。

---

**上一节**：[12.7 传输层](./07-transport.md) · **下一节**：[12.9 BoundedUUIDSet](./09-bounded-uuid-set.md)
