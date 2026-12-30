import { expect, test } from '@playwright/test'

test('HTTP 주소로 열어도 빈 화면이 되지 않고 접속 방법을 알린다', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'isSecureContext', { value: false })
    Reflect.deleteProperty(Crypto.prototype, 'randomUUID')
  })
  await page.goto('#/')
  await expect(page.getByText('이 주소에서는 파일을 등록할 수 없습니다')).toBeVisible()
})

for (const [name, saved] of [
  ['null', 'null'],
  ['깨진 글자', '{'],
  [
    '다른 형식',
    '{"a":{"hash":"#/catalog","from":null,"y":0,"guide":0,"kept":{"catalog.by":"없음","catalog.query":3}}}',
  ],
] as const)
  test(`저장된 방문 기록이 잘못돼도(${name}) 화면이 열린다`, async ({ page }) => {
    await page.addInitScript(text => {
      history.replaceState({ visit: 'a' }, '')
      sessionStorage.setItem('drawing-precheck-visits', text)
    }, saved)
    await page.goto('#/add')
    await page.locator('input[type=file]').setInputFiles('public/samples/02-text-b.pdf')
    await expect(page.locator('.recent .badge')).not.toHaveClass(/queued/)
    await page.goto('#/catalog')
    await page.reload()
    await expect(page.getByRole('heading', { name: '정리 목록' })).toBeVisible()
    await expect(page.getByRole('button', { name: '분류별' })).toHaveAttribute('aria-pressed', 'true')
  })

test('HTTP 주소에서도 새 분류와 설비를 만들 수 있다', async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(Crypto.prototype, 'randomUUID'))
  await page.goto('#/catalog')
  const add = page.getByRole('button', { name: '새 분류' })
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  if (!(await add.isVisible())) await page.getByText(/^분류 목록/).click()
  await add.click()
  await page.getByLabel('분류 이름').fill('시험 분류')
  await page.getByRole('button', { name: '분류 추가' }).click()
  await expect(page.getByRole('button', { name: '시험 분류 고치기' })).toBeVisible()
  await page.goto('#/maintenance')
  await page.getByLabel('설비 이름').fill('압축기 C-1')
  await page.getByRole('button', { name: '등록', exact: true }).click()
  await expect(page.getByRole('link', { name: '압축기 C-1' })).toBeVisible()
})
