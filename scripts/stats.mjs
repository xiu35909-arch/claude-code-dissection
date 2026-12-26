#!/usr/bin/env node
/**
 * 全书统计：从 docs/ 与 book-meta.mjs 生成可复核的数字。
 * 用法：npm run stats  [-- --json]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { site, sidebarGroups } from '../book-meta.mjs'

const ROOT = resolve(import.meta.dirname, '..')
const DOCS = join(ROOT, 'docs')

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
const contentFiles = sidebarGroups.flatMap((g) => g.items.map((i) => i.link))
const preface = sidebarGroups.find((g) => g.text === '前言')?.items.length ?? 0
const appendix = sidebarGroups.find((g) => g.text === '附录')?.items.length ?? 0
const sections = sidebarGroups
  .filter((g) => g.text !== '前言' && g.text !== '附录')
  .reduce((a, g) => a + g.items.length, 0)

let lines = 0
let chars = 0
let mermaid = 0
let mermaidLines = 0
let tables = 0
let codeBlocks = 0
let codeLines = 0
let h2 = 0
let links = 0
let bold = 0

for (const f of files) {
  const t = readFileSync(f, 'utf-8')
  const ls = t.split('\n')
  lines += ls.length
  chars += t.length
  mermaid += (t.match(/^```mermaid\b/gm) || []).length
  tables += (t.match(/^\s*\|?\s*:?-{3,}:?\s*\|/gm) || []).length
  const fences = (t.match(/^```/gm) || []).length
  codeBlocks += Math.floor(fences / 2)
  h2 += (t.match(/^##\s+/gm) || []).length
  links += (t.match(/\]\(/g) || []).length
  bold += (t.match(/\*\*[^*\n]+\*\*/g) || []).length
  for (const m of t.matchAll(/^```mermaid\n([\s\S]*?)^```/gm)) mermaidLines += m[1].split('\n').length
  for (const m of t.matchAll(/^```[^\n]*\n([\s\S]*?)^```/gm)) codeLines += m[1].split('\n').length
}

const quiz = readFileSync(join(DOCS, 'appendix', 'quiz.md'), 'utf-8')
const quizCount = (quiz.match(/^\*\*\d+\./gm) || []).length
const labs = readdirSync(join(DOCS, 'part19-labs')).filter((f) => f.endsWith('.md')).length

const result = {
  generatedAt: new Date().toISOString().slice(0, 10),
  parts: 20,
  sections,
  prefacePages: preface,
  appendixPages: appendix,
  contentPages: contentFiles.length,
  markdownFiles: files.length,
  labs,
  quizQuestions: quizCount,
  mermaidDiagrams: mermaid,
  mermaidLines,
  markdownTables: tables,
  fencedCodeBlocks: codeBlocks,
  codeLines,
  h2Headings: h2,
  markdownLinks: links,
  boldRuns: bold,
  totalLines: lines,
  totalChars: chars,
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(result, null, 2))
} else {
  console.log('《拆解 Claude Code》全书统计')
  console.log('─'.repeat(42))
  console.log(`篇数（正篇）       ${result.parts}`)
  console.log(`节数（正篇）       ${result.sections}`)
  console.log(`前言 / 附录        ${result.prefacePages} / ${result.appendixPages}`)
  console.log(`内容页合计         ${result.contentPages}`)
  console.log(`Markdown 文件      ${result.markdownFiles}（含首页与下载页）`)
  console.log(`实战 Lab           ${result.labs}`)
  console.log(`自测题             ${result.quizQuestions}`)
  console.log(`Mermaid 图         ${result.mermaidDiagrams}（${result.mermaidLines} 行）`)
  console.log(`Markdown 表格      ${result.markdownTables}`)
  console.log(`代码块             ${result.fencedCodeBlocks}（${result.codeLines} 行）`)
  console.log(`H2 标题            ${result.h2Headings}`)
  console.log(`行数 / 字符数      ${result.totalLines} / ${result.totalChars}`)
  console.log('─'.repeat(42))
  console.log(`book-meta 记录     ${site.counts.parts} 篇 · ${site.counts.sections} 节 · ${site.counts.pages} 页`)
  const mismatch =
    result.parts !== site.counts.parts ||
    result.sections !== site.counts.sections ||
    result.contentPages !== site.counts.pages
  if (mismatch) {
    console.error('⚠ book-meta.mjs 的 counts 与实际不一致，请更新 docs/.vitepress/book-meta.mjs')
    process.exitCode = 1
  }
}
