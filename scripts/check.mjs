#!/usr/bin/env node
/**
 * 发布前自检：站内链接、侧边栏覆盖、禁用串、代码围栏、H1、统计口径。
 * 用法：npm run check
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, normalize, relative, resolve } from 'node:path'
import { site, sidebarGroups } from '../book-meta.mjs'

const ROOT = resolve(import.meta.dirname, '..')
const DOCS = join(ROOT, 'docs')
const PUBLIC = join(DOCS, 'public')

const errors = []
const warnings = []

function walk(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    if (name === '.vitepress' || name === 'public' || name === 'node_modules') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if (name.endsWith('.md')) out.push(p)
  }
  return out
}

const files = walk(DOCS).sort()
const rel = (p) => relative(ROOT, p)

function stripCode(text) {
  return text
    .replace(/^```[\s\S]*?^```/gm, '')
    .replace(/^~~~[\s\S]*?^~~~/gm, '')
    .replace(/`[^`\n]+`/g, '')
}

function resolveDocTarget(fromFile, raw) {
  let target = raw.trim()
  if (!target || target.startsWith('#') || /^(https?:|mailto:|tel:|javascript:|data:)/i.test(target)) return null
  target = target.replace(/\s+"[^"]*"$/, '').trim()
  const hashIdx = target.indexOf('#')
  if (hashIdx !== -1) target = target.slice(0, hashIdx)
  if (!target) return null
  target = decodeURIComponent(target)

  if (target.startsWith('/')) {
    const abs = join(DOCS, target.slice(1))
    const candidates = [
      abs,
      `${abs}.md`,
      join(abs, 'index.md'),
      join(PUBLIC, target.slice(1)),
    ]
    return candidates.find((c) => existsSync(c)) || candidates[0]
  }
  const abs = normalize(join(dirname(fromFile), target))
  const candidates = [abs, `${abs}.md`, join(abs, 'index.md'), join(PUBLIC, target.replace(/^\/+/, ''))]
  return candidates.find((c) => existsSync(c)) || abs
}

// ---------- 1. 链接检查 ----------
let linkCount = 0
for (const file of files) {
  const text = readFileSync(file, 'utf-8')
  const body = stripCode(text)
  const targets = []
  for (const m of body.matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]+(?:\s+"[^"]*")?)\)/g)) targets.push(m[1])
  for (const m of body.matchAll(/\bhref=["']([^"']+)["']/g)) targets.push(m[1])
  for (const m of body.matchAll(/!\[[^\]]*\]\(([^)\s]+)/g)) {
    const src = m[1]
    if (!/^(https?:|data:)/i.test(src)) {
      const p = normalize(join(dirname(file), src))
      if (!existsSync(p) && !existsSync(join(PUBLIC, src.replace(/^\//, '')))) {
        errors.push(`[bad-image] ${rel(file)} → ${src}`)
      }
    }
  }
  for (const raw of targets) {
    if (!raw || raw.startsWith('#')) continue
    if (/^(https?:|mailto:|tel:|javascript:|data:)/i.test(raw)) continue
    linkCount++
    const resolved = resolveDocTarget(file, raw)
    if (!resolved || !existsSync(resolved)) {
      errors.push(`[broken-link] ${rel(file)} → ${raw.replace(/\s+"[^"]*"$/, '')}`)
    }
  }
}

// ---------- 2. 侧边栏覆盖 ----------
const sidebarLinks = new Set()
for (const g of sidebarGroups) {
  for (const item of g.items) {
    if (sidebarLinks.has(item.link)) errors.push(`[sidebar-duplicate] ${item.link} (${g.text})`)
    sidebarLinks.add(item.link)
    const clean = item.link.replace(/^\//, '').replace(/\/$/, '')
    const candidates = [join(DOCS, `${clean}.md`), join(DOCS, clean, 'index.md')]
    if (!candidates.some((c) => existsSync(c))) {
      errors.push(`[sidebar-missing] ${item.link} (${g.text})`)
    }
  }
}
for (const f of files) {
  const r = relative(DOCS, f).replace(/\.md$/, '')
  if (r === 'index' || r === 'download') continue
  const link = `/${r.endsWith('/index') ? r.slice(0, -'/index'.length) + '/' : r}`
  if (!sidebarLinks.has(link)) errors.push(`[orphan-page] ${rel(f)} 不在侧边栏中（期望 ${link}）`)
}

// ---------- 3. 禁用串与残留 ----------
const FORBIDDEN = [
  ['泄露源码仓库链接', /Claude-Code-Source/g],
  ['旧版读本链接', /\bclaude-code-[a-z]+-guide(?:_v\d+)?\b/i],
  ['生成残留', /用户给出的|与用户说的|对齐你的技术|你提供的产品化描述|需求中的精确|依全书目录链接|Part02\+待续|假设的通用 Agent|占位符式|xorespesp|PR #41391|PR #41518|联系与勘误（占位）/g],
  ['错误节数', /200\+\s*节|187\s*节/g],
]
const WARN = [
  ['疑似伪源码片段标题', /源码片段：/g],
  ['绝对化文案', /全网最详细|全网最全/g],
  ['待办占位', /待补充|待续|FIXME/g],
]
for (const file of files) {
  const text = readFileSync(file, 'utf-8')
  const lines = text.split('\n')
  lines.forEach((line, i) => {
    for (const [label, re] of FORBIDDEN) {
      re.lastIndex = 0
      if (re.test(line)) errors.push(`[${label}] ${rel(file)}:${i + 1}: ${line.trim().slice(0, 120)}`)
    }
  })
}

// ---------- 4. 代码围栏 / H1 ----------
for (const file of files) {
  const text = readFileSync(file, 'utf-8')
  const fences = (text.match(/^(```|~~~)/gm) || []).length
  if (fences % 2 !== 0) errors.push(`[unbalanced-fence] ${rel(file)}: ${fences} 个围栏行`)
  const mermaid = (text.match(/^```mermaid/gm) || []).length
  if (mermaid > 0 && fences === 0) errors.push(`[mermaid] ${rel(file)}: 无法识别围栏`)
  const h1 = (stripCode(text).match(/^#\s+\S/gm) || []).length
  if (rel(file) === 'docs/index.md') continue
  if (h1 === 0) warnings.push(`[no-h1] ${rel(file)}`)
  if (h1 > 1) warnings.push(`[multi-h1] ${rel(file)}: ${h1} 个 H1`)
}

// ---------- 5. 统计口径 ----------
const countAll = files.length
const contentPages = sidebarGroups.flatMap((g) => g.items).length
if (contentPages !== site.counts.pages) errors.push(`[counts] book-meta counts.pages=${site.counts.pages}，实际侧边栏 ${contentPages}`)
const secs = sidebarGroups.filter((g) => g.text !== '前言' && g.text !== '附录').reduce((a, g) => a + g.items.length, 0)
if (secs !== site.counts.sections) errors.push(`[counts] book-meta counts.sections=${site.counts.sections}，实际正篇 ${secs}`)

// ---------- 6. 根文件检查 ----------
const rootScans = [
  ['README.md', /Claude-Code-Source|200\+\s*节|187\s*节/g],
  ['docs/download.md', /Claude-Code-Source|200\+\s*节|187\s*节/g],
  ['docs/.vitepress/config.ts', /Claude-Code-Source|200\+\s*节|187\s*节/g],
  ['scripts/build-pdf.mjs', /Claude-Code-Source|200\+\s*节|187\s*节/g],
]
for (const [f, re] of rootScans) {
  const p = join(ROOT, f)
  if (!existsSync(p)) continue
  const text = readFileSync(p, 'utf-8')
  text.split('\n').forEach((line, i) => {
    re.lastIndex = 0
    if (re.test(line)) errors.push(`[root-scan] ${f}:${i + 1}: ${line.trim().slice(0, 120)}`)
  })
}

// ---------- 7. 警告扫描 ----------
for (const file of files) {
  const lines = readFileSync(file, 'utf-8').split('\n')
  lines.forEach((line, i) => {
    for (const [label, re] of WARN) {
      re.lastIndex = 0
      if (re.test(line)) warnings.push(`[${label}] ${rel(file)}:${i + 1}: ${line.trim().slice(0, 100)}`)
    }
  })
}

// ---------- 输出 ----------
console.log(`扫描 ${files.length} 个 Markdown 文件，检查 ${linkCount} 条站内链接`)
console.log(`侧边栏 ${sidebarGroups.length} 组 / ${sidebarLinks.size} 页`)
if (warnings.length) {
  console.log(`\n⚠ 警告 ${warnings.length} 条`)
  for (const w of warnings.slice(0, 40)) console.log('  ' + w)
  if (warnings.length > 40) console.log(`  …还有 ${warnings.length - 40} 条`)
}
if (errors.length) {
  console.log(`\n✖ 错误 ${errors.length} 条`)
  for (const e of errors) console.log('  ' + e)
  process.exit(1)
}
console.log('\n✔ 检查通过')
