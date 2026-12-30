import { expect, test, type Page } from '@playwright/test'

const DIR = new URL('../../public/samples/', import.meta.url).pathname,
  DEMO = '냉각수 펌프 P-101 (가상)'
const P04 = new URL('../../../sample-data/basic/pdf/P04_A.pdf', import.meta.url).pathname
const confirmAll = async (page: Page) => {
  await page.locator('.recent a').click()
  await expect(page.locator('.viewer canvas')).toBeVisible()
  const editor = page.locator('.editing'),
    status = page.locator('.reading [role=status]').first()
  await page.locator('.reading .value').first().click()
  while (await editor.count()) {
    const before = await status.innerText()
    await editor.getByLabel('값', { exact: true }).press('Enter')
    await expect(status).not.toHaveText(before)
  }
}
const panel = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const local = (t: number) => new Date(t).toLocaleString('sv-SE').slice(0, 16)
const csv = (values: readonly number[]) => ({
  name: '값.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(
    ['시각,값', ...values.map((v, i) => `${local(Date.now() - (values.length - i) * 60_000)},${v}`)].join('\n'),
  ),
})

test('가상 설비의 알림에서 의심 부품의 도면으로 이동하고, 처리하면 이력이 남는다', async ({ page }) => {
  const errors: string[] = []
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', e => errors.push(e.message))
  await page.goto('#/add')
  await page.locator('input[type=file]').setInputFiles(`${DIR}05-scan.pdf`)
  await expect(page.locator('.recent .badge:not(.queued)')).toHaveCount(1, { timeout: 30_000 })
  await page.goto('#/maintenance')
  await page.getByRole('button', { name: '가상 설비 불러오기' }).click()
  await expect(page.getByRole('heading', { name: '확인할 알림 1건' })).toBeVisible()
  await expect(page.getByRole('button', { name: '가상 설비 불러오기' })).toHaveCount(0)
  await page.screenshot({ path: 'test-results/maintenance.png', fullPage: true })
  await page.getByRole('link', { name: `${DEMO}: 진동(2X 성분)` }).click()
  const s = panel(page, '진동(2X 성분)')
  await expect(s.getByText('가상 데이터')).toBeVisible()
  await expect(s.locator('.chart path')).toBeVisible()
  await expect(s).toContainText('고장 원인으로 확인된 것은 아닙니다')
  await s.locator('svg').hover({ position: { x: 200, y: 100 } })
  await expect(s.locator('.cross')).toHaveCount(1)
  await page.mouse.move(0, 0)
  await page.screenshot({ path: 'test-results/equipment.png', fullPage: true })
  await s.getByRole('link', { name: '05-scan.pdf' }).click()
  await expect(page.locator('.viewer canvas')).toBeVisible()
  await page.getByRole('link', { name: DEMO }).click()
  await s.getByLabel('확인한 내용').fill('허브 볼트 다시 조임')
  await s.getByRole('button', { name: '알림 처리' }).click()
  await expect(s).toContainText('알림을 처리한 뒤 새 측정값이 없습니다')
  await page.reload()
  await expect(page.locator('.title .tag')).toHaveText('판단할 수 없음')
  await page.getByText(/^설비 이력/).click()
  await expect(page.locator('.history')).toContainText('허브 볼트 다시 조임')
  expect(errors).toEqual([])
})

test('설비를 등록하고 CSV를 넣으면 알리고, 잘못된 파일은 하나도 넣지 않는다', async ({ page }) => {
  await page.goto('#/maintenance')
  await page.getByLabel('설비 이름').fill('압축기 C-1')
  await page.getByRole('button', { name: '등록', exact: true }).click()
  await page.getByRole('link', { name: '압축기 C-1' }).click()
  await page.getByText('센서 추가').first().click()
  await page.getByLabel('센서 이름').fill('온도')
  await page.getByLabel('주의 기준').fill('70')
  await page.getByLabel('경고 기준').fill('60')
  await page.getByRole('button', { name: '센서 추가' }).click()
  await expect(page.getByRole('alert')).toContainText('경고 기준이 주의 기준보다')
  await page.getByRole('button', { name: '닫기' }).click()
  await page.getByLabel('경고 기준').fill('80')
  await page.getByRole('button', { name: '센서 추가' }).click()
  const s = panel(page, '온도')
  await expect(s).toContainText('측정값이 없습니다')
  await s.locator('input[type=file]').setInputFiles({
    name: 'x.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('시각,값\n2026-12-01 09:00,50\n어제,51'),
  })
  await expect(page.getByRole('alert')).toContainText('3번째 줄')
  await expect(s).toContainText('측정값이 없습니다')
  await s.locator('input[type=file]').setInputFiles(csv([50, 51, 82, 83, 84]))
  await expect(s.locator('.tag').first()).toHaveText('경고')
  await expect(s).toContainText('새 값 5개를 넣었습니다')
  await expect(s).toContainText('살펴볼 부품을 정하지 않았습니다')
})

test('다른 탭에서 넣은 값이 바로 보이고, 처리한 알림의 시각과 단계가 남는다', async ({ page, context }) => {
  await page.goto('#/maintenance')
  await page.getByRole('button', { name: '가상 설비 불러오기' }).click()
  await page.getByRole('link', { name: DEMO, exact: true }).click()
  const s = panel(page, '토출 압력')
  await expect(s.locator('.tag').first()).toHaveText('기준 이내')
  const other = await context.newPage()
  await other.goto(page.url())
  await panel(other, '토출 압력')
    .locator('input[type=file]')
    .setInputFiles(csv([0.4, 0.28, 0.28, 0.28]))
  await expect(panel(other, '토출 압력')).toContainText('가상 값과 그 처리 기록은 지웠습니다')
  await expect(s.locator('.tag').first()).toHaveText('경고')
  await expect(s.getByText('가상 데이터')).toHaveCount(0)
  await s.getByLabel('결과').selectOption('normal')
  await s.getByLabel('확인한 내용').fill('밸브 점검 중이었음')
  await s.getByRole('button', { name: '알림 처리' }).click()
  await s.getByText('처리한 알림 1건').click()
  await expect(s.getByRole('listitem').filter({ hasText: '밸브 점검 중이었음' })).toContainText('경고')
})

