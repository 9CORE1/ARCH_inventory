import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const DIR = new URL('../../public/samples/', import.meta.url).pathname
const samples = JSON.parse(readFileSync(`${DIR}manifest.json`, 'utf8')) as { file: string; name: string }[]
const badge = (page: Page) => page.locator('.title .badge'),
  editor = (page: Page) => page.locator('.editing')
const openSample = async (page: Page, n: number, name = samples[n]!.name) => {
  await page.goto('#/add')
  await page
    .locator('input[type=file]')
    .setInputFiles({ name, mimeType: 'application/octet-stream', buffer: readFileSync(DIR + samples[n]!.file) })
  await expect(page.locator('.recent .badge:not(.queued)')).toHaveCount(1, { timeout: 30_000 })
  await page.locator('.recent a').click()
  await expect(page.locator('.viewer canvas')).toBeVisible()
}
const confirmAll = async (page: Page) => {
  await page.locator('.values .value').first().click()
  while (await editor(page).count()) {
    const before = await page.locator('.reading [role=status]').first().innerText()
    await editor(page).getByLabel('값', { exact: true }).press('Enter')
    await expect(page.locator('.reading [role=status]').first()).not.toHaveText(before)
  }
}

test('도면 1장을 의뢰 가능 상태까지 처리하고, 새로고침 뒤에도 유지된다', async ({ page }) => {
  await openSample(page, 0)
  await expect(badge(page)).toHaveText('값 확인 필요')
  await page.locator('.values .value').first().click()
  await expect(page.locator('.mark.on')).toHaveCount(1)
  await expect(page.locator('.snippet')).toBeVisible()
  await page.screenshot({ path: 'test-results/reading.png' })
  await confirmAll(page)
  await expect(badge(page)).toHaveText('판별 의뢰 가능')
  await expect(page.getByText('확인할 값을 모두 처리했습니다.')).toBeVisible()
  await page.screenshot({ path: 'test-results/ready.png', fullPage: true })
  await page.reload()
  await expect(badge(page)).toHaveText('판별 의뢰 가능')
  await page.getByText(/^확정한 값/).click()
  await page.locator('details').filter({ hasText: '확정한 값' }).locator('.value').first().click()
  await page.getByRole('button', { name: '확정 취소' }).click()
  await expect(badge(page)).toHaveText('값 확인 필요')
})

test('스캔 도면: 값을 고치면 AI가 읽은 값이 이력에 남고, 도면의 상자를 눌러 값을 찾는다', async ({ page }) => {
  await openSample(page, 4)
  await expect(page.locator('.mark').first()).toBeVisible()
  await page.locator('.mark[title^="도번"]').click()
  await expect(editor(page).getByLabel('항목')).toHaveValue('drawingNo')
  await expect(editor(page).getByLabel('값', { exact: true })).toHaveValue('A-1014')
  await editor(page).getByLabel('값', { exact: true }).fill('A-1014-1')
  await editor(page).getByRole('button', { name: '확정' }).click()
  await page.getByText(/^처리 이력/).click()
  await expect(page.locator('.history')).toContainText('도번 확정: A-1014-1 (AI가 읽은 값: A-1014)')
  await page.screenshot({ path: 'test-results/scan.png' })
})

test('재질을 제외하면 보완 필요, 도면에 표시해 추가하면 해소된다', async ({ page }) => {
  await openSample(page, 1)
  await page.locator('.mark[title^="재질"]').click()
  await editor(page).getByRole('button', { name: '도면 값 아님' }).click()
  await expect(badge(page)).toHaveText('보완 필요')
  await expect(page.getByText('재질 없음')).toBeVisible()
  await page.getByRole('button', { name: '빠진 값 추가' }).click()
  const box = (await page.locator('.boxtool').boundingBox())!
  await page.mouse.move(box.x + box.width * 0.84, box.y + box.height * 0.88)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.91, { steps: 4 })
  await page.mouse.up()
  await page.getByRole('combobox', { name: '항목' }).last().selectOption('material')
  await page.getByLabel('추가할 값').fill('S45C')
  await page.getByRole('button', { name: '추가', exact: true }).click()
  await expect(badge(page)).toHaveText('값 확인 필요')
  await expect(page.locator('.mark.confirmed[title="재질 S45C"]')).toHaveCount(1)
})

