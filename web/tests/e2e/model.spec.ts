import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const DIR = new URL('../../public/samples/', import.meta.url).pathname
const samples = JSON.parse(readFileSync(`${DIR}manifest.json`, 'utf8')) as { file: string; name: string }[]
const model = (page: Page) => page.locator('.model'),
  canvas = (page: Page) => model(page).locator('canvas')
const open = async (page: Page) => {
  await page.goto('#/add')
  await page.locator('input[type=file]').setInputFiles({
    name: samples[0]!.name,
    mimeType: 'application/octet-stream',
    buffer: readFileSync(DIR + samples[0]!.file),
  })
  await expect(page.locator('.recent .badge:not(.queued)')).toHaveCount(1, { timeout: 30_000 })
  await page.locator('.recent a').click()
  await expect(page.locator('.viewer canvas')).toBeVisible()
}
const fill = async (page: Page) => {
  await page.getByRole('button', { name: '이 종류로 분석' }).click()
  await page.getByRole('button', { name: /^제안 \d+개 적용$/ }).click()
  const editor = page.locator('.editing'),
    status = page.locator('.reading [role=status]').first()
  await page.locator('.reading .value').first().click()
  while (await editor.count()) {
    const before = await status.innerText()
    await editor.getByLabel('값', { exact: true }).press('Enter')
    await expect(status).not.toHaveText(before)
  }
}

test('값을 확정하면 3D 모양이 나오고, 돌리고 비춰 볼 수 있으며, 밖으로 보내는 것이 없다', async ({ page }) => {
  const outside: string[] = [],
    errors: string[] = []
  page.on('request', r => {
    if (!/^(?:http:\/\/127\.0\.0\.1:4179\/|blob:|data:)/.test(r.url())) outside.push(r.url())
  })
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', e => errors.push(e.message))
  await open(page)
  await expect(model(page)).toContainText('필요한 것: 부품 종류')
  await expect(canvas(page)).toHaveCount(0)
  await fill(page)
  await expect(canvas(page)).toBeVisible()
  await expect(model(page)).toContainText('제작이나 검사에 쓰지 마세요')
  await expect(model(page)).toContainText('가정한 것')
  await expect(model(page)).toContainText('그리지 않은 것')
  const button = (name: string) => model(page).getByRole('button', { name, exact: true })
  await expect(button('앞에서')).toBeEnabled()
  await model(page).screenshot({ path: 'test-results/model-oblique.png' })
  const shots = [await canvas(page).screenshot()],
    differs = async (act: () => Promise<unknown>) => {
      await act()
      const now = await canvas(page).screenshot()
      expect(now.equals(shots.at(-1)!)).toBe(false)
      shots.push(now)
    }
  await differs(() => button('앞에서').click())
  await model(page).screenshot({ path: 'test-results/model-front.png' })
  await differs(() => button('옆에서').click())
  await differs(() => button('왼쪽으로 돌리기').click())
  await differs(() => button('확대').click())
  await differs(() => button('속 비춰 보기').click())
  await expect(button('속 비춰 보기')).toHaveAttribute('aria-pressed', 'true')
  await model(page).screenshot({ path: 'test-results/model-through.png' })
  await differs(() => button('위에서 보기').click())
  await differs(() => button('오른쪽 부분 보기').click())
  await differs(async () => {
    await canvas(page).scrollIntoViewIfNeeded()
    const b = (await canvas(page).boundingBox())!
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width / 2 + 60, b.y + b.height / 2, { steps: 4 })
    await page.mouse.up()
  })
  await page.setViewportSize({ width: 390, height: 800 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(outside).toEqual([])
  expect(errors).toEqual([])
})

test('3D를 쓸 수 없는 브라우저에서는 이유를 알리고 나머지는 그대로 쓴다', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type.startsWith('webgl') ? null : (original as (...a: unknown[]) => unknown).call(this, type, ...rest)
    } as typeof original
  })
  await open(page)
  await fill(page)
  await expect(model(page).getByRole('alert')).toContainText('3D를 표시하지 못했습니다')
  await expect(page.locator('.analysis')).toContainText(/약 [\d.]+ kg/)
})

test('그래픽 연결이 끊기면 알리고, 다시 시도하면 돌아온다', async ({ page }) => {
  await open(page)
  await fill(page)
  await expect(model(page).getByRole('button', { name: '앞에서', exact: true })).toBeEnabled()
  await canvas(page).evaluate((c: HTMLCanvasElement) =>
    c.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext(),
  )
  await expect(model(page).getByRole('alert')).toContainText('끊겼습니다')
  await expect(canvas(page)).toHaveCount(0)
  await model(page).getByRole('button', { name: '다시 시도' }).click()
  await expect(canvas(page)).toBeVisible()
  await expect(model(page).getByRole('button', { name: '앞에서', exact: true })).toBeEnabled()
  await expect(model(page).getByRole('alert')).toHaveCount(0)
})

test('3D 파일을 받지 못하면 새로 고치라고 알린다', async ({ page }) => {
  await page.route('**/assets/scene-*.js', route => route.abort())
  await open(page)
  await fill(page)
  await expect(model(page).getByRole('alert')).toContainText('새로 고치세요')
})
