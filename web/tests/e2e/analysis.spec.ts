import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const DIR = new URL('../../public/samples/', import.meta.url).pathname
const samples = JSON.parse(readFileSync(`${DIR}manifest.json`, 'utf8')) as { file: string; name: string }[]
const panel = (page: Page) => page.locator('.analysis'),
  row = (page: Page, name: string) =>
    panel(page)
      .locator('.results dl > div')
      .filter({ has: page.locator('dt', { hasText: new RegExp(`^${name}$`) }) })
const openSample = async (page: Page, n: number) => {
  await page.goto('#/add')
  await page.locator('input[type=file]').setInputFiles({
    name: samples[n]!.name,
    mimeType: 'application/octet-stream',
    buffer: readFileSync(DIR + samples[n]!.file),
  })
  await expect(page.locator('.recent .badge:not(.queued)')).toHaveCount(1, { timeout: 30_000 })
  await page.locator('.recent a').click()
  await expect(page.locator('.viewer canvas')).toBeVisible()
}
const confirmAll = async (page: Page) => {
  const editor = page.locator('.editing'),
    status = page.locator('.reading [role=status]').first()
  await page.locator('.reading .value').first().click()
  while (await editor.count()) {
    const before = await status.innerText()
    await editor.getByLabel('값', { exact: true }).press('Enter')
    await expect(status).not.toHaveText(before)
  }
}

test('부품 종류를 정하고 역할을 적용하면 계산과 추정이 나오고, 새로고침 뒤에도 남는다', async ({ page }) => {
  await openSample(page, 0)
  await expect(panel(page).getByLabel('부품 종류')).toHaveValue('flange')
  await panel(page).getByRole('button', { name: '이 종류로 분석' }).click()
  await expect(row(page, '중량')).toContainText('필요한 것')
  await panel(page)
    .getByRole('button', { name: /^제안 \d+개 적용$/ })
    .click()
  await expect(row(page, '중량')).toContainText('확정')
  await confirmAll(page)
  await expect(row(page, '중량')).toContainText(/약 [\d.]+ kg/)
  await expect(row(page, '허용 한계 치수')).toContainText('ISO 286')
  await expect(row(page, '구멍 간격')).toContainText('등간격')
  await page.reload()
  await expect(row(page, '중량')).toContainText(/약 [\d.]+ kg/)
  await panel(page).screenshot({ path: 'test-results/analysis.png' })
  await panel(page)
    .getByText(/^치수 역할/)
    .click()
  const role = panel(page).locator('.roles select').first()
  await role.focus()
  await role.selectOption('none')
  await expect(row(page, '중량')).toContainText('필요한 것')
  await expect(page.locator('.mark.on')).toHaveCount(1)
})

test('항목을 끄면 결과에서 빠지고, 종류의 기본 항목으로 저장된다', async ({ page }) => {
  await openSample(page, 0)
  await panel(page).getByRole('button', { name: '이 종류로 분석' }).click()
  await panel(page)
    .getByText(/^분석할 항목/)
    .click()
  await panel(page).getByLabel('소재 크기').click()
  await expect(row(page, '소재 크기')).toHaveCount(0)
  await panel(page).getByLabel('표면거칠기').click()
  await expect(row(page, '표면거칠기')).toHaveCount(1)
  await panel(page).getByRole('button', { name: '이 종류의 기본 항목으로 저장' }).click()
  await expect(panel(page).getByText(/다음부터 플랜지·허브 도면은/)).toBeVisible()
  await page.goto('#/settings')
  await expect(page.getByLabel('플랜지·허브: 소재 크기')).not.toBeChecked()
  await expect(page.getByLabel('플랜지·허브: 표면거칠기')).toBeChecked()
  await page.getByLabel('판재: 중량').uncheck()
  await page.getByLabel('소재 지름 여유').fill('3')
  await page.getByRole('button', { name: '분석 기본값 저장' }).click()
  await expect(page.getByText('저장했습니다. 항목은')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('판재: 중량')).not.toBeChecked()
  await expect(page.getByLabel('소재 지름 여유')).toHaveValue('3')
  await page.screenshot({ path: 'test-results/profiles.png', fullPage: true })
})

test('종류를 바꿨다 돌아와도 항목과 역할이 남고, 적용 뒤에도 역할 목록이 열려 있다', async ({ page }) => {
  await openSample(page, 0)
  await panel(page).getByRole('button', { name: '이 종류로 분석' }).click()
  await panel(page)
    .getByRole('button', { name: /^제안 \d+개 적용$/ })
    .click()
  await expect(panel(page).getByText(/^역할 \d+개를 적용했습니다/)).toBeFocused()
  await expect(panel(page).locator('.roles select').first()).toBeVisible()
  const roles = await panel(page)
    .getByText(/^치수 역할/)
    .innerText()
  await panel(page)
    .getByText(/^분석할 항목/)
    .click()
  await panel(page).getByLabel('소재 크기').click()
  await expect(row(page, '소재 크기')).toHaveCount(0)
  await panel(page).getByLabel('부품 종류').selectOption('plate')
  await expect(row(page, '소재 크기')).toHaveCount(1)
  await panel(page).getByLabel('부품 종류').selectOption('flange')
  await expect(row(page, '소재 크기')).toHaveCount(0)
  await expect(panel(page).getByText(/^치수 역할/)).toHaveText(roles)
})

test('한쪽 설정을 저장해도 다른 쪽에 적다 만 값은 저장되지 않는다', async ({ page }) => {
  await page.goto('#/settings')
  await page.getByLabel('소재 길이 여유').fill('9')
  await page.getByLabel('기울기: 보완 기준').fill('3')
  await page.getByRole('button', { name: '기준 저장', exact: true }).click()
  await expect(page.getByText('저장했습니다. 모든 도면')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('기울기: 보완 기준')).toHaveValue('3')
  await expect(page.getByLabel('소재 길이 여유')).toHaveValue('5')
})

test('역할만 정한 도면도 다시 판독하기 전에 물어본다', async ({ page }) => {
  await openSample(page, 0)
  await panel(page).getByRole('button', { name: '이 종류로 분석' }).click()
  await panel(page)
    .getByRole('button', { name: /^제안 \d+개 적용$/ })
    .click()
  await expect(panel(page).getByRole('button', { name: /^제안/ })).toHaveCount(0)
  await page.getByRole('button', { name: '다시 판독' }).click()
  await expect(page.getByRole('dialog')).toContainText('치수 역할')
})
