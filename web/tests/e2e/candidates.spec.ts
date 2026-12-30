import { expect, test, type Page } from '@playwright/test'

const DATA = new URL('../../../sample-data/basic/pdf/', import.meta.url).pathname
const load = async (page: Page, ...names: string[]) => {
  await page.goto('#/add')
  await page.locator('input[type=file]').setInputFiles(names.map(n => `${DATA}${n}.pdf`))
  await expect(page.locator('.recent .badge:not(.queued)')).toHaveCount(names.length, { timeout: 40_000 })
  await page.goto('#/candidates')
  await page.getByRole('link', { name: `${names[0]}.pdf` }).click()
  await expect(page.getByRole('heading', { name: `유사 후보: ${names[0]}.pdf` })).toBeVisible()
}
const group = (page: Page, title: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name: title }) })

test('도번이 다른 짝 도면을 먼저, 구멍이 다른 도면은 중요 차이로 보여 주고, 나란히 비교해 고른다', async ({ page }) => {
  const errors: string[] = []
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', e => errors.push(e.message))
  await load(page, 'P01_A', 'P01_B', 'P01N_A', 'P04_A')
  await expect(group(page, '중요 차이를 찾지 못한 도면').getByRole('link')).toHaveText(['P01_B.pdf'])
  await expect(group(page, '중요 차이가 있는 도면').getByRole('link')).toHaveText(['P01N_A.pdf'])
  await expect(group(page, '중요 차이가 있는 도면')).toContainText('6-Ø14 ↔ 6-Ø12')
  await page.screenshot({ path: 'test-results/candidates.png', fullPage: true })

  await page.getByRole('link', { name: 'P01N_A.pdf' }).click()
  await expect(page.locator('.viewer canvas')).toHaveCount(2)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.locator('.diff tbody tr').first()).toContainText('중요 차이')
  await page.locator('.diff tbody tr').first().click()
  await expect(page.locator('.mark.on')).toHaveCount(2)
  await expect(page.locator('.mark.on').first()).toHaveAttribute('title', '구멍 6-Ø14')
  await expect(page.locator('.mark.on').last()).toHaveAttribute('title', '구멍 6-Ø12')
  await expect(page.locator('.pairview .snippet')).toHaveCount(2)
  await page.screenshot({ path: 'test-results/compare.png', fullPage: true })
  await page.getByRole('button', { name: '후보에서 제외' }).click()
  await page.getByRole('link', { name: '← 후보 목록' }).click()
  await expect(group(page, '제외한 도면').getByRole('link')).toHaveText(['P01N_A.pdf'])

  await page.getByRole('link', { name: 'P01_B.pdf' }).click()
  await expect(page.getByText('같은 부품이라는 뜻은 아닙니다')).toBeVisible()
  await page.getByRole('button', { name: '비교 대상으로 고르기' }).click()
  await expect(page.locator('.title .tag')).toHaveText('비교 대상')
  await page.reload()
  await expect(page.locator('.title .tag')).toHaveText('비교 대상')
  expect(errors).toEqual([])
})

test('고른 뒤 값을 고치면 다시 확인하라고 알린다', async ({ page }) => {
  await load(page, 'P01_A', 'P01_B')
  await page.getByRole('link', { name: 'P01_B.pdf' }).click()
  await page.getByRole('button', { name: '비교 대상으로 고르기' }).click()
  await expect(page.locator('.title .tag')).toHaveText('비교 대상')
  await page.locator('.pairview h2 a').last().click()
  await expect(page.locator('.pairview')).toHaveCount(0)
  await page.locator('.mark[title^="구멍"]').click()
  await page.locator('.editing').getByLabel('값', { exact: true }).fill('6xØ12')
  await page.getByRole('button', { name: '확정', exact: true }).click()
  await expect(page.locator('.mark[title="구멍 6xØ12"]')).toHaveCount(1)
  await page.goBack()
  await expect(page.getByText('고른 뒤에 도면 값이 바뀌었습니다')).toBeVisible()
  await expect(page.getByText('중요 차이 1건')).toBeVisible()
})

test('같은 값이 두 곳에 있으면 누른 자리를 고르고 두 곳 모두 강조한다', async ({ page }) => {
  await load(page, 'P08_A', 'P08_B')
  await page.getByRole('link', { name: 'P08_B.pdf' }).click()
  await expect(page.locator('.viewer canvas')).toHaveCount(2)
  const twins = page.locator('.viewer').first().locator('.mark[title="치수 110 ±0.05"]')
  await expect(twins).toHaveCount(2)
  await twins.nth(1).click()
  await expect(twins.nth(1)).toHaveClass(/main/)
  await expect(twins.nth(0)).toHaveClass(/ on/)
  await expect(twins.nth(0)).not.toHaveClass(/main/)
})

test('고른 도면을 지워도 무엇을 골랐는지 남는다', async ({ page }) => {
  await load(page, 'P01_A', 'P01_B')
  await page.getByRole('link', { name: 'P01_B.pdf' }).click()
  await page.getByRole('button', { name: '비교 대상으로 고르기' }).click()
  await expect(page.locator('.title .tag')).toHaveText('비교 대상')
  await page.locator('.pairview h2 a').last().click()
  await page.getByRole('button', { name: '도면 삭제' }).click()
  await page.getByRole('button', { name: '삭제', exact: true }).click()
  await expect(page.getByRole('heading', { name: '도면분석 대시보드' })).toBeVisible()
  await page.goto('#/candidates')
  await page.getByRole('link', { name: 'P01_A.pdf' }).click()
  await expect(group(page, '지금 비교할 수 없는 도면 1장')).toContainText('P01_B.pdf (비교 대상)')
})
