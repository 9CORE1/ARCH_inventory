// 완성된 앱에 정답이 있는 도면을 넣어 읽은 값의 정확도를 잰다. 먼저 build 필요. 사용: node scripts/eval-app.mjs [화면 저장 폴더]
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { chromium } from '@playwright/test'
import { preview } from 'vite'

registerHooks({ resolve: (s, c, next) => next(/^\.\.?\//.test(s) && !/\.\w+$/.test(s) ? `${s}.ts` : s, c) })
const { parseText } = await import('../src/domain/parse.ts'),
  { unskewBox } = await import('../src/domain/geometry.ts')
const data = new URL('../../sample-data/', import.meta.url).pathname,
  shots = process.argv[2],
  norm = s => s.replace(/\s/g, ''),
  fix = s => norm(parseText(s).text)
const FIELDS = {
  drawing_no: 'drawingNo',
  dwg_no: 'drawingNo',
  name: 'name',
  title: 'name',
  material: 'material',
  unit: 'unit',
  revision: 'revision',
  rev: 'revision',
  scale: 'scale',
}
const sets = ['basic', 'holdout'].flatMap(set =>
  ['pdf', 'outlined', 'scan']
    .filter(k => existsSync(`${data}${set}/${k}`))
    .map(kind => ({ set, kind, files: readdirSync(`${data}${set}/${kind}`).filter(f => /\.(pdf|jpg)$/.test(f)) })),
)
const server = await preview({ preview: { port: 4188, strictPort: true, host: '127.0.0.1' }, logLevel: 'error' }),
  browser = await chromium.launch({ channel: 'chrome' })

async function readAll({ set, kind, files }) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 950 } })).newPage()
  page.on('console', m => m.type() === 'error' && console.log('화면 오류:', m.text()))
  await page.goto('http://127.0.0.1:4188/#/add')
  await page.locator('input[type=file]').setInputFiles(files.map(f => `${data}${set}/${kind}/${f}`))
  const all = () =>
    page.evaluate(
      () =>
        new Promise(ok => {
          const q = indexedDB.open('drawing-precheck')
          q.onsuccess = () => {
            const g = q.result.transaction('drawings').objectStore('drawings').getAll()
            g.onsuccess = () => {
              q.result.close()
              ok(g.result)
            }
          }
        }),
    )
  const end = Date.now() + 80_000
  let records = []
  while (Date.now() < end) {
    records = await all()
    if (records.length === files.length && records.every(r => r.reading || r.status === 'failed')) break
    await page.waitForTimeout(500)
  }
  if (shots) {
    await page.goto('http://127.0.0.1:4188/#/')
    await page.screenshot({ path: `${shots}/home-${set}-${kind}.png` })
    await page.getByRole('row').nth(1).getByRole('link').click()
    await page.locator('.value').first().click()
    await page.waitForTimeout(800)
    await page.screenshot({ path: `${shots}/detail-${set}-${kind}.png` })
  }
  return records
}
try {
  const results = await Promise.all(sets.map(async s => ({ ...s, records: await readAll(s) })))
  for (const { set, kind, files, records } of results) {
    const truth = JSON.parse(readFileSync(`${data}${set}/truth.json`, 'utf8')),
      skew = kind === 'scan' ? 1.2 : 0
    const rows = records
      .filter(r => r.reading)
      .flatMap(r => {
        const t = truth.find(t => t.id === r.name.replace(/\.\w+$/, '')),
          items = r.reading.items.map(i => ({ ...i, b: unskewBox(i.bbox, skew, 1.414, 1) }))
        return t.texts.map(x => {
          const [x0, y0, x1, y1] = x.bbox,
            hit = items.filter(({ b }) => {
              const cx = (b[0] + b[2]) / 2,
                cy = (b[1] + b[3]) / 2
              return cx > x0 - 0.003 && cx < x1 + 0.003 && cy > y0 - 0.004 && cy < y1 + 0.004
            }),
            got = hit.map(h => h.text).join(' ')
          return {
            id: t.id,
            kind: x.kind,
            field: x.field,
            truth: x.text,
            got,
            item: hit[0]?.kind,
            ok: norm(got) === norm(x.text) || norm(got) === fix(x.text),
            warned: hit.some(h => h.incomplete || h.kind === 'unread' || h.corrected || (h.confidence ?? 1) < 0.9),
          }
        })
      })
    const dims = rows.filter(r => ['dimension', 'hole', 'thread'].includes(r.kind)),
      fields = rows.filter(r => FIELDS[r.field]),
      bad = dims.filter(r => !r.ok),
      count = f => records.filter(f).length
    console.log(
      `${set}-${kind}: 도면 ${count(r => r.reading)}/${files.length} | 치수·구멍·나사 ${dims.length - bad.length}/${dims.length}(오답 중 경고 ${bad.filter(r => r.warned).length}) | 표제란 값 ${fields.filter(r => r.ok && r.item === FIELDS[r.field]).length}/${fields.length} | 필드 ${[...new Set(rows.map(r => r.field).filter(Boolean))]}`,
    )
    const { rankReport } = await import('./rank.mjs')
    if (kind === 'pdf')
      console.log('   후보:', await rankReport(records.map(r => ({ part: r.name.split('_')[0], reading: r.reading }))))
    console.log('   분석:', await (await import('./roles.mjs')).roleReport(records, truth))
    const items = records.flatMap(r => r.reading?.items ?? [])
    console.log(
      `   전체 항목 ${items.length}, 읽지 못한 글자 ${items.filter(i => i.kind === 'unread').length}, 누락 의심 ${items.filter(i => i.incomplete && i.kind !== 'unread').length}${kind === 'pdf' ? `, PDF 글자 외 추가로 읽은 값 ${items.filter(i => i.source === 'ocr' && i.kind !== 'unread').length}` : ''}`,
    )
    console.log(
      '   오답:',
      bad.map(r => `${r.truth}→${r.got || '없음'}${r.warned ? '(경고)' : ''}`).join(', '),
      '| 표제란:',
      fields
        .filter(r => !r.ok || r.item !== FIELDS[r.field])
        .slice(0, 12)
        .map(r => `${r.id} ${r.field}:${r.truth}→${r.got}[${r.item}]`)
        .join(', '),
    )
  }
  for (const line of await (await import('./parts-effect.mjs')).partsEffect(results)) console.log('묶음 활용:', line)
} finally {
  await browser.close()
  await server.close?.()
  process.exit()
}
