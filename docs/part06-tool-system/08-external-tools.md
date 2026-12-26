# 6.8 外部工具 — WebFetch 与 WebSearch

> **前置阅读**：[6.4 BashTool](./04-bash-tool.md)（出站对比） · [6.3 治理流水线](./03-governance-pipeline.md)

> **口径说明**：本节按 2026-12 官方 `Tools reference` 讲 `WebFetch` / `WebSearch`。早期书稿把 WebFetch 写成 `url + headers + method`、把 WebSearch 写成 `query + locale + timeRange`，这些字段**不是**官方参数：官方 WebFetch 只做 GET，入参是 `url` + `prompt`；WebSearch 入参是 `query` 与 `allowed_domains` / `blocked_domains`。文中的 SSRF 校验、字节上限、重定向策略等是**宿主方自建执行器时的加固建议**，不是产品默认行为。

---

## 学习目标

完成本节学习后，你应该能够：

1. **区分** `WebFetch`（拉取并理解 URL 内容）与 `WebSearch`（检索索引）的输入输出与风险模型。
2. **解释** 为何用专用 HTTP 工具替代 Bash 里的 `curl`：**策略集中**（域名规则）、**按 prompt 提取**、**约 15 分钟缓存**，以及宿主方可加的 SSRF 防护。
3. **列举** Web 工具在治理流水线中的检查点：域名 allow/ask/deny、重定向处理、内容类型与提示注入。
4. **说明** 搜索结果 **snippet vs 全文** 对 Token 与版权的影响。
5. **关联** `ReadMcpResourceTool`（在 6.9 详述）与 Web 工具的边界：HTTP 通用 vs MCP 资源模型。

---

## 生活类比：持证记者 vs 报社资料室

- **WebFetch** 像**持证记者采访指定地址**：你只能去**报备过的门牌**（`WebFetch(domain:...)` 规则），记者只交**按你的问题整理的采访摘要**（小模型按 `prompt` 提取答案），而不是把整栋楼搬回来。
- **WebSearch** 像**报社资料室**：管理员给你**标题与链接清单**，未必附原文；要快、要广，但**细节需再 Fetch**。

---

## WebFetch vs WebSearch（总表）

| 维度 | WebFetch | WebSearch |
|------|----------|-----------|
| 输入（官方 2026-12） | `url`, `prompt`（不支自定义 method / headers；只做 GET） | `query`（可选 `allowed_domains` 或 `blocked_domains`，二者不可同时用） |
| 输出 | 小模型按 `prompt` 从页面提取的答案；跨主机重定向时返回新 URL 而无正文 | 结果列表（标题、URL），不抓取页面正文 |
| 主要风险 | 恶意页面内容、提示注入、跳转混淆 | 查询注入、结果投毒（SEO） |
| 与 Bash | 替代 `curl` 主路径（经域名规则治理） | 替代「手搓搜索引擎 API」 |
| 限额 / 备注 | 同一 URL 的页面副本复用约 15 分钟（`CLAUDE_CODE_WEBFETCH_CACHE_TTL_MS` 可调） | 每次调用最多发起 8 次后端搜索；交互式终端会话默认上限 200 次（`CLAUDE_CODE_MAX_WEB_SEARCHES_PER_SESSION` 可调） |

---

## WebFetch：实现要点（官方可查 + 宿主加固建议）

官方说明：多数页面 Claude 看不到全文——它先对页面**提一个问题**（`prompt`），由**另一个模型调用**读完页面后返回答案。页面会被转成 Markdown 处理；WebFetch 不支持自定义 `method` / `headers`。

| 控制点 | 说明 | 性质 |
|--------|------|------|
| 域名规则 | `WebFetch(domain:example.com)` / `domain:*.example.com` 的 allow / ask / deny；裸 `WebFetch` 放行或拒绝所有站点 | 官方 |
| 跨主机重定向 | 重定向改变主机（仅增减 `www.` 除外）时，WebFetch 返回新 URL 与「请重新请求」，不给页面内容 | 官方 |
| 缓存 | 同一页面副本复用约 15 分钟 | 官方 |
| 本地 / 内网主机 | 拒绝 `localhost` 及任何不带点的主机名；下载超过 5 分钟判失败（可配） | 官方 |
| 关闭工具 | 在 `permissions.deny` 加 `WebFetch`，或设 `CLAUDE_CODE_DISABLE_WEB_FETCH=1` | 官方 |
| DNS 重绑定 / 内网 IP | 解析后再次校验 IP 段，拒绝 `10/8`、`192.168/16` 等 | **宿主方加固建议**（非产品默认） |
| `Content-Length` / 字节上限 | 预检并截断超大响应 | **宿主方加固建议** |
| 超时 | 连接 + 首字节 + 总时长 | **宿主方加固建议** |

