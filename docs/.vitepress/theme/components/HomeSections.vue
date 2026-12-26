<script setup lang="ts">
import { withBase } from 'vitepress'
import { site, sidebarGroups } from '../../../../book-meta.mjs'

function sectionCount(link: string) {
  const g = sidebarGroups.find((group: any) => group.items.some((i: any) => i.link === link))
  return g ? g.items.length : 0
}

const pillars = [
  {
    no: '01',
    title: '不是另一份使用手册',
    body: '官方文档已经把「怎么用」写得很全。这本书想回答的是另一半问题：它为什么这样工作？为什么权限要分档、上下文要压缩、提示词要切成静态与动态两段？',
  },
  {
    no: '02',
    title: '一份可核对的拆解',
    body: '架构章节来自 2026-03 v2.1.88 快照的社区还原与分析；涉及产品行为、安装、权限与定价的地方，逐条按 2026-12 官方文档校正。无法核实的细节会被明确标出来，而不是包装成事实。',
  },
  {
    no: '03',
    title: '写给产品人，也写给工程师',
    body: '每个机制尽量拆成「约束 → 方案 → 代价 → 可复用原则」；8 个 Lab 把它们写回代码，50 道分级自测把理解钉牢。读完之后，你看任何 Agent 产品都会多一副 X 光眼镜。',
  },
]

const acts = [
  {
    tag: 'ACT 01',
    name: '入场',
    sub: '先会用，再问为什么',
    range: '前言 · 第 1–2 篇',
    parts: [
      { no: '00', title: '前言', sub: '怎么读这本书', desc: '导读、路线图、术语表、环境准备', link: '/part00-preface/' },
      { no: '01', title: '背景故事', sub: '一张 Source Map 引出的透明', desc: '事件始末、源码规模、社区重建、法律与伦理', link: '/part01-background/' },
      { no: '02', title: '小白快速上手', sub: '装好、登好、聊起来', desc: '安装与登录、第一次对话、常用命令与快捷键', link: '/part02-quickstart/' },
    ],
  },
  {
    tag: 'ACT 02',
    name: '核心机制',
    sub: '一个 Agent 如何运转',
    range: '第 3–8 篇',
    parts: [
      { no: '03', title: '架构全景', sub: '不是 CLI，是一套系统', desc: '入口、目录、数据流、技术栈与设计哲学', link: '/part03-architecture/' },
      { no: '04', title: '核心循环', sub: '引擎的心跳', desc: '从用户输入到工具执行再回到模型', link: '/part04-queryengine/' },
      { no: '05', title: '提示词工程', sub: '静与动的边界', desc: '系统提示词如何拼装，又如何为缓存让路', link: '/part05-prompt-engineering/' },
      { no: '06', title: '工具系统', sub: '模型的手和脚', desc: '工具接口、治理流程与各类工具族', link: '/part06-tool-system/' },
      { no: '07', title: '权限与安全', sub: '可信的自动化', desc: '六种模式、规则优先级、沙箱与 fail-closed', link: '/part07-permissions/' },
      { no: '08', title: '上下文管理', sub: '永远装得下', desc: '窗口预算、压缩策略与 Prompt Cache', link: '/part08-context-management/' },
    ],
  },
  {
    tag: 'ACT 03',
    name: '系统与生态',
    sub: '让 Agent 长成平台',
    range: '第 9–18 篇',
    parts: [
      { no: '09', title: '记忆系统', sub: '跨会话的连续性', desc: 'CLAUDE.md、自动记忆与持久化边界', link: '/part09-memory-system/' },
      { no: '10', title: '多 Agent 系统', sub: '一个团队，不止一个脑子', desc: '子代理、协调模式、验证角色与消息路由', link: '/part10-multi-agent/' },
      { no: '11', title: '终端 UI', sub: '在字符里搭一间房', desc: '渲染栈、布局、输入、滚动与 Diff 展示', link: '/part11-terminal-ui/' },
      { no: '12', title: 'Bridge 桥接', sub: '从终端伸出手', desc: '从 IDE 集成到 Remote Control 的连接层', link: '/part12-bridge/' },
      { no: '13', title: '状态管理', sub: '什么该留下', desc: '状态内核、会话历史、迁移与持久化', link: '/part13-state-management/' },
      { no: '14', title: '服务与集成', sub: '与外部世界握手', desc: 'Messages API、MCP、LSP、认证与遥测', link: '/part14-services/' },
      { no: '15', title: '隐藏功能', sub: '实验、开关与边界', desc: 'Feature Flags 方法论、Undercover、Buddy 与彩蛋（社区观察与设计推演）', link: '/part15-hidden-features/' },
      { no: '16', title: 'Hooks / Skills / Plugins', sub: '扩展的三种尺度', desc: '生命周期钩子、技能包与插件市场', link: '/part16-hooks-skills-plugins/' },
      { no: '17', title: '性能与成本', sub: '每一分 Token 的去向', desc: '缓存、预取、延迟与账单速查', link: '/part17-performance-cost/' },
      { no: '18', title: '遥测与生命周期', sub: '让黑盒有玻璃窗', desc: '日志、追踪、资源清理与错误恢复', link: '/part18-telemetry-lifecycle/' },
    ],
  },
  {
    tag: 'ACT 04',
    name: '动手与收束',
    sub: '把理解写出来',
    range: '第 19–20 篇 · 附录',
    parts: [
      { no: '19', title: '实战 Lab', sub: '从零搭一个简化版 Agent', desc: '8 个递进 Lab：循环、工具、权限、流式、MCP、多 Agent、压缩、整合', link: '/part19-labs/' },
      { no: '20', title: '总结与展望', sub: '壁垒在哪里', desc: '深度对比、趋势、开发者启示与学习路径', link: '/part20-summary/' },
      { no: 'A', title: '附录', sub: '工具房', desc: '源码索引、命令速查、50 题自测、术语对照与延伸阅读', link: '/appendix/source-index' },
    ],
  },
]