test('파일명과 도번이 다르면 알리고, 이유를 남기면 넘어간다', async ({ page }) => {
  await openSample(page, 0, 'B-20077 다른 도면.pdf')
  await expect(badge(page)).toHaveText('보완 필요')
  await expect(page.getByText('파일명·도번 불일치')).toBeVisible()
  await page.getByRole('button', { name: '확인 처리' }).click()
  await page.getByLabel('문제가 없다고 본 이유').fill('발주처 관리 번호임')
  await page.getByRole('button', { name: '저장' }).click()
  await expect(badge(page)).toHaveText('값 확인 필요')
})

test('회전된 도면은 방향을 고친 뒤 자동으로 읽고, 상자가 바로 선 화면에 맞는다', async ({ page }) => {
  await openSample(page, 7)
  await expect(page.getByText('자동으로 읽지 않습니다')).toBeVisible()
  await page.getByRole('button', { name: '제안대로 회전' }).click()
  await expect(badge(page)).toHaveText('값 확인 필요', { timeout: 30_000 })
  await expect(page.locator('.viewer canvas')).toBeVisible()
  const mark = (await page.locator('.mark[title^="도번"]').boundingBox())!,
    paper = (await page.locator('.paper').boundingBox())!
  expect((mark.x - paper.x) / paper.width).toBeGreaterThan(0.7)
  expect((mark.y - paper.y) / paper.height).toBeGreaterThan(0.8)
  expect(mark.width).toBeGreaterThan(mark.height)
  await page.screenshot({ path: 'test-results/rotated-read.png' })
})

test('판독 모델을 받지 못하면 실패로 알리고, 다시 시도할 수 있다', async ({ page }) => {
  await page.route('**/models/det.onnx', r => r.abort())
  await openSample(page, 4)
  await expect(badge(page)).toHaveText('보완 필요')
  await expect(page.getByText('AI 판독 실패', { exact: true }).first()).toBeVisible()
  await page.unroute('**/models/det.onnx')
  await page.getByRole('button', { name: '다시 판독' }).click()
  await expect(badge(page)).toHaveText('값 확인 필요', { timeout: 30_000 })
})

test('글자와 선이 섞인 PDF: 선으로 저장된 치수도 읽는다', async ({ page }) => {
  await page.goto('#/add')
  await page
    .locator('input[type=file]')
    .setInputFiles(new URL('../fixtures/mixed-outline.pdf', import.meta.url).pathname)
  await expect(page.locator('.recent .badge')).toHaveText('값 확인 필요', { timeout: 30_000 })
  await page.locator('.recent a').click()
  await expect(page.locator('.mark[title="구멍 6-Ø14"]')).toHaveCount(1)
  await expect(page.locator('.mark[title="치수 Ø120"]')).toHaveCount(1)
  await expect(page.locator('.mark[title*="CONTROLLED COPY"]')).toHaveCount(1)
})

test('확정한 값이 있는 도면을 돌리면 값을 지우지 않고 다시 판독하라고 알린다', async ({ page }) => {
  await openSample(page, 0)
  await page.locator('.values .value').first().click()
  await editor(page).getByRole('button', { name: '확정' }).click()
  await expect(page.getByText(/^확인 1\/\d+$/)).toBeVisible()
  await page.getByRole('button', { name: '오른쪽으로' }).click()
  await expect(page.getByText('판독 뒤 방향 변경')).toBeVisible()
  await expect(page.getByText(/^확인 1\/\d+$/)).toBeVisible()
})
