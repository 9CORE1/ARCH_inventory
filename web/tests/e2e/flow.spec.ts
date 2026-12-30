import { expect, test, type Page } from '@playwright/test'

const flowOf = (page: Page) => page.getByRole('navigation', { name: '사용 흐름' }),
  guideOf = (page: Page) => page.getByRole('region', { name: '사용 흐름 안내' }),
  toggleOf = (page: Page) => page.getByRole('button', { name: '사용 안내' })

test('흐름 줄이 유일한 메뉴이고, 설명이 잘리지 않으며, 선택 단계를 구분한다', async ({ page }) => {
  await page.goto('#/')
  await expect(page.getByRole('navigation')).toHaveCount(1)
  const flow = flowOf(page)
  await expect(flow.getByRole('link')).toHaveCount(9)
  await expect(flow.getByText('선택', { exact: true })).toHaveCount(3)
  for (const width of [1360, 1240, 1160]) {
    await page.setViewportSize({ width, height: 900 })
    expect(await flow.evaluate(e => e.scrollWidth - e.clientWidth), `${width}px`).toBeLessThanOrEqual(0)
  }
})

test('단계를 누르면 바로 그 화면이 열리고 지금 단계가 표시된다', async ({ page }) => {
  await page.goto('#/settings')
  const flow = flowOf(page)
  for (const [name, title] of [
    ['도면 등록', '도면 등록'],
    ['분류 정리', '분류 정리'],
    ['유사 후보', '유사 후보'],
    ['부품 묶음', '부품 묶음'],
    ['전달 자료', '전달 자료'],
    ['예지보전', '예지보전'],
  ] as const) {
    await flow.getByRole('link', { name }).click()
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible()
    await expect(flow.locator('[aria-current]')).toContainText(name)
  }
  await expect(guideOf(page)).toHaveCount(0)
})

test('처음 온 사용자는 안내를 따라 샘플을 넣고, 단계마다 해당하는 도면만 본다', async ({ page }) => {
  await page.goto('#/')
  const guide = guideOf(page),
    flow = flowOf(page)
  await expect(guide.locator('.guide-title', { hasText: '도면 등록' })).toBeVisible()
  await guide.getByRole('button', { name: '샘플 12장으로 따라 하기' }).click()
  await expect(guide.getByText('등록한 도면 12장')).toBeVisible()
  await guide.getByRole('link', { name: '다음 단계' }).click()
  await expect(guide.locator('.guide-title', { hasText: '파일 점검' })).toBeFocused()
  await expect(page.locator('.card.fix')).toHaveAttribute('aria-pressed', 'true')
  await flow.getByRole('link', { name: '값 확인' }).click()
  await expect(guide.locator('.guide-title', { hasText: '값 확인' })).toBeVisible()
  await expect(page.locator('tbody .badge.passed').first()).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('tbody .badge:not(.passed, .queued)')).toHaveCount(0)
  await page.locator('tbody a').first().click()
  await expect(page.locator('.workbench')).toBeVisible()
  await expect(flow.locator('[aria-current]')).toContainText('값 확인')
  await flow.getByRole('link', { name: '대시보드' }).click()
  await expect(page.locator('tbody tr')).toHaveCount(12)
  await expect(flow.locator('[aria-current]')).toContainText('대시보드')
})

test('안내는 사용 안내 버튼으로 켜고 끄며, 닫으면 다시 저절로 뜨지 않는다', async ({ page }) => {
  await page.goto('#/')
  const guide = guideOf(page),
    flow = flowOf(page)
  await flow.getByRole('link', { name: '분류 정리' }).click()
  await expect(guide.locator('.guide-title', { hasText: '분류 정리' })).toBeVisible()
  await guide.getByRole('button', { name: '안내 닫기' }).click()
  await expect(guide).toHaveCount(0)
  await expect(toggleOf(page)).toBeFocused()
  await flow.getByRole('link', { name: '대시보드' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(guide).toHaveCount(0)
  await toggleOf(page).click()
  await expect(guide).toBeVisible()
  await toggleOf(page).click()
  await expect(guide).toHaveCount(0)
})

test('좁은 화면에서 다음 단계로 가면 흐름 줄이 따라 움직인다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('#/handoff')
  await toggleOf(page).click()
  await guideOf(page).getByRole('link', { name: '다음 단계' }).click()
  await expect(guideOf(page).locator('.guide-title', { hasText: '예지보전' })).toBeFocused()
  await expect(flowOf(page).getByRole('link', { name: '예지보전' })).toBeInViewport({ ratio: 0.9 })
})

test('걸러 본 조건이 단계 이동과 스크롤을 방해하지 않고, 도면에서 보던 목록으로 돌아간다', async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 600 })
  await page.goto('#/')
  await page.getByRole('button', { name: '샘플 도면 불러오기' }).click()
  await guideOf(page).getByRole('button', { name: '안내 닫기' }).click()
  const flow = flowOf(page),
    rows = page.locator('tbody tr')
  await expect(page.locator('.card.resupply strong')).toHaveText('5')
  // 파일 점검은 보완할 도면과 원본을 다시 받을 도면을 함께 보여 준다.
  await flow.getByRole('link', { name: '파일 점검' }).click()
  await expect(rows).toHaveCount(6)
  await page.getByRole('button', { name: /흐림/ }).click()
  await expect(rows).toHaveCount(1)
  await flow.getByRole('link', { name: '값 확인' }).click()
  await expect(rows).toHaveCount(5)
  await page.getByRole('searchbox').fill('없는 이름')
  await expect(rows).toHaveCount(0)
  await flow.getByRole('link', { name: '대시보드' }).click()
  await expect(rows).toHaveCount(12)
  // 카드로 거를 때는 보던 자리를 지킨다.
  await page.evaluate(() => scrollTo(0, 60))
  await page.locator('.card.passed').click()
  await expect(flow.locator('[aria-current]')).toContainText('값 확인')
  expect(await page.evaluate(() => scrollY)).toBe(60)
  await rows.first().getByRole('link').click()
  await page.getByRole('link', { name: '← 도면분석 대시보드' }).click()
  await expect(rows).toHaveCount(5)
})

test('안내를 닫으면 도면이 없어도 새로고침 뒤에 다시 펴지지 않고, 제목은 h1부터 시작한다', async ({ page }) => {
  await page.goto('#/')
  await expect(guideOf(page)).toBeVisible()
  await expect(page.getByRole('heading').first()).toHaveJSProperty('tagName', 'H1')
  await guideOf(page).getByRole('button', { name: '안내 닫기' }).click()
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(guideOf(page)).toHaveCount(0)
  await toggleOf(page).click()
  await expect(guideOf(page)).toBeVisible()
})