const paths = [
  {
    tag: '零基础入场',
    who: '刚开始用 Claude Code，或者第一次认真理解 Agent',
    route: '前言 → 第 1–4 篇（侧重 1、2 篇，第 4 篇选读）',
    time: '约 10–14h 紧凑 / 18–28h 宽松',
    link: '/part00-preface/roadmap',
  },
  {
    tag: '开发者进阶',
    who: '写代码，想看懂机制并动手实现一遍',
    route: '第 3、4、6–10 篇 → 第 16 篇 → 第 19 篇 Lab 1–8',
    time: '约 22–30h 紧凑 / 35–50h 宽松',
    link: '/part19-labs/',
  },
  {
    tag: '产品与架构',
    who: '做产品、做架构，关心取舍而不只是 API',
    route: '第 1–20 篇 + 附录；重点看第 4、5、7、8、9、10、16、17、20 篇',
    time: '约 50–70h 紧凑 / 80–120h 宽松',
    link: '/part20-summary/',
  },
]

const fastLane = [
  { text: '4.1 心脏', link: '/part04-queryengine/' },
  { text: '4.2 八步循环', link: '/part04-queryengine/02-eight-steps' },
  { text: '5.4 缓存边界', link: '/part05-prompt-engineering/04-cache-boundary' },
  { text: '7.2 六种模式', link: '/part07-permissions/02-six-modes' },
  { text: '8.2 三层压缩', link: '/part08-context-management/02-three-tiers' },
  { text: '10.1 多 Agent', link: '/part10-multi-agent/' },
  { text: '20.1 壁垒', link: '/part20-summary/' },
]
</script>

