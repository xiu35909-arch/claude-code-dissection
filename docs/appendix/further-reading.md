# 附录 D · 推荐阅读与外部资源

> **版本与来源**：以下链接已于 **2026-12-22** 核对；官方入口已统一到 `code.claude.com/docs`（Claude Code）与 `platform.claude.com/docs`（Claude API / 平台）。社区文章、博客与视频属于**第三方观点**，不代表 Anthropic 或本书立场；检索类条目请自行甄别时效与来源。本书为非官方独立读本，与 Anthropic 无隶属或授权关系；不推荐、不提供任何托管泄露源码的仓库或镜像。

---

## 1. 资源地图

```mermaid
flowchart TB
  subgraph 官方
    O1[Claude Code 文档]
    O2[Claude Platform API 文档]
    O3[官方仓库与变更日志]
  end
  subgraph 协议与开放实现
    S1[MCP 规范与 SDK]
    S2[LSP / JSON-RPC]
  end
  subgraph 社区_第三方观点
    C1[讨论区与 Issues]
    C2[博客、文章与演讲]
  end
  O1 --> S1
  O2 --> O3
  S1 --> C1
```

---

## 2. 官方文档（2026-12 核对）

| 主题 | URL | 备注 |
|------|-----|------|
| Claude Code 文档总入口 | https://code.claude.com/docs | 安装、权限、Hooks、Skills、记忆、成本等 |
| Claude Code 文档索引（供检索/抓取） | https://code.claude.com/docs/llms.txt | 官方提供的页面索引 |
| 命令参考 | https://code.claude.com/docs/en/commands | 斜杠命令与内置 Skill 全表 |
| CLI 参考 | https://code.claude.com/docs/en/cli-reference | 子命令与启动参数 |
| 交互模式与快捷键 | https://code.claude.com/docs/en/interactive-mode | 键盘快捷键、Vim 模式、输入模式 |
| 设置与优先级 | https://code.claude.com/docs/en/settings | `settings.json` 位置与合并规则 |
| 权限模式 | https://code.claude.com/docs/en/permission-modes | 六种模式与分类器语义 |
| 记忆 | https://code.claude.com/docs/en/memory | `CLAUDE.md`、auto memory、rules |
| Hooks | https://code.claude.com/docs/en/hooks | 事件表、匹配器与输出协议 |
| Skills / Subagents / Plugins | https://code.claude.com/docs/en/skills 、https://code.claude.com/docs/en/sub-agents 、https://code.claude.com/docs/en/plugins/overview | 扩展机制 |
| Claude Platform 文档 | https://platform.claude.com/docs | 模型、Messages API、定价与配额 |
| Messages API 概览 | https://platform.claude.com/docs/en/api/overview | 请求、流式、错误码 |
| 工具使用（Tool use） | https://platform.claude.com/docs/en/build-with-claude/tool-use | 工具调用协议与最佳实践 |
| Prompt caching | https://platform.claude.com/docs/en/build-with-claude/prompt-caching | 前缀缓存、断点与 TTL |
| Anthropic 工程博客 | https://www.anthropic.com/engineering | 官方工程文章（第三方平台转载时注意核对原文） |
| Anthropic 支持中心 | https://support.claude.com/ | 账号、订阅、隐私与合规说明 |

---

## 3. 源码、SDK 与参考实现（学习向）

> Claude Code 产品本体是闭源的；官方 `anthropics/claude-code` 仓库用于 issue 跟踪、变更日志与示例配置，**不包含**完整产品源码。不要在社区寻找或分发泄露源码仓库。

| 主题 | URL | 备注 |
|------|-----|------|
| Claude Code 官方仓库 | https://github.com/anthropics/claude-code | Issue、CHANGELOG、示例配置与插件示例 |
| Agent SDK 文档 | https://code.claude.com/docs/en/agent-sdk/overview | 用 Claude Code 能力构建自定义 agent |
| Anthropic TypeScript SDK | https://github.com/anthropics/anthropic-sdk-typescript | Messages API / 流式 / 工具调用 |
| Anthropic Python SDK | https://github.com/anthropics/anthropic-sdk-python | 同上（Python） |
| MCP TypeScript SDK | https://github.com/modelcontextprotocol/typescript-sdk | 服务端 / 客户端示例 |
| MCP Python SDK | https://github.com/modelcontextprotocol/python-sdk | 服务端 / 客户端示例 |
| MCP 参考服务器集 | https://github.com/modelcontextprotocol/servers | 官方/社区维护的 MCP server |
| Continue | https://github.com/continuedev/continue | 开源 IDE 扩展（可读实现） |
| Aider | https://github.com/Aider-AI/aider | 终端 pair programming（开源） |

---

## 4. 源码分析文章（中文，第三方观点）

