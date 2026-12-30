import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const P01 = readFileSync(new URL('../../../sample-data/basic/pdf/P01_A.pdf', import.meta.url))
const y = (page: Page) => page.evaluate(() => Math.round(scrollY)),
  flow = (page: Page, name: string) => page.getByRole('navigation').getByRole('link', { name })
/** 값은 같고 내용만 조금 다른 도면을 여러 장 넣는다. */
const upload = async (page: Page, count: number, waitForReading = true) => {
  await page.goto('#/add')
  await page.locator('input[type=file]').setInputFiles(
    Array.from({ length: count }, (_, i) => ({
      name: `P01-${String(i).padStart(2, '0')}.pdf`,
      mimeType: 'application/pdf',
      buffer: Buffer.concat([P01, Buffer.from(`\n% ${i}\n`)]),
    })),
  )
  await flow(page, '대시보드').click()
  await expect(page.locator('tbody tr')).toHaveCount(count, { timeout: 40_000 })
  if (waitForReading) await expect(page.locator('main > .notice')).toHaveCount(0, { timeout: 40_000 })
}

test('유사 후보의 나머지 목록을 펴고 비교하러 갔다 오면, 펴진 채로 보던 위치에 있다', async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 600 })
  await upload(page, 7)
  await flow(page, '유사 후보').click()
  await page.getByRole('link', { name: 'P01-00.pdf' }).click()
  const rest = page.locator('details').filter({ hasText: /나머지 \d+장 보기/ })
  await expect(rest).toHaveJSProperty('open', false)
  await rest.locator('summary').click()
  const last = rest.getByRole('link').last()
  await last.scrollIntoViewIfNeeded()
  const seen = await y(page)
  expect(seen).toBeGreaterThan(100)
  await last.click()
  await expect(page.getByRole('heading', { name: '두 도면 비교' })).toBeVisible()
  await page.getByRole('link', { name: '← 후보 목록' }).click()
  await expect(rest).toHaveJSProperty('open', true)
  await expect.poll(() => y(page)).toBe(seen)
  // 다른 도면의 후보를 새로 열면 접힌 채로 시작한다.
  await flow(page, '유사 후보').click()
  await page.getByRole('link', { name: 'P01-01.pdf' }).click()
  await expect(rest).toHaveJSProperty('open', false)
})

test('분류 정리의 더 보기와 접은 묶음이 뒤로 가도 남고, 메뉴로 열면 처음 상태다', async ({ page }) => {
  await upload(page, 52, false)
  await flow(page, '분류 정리').click()
  const more = page.getByRole('button', { name: '2장 더 보기' }),
    group = page.locator('.catalog details').first()
  await more.click()
  await expect(more).toHaveCount(0)
  await group.locator('summary').click()
  await expect(group).toHaveJSProperty('open', false)
  await flow(page, '전달 자료').click()
  await expect(page.getByRole('heading', { name: '전달 자료', level: 1 })).toBeVisible()
  await page.goBack()
  await expect(group).toHaveJSProperty('open', false)
  await expect(more).toHaveCount(0)
  await flow(page, '분류 정리').click()
  await expect(more).toBeVisible()
  await expect(group).toHaveJSProperty('open', true)
})

test('서비스명을 누르면 조건 없이 맨 위에서 시작한다', async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 600 })
  await upload(page, 7)
  await page.getByRole('searchbox').fill('P01-0')
  await page.evaluate(() => scrollTo(0, 200))
  const brand = await page.locator('.brand').boundingBox()
  await page.mouse.click(brand!.x + 60, brand!.y + 15)
  await expect(page.getByRole('searchbox')).toHaveValue('')
  await expect.poll(() => y(page)).toBe(0)
})

test('안내를 닫고 돌아와도 보던 줄이 화면의 같은 자리에 있다', async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 600 })
  await upload(page, 7)
  await page.getByRole('button', { name: '사용 안내' }).click()
  await expect(page.locator('.guide')).toBeVisible()
  const link = page.getByRole('link', { name: 'P01-05.pdf' })
  await link.evaluate(e => e.scrollIntoView({ block: 'center' }))
  const before = (await link.boundingBox())!.y
  await link.click()
  await expect(page.locator('.workbench')).toBeVisible()
  await page.getByRole('button', { name: '안내 닫기' }).click()
  await page.goBack()
  await expect.poll(async () => Math.abs(((await link.boundingBox())?.y ?? Infinity) - before)).toBeLessThan(3)
})