<template>
  <div class="home-extra">
    <!-- 这本书是什么 -->
    <section class="hp-section" aria-labelledby="what-title">
      <div class="hp-inner">
        <header class="sec-head">
          <p class="sec-kicker">WHAT IS THIS BOOK</p>
          <h2 id="what-title" class="sec-title">不是另一本「大全」，是一次拉片</h2>
          <p class="sec-desc">
            把 Claude Code 当成一部结构复杂的片子：先看全场，再逐帧暂停，看每个镜头为什么这么剪。
          </p>
        </header>
        <div class="pillars">
          <article v-for="p in pillars" :key="p.no" class="pillar">
            <span class="pillar-no">{{ p.no }}</span>
            <h3 class="pillar-title">{{ p.title }}</h3>
            <p class="pillar-body">{{ p.body }}</p>
          </article>
        </div>
      </div>
    </section>

    <!-- 拆解地图 -->
    <section id="part-map" class="hp-section hp-section-alt" aria-labelledby="map-title">
      <div class="hp-inner">
        <header class="sec-head">
          <p class="sec-kicker">THE MAP</p>
          <h2 id="map-title" class="sec-title">全书拆解地图</h2>
          <p class="sec-desc">
            20 篇 · 177 节，外加前言与附录共 186 个内容页。按「四幕」读，或者直接挑你最想拆的那一件。
          </p>
        </header>

        <div class="acts">
          <div v-for="act in acts" :key="act.tag" class="act">
            <div class="act-head">
              <span class="act-tag">{{ act.tag }}</span>
              <div class="act-title-wrap">
                <h3 class="act-name">{{ act.name }}<span class="act-sub">{{ act.sub }}</span></h3>
                <span class="act-range">{{ act.range }}</span>
              </div>
            </div>
            <div class="part-grid">
              <a
                v-for="part in act.parts"
                :key="part.no"
                class="part-card"
                :href="withBase(part.link)"
              >
                <span class="part-top">
                  <span class="part-no">{{ part.no }}</span>
                  <span class="part-count">{{ sectionCount(part.link) }} 节</span>
                </span>
                <span class="part-title">{{ part.title }}</span>
                <span class="part-sub">{{ part.sub }}</span>
                <span class="part-desc">{{ part.desc }}</span>
                <span class="part-go" aria-hidden="true">进入 →</span>
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 怎么读 -->
    <section id="reading-paths" class="hp-section" aria-labelledby="paths-title">
      <div class="hp-inner">
        <header class="sec-head">
          <p class="sec-kicker">HOW TO READ</p>
          <h2 id="paths-title" class="sec-title">三条路径，和一条 30 分钟速览</h2>
          <p class="sec-desc">
            不必从第一页啃到最后一页。先选一条和你当下问题最近的路线，其余章节当字典查。
          </p>
        </header>

        <div class="paths">
          <a v-for="p in paths" :key="p.tag" class="path-card" :href="withBase(p.link)">
            <span class="path-tag">{{ p.tag }}</span>
            <span class="path-who">{{ p.who }}</span>
            <span class="path-route">{{ p.route }}</span>
            <span class="path-time">{{ p.time }}</span>
          </a>
        </div>

        <div class="fast-lane">
          <div class="fast-head">
            <span class="fast-badge">30 分钟速览</span>
            <span class="fast-hint">如果你只有一杯咖啡的时间</span>
          </div>
          <div class="fast-links">
            <template v-for="(f, i) in fastLane" :key="f.text">
              <a :href="withBase(f.link)" class="fast-link">{{ f.text }}</a>
              <span v-if="i < fastLane.length - 1" class="fast-arrow" aria-hidden="true">→</span>
            </template>
          </div>
        </div>
      </div>
    </section>

    <!-- 来源与边界 -->
    <section id="about" class="hp-section hp-section-alt" aria-labelledby="about-title">
      <div class="hp-inner">
        <header class="sec-head">
          <p class="sec-kicker">PROVENANCE &amp; HONESTY</p>
          <h2 id="about-title" class="sec-title">它从哪来，哪些话可以信</h2>
        </header>

        <div class="about-grid">
          <div class="about-card">
            <h3>本版修订说明</h3>
            <ul>
              <li>
                <strong>{{ site.author }}</strong>（{{ site.owner }}）于 2026 年 12 月修订《{{ site.title }}》，逐章核对命令、配置与示例。
              </li>
              <li>
                本版重写了快速上手、学习路线图和自测题。架构章节分别标明官方文档、社区还原和教学示例的适用范围。
              </li>
              <li>
                逐项改动见<a :href="`${site.repoUrl}/blob/main/CHANGELOG.md`" target="_blank" rel="noopener">更新记录</a>。
              </li>
            </ul>
          </div>

          <div class="about-card">
            <h3>读之前需要知道的四件事</h3>
            <ul>
              <li><strong>非官方：</strong>本书与 Anthropic 没有隶属或授权关系；Claude / Claude Code 是其商标。</li>
              <li>
                <strong>事实口径：</strong>架构章节基于 2026-03 公开流传的 v2.1.88 快照的社区还原与分析
                （社区统计约 51.2 万行 / 1903 文件，未经官方确认）；凡无法核实的细节都会单独标注。
              </li>
              <li><strong>时效：</strong>安装、模型、权限默认值与价格会变。涉及「现在怎么用」的地方均以 2026-12 官方文档核对，但请以官方最新为准。</li>
              <li>
                <strong>勘误：</strong>发现错误或过时内容，欢迎在
                <a :href="`${site.repoUrl}/issues`" target="_blank" rel="noopener">GitHub Issues</a> 指出。
              </li>
            </ul>
          </div>
        </div>

        <div class="about-links">
          <a :href="site.official.docs" target="_blank" rel="noopener" class="about-link">
            <span class="al-label">官方文档</span>
            <span class="al-url">code.claude.com/docs ↗</span>
          </a>
          <a :href="site.official.repo" target="_blank" rel="noopener" class="about-link">
            <span class="al-label">官方仓库</span>
            <span class="al-url">anthropics/claude-code ↗</span>
          </a>
          <a :href="site.repoUrl" target="_blank" rel="noopener" class="about-link">
            <span class="al-label">本书仓库</span>
            <span class="al-url">{{ site.repo }} ↗</span>
          </a>
          <a :href="withBase('/download')" class="about-link">
            <span class="al-label">离线阅读</span>
            <span class="al-url">下载 PDF →</span>
          </a>
        </div>
      </div>
    </section>

    <!-- 开始 -->
    <section class="hp-cta">
      <div class="hp-inner cta-inner">
        <div>
          <p class="sec-kicker">READY?</p>
          <h2 class="cta-title">从第一帧开始，或者直接跳到心脏</h2>
          <p class="cta-desc">写这本书的时候，我们尽量让每一节都能单独读；但先读前言，能帮你少走很多弯路。</p>
        </div>
        <div class="cta-actions">
          <a class="btn btn-primary" :href="withBase('/part00-preface/')">从前言开始 <span aria-hidden="true">→</span></a>
          <a class="btn btn-ghost" :href="withBase('/part04-queryengine/')">直接看核心循环</a>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.home-extra {
  position: relative;
}
.hp-section {
  padding: 72px 24px;
}
.hp-section-alt {
  background: var(--cc-section-alt);
  border-top: 1px solid var(--vp-c-divider);
  border-bottom: 1px solid var(--vp-c-divider);
}
.hp-inner {
  max-width: 1200px;
  margin: 0 auto;
}
.sec-head {
  max-width: 720px;
  margin-bottom: 36px;
}
.sec-kicker {
  margin: 0 0 10px;
  font-family: var(--cc-mono);
  font-size: 11.5px;
  letter-spacing: 0.16em;
  color: var(--cc-accent);
}
.sec-title {
  margin: 0;
  font-size: clamp(26px, 3.4vw, 38px);
  line-height: 1.2;
  letter-spacing: -0.025em;
  font-weight: 750;
  color: var(--vp-c-text-1);
}
.sec-desc {
  margin: 14px 0 0;
  font-size: 15.5px;
  line-height: 1.8;
  color: var(--vp-c-text-2);
}