test('잰 값을 도면 공차와 비교하고, 교체하면 새 부품으로 다시 본다', async ({ page }) => {
  const errors: string[] = []
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', e => errors.push(e.message))
  await page.goto('#/add')
  await page.locator('input[type=file]').setInputFiles(P04)
  await expect(page.locator('.recent .badge:not(.queued)')).toHaveCount(1, { timeout: 30_000 })
  await confirmAll(page)
  await page.goto('#/maintenance')
  await page.getByLabel('설비 이름').fill('감속기 G-1')
  await page.getByRole('button', { name: '등록', exact: true }).click()
  await page.getByRole('link', { name: '감속기 G-1' }).click()
  await page.getByLabel('부품 이름').fill('허브')
  await page.getByRole('button', { name: '부품 추가' }).click()
  const p = panel(page, '허브')
  await expect(p).toContainText('먼저 도면을 연결하세요')
  await p.getByLabel('도면 연결').selectOption({ index: 1 })
  await p.getByRole('button', { name: '잴 곳 추가' }).click()
  const g = p.getByRole('group', { name: / 실측$/ }),
    range = (await g.getByText(/상한\(/).textContent())!,
    upper = Number(/상한\(([\d.]+)\)/.exec(range)![1]),
    over = Math.round((upper + 0.03) * 1000) / 1000
  const measure = async (v: number, day?: string) => {
    await g.getByLabel('잰 값(mm)').fill(String(v))
    if (day) await g.getByLabel('잰 날').fill(day)
    await g.getByRole('button', { name: '실측값 저장' }).click()
    await expect(g.getByLabel('잰 값(mm)')).toHaveValue('')
  }
  await measure(upper, '2026-01-05')
  await expect(g.locator('.tag').first()).toHaveText('공차 안')
  await measure(over)
  await expect(g).toContainText('0.03 mm 큼')
  await expect(g).toContainText('판단할 수 없음')
  await expect(page.getByRole('heading', { name: '확인할 실측값 1건' })).toBeVisible()
  await expect(g.locator('.chart .dot')).toHaveCount(2)
  await g.getByText('사용 한계 정하기').click()
  await g.getByLabel('사용 한계(mm)').fill(String(upper + 1))
  await g.getByRole('button', { name: '한계 저장' }).click()
  await expect(g.locator('.tag').first()).toHaveText('한계 안')
  await expect(page.getByRole('heading', { name: /확인할 실측값/ })).toHaveCount(0)
  await page.screenshot({ path: 'test-results/gauge.png', fullPage: true })
  await p.getByText('일정과 상관없이 교체했을 때').click()
  await p
    .getByRole('group', { name: /이날 이미 잰 값/ })
    .getByRole('combobox')
    .selectOption('before')
  await p.getByRole('button', { name: '교체 기록' }).click()
  await expect(g.locator('.tag').first()).toHaveText('교체 뒤 재지 않음')
  await page.reload()
  await expect(g.locator('.tag').first()).toHaveText('교체 뒤 재지 않음')
  await g.getByLabel('잰 값(mm)').fill(String(upper))
  await g.getByLabel('이날 교체함. 잰 부품').selectOption('after')
  await g.getByRole('button', { name: '실측값 저장' }).dblclick()
  await expect(g.locator('.tag').first()).toHaveText('공차 안')
  await expect(g.getByText('잰 값 3개')).toBeVisible()
  await p.getByLabel('도면 연결').selectOption('')
  await expect(g).toContainText('연결한 도면이 없습니다')
  expect(errors).toEqual([])
})

test('기한이 지난 점검을 알리고, 했다고 적으면 다음 날짜로 넘어간다', async ({ page }) => {
  await page.goto('#/maintenance')
  await page.getByRole('button', { name: '가상 설비 불러오기' }).click()
  await expect(page.getByRole('heading', { name: '할 때가 된 점검·교체 2건' })).toBeVisible()
  await page.getByRole('link', { name: `${DEMO}: 커플링 허브` }).click()
  const p = panel(page, '커플링 허브'),
    row = p.getByRole('listitem', { name: '커플링 볼트 조임 확인' })
  await expect(row).toContainText('5일 지남')
  await row.getByRole('button', { name: /했음$/ }).click()
  await row.getByLabel('메모').fill('토크 확인')
  await row.getByRole('button', { name: '저장' }).click()
  await expect(row).toContainText('30일 남음')
  await expect(page.getByRole('heading', { name: '할 때가 된 점검·교체 1건' })).toBeVisible()
  await p.getByText('일정 추가', { exact: true }).click()
  await p.getByLabel('할 일').fill('허브 교체')
  await p.getByLabel('주기(일)').fill('365')
  await p.getByLabel(/이 부품 전체를/).check()
  await p.getByLabel(/마지막으로 바꾼 날/).fill(new Date().toLocaleDateString('sv-SE'))
  await p.getByRole('button', { name: '일정 저장' }).click()
  await expect(p.getByRole('listitem', { name: '허브 교체' })).toContainText('365일 남음')
})
