#!/usr/bin/env node
/**
 * 生成《拆解 Claude Code》PDF。
 * - 单一数据源：docs/.vitepress/book-meta.mjs（与站点侧边栏同源）
 * - 书签 / 目录锚点从实际渲染后的标题 id 收集，并做一致性断言
 * - 站内 .md 链接自动改写成 PDF 内部锚点
 * 需要本机 Chrome/Chromium；可用 CHROME_PATH 或 PUPPETEER_EXECUTABLE_PATH 指定。
 */
import puppeteer from 'puppeteer-core'
import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, normalize, posix, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import markdownIt from 'markdown-it'
import anchor from 'markdown-it-anchor'
import { site, sidebarGroups } from '../book-meta.mjs'

const DOCS_DIR = resolve(import.meta.dirname, '../docs')
const OUTPUT_PDF = resolve(import.meta.dirname, '../docs/public/claude-code-dissection.pdf')
const TMP_HTML = join(tmpdir(), 'claude-code-dissection.html')

function findChrome() {
  const env = process.env.CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH
  const candidates = [
    env,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean)
  for (const c of candidates) if (existsSync(c)) return c
  for (const bin of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    try {
      const p = execSync(`command -v ${bin}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
      if (p && existsSync(p)) return p
    } catch {
      /* not found */
    }
  }
  return null
}

const CHROME_PATH = findChrome()
if (!CHROME_PATH) {
  console.error(
    '未找到 Chrome/Chromium。请安装 Chrome，或用 CHROME_PATH=/path/to/chrome npm run docs:pdf 指定路径。'
  )
  process.exit(1)
}

const slugify = (s) =>
  s
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\w\u4e00-\u9fff-]/g, '')

const md = markdownIt({ html: true, linkify: true, typographer: true }).use(anchor, {
  permalink: false,
  slugify,
})

function stripFrontmatter(text) {
  if (text.startsWith('---')) {
    const end = text.indexOf('---', 3)
    if (end !== -1) return text.slice(end + 3).trim()
  }
  return text.trim()
}

function stripMermaid(text) {
  return text.replace(
    /```mermaid\s*\n[\s\S]*?```/g,
    '\n> *[Mermaid 图表 — 请在在线版本查看]*\n'
  )
}

function stripTags(html) {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim()
}

function linkToRelFile(link) {
  const clean = link.replace(/^\//, '').replace(/\/$/, '')
  const candidates = [`${clean}.md`, `${clean}/index.md`]
  return candidates.find((c) => existsSync(join(DOCS_DIR, c))) || null
}

/** 把 Markdown 里的站内链接改写成 `#slug`（避开代码围栏） */
function rewriteLinks(text, fromRel, fileToSlug) {
  const lines = text.split('\n')
  let inFence = false
  const mapUrl = (raw) => {
    let url = raw.trim()
    if (!url || url.startsWith('#') || /^(https?:|mailto:|tel:|data:)/i.test(url)) return null
    // 去掉 title
    url = url.replace(/\s+"[^"]*"$/, '').trim()
    const hash = url.includes('#') ? url.slice(url.indexOf('#')) : ''
    url = url.split('#')[0]
    if (!url) return null
    let target
    if (url.startsWith('/')) {
      target = url.slice(1).replace(/\/$/, '')
      if (target.endsWith('.md')) target = target.slice(0, -3)
      if (target.endsWith('/index')) target = target.slice(0, -6)
    } else {
      target = posix.normalize(posix.join(posix.dirname(fromRel), url))
      if (target.endsWith('.md')) target = target.slice(0, -3)
      if (target.endsWith('/index')) target = target.slice(0, -6)
    }
    const slug = fileToSlug.get(target)
    if (!slug) return null
    return `#${slug}`
  }
  return lines
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        inFence = !inFence
        return line
      }
      if (inFence) return line
      return line
        .replace(/(?<!!)(\[[^\]]*\]\()([^)\s]+)((?:\s+"[^"]*")?\))/g, (m, pre, url, post) => {
          const mapped = mapUrl(url)
          return mapped ? `${pre}${mapped}${post}` : m
        })
        .replace(/(\bhref=["'])([^"']+)(["'])/g, (m, pre, url, post) => {
          const mapped = mapUrl(url)
          return mapped ? `${pre}${mapped}${post}` : m
        })
    })
    .join('\n')
}