/* pillars */
.pillars {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 18px;
}
.pillar {
  position: relative;
  padding: 26px 24px;
  border-radius: 16px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-elv);
  transition: border-color 0.2s ease, transform 0.2s ease;
}
.pillar:hover {
  border-color: var(--cc-accent);
  transform: translateY(-2px);
}
.pillar-no {
  display: inline-block;
  font-family: var(--cc-mono);
  font-size: 12px;
  color: var(--cc-accent);
  margin-bottom: 12px;
}
.pillar-title {
  margin: 0 0 10px;
  font-size: 17px;
  font-weight: 700;
  color: var(--vp-c-text-1);
}
.pillar-body {
  margin: 0;
  font-size: 14px;
  line-height: 1.85;
  color: var(--vp-c-text-2);
}

/* map */
.acts {
  display: flex;
  flex-direction: column;
  gap: 38px;
}
.act-head {
  display: flex;
  align-items: baseline;
  gap: 16px;
  margin-bottom: 16px;
  padding-bottom: 12px;
  border-bottom: 1px dashed var(--vp-c-divider);
}
.act-tag {
  font-family: var(--cc-mono);
  font-size: 11.5px;
  letter-spacing: 0.1em;
  color: var(--cc-accent);
  white-space: nowrap;
}
.act-title-wrap {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px 14px;
  flex: 1;
}
.act-name {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
  color: var(--vp-c-text-1);
}
.act-sub {
  margin-left: 10px;
  font-size: 13px;
  font-weight: 400;
  color: var(--vp-c-text-2);
}
.act-range {
  font-size: 12px;
  color: var(--cc-muted);
  white-space: nowrap;
}
.part-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(255px, 1fr));
  gap: 14px;
}
.part-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 18px;
  border-radius: 14px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-elv);
  text-decoration: none !important;
  color: inherit;
  transition: border-color 0.18s ease, transform 0.18s ease, box-shadow 0.18s ease;
}
.part-card:hover {
  border-color: var(--cc-accent);
  transform: translateY(-2px);
  box-shadow: 0 14px 30px -22px var(--cc-accent);
}
.part-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.part-no {
  font-family: var(--cc-mono);
  font-size: 12px;
  font-weight: 600;
  color: var(--cc-accent);
  padding: 2px 7px;
  border-radius: 6px;
  background: var(--cc-accent-soft);
}
.part-count {
  font-family: var(--cc-mono);
  font-size: 10.5px;
  color: var(--cc-muted);
}
.part-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--vp-c-text-1);
}
.part-sub {
  font-size: 12.5px;
  color: var(--cc-accent);
}
.part-desc {
  margin-top: 4px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--vp-c-text-2);
}
.part-go {
  margin-top: 10px;
  font-size: 12px;
  color: var(--cc-muted);
  opacity: 0;
  transition: opacity 0.18s ease;
}
.part-card:hover .part-go {
  opacity: 1;
  color: var(--cc-accent);
}

