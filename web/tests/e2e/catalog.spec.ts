import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const DATA = new URL('../../../sample-data/basic/pdf/', import.meta.url).pathname
const load = async (page: Page, ...names: string[]) => {
  await page.goto('#/add')
  await page.locator('input[type=file]').setInputFiles(names.map(n => `${DATA}${n}.pdf`))
  await expect(page.locator('.recent .badge:not(.queued)')).toHaveCount(names.length, { timeout: 40_000 })
  await page.goto('#/catalog')
}
const pending = (page: Page) => page.locator('.pending'),
  list = (page: Page) => page.locator('.catalog')

test('제안을 보고 고른 도면만 분류하고, 묶어 보고, CSV로 내려받는다', async ({ page }) => {
  await load(page, 'P01_A', 'P04_A', 'P07_A')
  await expect(pending(page).getByRole('heading')).toHaveText('확인할 분류 3장')
  await expect(pending(page)).toContainText("품명의 '허브'")
  const save = pending(page).getByRole('button', { name: /분류 확정/ })
  await expect(save).toBeDisabled()
  await pending(page).getByLabel('P01_A.pdf 고르기').check()
  await pending(page).getByLabel('P04_A.pdf 분류').selectOption('기어·풀리')
  await expect(pending(page)).toContainText('직접 고름')
  await page.screenshot({ path: 'test-results/catalog.png', fullPage: true })
  await expect(save).toHaveText('고른 2장 분류 확정')
  await save.click()
  await expect(pending(page)).toContainText('2장의 분류를 확정했습니다')
  await expect(pending(page).getByRole('heading')).toHaveText('확인할 분류 1장')
  await page.reload()
  await expect(list(page).locator('summary')).toHaveText(['플랜지·허브 1장', '기어·풀리 1장', '분류 필요 1장'])
  await page.getByRole('button', { name: '재질별' }).click()
  await expect(list(page).locator('summary')).toHaveText(['재질 확인 필요 3장'])
  await page.getByLabel('도면 찾기').fill('기어')
  await expect(list(page).locator('tbody tr')).toHaveCount(1)
  const wait = page.waitForEvent('download')
  await page.getByRole('button', { name: 'CSV 내려받기' }).click()
  const csv = readFileSync((await (await wait).path())!, 'utf8')
  expect(csv).toContain('"P04_A.pdf","기어·풀리","확정"')
  expect(csv).not.toContain('P01_A')
})

test('도면 화면에서 분류를 정하고 풀며, 쓰는 분류는 지울 수 없다', async ({ page }) => {
  await load(page, 'P01_A')
  await list(page).getByRole('link', { name: 'P01_A.pdf' }).click()
  const panel = page.locator('.category')
  await expect(panel).toContainText('제안: 플랜지·허브')
  await panel.getByRole('button', { name: '분류 확정' }).click()
  await expect(panel.locator('.tag')).toHaveText('플랜지·허브')
  await panel.getByRole('link', { name: '전체 보기' }).click()
  await expect(page.getByRole('button', { name: '플랜지·허브 지우기' })).toBeDisabled()
  await list(page).getByRole('link', { name: 'P01_A.pdf' }).click()
  await panel.getByRole('button', { name: '분류 해제' }).click()
  await expect(panel.locator('.tag')).toHaveText('분류 필요')
  await page.getByText(/^처리 이력/).click()
  await expect(page.locator('.history')).toContainText('분류 해제: 플랜지·허브')
})

test('새 분류를 만들면 바로 제안에 쓰고, 이름을 바꿔도 도면의 분류가 이어지며, 설정 저장이 분류를 지우지 않는다', async ({
  page,
}) => {
  await load(page, 'P01_A')
  const box = page.locator('.categories')
  await box.getByRole('button', { name: '새 분류' }).click()
  await box.getByLabel('분류 이름').fill('회사 허브')
  await box.getByLabel(/낱말/).fill('허브')
  await box.getByRole('button', { name: '분류 추가' }).click()
  await expect(box.getByRole('alert')).toContainText('이미')
  await box.getByLabel(/낱말/).fill('플랜지 허브')
  await box.getByRole('button', { name: '분류 추가' }).click()
  await expect(pending(page)).toContainText("품명의 '플랜지 허브'")
  await pending(page).getByLabel('P01_A.pdf 고르기').check()
  await pending(page)
    .getByRole('button', { name: /분류 확정/ })
    .click()
  await box.getByRole('button', { name: '회사 허브 고치기' }).click()
  await box.getByLabel('분류 이름').fill('A사 허브')
  await box.getByRole('button', { name: '저장' }).click()
  await expect(list(page).locator('summary')).toHaveText(['A사 허브 1장'])
  await page.goto('#/settings')
  await page.getByRole('button', { name: '초기값으로 채우기' }).click()
  await page.getByRole('button', { name: '기준 저장' }).click()
  await expect(page.getByText('저장했습니다.')).toBeVisible()
  await page.goto('#/catalog')
  await expect(list(page).locator('summary')).toHaveText(['A사 허브 1장'])
})

test('체크한 뒤 제안이 바뀌면 체크를 풀고 알리며, 보지 않은 분류를 저장하지 않는다', async ({ page }) => {
  await load(page, 'P01_A', 'P04_A')
  await pending(page).getByLabel('P01_A.pdf 고르기').check()
  await expect(pending(page).getByRole('button', { name: '고른 1장 분류 확정' })).toBeEnabled()
  const box = page.locator('.categories'),
    edit = async (name: string, words: string) => {
      await box.getByRole('button', { name: `${name} 고치기` }).click()
      await box.getByLabel(/낱말/).fill(words)
      await box.getByRole('button', { name: '저장' }).click()
      await expect(box.getByLabel(/낱말/)).toHaveCount(0)
    }
  await edit('플랜지·허브', '플랜지')
  await edit('기어·풀리', '기어, 허브')
  await expect(pending(page).getByRole('alert')).toContainText('P01_A.pdf')
  await expect(pending(page).getByLabel('P01_A.pdf 고르기')).not.toBeChecked()
  await expect(pending(page).getByRole('button', { name: '고른 0장 분류 확정' })).toBeDisabled()
})

test('다른 탭에서 먼저 정한 분류를 덮지 않고, 한 줄만 저장해도 다른 줄에서 고른 값이 남는다', async ({
  page,
  context,
}) => {
  await load(page, 'P01_A', 'P04_A')
  await pending(page).getByLabel('P04_A.pdf 분류').selectOption('스프링')
  await pending(page).getByLabel('P04_A.pdf 고르기').uncheck()
  await pending(page).getByLabel('P01_A.pdf 고르기').check()
  await pending(page)
    .getByRole('button', { name: /분류 확정/ })
    .dblclick()
  await expect(pending(page)).toContainText('1장의 분류를 확정했습니다')
  await expect(pending(page).getByRole('alert')).toHaveCount(0)
  await expect(pending(page).getByLabel('P04_A.pdf 분류')).toHaveValue('spring')
  await pending(page).getByLabel('P04_A.pdf 고르기').check()
  const other = await context.newPage()
  await other.goto('#/catalog')
  await pending(other).getByLabel('P04_A.pdf 고르기').check()
  await pending(other)
    .getByRole('button', { name: /분류 확정/ })
    .click()
  await expect(pending(page)).toContainText('모든 도면의 분류를 정했습니다')
  await expect(list(page).locator('summary')).toHaveText(['플랜지·허브 1장', '축·핀 1장'])
})