function buildContent() {
  // 1) 收集每个侧边栏页面的源文件与首个 H1
  const groups = sidebarGroups.map((g, gi) => ({
    title: g.text,
    items: g.items
      .map((it) => {
        const fileRel = linkToRelFile(it.link)
        if (!fileRel) throw new Error(`侧边栏链接找不到文件：${it.link}`)
        const raw = readFileSync(join(DOCS_DIR, fileRel), 'utf-8')
        const content = stripMermaid(stripFrontmatter(raw))
        const heading = content.match(/^#\s+(.+)$/m)
        const title = heading ? heading[1].replace(/[*`]/g, '').trim() : it.text
        return { link: it.link, label: it.text, fileRel, content, title }
      }),
  }))

  // 2) 第一遍渲染：取得实际标题 id（markdown-it-anchor）
  const usedIds = new Set()
  const sections = []
  const fileToSlug = new Map()
  for (const g of groups) {
    for (const item of g.items) {
      const html = md.render(item.content)
      const m = html.match(/<h1[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/h1>/)
      let slug = m ? m[1] : slugify(item.title)
      let base = slug
      let n = 2
      while (usedIds.has(slug)) slug = `${base}-${n++}`
      usedIds.add(slug)
      sections.push({ ...item, slug, title: m ? stripTags(m[2]) : item.title })
      fileToSlug.set(item.fileRel.replace(/\.md$/, '').replace(/\/index$/, ''), slug)
    }
  }

  // 3) 第二遍：改写站内链接、渲染，并做 id 去重（H2/H3 同名）
  const globalIds = new Set()
  const tocEntries = []
  const bodyParts = []
  let sectionIndex = 0
  groups.forEach((g, gi) => {
    const partSlug = `part-${gi + 1}`
    tocEntries.push({ level: 'part', title: g.title, slug: partSlug })
    const kicker = g.title === '前言' ? 'OPENING' : g.title === '附录' ? 'APPENDIX' : g.title.match(/第\s*\d+\s*篇/)?.[0] || `PART ${gi + 1}`
    bodyParts.push(
      `<div class="part-banner${gi === 0 ? ' first' : ''}" id="${partSlug}"><span class="pb-kicker">${kicker}</span><span class="pb-title">${g.title.replace(/^第\s*\d+\s*篇\s*·\s*/, '').replace(/^前言$/, '前言 · 怎么读这本书').replace(/^附录$/, '附录 · 工具房')}</span></div>`
    )
    for (const item of g.items) {
      const sec = sections[sectionIndex++]
      const content = rewriteLinks(item.content, item.fileRel, fileToSlug)
      let html = md.render(content)
      // 全局 id 去重：重名 id 加段号后缀（同段内 href 同步）
      const renames = new Map()
      html = html.replace(/\bid="([^"]+)"/g, (m, id) => {
        let next = id
        if (globalIds.has(id)) {
          let k = 2
          while (globalIds.has(`${id}--${sec.slug}`) || globalIds.has(`${id}-${k}`)) k++
          next = `${id}-${k}`
          renames.set(id, next)
        }
        globalIds.add(next)
        return `id="${next}"`
      })
      if (renames.size) {
        html = html.replace(/href="#([^"]+)"/g, (m, id) => {
          const n = renames.get(id)
          return n ? `href="#${n}"` : m
        })
      }
      // 确保第一个 H1 的 id 与 TOC slug 一致（若因去重被改名则用实际 id）
      const h1 = html.match(/<h1[^>]*\bid="([^"]+)"/)
      let slug = sec.slug
      if (h1 && h1[1] !== slug) {
        // 把 H1 id 改回 toc slug；如果 toc slug 已被占用，改用实际 id
        if (!globalIds.has(slug)) {
          html = html.replace(`id="${h1[1]}"`, `id="${slug}"`)
        } else {
          slug = h1[1]
        }
      }
      tocEntries.push({ level: 'section', title: sec.title, slug })
      bodyParts.push(`<div class="section-body">${html}</div>`)
    }
  })

  const bodyHtml = bodyParts.join('\n')
  const tocHtml = buildTocHtml(tocEntries)

  // 4) 断言：目录锚点全部存在
  const missing = tocEntries.filter((e) => !bodyHtml.includes(`id="${e.slug}"`))
  if (missing.length) {
    throw new Error(`目录锚点缺失 ${missing.length} 个，例如：${missing.slice(0, 3).map((m) => m.slug).join(', ')}`)
  }
  return { tocEntries, tocHtml, bodyHtml }
}

function buildTocHtml(tocEntries) {
  let html = '<div class="toc"><h1 class="toc-title">目 录</h1>\n'
  for (const e of tocEntries) {
    if (e.level === 'part') html += `<div class="toc-part"><a href="#${e.slug}">${e.title}</a></div>\n`
    else html += `<div class="toc-section"><a href="#${e.slug}">${e.title}</a></div>\n`
  }
  html += '</div>'
  return html
}

const CSS = `
  @page { margin: 2cm 1.8cm; size: A4; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body {
    font-family: "PingFang SC", "Noto Sans SC", "Microsoft YaHei", "Hiragino Sans GB", -apple-system, sans-serif;
    font-size: 10.5pt; line-height: 1.8; color: #231d19; margin: 0;
  }
  h1 { font-size: 19pt; color: #a8461f; border-bottom: 2px solid #c9633c; padding-bottom: 6px; margin: 26px 0 12px; page-break-after: avoid; letter-spacing: -0.01em; }
  h2 { font-size: 14pt; color: #2d2620; border-bottom: 1px solid #e4dbd0; padding-bottom: 4px; margin: 22px 0 8px; page-break-after: avoid; }
  h3 { font-size: 11.5pt; color: #4a3f37; margin: 16px 0 6px; page-break-after: avoid; }
  h4 { font-size: 10.5pt; color: #5c5047; margin: 12px 0 4px; page-break-after: avoid; }
  p { margin: 6px 0 10px; }
  a { color: #a8461f; text-decoration: underline; }
  strong { color: #1e1813; }
  hr { border: none; border-top: 1px solid #e8e0d6; margin: 18px 0; }
  ul, ol { padding-left: 1.4em; margin: 6px 0 10px; }
  li { margin: 2px 0; }
  code { background: #f4eee6; border-radius: 3px; padding: 1px 5px; font-family: "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace; font-size: 8.8pt; color: #a8461f; }
  pre { background: #1b1815; color: #f1e9e0; border-radius: 7px; padding: 13px 16px; overflow-x: auto; font-size: 8.2pt; line-height: 1.55; page-break-inside: avoid; }
  pre code { background: none; color: inherit; padding: 0; font-size: inherit; }
  table { border-collapse: collapse; width: 100%; margin: 12px 0; font-size: 9.2pt; page-break-inside: avoid; }
  th { background: #f5efe7; font-weight: 650; text-align: left; padding: 6px 9px; border: 1px solid #ddd3c7; }
  td { padding: 5px 9px; border: 1px solid #e6ded4; vertical-align: top; }
  tr:nth-child(even) td { background: #fbf9f5; }
  blockquote { border-left: 4px solid #c9633c; margin: 14px 0; padding: 8px 15px; background: #fbf4ee; color: #564b43; border-radius: 0 6px 6px 0; page-break-inside: avoid; }
  blockquote p { margin: 4px 0; }
  img { max-width: 100%; }
  details { border: 1px solid #e4dbd0; border-radius: 6px; padding: 2px 12px; margin: 10px 0; }
  summary { font-weight: 600; padding: 6px 0; }

  .part-banner { page-break-before: always; margin: 0 0 18px; padding: 20px 22px; background: #fbf3ec; border-left: 6px solid #b9542f; border-radius: 0 10px 10px 0; }
  .part-banner.first { page-break-before: avoid; }
  .pb-kicker { display: block; font-family: "SF Mono", Menlo, monospace; font-size: 8pt; letter-spacing: 0.16em; color: #b9542f; margin-bottom: 4px; }
  .pb-title { display: block; font-size: 17pt; font-weight: 750; color: #231d19; }

  /* Cover */
  .cover { text-align: center; padding: 150px 0 60px; page-break-after: always; }
  .cover .mark { width: 64px; height: 64px; margin: 0 auto 26px; border-radius: 16px; background: #1b1815; display: flex; align-items: center; justify-content: center; }
  .cover .mark i { display: inline-block; width: 5px; height: 34px; background: #f5ede4; border-radius: 3px; margin-right: 6px; }
  .cover .mark b { display: inline-block; width: 23px; height: 5px; background: #f5ede4; border-radius: 3px; margin: 4px 0; }
  .cover .mark em { display: inline-block; width: 21px; height: 5px; background: #f0714a; border-radius: 3px; margin-top: 5px; }
  .cover h1 { font-size: 34pt; border: none; color: #231d19; margin: 0 0 10px; letter-spacing: -0.02em; }
  .cover h1 span { color: #b9542f; }
  .cover .subtitle { font-size: 13.5pt; color: #6a5c52; margin: 10px 0 0; }
  .cover .tagline { font-size: 10pt; color: #8a7b70; margin: 14px 0 0; }
  .cover .badges { margin-top: 34px; }
  .cover .badge { display: inline-block; background: #fbf3ec; color: #9c4322; border: 1px solid #e7cfc0; padding: 4px 12px; border-radius: 14px; font-size: 9pt; margin: 4px; }
  .cover .meta { margin-top: 54px; font-size: 9.5pt; color: #7d6e63; line-height: 1.9; }
  .cover .meta a { color: #b9542f; }
  .cover .disclaimer { margin-top: 30px; font-size: 8pt; color: #9a8c81; line-height: 1.7; }

  /* TOC */
  .toc { page-break-after: always; }
  .toc-title { text-align: center; font-size: 22pt; border: none; color: #231d19; margin: 0 0 22px; }
  .toc a { color: #231d19; text-decoration: none; }
  .toc-part { font-size: 11.5pt; font-weight: 700; color: #b9542f; margin-top: 13px; padding: 4px 0; border-bottom: 1px solid #eee6dc; }
  .toc-part a { color: #a8461f; }
  .toc-section { font-size: 9.6pt; color: #4a4039; padding: 2px 0 2px 22px; }
  .page-break { page-break-before: always; }
`

const COVER = `
<div class="cover">
  <div class="mark" aria-hidden="true"><span><i></i></span><span><b></b><br><b style="width:16px"></b><br><em></em></span></div>
  <h1><span>拆解</span> Claude Code</h1>
  <p class="subtitle">像拉片一样，读懂一个 AI Agent 的操作系统</p>
  <p class="tagline">20 篇 · 177 节 · 186 页 · 8 个实战 Lab · 50 题自测</p>
  <div class="badges">
    <span class="badge">用法 × 架构 × 产品设计</span>
    <span class="badge">540+ 图表</span>
    <span class="badge">基于 v2.1.88 快照与 2026-12 官方文档</span>
  </div>
  <div class="meta">
    <p>在线版（含交互 Mermaid 图表与全文搜索）</p>
    <p><a href="${site.pagesUrl}/">${site.pagesUrl.replace(/^https?:\/\//, '')}/</a></p>
    <p style="margin-top:16px;">${site.revisionLabel}</p>
  </div>
  <p class="disclaimer">非 Anthropic 官方出版物，与 Anthropic 无隶属或授权关系。<br>Claude / Claude Code 为 Anthropic 商标；本书由 ${site.author}（${site.owner}）维护，MIT License（见仓库）。</p>
</div>
`

function footerHtml() {
  return `
<div style="text-align:center; margin-top:60px; padding-top:18px; border-top:1px solid #e4dbd0; color:#8a7b70; font-size:8pt; line-height:1.8;">
  <p>《${site.title}》 · ${site.revisionLabel} · 非官方独立读本</p>
  <p><a href="${site.repoUrl}/blob/main/LICENSE">MIT License</a> · 内容按「原样」提供</p>
  <p><a href="${site.repoUrl}">${site.repoUrl.replace(/^https?:\/\//, '')}</a></p>
</div>`
}

async function generatePdf() {
  console.log('Step 1/4: Reading and combining all sections...')
  const { tocEntries, tocHtml, bodyHtml } = buildContent()
  const partCount = tocEntries.filter((e) => e.level === 'part').length
  const secCount = tocEntries.filter((e) => e.level === 'section').length
  console.log(`  ${secCount} sections in ${partCount} parts; ${tocEntries.length} TOC entries`)

  console.log('Step 2/4: Rendering Markdown -> HTML (markdown-it)...')
  const baseHref = pathToFileURL(join(DOCS_DIR, 'public') + '/').href
  const fullHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<title>${site.title}</title>
<base href="${baseHref}">
<style>${CSS}</style>
</head>
<body>
${COVER}
${tocHtml}
${bodyHtml}
${footerHtml()}
</body>
</html>`
  writeFileSync(TMP_HTML, fullHtml)
  console.log(`  HTML: ${(fullHtml.length / 1024).toFixed(0)} KB`)

  console.log(`Step 3/4: Launching Chrome (${CHROME_PATH})...`)
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--font-render-hinting=medium'],
  })
  try {
    const page = await browser.newPage()
    await page.setContent(fullHtml, { waitUntil: 'load', timeout: 180000 })
    await page.evaluate(() => document.fonts.ready)
    console.log('Step 4/4: Printing PDF (outline + hyperlinks)...')
    await page.pdf({
      path: OUTPUT_PDF,
      format: 'A4',
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: `<div style="font-size:7pt; color:#b9ada2; width:100%; text-align:center; padding:0 2cm;">${site.title} · 拆解一个 AI Agent 的操作系统</div>`,
      footerTemplate: `<div style="font-size:7pt; color:#b9ada2; width:100%; text-align:center; padding:0 2cm;">第 <span class="pageNumber"></span> 页 / 共 <span class="totalPages"></span> 页</div>`,
      margin: { top: '2cm', bottom: '2cm', left: '1.8cm', right: '1.8cm' },
      tagged: true,
      outline: true,
    })
  } finally {
    await browser.close()
    try {
      unlinkSync(TMP_HTML)
    } catch {
      /* ignore */
    }
  }
  const { size } = statSync(OUTPUT_PDF)
  console.log(`\nDone! ${OUTPUT_PDF}`)
  console.log(`Size: ${(size / 1024 / 1024).toFixed(1)} MB`)
}

generatePdf().catch((err) => {
  console.error('Error:', err.message)
  process.exit(1)
})
