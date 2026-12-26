# 14.6 OAuth 2.0 + PKCE — Claude Code 的认证与 Token 管理

> Claude Code 支持多种认证方式：**claude.ai 订阅 OAuth**（Pro / Max / Ultra / Teams / Enterprise）、**Claude Console**（API Key 或 Console 账号登录）、**`claude setup-token` 长时 token**、`ANTHROPIC_AUTH_TOKEN` / `apiKeyHelper`，以及 **Amazon Bedrock、Google Cloud Agent Platform、Microsoft Foundry** 等云平台凭据。其中订阅登录走浏览器 **OAuth 2.0 授权码 + PKCE**：浏览器跳转 `claude.ai` 授权页，完成后回跳 **localhost 回调**，无浏览器环境则显示 **code 让用户手工粘贴**。
>
> 本节分两半：上半讲 **Claude Code 实际认证路径与凭据存储**（按 2026-12 官方文档核对）；下半是 **OAuth 2.0 + PKCE 通用教学**（示例端点统一用 `https://auth.example.com` 占位，代码均为**教学示意（非源码）**）。

---

## 学习目标

| 能力项 | 说明 |
|--------|------|
| **路径** | 列举 Claude Code 的认证方式：订阅 OAuth、API Key、`setup-token`、云平台凭据 |
| **流程** | 描述授权码 + PKCE：code_verifier / code_challenge / redirect / state |
| **安全** | 为何 CLI 公共客户端需要 PKCE；state 防 CSRF；回调监听 localhost |
| **存储** | macOS Keychain / `~/.claude/.credentials.json`（0600）与文件权限 |
| **刷新** | 在 401 前 proactive refresh vs reactive |
| **撤销** | `/logout` 与 token 作废的产品语义 |

---

## 生活类比：酒店前台临时房卡

办理入住（**授权**）时，前台给你一张**限时房卡**（**access token**），同时系统在后台给你**延期资格**（**refresh token**）。房卡丢了要**补办**（**刷新**），离店**注销**（**revoke**）。PKCE 像是**当场对暗号**：即使有人偷听对话，也拿不到能开门的完整密钥。

---

## Claude Code 的实际认证路径（2026-12 官方口径）

| 方式 | 入口 | 说明 |
|------|------|------|
| **订阅 OAuth**（Pro / Max / Ultra / Teams / Enterprise） | 首次运行 `claude` 打开浏览器；`/login`；`claude auth login` | 浏览器完成 claude.ai 登录与授权；无浏览器时按提示复制登录 URL，或把页面显示的 code 粘贴回终端（`Paste code here if prompted`）。登录自动刷新，过期后重新 `/login` |
| **API Key** | 设置 `ANTHROPIC_API_KEY`（启动时会询问是否使用） | Claude Console 签发；静态凭据，没有 refresh 流程 |
| **Console 账号登录（无 Key）** | `/login` 选 Anthropic Console 账号 | v2.1.242+：保存 OAuth profile 并自动刷新，不创建 API Key（legacy 选项才创建 Key） |
| **长时 token** | `claude setup-token` → 设 `CLAUDE_CODE_OAUTH_TOKEN` | 一年期 OAuth token，适合 CI / 脚本；命令不落盘，由用户自行保管 |
| **代理 / 网关 Bearer** | `ANTHROPIC_AUTH_TOKEN` | 以 `Authorization: Bearer` 发送；用于 LLM gateway 或自建代理 |
| **动态凭据** | settings 里的 `apiKeyHelper` 脚本 | 每次需要时运行脚本取短时凭据（如 Vault） |
| **云平台** | `CLAUDE_CODE_USE_BEDROCK` / `CLAUDE_CODE_USE_VERTEX` / `CLAUDE_CODE_USE_FOUNDRY` | 使用 AWS SigV4、Google ADC、Microsoft Foundry 凭据，或登录提示里的 **3rd-party platform** 向导 |
| **企业 SSO** | Claude apps gateway 的 `/login` | 组织自建网关，用公司账号登录 |

**凭据存储位置**：

| 平台 | 位置 |
|------|------|
| macOS | 加密的 **macOS Keychain**（条目常用名 `Claude Code-credentials`，以本机 Keychain 为准）；Keychain 不可写（如锁定的 SSH 会话）时回退到 `~/.claude/.credentials.json` |
| Linux | `~/.claude/.credentials.json`，文件权限 **0600** |
| Windows | `%USERPROFILE%\.claude\.credentials.json`，继承用户目录访问控制 |
| 自定义配置目录 | 设置了 `CLAUDE_CONFIG_DIR` 时，`.credentials.json` 与 macOS Keychain 条目都跟随该目录 |
| 管理 | 由 `/login`、`/logout` 管理；注销会清掉本地登录并重置首次启动状态。需要换端点时用 `ANTHROPIC_BASE_URL`，不要手改凭据文件 |

> 真实授权发生在 **claude.ai 的 OAuth 授权页**，Claude Code 官方文档中没有独立的「consent 子域」。任何看起来像 Anthropic 子域、但官方文档未列出的授权入口都应视为可疑（凭据相关只信官方文档列出的流程）。