test('설비를 지우면 예지보전 목록으로 되돌아가고, 지운 설비 화면이 뒤에 남지 않는다', async ({ page }) => {
  await page.goto('#/add')
  await flow(page, '예지보전').click()
  await page.getByRole('button', { name: '가상 설비 불러오기' }).click()
  await page.getByRole('link', { name: '냉각수 펌프 P-101 (가상)', exact: true }).click()
  await page.getByRole('button', { name: '설비 삭제' }).click()
  await page.getByRole('button', { name: '삭제', exact: true }).click()
  await expect(page.getByRole('heading', { name: '예지보전', level: 1 })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: '도면 등록', level: 1 })).toBeVisible()
})

test('방문 기억이 지워져도 ← 가 엉뚱한 곳으로 가지 않는다', async ({ page, context }) => {
  await upload(page, 1)
  const href = await page.locator('tbody a').first().getAttribute('href')
  const other = await context.newPage()
  await other.addInitScript(() => sessionStorage.clear())
  await other.goto(href!)
  await expect(other.locator('.workbench')).toBeVisible()
  await flow(other, '대시보드').click()
  await expect(other.locator('tbody tr')).toHaveCount(1)
  await other.reload()
  await expect(other.locator('tbody tr')).toHaveCount(1)
  await other.goBack()
  await other.getByRole('link', { name: '← 도면분석 대시보드' }).click()
  await expect(other.locator('tbody tr')).toHaveCount(1)
})

test('좁은 화면에서 도면이 늦게 그려져도 보던 자리로 돌아온다', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 })
  await upload(page, 2)
  await page.getByRole('link', { name: 'P01-00.pdf' }).click()
  await expect(page.locator('.viewer canvas')).toBeVisible()
  await expect.poll(async () => (await page.locator('.paper').boundingBox())?.height).toBeGreaterThan(300)
  const link = page.getByRole('link', { name: '유사 후보 보기' })
  await link.evaluate(e => e.scrollIntoView({ block: 'center' }))
  const before = (await link.boundingBox())!.y
  await link.click()
  await expect(page.getByRole('heading', { name: '유사 후보: P01-00.pdf' })).toBeVisible()
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
  await page.goBack()
  await expect.poll(async () => (await page.locator('.paper').boundingBox())?.height).toBeGreaterThan(300)
  await page.waitForTimeout(500) // 닿은 뒤에 밀려나지 않는지 본다.
  expect(Math.abs((await link.boundingBox())!.y - before)).toBeLessThan(3)
})

test('불러오는 중에 단축키로 또 새로고침해도 위치를 잃지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 600 })
  await upload(page, 7)
  await page.evaluate(() => scrollTo(0, 250))
  // 저장소를 늦게 열어, 목록이 뜨기 전에 키를 누르는 상황을 만든다.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('slow') !== '1') return
    sessionStorage.setItem('slow', '0')
    const open = indexedDB.open.bind(indexedDB)
    indexedDB.open = (...args) => {
      const real = open(...args)
      const add = real.addEventListener.bind(real)
      real.addEventListener = (type: string, f: EventListenerOrEventListenerObject | null) =>
        add(type, e => setTimeout(() => (typeof f === 'function' ? f.call(real, e) : f?.handleEvent(e)), 1500))
      return real
    }
  })
  await page.evaluate(() => sessionStorage.setItem('slow', '1'))
  await page.reload()
  await expect(page.getByText('불러오는 중…')).toBeVisible()
  await page.keyboard.press('Meta')
  await page.reload()
  await expect(page.locator('tbody tr')).toHaveCount(7)
  await expect.poll(() => y(page)).toBe(250)
})

test('접어 둔 분류는 이름을 바꿔도 접혀 있다', async ({ page }) => {
  await upload(page, 1)
  await flow(page, '분류 정리').click()
  await page.getByRole('checkbox').first().check()
  await page.getByRole('button', { name: /분류 확정/ }).click()
  await expect(page.getByText('모든 도면의 분류를 정했습니다.')).toBeVisible()
  const group = page.locator('.catalog details').first(),
    name = (await group.locator('summary').innerText()).replace(/\s*\d+장$/, '')
  await group.locator('summary').click()
  const edit = page.getByRole('button', { name: `${name} 고치기` })
  if (!(await edit.isVisible())) await page.getByText(/^분류 목록/).click()
  await edit.click()
  await page.getByLabel('분류 이름').fill('새 이름')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(group.locator('summary')).toContainText('새 이름')
  await expect(group).toHaveJSProperty('open', false)
})
