// 가이드에 넣을 화면을 새로 찍는다. 먼저 앱을 http://localhost:4180 에서 연다: node docs/guide/shots.mjs [다시 찍을 것: two three …]
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
const root = fileURLToPath(new URL('../../', import.meta.url)), { chromium } = createRequire(root + 'web/')('@playwright/test'), out = root + 'docs/guide/img/', D = root + 'sample-data/basic/pdf/', PUB = root + 'web/public/samples/'
const b = await chromium.launch({ channel: 'chrome' })
const open = async () => { const c = await b.newContext({ baseURL: 'http://localhost:4180', viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1.6 }), p = await c.newPage(); p.setDefaultTimeout(30000); await p.goto('/'); return p }
const load = async (p, files, n) => { await p.goto('/#/add'); await p.locator('input[type=file]').setInputFiles(files); await p.waitForFunction(k => document.querySelectorAll('.recent .badge:not(.queued)').length >= k, n) }
const confirm = async (p, names = {}) => { await p.evaluate(names => new Promise((ok, no) => { const q = indexedDB.open('drawing-precheck'); q.onsuccess = () => { const tx = q.result.transaction('drawings', 'readwrite'), s = tx.objectStore('drawings'), g = s.getAll(); g.onsuccess = () => { for (const r of g.result) s.put({ ...r, reading: { ...r.reading, items: r.reading.items.map(i => ({ ...i, text: i.kind === 'material' ? names[r.name] ?? i.text : i.text, status: i.kind === 'unread' ? 'ignored' : 'confirmed' })) } }) }; tx.oncomplete = () => { q.result.close(); ok() }; tx.onerror = no } }), names); await p.reload() }
const drawn = async p => { await p.waitForFunction(() => document.querySelectorAll('.viewer canvas').length > 0 && !document.body.innerText.includes('도면을 그리는 중')); await p.waitForTimeout(500) }
const shot = (p, name, h = 900) => p.screenshot({ path: `${out}${name}.png`, clip: { x: 0, y: 0, width: 1360, height: h } })
async function two() { // 값 확인, 비교, 전달
  const p = await open(); await load(p, ['P01_A', 'P01_B', 'P01N_A'].map(n => `${D}${n}.pdf`), 3); await p.goto('/#/'); await p.getByRole('link', { name: 'P01_A.pdf' }).click(); await drawn(p); await p.locator('.reading .value').nth(3).click(); await p.waitForTimeout(400); await shot(p, 'reading', 800)
  await confirm(p); await p.goto('/#/candidates'); await p.getByRole('link', { name: 'P01_A.pdf' }).click(); await p.getByRole('link', { name: 'P01N_A.pdf' }).click(); await drawn(p); await p.locator('.diff .tag.critical').first().click(); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(600); await p.screenshot({ path: out + 'compare.png', fullPage: true }) }
async function three() { // 분석
  const p = await open(); await load(p, [`${D}P01_A.pdf`], 1); await confirm(p); await p.goto('/#/'); await p.getByRole('link', { name: 'P01_A.pdf' }).click(); await drawn(p); const a = p.locator('.analysis'); await a.getByRole('button', { name: '이 종류로 분석' }).click(); await a.getByRole('button', { name: /^제안 \d+개 적용$/ }).click(); await a.getByText(/약 [\d.]+ kg/).first().waitFor(); const n = await a.locator('.results').count(); for (let i = 1; i < n; i++) await a.locator('.results').nth(i).screenshot({ path: `${out}analysis-${i}.png` }) }
async function four() { // 판정, 묶음, 의심
  const p = await open(), names = { 'P01_A.pdf': 'GC200', 'P01_B.pdf': 'FC200', 'P01N_A.pdf': 'GC200' }; await load(p, ['P01_A', 'P01_B'].map(n => `${D}${n}.pdf`), 2); await confirm(p, names); await p.goto('/#/candidates'); await p.getByRole('link', { name: 'P01_A.pdf' }).click(); await p.getByRole('link', { name: 'P01_B.pdf' }).click()
  const v = p.locator('.verdict'); await v.getByLabel('판정한 이유').fill('발주처만 다르고 형상과 치수가 같음'); for (const x of await v.getByRole('checkbox').all()) await x.check(); await v.screenshot({ path: out + 'verdict.png' }); await v.getByRole('button', { name: '동일품', exact: true }).click(); await v.getByText('판정을 저장했습니다').waitFor()
  await p.goto('/#/parts'); await p.locator('.part').waitFor(); await p.screenshot({ path: out + 'parts.png', fullPage: true })
  await load(p, [`${D}P01N_A.pdf`], 3); await confirm(p, names); await p.goto('/#/'); await p.getByRole('link', { name: 'P01N_A.pdf' }).click(); await p.locator('.suspect').waitFor(); await p.locator('.suspect').screenshot({ path: out + 'suspect.png' }) }