---

## PKCE 参数生成（示意）

```typescript
// 教学示意（路径名为教学虚名，非源码）
import crypto from "node:crypto";

export function generatePkcePair() {
  const verifier = base64Url(crypto.randomBytes(32));
  const challenge = base64Url(
    crypto.createHash("sha256").update(verifier).digest()
  );
  return { code_verifier: verifier, code_challenge: challenge };
}

export function generateState(): string {
  // 单次使用、短时效；回调时与预期值常量时间比较
  return base64Url(crypto.randomBytes(32));
}

function base64Url(buf: Buffer): string {
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
```

---

## 授权 URL 组装

```typescript
// 教学示意：base 用占位域名，真实端点以对应产品文档为准
export function buildAuthorizeUrl(opts: {
  base: string; // 例如 "https://auth.example.com"
  clientId: string; // 例如 "example-cli"
  redirectUri: string;
  scope: string;
  state: string;
  codeChallenge: string;
}) {
  const u = new URL("/oauth/authorize", opts.base);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", opts.clientId);
  u.searchParams.set("redirect_uri", opts.redirectUri);
  u.searchParams.set("scope", opts.scope);
  u.searchParams.set("state", opts.state);
  u.searchParams.set("code_challenge", opts.codeChallenge);
  u.searchParams.set("code_challenge_method", "S256");
  return u.toString();
}
```

---

## 监听 localhost 回调

CLI 绑定 `127.0.0.1` 的**随机端口**（`listen(0)`），用 `state` 做常量时间校验，拿到 `code` 后立刻关服务器；超时也要关闭，避免端口泄漏。

```typescript
// 教学示意
import http from "node:http";
import crypto from "node:crypto";

export async function receiveAuthCode(
  expectedState: string,
  onRedirectUri: (redirectUri: string) => void,
  timeoutMs = 120_000
): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url ?? "/", "http://127.0.0.1");
      if (u.pathname !== "/callback") return void res.writeHead(404).end();
      const state = u.searchParams.get("state") ?? "";
      const code = u.searchParams.get("code");
      const error = u.searchParams.get("error");
      const a = Buffer.from(state);
      const b = Buffer.from(expectedState);
      const stateOk = a.length === b.length && crypto.timingSafeEqual(a, b);
      if (!stateOk || error || !code) {
        res.writeHead(400, { "content-type": "text/plain; charset=utf-8" })
          .end("授权失败，请回到终端重试。");
        server.close();
        reject(new Error(error ?? "invalid state or missing code"));
        return;
      }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" })
        .end("登录成功，可以关闭此页并回到终端。");
      server.close();
      resolve(code);
    });
    const timer = setTimeout(() => {
      server.close();
      reject(new Error("authorization timeout"));
    }, timeoutMs);
    server.on("close", () => clearTimeout(timer));
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (addr && typeof addr === "object") {
        onRedirectUri(`http://127.0.0.1:${addr.port}/callback`);
      }
    });
  });
}

// 用法示意：
// const state = generateState();
// const { code_verifier, code_challenge } = generatePkcePair();
// const codePromise = receiveAuthCode(state, (redirectUri) => openBrowser(buildAuthorizeUrl({ ... })));
// const code = await codePromise;
// const tokens = await exchangeCode({ ..., code, codeVerifier: code_verifier });
```

---

## 用 code 换 token

```typescript
// 教学示意
export interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  token_type?: string;
}

export async function exchangeCode(params: {
  tokenEndpoint: string;
  clientId: string;
  code: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<TokenResponse> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: params.redirectUri,
    client_id: params.clientId,
    code_verifier: params.codeVerifier,
    // 公共客户端不放 client_secret
  });
  const res = await fetch(params.tokenEndpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    if (res.status === 400 && err.error === "invalid_grant") {
      throw new Error("invalid_grant: code 已使用或过期，请重新登录"); // → auth + 重新登录
    }
    throw new Error(`token ${res.status}${err.error ? ` ${err.error}` : ""}`);
  }
  const tok = (await res.json()) as TokenResponse;
  if (!tok.access_token) throw new Error("malformed token response");
  return tok;
}
```

---

## 授权码 + PKCE 流程（Mermaid）

```mermaid
sequenceDiagram
  participant U as 用户浏览器
  participant C as CLI 宿主
  participant A as 授权服务器 (auth.example.com)
  C->>C: 生成 verifier / challenge / state
  C->>U: 打开 authorize URL
  U->>A: 登录并同意授权
  A->>C: redirect 到 localhost ?code=&state=
  C->>C: 校验 state（常量时间）
  C->>A: POST token (code + verifier)
  A-->>C: access + refresh
```

## 401 时刷新（Mermaid）

```mermaid
flowchart TD
  R[API 401] --> T{refresh_token 可用?}
  T -->|是| F[POST refresh]
  F -->|200| S[更新 token 存储]
  F -->|400 invalid_grant| L[重新 OAuth 全流程]
  T -->|否| L
  S --> Retry[重放原请求]