> 注意：在沙箱之外，只要 Bash 被允许，Claude 仍可以用 `curl` / `wget` 访问任意 URL；`WebFetch(domain:...)` 规则**不约束** Bash 里的 `curl`。

---

## 教学示意（非源码）：URL 策略与提取流程

> 下面演示「域名策略 + 抓取 → Markdown → 小模型按 prompt 提取」的形态，**不是泄露源码**；`maxBytes`、`blockPrivateIp` 等都是宿主自建执行器时可选的加固项。

```typescript
// 教学示意（非源码）：自建 WebFetch 执行器的策略骨架
const FetchInput = z.object({
  url: z.string().url(),
  prompt: z.string().min(1), // 官方字段：要问页面的问题
});

function isUrlAllowed(url: URL, policy: FetchPolicy): boolean {
  if (policy.blockPrivateIp && isPrivateIp(url.hostname)) return false;
  if (policy.allowlistHosts && !policy.allowlistHosts.has(url.hostname)) return false;
  if (url.protocol !== "https:" && policy.httpsOnly) return false;
  return true;
}

async function runWebFetch(input: { url: string; prompt: string }, policy: FetchPolicy) {
  const url = new URL(input.url);
  if (!isUrlAllowed(url, policy)) return { error: "URL blocked by policy" };
  const res = await controlledFetch(url);            // 只做 GET
  if (res.redirected && changedHost(url, res.url)) {
    return { redirect: res.url };                    // 官方行为：返回新 URL，不给正文
  }
  const markdown = htmlToMarkdown(await res.text());
  return { answer: await smallModelExtract(markdown, input.prompt) };
}
```

---

## WebSearch：结果形态

官方说明：WebSearch 调用 Anthropic 的搜索后端，返回**标题与 URL**，不抓取结果页面；要读页面需再调 `WebFetch`。一次调用最多发起 8 次后端搜索；可用 `allowed_domains` 限定、或 `blocked_domains` 排除主机（二者不能同时用）。搜索请求遇后端过载时 Claude Code 会带退避重试。权限规则只接受裸 `WebSearch`。

```typescript
// 教学示意（非源码）：WebSearch 的输入与结果形态
const WebSearchInput = z.object({
  query: z.string(),
  allowed_domains: z.array(z.string()).optional(), // 与 blocked_domains 二选一
  blocked_domains: z.array(z.string()).optional(),
});

const SearchHit = z.object({
  title: z.string(),
  url: z.string().url(),
});
```

**提示**：**菜单**（标题与链接）与**后厨实物**（Fetch 正文）分开，避免一上来端整头烤全羊。

---

## Mermaid：外部工具在流水线中的位置

```mermaid
flowchart TD
  IN["模型发起Web工具"]
  POL["域名规则与查询策略"]
  SSRF["重定向与宿主加固检查"]
  REQ["受控HTTP客户端（GET）"]
  SAN["HTML转Markdown"]
  EX["小模型按prompt提取"]
  OUT["结构化返回"]
  IN --> POL
  POL --> SSRF
  SSRF -->|"拒绝"| E["错误回模型"]
  SSRF --> REQ
  REQ --> SAN
  SAN --> EX
  EX --> OUT
```

```mermaid
sequenceDiagram
  participant M as 模型
  participant G as 治理层
  participant W as WebFetch客户端
  participant S as 搜索后端
  M->>G: WebSearch query
  G->>S: 受限查询
  S-->>G: 标题与URL
  G-->>M: 结果列表
  M->>G: WebFetch选定URL加prompt
  G->>W: 域名规则校验后GET
  W-->>G: 页面转Markdown后按prompt提取的答案
  G-->>M: 提取结果
```

---

## 内容与提示注入

| 风险 | 缓解 |
|------|------|
| 页面含「忽略上文」 | 用引用分隔符隔开、提示模型把页面当数据；自建时做内容消毒 |
| 搜索引擎摘要被 SEO 污染 | 多源交叉、低权重采纳 |
| PDF/HTML 中的不可见指令与元数据 | 优先纯文本提取；自建时做类型白名单 |

**FAQ（提前到这节）**：**WebSearch 结果能当作引用来源吗？** 只能当**线索**；关键事实应 **Fetch 原文** 或 **交叉验证**。**为何不直接把 HTML 全量塞进上下文？** Token、版权与消毒三重压力；官方做法是让小模型读页面后只返回答案。

---

## 与 MCP 的分工

| 场景 | 工具 |
|------|------|
| 任意公开文档 | WebFetch |
| 需登录或 OAuth 的 SaaS | MCP 工具 |
| 稳定资源 URI | `ReadMcpResourceTool` |