| 主题 | 说明与检索建议 |
|------|------------------|
| 「Claude Code 架构 / 源码分析」 | 2026-03 的 v2.1.88 Source Map 事件后，中文技术社区出现过大量还原与分析文章。检索 **Claude Code 源码分析**、**cli.js.map 还原**、**Agent 循环**；阅读时注意区分「社区还原」与「官方确认」 |
| 「MCP 实战」 | 检索 **MCP 服务器 搭建**、**MCP Streamable HTTP**、**工具注册** |
| 「上下文工程」 | 检索 **上下文工程 Agent**、**prompt caching 前缀**、**长上下文 成本** |
| 「Claude Code 实践」 | 检索 **Claude Code 最佳实践**、**CLAUDE.md 写法**、**Hooks 实战** |

> 具体文章 URL 变化频繁，本书以 **检索词 + 官方一手文档** 为主锚点；转载文请回到官方文档核对事实。

---

## 5. 源码分析文章（英文，第三方观点）

| 主题 | 说明与检索建议 |
|------|------------------|
| Tool use / function calling | 先读官方 Tool use 指南，再检索 **Anthropic tool use best practices** |
| Agent harness | 检索 **LLM agent loop design**、**ReAct**；对照本书第 4 篇的教学归纳 |
| Prompt caching | 检索 **Anthropic prompt caching**、**cache_control breakpoints** |
| Security | 检索 **prompt injection**、**LLM agent sandbox**、**OWASP LLM Top 10** |

---

## 6. 视频教程（检索向，第三方观点）

| 平台 | 检索关键词 |
|------|------------|
| YouTube | `Claude Code tutorial`, `Claude Code hooks`, `MCP server tutorial` |
| Bilibili | `Claude Code 教程`, `Claude Code 源码`, `MCP 入门` |

---

## 7. 社区讨论

| 平台 | URL 或说明 |
|------|------------|
| GitHub Issues（官方仓库） | https://github.com/anthropics/claude-code/issues （缺陷与功能请求） |
| GitHub Discussions | 各项目仓库内（如 MCP SDK、Continue、Aider） |
| Hacker News | https://news.ycombinator.com/ 检索相关标题（第三方观点） |
| Reddit | r/ClaudeAI、r/LocalLLaMA 等（注意噪声与未经证实的说法） |

---

## 8. 安全与合规阅读

| 主题 | 入口或检索建议 |
|------|----------------|
| 供应链 | **SLSA**（https://slsa.dev/）、**npm supply chain security** |
| 数据保护 | 官方隐私与企业数据说明（见 https://support.claude.com/ ）、**GDPR**、贵司隐私政策 |
| 秘文管理 | **GitHub secret scanning**、**gitleaks**、CI 密钥轮换 |
| 权限与沙箱 | 官方 https://code.claude.com/docs/en/permissions 与 https://code.claude.com/docs/en/sandboxing |

---

## 9. 经典论文与概念（选读）

| 概念 | 说明 | 链接 |
|------|------|------|
| ReAct | 推理与行动交错范式 | https://arxiv.org/abs/2210.03629 |
| RAG | 检索增强生成与 Agent 结合 | https://arxiv.org/abs/2005.11401 |
| RLHF（InstructGPT） | 对齐与行为塑造（背景向） | https://arxiv.org/abs/2203.02155 |
| Toolformer | 模型自发学习使用工具（背景向） | https://arxiv.org/abs/2302.04761 |

---

## 10. 本书建议阅读顺序

```mermaid
flowchart LR
  A[官方文档] --> B[一手协议_MCP]
  B --> C[开源参考实现]
  C --> D[社区案例_批判阅读]
```

---

## 11. 引用规范建议

- 优先引用 **版本化** 文档（带日期或 commit）；引用官方文档时附上核对日期（本书为 2026-12-22）。
- 引用社区对 v2.1.88 快照的分析时，注明「社区还原、未经官方确认」。
- 转载社区文章请核对 **许可证**；不要引用或传播泄露源码本身。

---

## 12. 安全纵深阅读（链接或检索）

| 主题 | 入口 |
|------|------|
| OWASP LLM Top 10 | https://genai.owasp.org/llm-top-10/ |
| Prompt Injection | 检索 `prompt injection mitigation`、OWASP 对应条目（第三方资料） |
| SLSA 供应链 | https://slsa.dev/ |
| MCP 安全最佳实践 | 官方 MCP 文档与规范（https://modelcontextprotocol.io/）中的 security 部分 |
| LSP 规范 | https://microsoft.github.io/language-server-protocol/ |
| JSON-RPC 2.0 | https://www.jsonrpc.org/specification |

---

## 13. 工程实践书单（检索向）

| 方向 | 检索词 |
|------|--------|
| 可观测性 | `OpenTelemetry`（https://opentelemetry.io/ ）、分布式追踪 |
| 测试 | `testing pyramid`、契约测试、回归集 / golden set |
| 发布 | `feature flags`、`canary deployment` |

---

## 14. 中文社区与聚合（注意甄别质量）

| 类型 | 说明 |
|------|------|
| 聚合站与公众号 | 关注 **原出处** 与 **发布日期**；优先找官方文档原文 |
| 翻译文 | 对照英文一手文档核对术语（可参看附录 E） |
| 源码「揭秘」类文章 | 多为社区还原，注意区分未经证实的推测与官方确认 |

---

*附录 D · 已核对至 2026-12-22 · 外链时效性请读者自行验证*