```

> 401 的含义取决于凭据类型：**订阅 OAuth** 可尝试刷新；**API Key / 云平台凭据** 没有 refresh 流程，应提示用户检查密钥或云凭据（见 14.2 的处理策略表）。

---

## Token 持久化

Claude Code 的做法是**交给 OS 凭据存储**（见上表）。下面只作「自建 CLI 的通用教学」：

| 字段 | 存储建议 |
|------|----------|
| access_token | 内存优先；落盘则交给 OS keychain 或加密 |
| refresh_token | **必须**限制权限位（0600）；优先放 OS keychain（macOS Keychain / Windows DPAPI / Linux Secret Service） |
| expires_at | 计算绝对时间，提前刷新 |

```typescript
// 教学示意：纯文件加密方案；密钥必须来自 OS keychain 等外部托管，不要与密文放在同一目录
import crypto from "node:crypto";
import fs from "node:fs/promises";

export async function saveTokenBundle(
  filePath: string,
  bundle: object,
  key: Buffer // 32 字节；来自 mac Keychain / DPAPI / Secret Service，而不是硬编码或同目录文件
) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const pt = Buffer.from(JSON.stringify(bundle), "utf8");
  const enc = Buffer.concat([cipher.update(pt), cipher.final()]);
  const tag = cipher.getAuthTag();
  const payload = { iv: iv.toString("base64"), tag: tag.toString("base64"), enc: enc.toString("base64") };
  await fs.writeFile(filePath, JSON.stringify(payload), { mode: 0o600 });
}
```

> **口径**：Claude Code 本身**没有**自研的 AES 信封加密——macOS 用 Keychain，Linux/Windows 用 0600 / 用户 ACL 保护的 `.credentials.json`。上面这段只是通用教学（非 Claude Code 实现）。

---

## state、scope 与安全清单

| 概念 | 说明 |
|------|------|
| consent UI | 用户在授权页显式同意 scope |
| scope 最小化 | 仅申请必要权限 |
| state | 随机串，单次使用、短时效；回调时**常量时间比较** |
| 公共客户端 | CLI 不应内嵌 `client_secret`，靠 PKCE 防授权码拦截 |
| redirect_uri | 必须与注册值**逐字精确匹配**；回调只监听 `127.0.0.1` |
| 授权码 | 单次使用；换 token 后即失效 |

---

## 登出与撤销

| 动作 | 效果 |
|------|------|
| `/logout` | 清除本地登录凭据并重置首次启动状态；下次运行 `claude` 会重新走登录与设置 |
| 重新登录 | `/login` 或 `claude auth login`；过期且无法刷新的登录必须重登 |
| 服务端撤销 | 公共客户端的本地 cleanup 只是删 refresh token；账号侧撤销以 Anthropic 账号/组织安全设置为准 |
| 刷新被拒 | 返回 `invalid_grant` → 视为 `auth` 错误，走重新登录 |

---

## 与错误处理（第2节）衔接

| 事件 | 映射 |
|------|------|
| `invalid_grant` / 刷新被拒 | `auth` + 重新登录 |
| token 刷新网络错误 | `network` + 退避 |
| API Key 模式 401 | `auth`（invalid）+ 提示检查密钥，**无 refresh** |

---

## localhost 回调 vs 手工粘贴 code

| 模式 | 优点 | 缺点 |
|------|------|------|
| localhost 回调 | 有本地浏览器时 UX 顺滑 | 端口冲突 / 远程 SSH 无浏览器环境 |
| 手工粘贴 code | 适合 SSH 远程、无浏览器环境 | 步骤多；需防粘贴到不可信位置 |
| 设备码流（通用 OAuth 模式） | 适合受管设备 | 不是 Claude Code 订阅登录的主路径 |

---

## 小结

Claude Code 的认证以 **订阅 OAuth（浏览器授权 + PKCE + 自动刷新）**、**API Key / Console**、**`setup-token` 长时 token** 与 **云平台凭据**为主，凭据交给 **Keychain / 0600 文件**保管；通用 OAuth 教学中 **code_verifier** 保密、**challenge** 公开、**state** 单次校验，token **安全存储**、**刷新**与 **401** 路径打通授权与 API 客户端。

---

## 自测

1. 为何隐式流（implicit）不适合现代 CLI？  
2. `state` 若省略会怎样？  
3. refresh 成功后是否要重试**原请求**而非让用户重试？  
4. 订阅 OAuth 与 `ANTHROPIC_API_KEY` 两种模式遇到 401 时，处理为什么不同？

---

## 延伸阅读与动手

- [14.2 错误分类与降级](./02-error-handling.md)：`auth` 错误与 `invalid_grant` 的映射
- [14.1 API 客户端](./index.md)：401 处理与客户端配置
- 官方文档：[Authentication](https://code.claude.com/docs/en/authentication) · [Setup](https://code.claude.com/docs/en/setup)

---

**上一节**：[05-lsp.md](./05-lsp.md) · **下一节**：[07-feature-flags.md](./07-feature-flags.md)