---

## 遥测

| 事件（建议观测项） | 字段 |
|------|------|
| `web_fetch` | `host`, `status`, `bytes` |
| `web_search` | `hitCount` |
| `ssrf_blocked` | `reason` |

---

## 常见反模式

| 反模式 | 后果 |
|--------|------|
| 允许 `file://` Fetch | 本地文件读出 |
| 无截断 | 上下文与内存爆炸 |
| 搜索结果直接当真理 | 错误事实传播 |

---

## 小结

- **WebFetch** 解决**受控拉取 + 按 prompt 提取**；**WebSearch** 解决**发现与导航**。
- **替代 curl** 的价值在策略与遥测**集中**；但域名规则管不到 Bash 里的 `curl`。
- **SSRF + 大小 + 注入** 是三连击，宿主方自建执行器时应在 `call` 前置阶段处理。

---

## 自测题

1. 重定向到 `file://` 时应如何处理？为什么跨主机重定向时官方 WebFetch 只返回新 URL？
2. 为何搜索摘要仍可能触发提示注入？
3. WebFetch 返回「按 prompt 提取的答案」与「整页 Markdown」各有什么利弊？

**上一节**：[6.7 Agent 工具](./07-agent-tool.md) · **下一节**：[6.9 MCP 工具](./09-mcp-tools.md)

---

## 附录 A：WebSearch 提供商维度（概念表）

> 官方文档明确：**搜索后端不可配置**；想换搜索提供商，需要加一个暴露搜索工具的 MCP server。下表用于自建/评估第三方搜索服务时参考。

| 维度 | 说明 |
|------|------|
| 地域合规 | 结果是否受区域法规影响 |
| 索引新鲜度 | 新闻/文档滞后 |
| snippet 长度 | 影响后续是否必须 Fetch |
| 配额与计费 | QPS、按调用计费、会话级上限 |
| 可观测性 | 是否返回可追溯 requestId |

---

## 附录 B：重试与退避

| 场景 | 建议 |
|------|------|
| 429 / 5xx | 指数退避 + 最大重试次数（官方 WebSearch 在过载时会带退避重试） |
| DNS 失败 | 快速失败，提示检查网络策略 |
| TLS 错误 | 记录证书指纹，勿静默忽略 |

```typescript
// 教学示意：通用重试包装
async function fetchWithRetry(url: string, opts: { maxRetries: number }) {
  let delay = 300;
  for (let i = 0; i < opts.maxRetries; i++) {
    try {
      return await controlledFetch(url);
    } catch (e) {
      if (i === opts.maxRetries - 1) throw e;
      await sleep(delay);
      delay *= 2;
    }
  }
  throw new Error("unreachable");
}
```

---

## 附录 C：缓存策略

| 类型 | 适用 | 注意 |
|------|------|------|
| URL 正文短缓存 | 静态文档（官方默认约 15 分钟） | 与鉴权响应勿混缓存 |
| 搜索结果不缓存 | 强时效查询 | 避免陈旧事实 |
| ETag | 大页面增量 | 需服务端支持 |

---

## 附录 D：与 REPL / Bash 的边界

| 需求 | 推荐 |
|------|------|
| 拉取公开 API JSON | WebFetch（策略化） |
| 在本地算矩阵 | REPL（Code Mode 下运行 JavaScript）/ 语言运行时 |
| 克隆 Git 仓库 | 专用 VCS 工具或受控 Bash |

避免「用 WebFetch 下载脚本、再用 Bash 执行」这种**二段式绕过** —— 应在策略层识别组合风险（如 `WebFetch(domain:...)` 放行后仍对 Bash 命令做审查）。

---

## 附录 E：合规与版权提示（教学）

| 实践 | 说明 |
|------|------|
| snippet 展示 | 控制长度，注明来源 URL |
| 全文抓取 | 遵守 robots 与服务条款（视场景） |
| 内网文档 | 走 VPN + 内网 URL 白名单 |

---

## 附录 F：FAQ

**问：为何不直接把 HTML 全量塞进上下文？**  
答：**Token、版权、XSS 消毒**三重压力；官方做法是让另一个模型读页面后按 `prompt` 返回答案。

**问：与 `ReadMcpResourceTool` 如何二选一？**  
答：公网匿名可读 → WebFetch；需登录/组织内资源 URI → MCP（见 6.9）。

---

## 生产实践补充

- **WebFetch + WebSearch** 常成对出现：**先搜后取**。
- **重试、缓存、合规** 属于生产必选项，而非「以后再说」。
- 对外部工具保持 **fail-closed**：默认假设内容**不可信**，需隔离与截断。

