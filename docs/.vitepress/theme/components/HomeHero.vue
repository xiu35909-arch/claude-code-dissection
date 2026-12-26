<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { withBase } from 'vitepress'
import { site } from '../../../../book-meta.mjs'

const frames = [
  { tc: '00:01', label: '入口', desc: '四个入口与启动链', link: '/part03-architecture/', tag: '第 3 篇' },
  { tc: '00:02', label: '循环', desc: '查询 → 工具 → 再查询', link: '/part04-queryengine/', tag: '第 4 篇' },
  { tc: '00:03', label: '工具', desc: '接口、治理与工具族', link: '/part06-tool-system/', tag: '第 6 篇' },
  { tc: '00:04', label: '权限', desc: '六种模式、规则与沙箱', link: '/part07-permissions/', tag: '第 7 篇' },
  { tc: '00:05', label: '上下文', desc: '窗口、压缩与缓存', link: '/part08-context-management/', tag: '第 8 篇' },
  { tc: '00:06', label: '记忆', desc: 'CLAUDE.md 与自动记忆', link: '/part09-memory-system/', tag: '第 9 篇' },
  { tc: '00:07', label: '协作', desc: '子代理与多 Agent', link: '/part10-multi-agent/', tag: '第 10 篇' },
  { tc: '00:08', label: '扩展', desc: 'Hooks · Skills · Plugins · MCP', link: '/part16-hooks-skills-plugins/', tag: '第 16 篇' },
]

const active = ref(0)
const paused = ref(false)
let timer: ReturnType<typeof setInterval> | undefined

onMounted(() => {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduce) return
  timer = setInterval(() => {
    if (!paused.value && !document.hidden) {
      active.value = (active.value + 1) % frames.length
    }
  }, 2200)
})

onUnmounted(() => {
  if (timer) clearInterval(timer)
})

const stats = [
  { n: String(site.counts.parts), unit: '篇', label: '拆解篇章' },
  { n: String(site.counts.sections), unit: '节', label: '核心章节' },
  { n: site.counts.mermaid, unit: '+', label: '结构图解' },
  { n: String(site.counts.labs), unit: '个', label: '实战 Lab' },
  { n: String(site.counts.quiz), unit: '题', label: '分级自测' },
]
</script>

<template>
  <section class="hero-wrap">
    <div class="hero-glow" aria-hidden="true" />
    <div class="hero-grid">
      <div class="hero-copy">
        <p class="eyebrow">
          <span class="eyebrow-dot" aria-hidden="true" />
          像拉片一样 · 读懂一个 AI Agent 的操作系统
        </p>
        <h1 class="hero-title">
          <span class="t-accent">拆解</span><br />
          Claude Code
        </h1>
        <p class="hero-lede">
          它不只是一本使用手册。从一个终端命令出发，我们逐层拆开
          <strong>循环、工具、权限、上下文、记忆、协作与扩展</strong>，
          看一个每天陪你写代码的 Agent 如何被设计成一套系统——再把它们
          用 8 个 Lab 亲手写一遍。
        </p>

        <div class="hero-actions">
          <a class="btn btn-primary" :href="withBase('/part00-preface/')">
            开始阅读
            <span aria-hidden="true">→</span>
          </a>
          <a class="btn btn-ghost" href="#part-map">先看拆解地图</a>
          <a class="btn btn-ghost" :href="site.repoUrl" target="_blank" rel="noopener">
            GitHub
            <span class="arrow-out" aria-hidden="true">↗</span>
          </a>
        </div>

        <dl class="hero-stats">
          <div v-for="s in stats" :key="s.label" class="stat">
            <dt class="stat-num">{{ s.n }}<span class="stat-unit">{{ s.unit }}</span></dt>
            <dd class="stat-label">{{ s.label }}</dd>
          </div>
        </dl>

        <p class="hero-note">
          非官方独立读本 · {{ site.revisionLabel }} · 架构章节基于 v2.1.88 快照的社区还原（未经官方确认），
          产品行为按 2026-12 官方文档核对
        </p>
      </div>

      <div
        class="board"
        aria-label="拆解台：八个镜头对应 Claude Code 的八个核心系统"
        @mouseenter="paused = true"
        @mouseleave="paused = false"
        @focusin="paused = true"
        @focusout="paused = false"
      >
        <div class="board-bar">
          <span class="board-dots" aria-hidden="true"><i /><i /><i /></span>
          <span class="board-name">拆解台 · claude</span>
          <span class="board-badge">v2.1.88 → 2026-12</span>
        </div>

        <ol class="frames">
          <li
            v-for="(f, i) in frames"
            :key="f.label"
            :class="['frame', { 'is-active': i === active }]"
          >
            <a :href="withBase(f.link)" class="frame-link" :aria-label="`${f.label}：${f.desc}（${f.tag}）`">
              <span class="frame-tc">{{ f.tc }}</span>
              <span class="frame-idx">{{ String(i + 1).padStart(2, '0') }}</span>
              <span class="frame-label">{{ f.label }}</span>
              <span class="frame-desc">{{ f.desc }}</span>
              <span class="frame-tag">{{ f.tag }}</span>
            </a>
          </li>
        </ol>

        <div class="board-foot">
          <span class="rec" aria-hidden="true" />
          逐帧拉片 · 每一帧都能点进原文
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.hero-wrap {
  position: relative;
  overflow: hidden;
  padding: 76px 24px 44px;
}
.hero-glow {
  position: absolute;
  inset: -30% -10% auto auto;
  width: 760px;
  height: 760px;
  background: radial-gradient(circle at 50% 50%, var(--cc-glow) 0%, transparent 65%);
  pointer-events: none;
}
.hero-grid {
  position: relative;
  max-width: 1200px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: minmax(0, 1.06fr) minmax(0, 0.94fr);
  gap: 56px;
  align-items: center;
}
.eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  margin: 0 0 22px;
  font-size: 13px;
  letter-spacing: 0.08em;
  color: var(--cc-muted);
  font-family: var(--cc-mono);
}
.eyebrow-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--cc-accent);
  box-shadow: 0 0 0 4px var(--cc-accent-soft);
}
.hero-title {
  margin: 0;
  font-size: clamp(44px, 6.2vw, 76px);
  line-height: 1.04;
  letter-spacing: -0.035em;
  font-weight: 800;
  color: var(--vp-c-text-1);
}
.t-accent {
  color: var(--cc-accent);
}
.hero-lede {
  margin: 24px 0 0;
  max-width: 560px;
  font-size: 17px;
  line-height: 1.85;
  color: var(--vp-c-text-2);
}
.hero-lede strong {
  color: var(--vp-c-text-1);
  font-weight: 600;
}
.hero-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 30px;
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
  box-shadow: 0 10px 24px -12px var(--cc-accent);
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
.arrow-out {
  font-size: 12px;
  opacity: 0.7;
}
.hero-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 28px;
  margin: 38px 0 0;
  padding: 22px 0 0;
  border-top: 1px solid var(--vp-c-divider);
}
.stat {
  min-width: 64px;
}
.stat-num {
  font-family: var(--cc-mono);
  font-size: 25px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--vp-c-text-1);
  line-height: 1;
}
.stat-unit {
  font-size: 12px;
  font-weight: 500;
  color: var(--cc-accent);
  margin-left: 2px;
}
.stat-label {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--cc-muted);
}
.hero-note {
  margin: 22px 0 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--cc-muted);
}

