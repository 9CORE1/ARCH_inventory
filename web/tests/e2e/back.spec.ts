import { expect, test, type Page } from '@playwright/test'

const y = (page: Page) => page.evaluate(() => Math.round(scrollY)),
  rows = (page: Page) => page.locator('tbody tr')

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 600 })
  await page.goto('#/')
  await page.getByRole('button', { name: '샘플 도면 불러오기' }).click()
  await page.getByRole('button', { name: '안내 닫기' }).click()
  // 판독이 끝나야 목록 위의 진행 알림이 사라져 높이가 바뀌지 않는다.
  await expect(page.locator('tbody .badge.passed')).toHaveCount(5, { timeout: 40_000 })
  await expect(page.locator('main > .notice')).toHaveCount(0, { timeout: 40_000 })
})

test('뒤로 가기와 ← 링크는 보던 위치로, 새로 연 화면은 맨 위로 간다', async ({ page }) => {
  const last = rows(page).last().getByRole('link')
  await last.scrollIntoViewIfNeeded()
  const seen = await y(page)
  expect(seen).toBeGreaterThan(200)
  await last.click()
  await expect(page.locator('.workbench')).toBeVisible()
  expect(await y(page)).toBe(0)
  await page.goBack()
  await expect.poll(() => y(page)).toBe(seen)
  // 앞으로 갔다가 화면 안의 링크로 돌아와도 같다.
  await page.goForward()
  await expect(page.locator('.workbench')).toBeVisible()
  await page.getByRole('link', { name: '← 도면분석 대시보드' }).click()
  await expect.poll(() => y(page)).toBe(seen)
  // 메뉴로 새로 열면 맨 위에서 시작하고, 거기서 뒤로 가도 보던 위치다.
  // click()은 고정된 머리글을 누르기 전에 화면을 스스로 움직이므로 마우스로 누른다.
  const menu = await page.getByRole('navigation').getByRole('link', { name: '전달 자료' }).boundingBox()
  await page.mouse.click(menu!.x + 20, menu!.y + 15)
  await expect(page.getByRole('heading', { name: '전달 자료', level: 1 })).toBeVisible()
  expect(await y(page)).toBe(0)
  await page.goBack()
  await expect.poll(() => y(page)).toBe(seen)
  // 같은 메뉴를 다시 누르면 맨 위로 간다.
  await page.getByRole('navigation').getByRole('link', { name: '대시보드' }).click()
  await expect.poll(() => y(page)).toBe(0)
})

test('뒤로 가면 고른 이유와 검색어가 남고, 새로고침해도 이어진다', async ({ page }) => {
  await page.getByRole('button', { name: /흐림/ }).click()
  await expect(rows(page)).toHaveCount(1)
  await rows(page).first().getByRole('link').click()
  await expect(page.locator('.workbench')).toBeVisible()
  await page.reload()
  await expect(page.locator('.workbench')).toBeVisible()
  await page.goBack()
  await expect(rows(page)).toHaveCount(1)
  await page.getByRole('navigation').getByRole('link', { name: '대시보드' }).click()
  await expect(rows(page)).toHaveCount(12)

  await page.getByRole('navigation').getByRole('link', { name: '분류 정리' }).click()
  await page.getByRole('button', { name: '재질별' }).click()
  await page.getByRole('searchbox', { name: '도면 찾기' }).fill('shaft')
  await page.getByRole('navigation').getByRole('link', { name: '전달 자료' }).click()
  await expect(page.getByRole('heading', { name: '전달 자료', level: 1 })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('searchbox', { name: '도면 찾기' })).toHaveValue('shaft')
  await expect(page.getByRole('button', { name: '재질별' })).toHaveAttribute('aria-pressed', 'true')
})

test('도면에서 새로고침한 뒤 ← 를 눌러도 골라 보던 목록의 그 위치로 간다', async ({ page }) => {
  await page.getByRole('navigation').getByRole('link', { name: '파일 점검' }).click()
  await expect(rows(page)).toHaveCount(6)
  await rows(page).last().getByRole('link').scrollIntoViewIfNeeded()
  const seen = await y(page)
  expect(seen).toBeGreaterThan(100)
  await rows(page).last().getByRole('link').click()
  await expect(page.locator('.workbench')).toBeVisible()
  await page.reload()
  await expect(page.locator('.workbench')).toBeVisible()
  await page.getByRole('link', { name: '← 도면분석 대시보드' }).click()
  await expect(rows(page)).toHaveCount(6)
  await expect.poll(() => y(page)).toBe(seen)
  // 불러오는 동안 또 새로고침해도 위치를 잃지 않는다.
  await page.reload({ waitUntil: 'commit' })
  await page.reload()
  await expect.poll(() => y(page)).toBe(seen)
})

test('이유로 고른 도면을 지우고 돌아오면 사라진 이유로 거르지 않는다', async ({ page }) => {
  await page.getByRole('button', { name: /흐림/ }).click()
  await expect(rows(page)).toHaveCount(1)
  await rows(page).first().getByRole('link').click()
  await page.getByRole('button', { name: '도면 삭제' }).click()
  await page.getByRole('button', { name: '삭제', exact: true }).click()
  await expect(rows(page)).toHaveCount(11)
})

test('앞뒤로 빠르게 움직여도 각 화면의 위치가 섞이지 않는다', async ({ page }) => {
  await rows(page).last().getByRole('link').scrollIntoViewIfNeeded()
  const seen = await y(page)
  await rows(page).last().getByRole('link').click()
  await expect(page.locator('.workbench')).toBeVisible()
  await page.evaluate(() => {
    location.hash = '#/handoff'
  })
  await expect(page.getByRole('heading', { name: '전달 자료', level: 1 })).toBeVisible()
  await page.evaluate(() => {
    history.back()
    setTimeout(() => history.back(), 0)
  })
  await expect(rows(page)).toHaveCount(12)
  await expect.poll(() => y(page)).toBe(seen)
  await page.goForward()
  await expect(page.locator('.workbench')).toBeVisible()
  await expect.poll(() => y(page)).toBe(0)
})
