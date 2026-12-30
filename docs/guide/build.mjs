// 원고(build.py)로 가이드 PDF를 만든다: node docs/guide/build.mjs
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const at = path => fileURLToPath(new URL(path, import.meta.url)), { chromium } = createRequire(at('../../web/package.json'))('@playwright/test')
execFileSync('python3', [at('build.py')])
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage(); await page.goto(new URL('guide.html', import.meta.url).href, { waitUntil: 'load' }); await page.evaluate(() => document.fonts.ready)
  // 넘치면 글이 잘린 채 인쇄되므로 만들지 않는다.
  const report = await page.evaluate(() => [...document.querySelectorAll('.body')].map((b, i) => ({ page: i + 1, spare: Math.round((b.clientHeight - [...b.children].reduce((n, c) => n + c.getBoundingClientRect().height, 0)) * 0.75) })))
  process.stdout.write(`쪽별 남은 높이(pt): ${report.map(r => `${r.page}쪽 ${r.spare}`).join(', ')}\n`)
  if (await page.evaluate(() => [...document.images].some(i => !i.naturalWidth))) throw new Error('불러오지 못한 그림이 있습니다')
  if (report.some(r => r.spare < 0) && !process.argv.includes('--draft')) throw new Error('내용이 쪽을 넘칩니다')
  await page.pdf({ path: at('../../AI 도면 사전분석 관리 시스템_개발_참가자 가이드.pdf'), preferCSSPageSize: true, printBackground: true, tagged: true })
} finally { await browser.close() }