/* ---------- 拆解台 ---------- */
.board {
  position: relative;
  border-radius: 20px;
  border: 1px solid var(--cc-board-border);
  background: var(--cc-board-bg);
  box-shadow: 0 30px 60px -30px var(--cc-board-shadow), 0 2px 0 rgba(255, 255, 255, 0.04) inset;
  overflow: hidden;
  backdrop-filter: blur(8px);
}
.board-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 13px 18px;
  border-bottom: 1px solid var(--cc-board-border);
  font-family: var(--cc-mono);
  font-size: 12px;
  color: var(--cc-muted);
}
.board-dots {
  display: inline-flex;
  gap: 5px;
}
.board-dots i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--cc-board-dot);
}
.board-name {
  color: var(--vp-c-text-2);
}
.board-badge {
  margin-left: auto;
  padding: 3px 8px;
  border-radius: 999px;
  border: 1px solid var(--cc-board-border);
  font-size: 10.5px;
  letter-spacing: 0.02em;
  color: var(--cc-accent);
  background: var(--cc-accent-soft);
}
.frames {
  list-style: none;
  margin: 0;
  padding: 10px;
  position: relative;
}
.frame {
  position: relative;
  border-radius: 10px;
  transition: background 0.25s ease;
}
.frame + .frame {
  margin-top: 2px;
}
.frame.is-active {
  background: var(--cc-accent-soft);
}
.frame.is-active::before {
  content: '';
  position: absolute;
  left: 0;
  top: 12px;
  bottom: 12px;
  width: 3px;
  border-radius: 3px;
  background: var(--cc-accent);
}
.frame-link {
  display: grid;
  grid-template-columns: 52px 26px 66px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 11px 12px;
  text-decoration: none !important;
  color: inherit;
}
.frame-tc {
  font-family: var(--cc-mono);
  font-size: 10.5px;
  color: var(--cc-muted);
  letter-spacing: 0.02em;
}
.frame-idx {
  font-family: var(--cc-mono);
  font-size: 11px;
  color: var(--cc-accent);
  opacity: 0.85;
}
.frame-label {
  font-size: 14.5px;
  font-weight: 700;
  color: var(--vp-c-text-1);
}
.frame-desc {
  font-size: 12.5px;
  color: var(--vp-c-text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.frame-tag {
  font-family: var(--cc-mono);
  font-size: 10px;
  color: var(--cc-muted);
  white-space: nowrap;
}
.frame-link:hover .frame-label {
  color: var(--cc-accent);
}
.board-foot {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 13px 20px;
  border-top: 1px solid var(--cc-board-border);
  font-family: var(--cc-mono);
  font-size: 11px;
  color: var(--cc-muted);
}
.rec {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--cc-accent);
  animation: rec 2.2s ease-in-out infinite;
}
@keyframes rec {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.25; }
}

@media (max-width: 1023px) {
  .hero-grid {
    grid-template-columns: 1fr;
    gap: 40px;
  }
  .hero-wrap {
    padding-top: 52px;
  }
  .board {
    max-width: 620px;
  }
}
@media (max-width: 600px) {
  .hero-wrap {
    padding: 40px 18px 28px;
  }
  .hero-stats {
    gap: 16px 14px;
  }
  .stat {
    min-width: 52px;
  }
  .stat-num {
    font-size: 22px;
  }
  .frame-link {
    grid-template-columns: 42px 22px 58px minmax(0, 1fr);
  }
  .frame-tag {
    display: none;
  }
  .frame-desc {
    font-size: 11.5px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .rec {
    animation: none;
  }
  .btn:hover {
    transform: none;
  }
}
</style>
