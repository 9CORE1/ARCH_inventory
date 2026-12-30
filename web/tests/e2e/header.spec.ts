import { expect, test } from '@playwright/test'

test('머리글에 로고와 메뉴가 보이고, 지금 연 메뉴가 표시된다', async ({ page }) => {
  await page.goto('#/')
  const header = page.getByRole('banner'),
    logo = header.locator('.brand img')
  await expect(logo).toBeVisible()
  expect(await logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  const icon = await page.locator('link[rel=icon]').getAttribute('href')
  expect((await page.request.get(new URL(icon!, page.url()).href)).headers()['content-type']).toContain('image/png')
  await expect(header.locator('[aria-current]')).toHaveText(/^대시보드/)
  await header.getByRole('link', { name: '설정' }).click()
  await expect(page.getByRole('heading', { name: '설정', level: 1 })).toBeVisible()
  await expect(header.locator('[aria-current]')).toHaveText('설정')
})

test('좁은 화면에서도 메뉴가 옆으로 넘치지 않고, 머리글이 내용을 가리지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('#/')
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  // 흐름 줄은 옆으로 밀어 보므로, 단계마다 밀어서 볼 수 있는지 확인한다.
  for (const link of await page.getByRole('banner').getByRole('link').all()) {
    await link.scrollIntoViewIfNeeded()
    await expect(link).toBeInViewport({ ratio: 0.9 })
  }
  const [header, title] = await Promise.all([
    page.getByRole('banner').boundingBox(),
    page.getByRole('heading', { level: 1 }).first().boundingBox(),
  ])
  expect(title!.y).toBeGreaterThanOrEqual(header!.y + header!.height)
})

test('고정된 머리글이 있어도 도면의 표제란까지 첫 화면에 보인다', async ({ page }) => {
  await page.goto('#/add')
  await page.locator('input[type=file]').setInputFiles('public/samples/02-text-b.pdf')
  await expect(page.locator('.recent .badge')).not.toHaveClass(/queued/)
  await page.goto('#/')
  await page.getByRole('link', { name: '02-text-b.pdf' }).click()
  const paper = page.locator('.paper')
  await expect(paper.locator('canvas')).toBeVisible()
  await expect
    .poll(async () => {
      const b = await paper.boundingBox()
      return b && b.height > 400 ? b.y + b.height : Infinity
    })
    .toBeLessThanOrEqual(900)
  // 오른쪽 값 목록을 내려도 도면은 머리글 바로 아래에 남아 있어야 한다.
  await page.evaluate(() => scrollTo(0, 700))
  const [header, viewer] = await Promise.all([
    page.getByRole('banner').boundingBox(),
    page.locator('.viewer').boundingBox(),
  ])
  expect(viewer!.y).toBeGreaterThanOrEqual(header!.y + header!.height)
  await expect(page.locator('.viewer')).toBeInViewport({ ratio: 1 })
})

test('여러 너비에서 고정된 머리글이 비워 둔 높이(--top)를 넘지 않는다', async ({ page }) => {
  await page.goto('#/')
  for (const width of [320, 390, 721, 801, 961, 1360]) {
    await page.setViewportSize({ width, height: 900 })
    const { header, top, scroll } = await page.evaluate(() => ({
      header: document.querySelector('header')!.offsetHeight,
      top: parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop),
      scroll: document.documentElement.scrollWidth,
    }))
    expect(header, `${width}px 머리글 높이`).toBeLessThanOrEqual(top)
    expect(scroll, `${width}px 가로 넘침`).toBeLessThanOrEqual(width)
  }
  await page.setViewportSize({ width: 667, height: 375 })
  await expect(page.getByRole('banner')).toHaveCSS('position', 'static')
})