/* paths */
.paths {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px;
}
.path-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 24px;
  border-radius: 16px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-elv);
  text-decoration: none !important;
  color: inherit;
  transition: border-color 0.18s ease, transform 0.18s ease;
}
.path-card:hover {
  border-color: var(--cc-accent);
  transform: translateY(-2px);
}
.path-tag {
  font-size: 15px;
  font-weight: 700;
  color: var(--vp-c-text-1);
}
.path-who {
  font-size: 13px;
  color: var(--vp-c-text-2);
  line-height: 1.65;
}
.path-route {
  margin-top: 6px;
  padding-top: 12px;
  border-top: 1px dashed var(--vp-c-divider);
  font-size: 13px;
  line-height: 1.7;
  color: var(--vp-c-text-1);
}
.path-time {
  font-family: var(--cc-mono);
  font-size: 11.5px;
  color: var(--cc-accent);
}
.fast-lane {
  margin-top: 22px;
  padding: 20px 24px;
  border-radius: 16px;
  border: 1px dashed var(--cc-accent);
  background: var(--cc-accent-soft);
}
.fast-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}
.fast-badge {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--cc-accent);
}
.fast-hint {
  font-size: 12px;
  color: var(--vp-c-text-2);
}
.fast-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.fast-link {
  padding: 5px 10px;
  border-radius: 8px;
  background: var(--vp-c-bg-elv);
  border: 1px solid var(--vp-c-divider);
  font-size: 12.5px;
  color: var(--vp-c-text-1) !important;
  text-decoration: none !important;
}
.fast-link:hover {
  border-color: var(--cc-accent);
  color: var(--cc-accent) !important;
}
.fast-arrow {
  color: var(--cc-muted);
  font-size: 12px;
}