async function five() { // 예지보전
  const p = await open(); await load(p, [PUB + '05-scan.pdf'], 1); await p.goto('/#/maintenance'); await p.getByRole('button', { name: '가상 설비 불러오기' }).click(); await p.getByRole('heading', { name: '확인할 알림 1건' }).waitFor(); await p.getByRole('link', { name: /진동\(2X 성분\)/ }).first().click(); await p.waitForTimeout(900); await p.addStyleTag({ content: 'header{position:static!important}' }); await p.getByRole('region', { name: '진동(2X 성분)', exact: true }).screenshot({ path: out + 'maintenance.png' }) }
async function six() { // 3D 미리보기
  for (const [file, name] of [['P01_A', 'flange'], ['P04_A', 'shaft'], ['P07_A', 'plate']]) {
    const p = await open(); await load(p, [`${D}${file}.pdf`], 1); await confirm(p); await p.goto('/#/'); await p.getByRole('link', { name: `${file}.pdf` }).click(); await drawn(p)
    await p.getByRole('button', { name: '이 종류로 분석' }).click(); await p.getByRole('button', { name: /^제안 \d+개 적용$/ }).click(); 
    // 이 도면은 뜻이 불분명한 숫자 1이 함께 읽혀 가로·세로를 제안하지 않는다. 사람이 고르는 순서대로 한다.
    if (name === 'plate') { const role = p.locator('.roles select'); await role.nth(2).selectOption('width'); await role.nth(0).selectOption('height') }
    const m = p.locator('.model'), button = n => m.getByRole('button', { name: n, exact: true }), box = m.locator('.model-box')
    await button('앞에서').and(p.locator(':enabled')).waitFor(); await p.addStyleTag({ content: '.top,header{position:static!important}' }); await m.screenshot({ path: `${out}model-${name}.png` }); await box.screenshot({ path: `${out}box-${name}.png` }); process.stdout.write(`${name}: ${(await m.innerText()).replace(/\n+/g, ' / ')}\n`)
    if (name === 'flange') { await button('앞에서').click(); await box.screenshot({ path: `${out}box-front.png` }); await button('비스듬히').click(); await button('속 비춰 보기').click(); await box.screenshot({ path: `${out}box-through.png` }) }
  } }
async function seven() { // 분류 정리
  const p = await open(); await load(p, ['P01_A', 'P02_A', 'P04_A', 'P05_A', 'P07_A', 'P08_A'].map(n => `${D}${n}.pdf`), 6); await confirm(p); await p.goto('/#/catalog'); const w = p.locator('.pending'); await w.getByLabel('P01_A.pdf 고르기').check(); await w.getByLabel('P04_A.pdf 고르기').check(); await w.screenshot({ path: out + 'pending.png' })
  await w.getByLabel('보이는 제안 모두 고르기').check(); await w.getByRole('button', { name: /분류 확정/ }).click(); await w.getByText('분류를 확정했습니다').waitFor(); await p.screenshot({ path: out + 'catalog.png', fullPage: true }) }
async function eight() { // 실측 비교와 일정
  // 이름표에 선택지 글자까지 들어가므로 치수는 앞부분으로 찾는다.
  const p = await open(), ago = n => new Date(Date.now() - n * 86_400_000).toLocaleDateString('sv-SE'); await load(p, [`${D}P01_A.pdf`], 1); await confirm(p)
  await p.goto('/#/maintenance'); await p.getByLabel('설비 이름').fill('냉각수 펌프 P-102 (가상)'); await p.getByRole('button', { name: '등록', exact: true }).click(); await p.getByRole('link', { name: '냉각수 펌프 P-102 (가상)' }).click(); await p.getByLabel('부품 이름').fill('커플링 허브'); await p.getByRole('button', { name: '부품 추가' }).click()
  const part = p.getByRole('region', { name: '커플링 허브', exact: true }), g = part.getByRole('group', { name: /실측$/ }), option = part.getByRole('combobox', { name: /^치수/ })
  await part.getByLabel('도면 연결').selectOption({ index: 1 }); await option.selectOption({ value: 'Ø40 H7' }); await part.getByRole('button', { name: '잴 곳 추가' }).click()
  await g.getByText('사용 한계 정하기').click(); await g.getByLabel('사용 한계(mm)').fill('40.05'); await g.getByRole('button', { name: '한계 저장' }).click(); await g.getByText('사용 한계 40.05 mm').click()
  for (const [v, n] of [[40.008, 180], [40.014, 120], [40.021, 60], [40.033, 0]]) { await g.getByLabel('잰 값(mm)').fill(String(v)); await g.getByLabel('잰 날').fill(ago(n)); await g.getByRole('button', { name: '실측값 저장' }).click(); await p.waitForFunction(() => [...document.querySelectorAll('.gauge input[type=number]')][0]?.value === '') }
  await p.setViewportSize({ width: 860, height: 900 }); await p.addStyleTag({ content: 'header{position:static!important}' }); await g.screenshot({ path: out + 'gauge.png' }) }
const only = [two, three, four, five, six, seven, eight].filter(f => process.argv.includes(f.name))
let failed = false
try { for (const group of only.length > 0 ? [only] : [[two, three, seven], [four, five, six], [eight]]) await Promise.all(group.map(f => f().catch(e => { failed = true; console.error(f.name, e.message.slice(0, 400)) }))) } finally { await b.close() }
if (failed) process.exitCode = 1