/* about */
.about-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 18px;
}
.about-card {
  padding: 26px;
  border-radius: 16px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-elv);
}
.about-card h3 {
  margin: 0 0 14px;
  font-size: 16px;
  font-weight: 700;
  color: var(--vp-c-text-1);
}
.about-card ul {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.about-card li {
  font-size: 13.5px;
  line-height: 1.8;
  color: var(--vp-c-text-2);
}
.about-card a {
  color: var(--cc-accent);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.about-card strong {
  color: var(--vp-c-text-1);
}
.about-links {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
  margin-top: 18px;
}
.about-link {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-elv);
  text-decoration: none !important;
  transition: border-color 0.18s ease;
}
.about-link:hover {
  border-color: var(--cc-accent);
}
.al-label {
  font-size: 11.5px;
  color: var(--cc-muted);
}
.al-url {
  font-family: var(--cc-mono);
  font-size: 12px;
  color: var(--vp-c-text-1);
}

/* CTA */
.hp-cta {
  padding: 64px 24px 26px;
}
.cta-inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 36px;
  border-radius: 22px;
  background: linear-gradient(135deg, var(--cc-cta-bg-1) 0%, var(--cc-cta-bg-2) 100%);
  border: 1px solid var(--cc-accent);
}
.cta-title {
  margin: 0;
  font-size: clamp(22px, 2.8vw, 30px);
  font-weight: 750;
  letter-spacing: -0.02em;
  color: var(--vp-c-text-1);
}
.cta-desc {
  margin: 10px 0 0;
  font-size: 14px;
  line-height: 1.75;
  color: var(--vp-c-text-2);
  max-width: 560px;
}
.cta-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 44px;
  padding: 0 20px;
  border-radius: 12px;
  font-size: 14.5px;
  font-weight: 600;
  text-decoration: none !important;
  transition: transform 0.15s ease, background 0.15s ease, border-color 0.15s ease;
}
.btn:hover {
  transform: translateY(-1px);
}
.btn-primary {
  background: var(--cc-accent);
  color: #fff !important;
}
.btn-primary:hover {
  background: var(--cc-accent-hover);
}
.btn-ghost {
  border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg-elv);
  color: var(--vp-c-text-1) !important;
}
.btn-ghost:hover {
  border-color: var(--cc-accent);
  color: var(--cc-accent) !important;
}

@media (max-width: 960px) {
  .pillars,
  .paths {
    grid-template-columns: 1fr;
  }
  .about-grid {
    grid-template-columns: 1fr;
  }
  .about-links {
    grid-template-columns: repeat(2, 1fr);
  }
}
@media (max-width: 600px) {
  .hp-section {
    padding: 52px 18px;
  }
  .hp-cta {
    padding: 44px 18px 18px;
  }
  .cta-inner {
    padding: 26px 22px;
  }
  .part-grid {
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .part-card {
    padding: 14px;
  }
  .part-desc {
    display: none;
  }
  .act-head {
    flex-direction: column;
    gap: 4px;
  }
  .about-links {
    grid-template-columns: 1fr;
  }
}
@media (prefers-reduced-motion: reduce) {
  .pillar:hover,
  .part-card:hover,
  .path-card:hover,
  .btn:hover {
    transform: none;
  }
}
</style>
