import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const DIR = new URL('../../public/samples/', import.meta.url).pathname
const samples = JSON.parse(readFileSync(`${DIR}manifest.json`, 'utf8')) as {
  file: string
  name: string
  expect: string
}[]
const LABELS: Record<string, string> = {
  passed: '값 확인 필요',
  fix: '보완 필요',
  resupply: '원본 재요청',
  duplicate: '중복 확인',
}
const file = (n: number) => ({
  name: samples[n]!.name,
  mimeType: 'application/octet-stream',
  buffer: readFileSync(DIR + samples[n]!.file),
})
const fixture = (name: string) => new URL(`../fixtures/${name}`, import.meta.url).pathname
const row = (page: Page, name: string) =>
  page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) })
const upload = async (page: Page, ...n: number[]) => {
  await page.goto('#/add')
  await page.locator('input[type=file]').setInputFiles(n.map(file))
}
const open = async (page: Page, n: number) => {
  await page.goto('#/')
  await row(page, samples[n]!.name).getByRole('link').click()
}

test('샘플 12장을 예상한 등급으로 나누고 외부로 연결하지 않는다', async ({ page, baseURL }) => {
  const outside: string[] = [],
    errors: string[] = []
  page.on('request', r => {
    if (/^(https?|wss?):/.test(r.url()) && !r.url().startsWith(baseURL!)) outside.push(r.url())
  })
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', e => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: '샘플 도면 불러오기' }).click()
  await expect(page.getByRole('row')).toHaveCount(13)
  await expect(page.locator('td .badge.queued')).toHaveCount(0, { timeout: 40_000 })
  const actual = await Promise.all(
    samples.map(async s => [s.name, await row(page, s.name).locator('.badge').innerText()]),
  )
  expect(actual).toEqual(samples.map(s => [s.name, LABELS[s.expect]]))
  expect(outside).toEqual([])
  expect(errors).toEqual([])
  await page.screenshot({ path: 'test-results/home.png', fullPage: true })
})

test('회전 의심 도면을 제안대로 돌리면 통과하고, 새로고침 뒤에도 유지된다', async ({ page }) => {
  await upload(page, 7)
  await expect(page.locator('.recent .badge')).toHaveText('보완 필요')
  await open(page, 7)
  await expect(page.locator('canvas')).toBeVisible()
  await page.screenshot({ path: 'test-results/rotated.png' })
  await page.getByRole('button', { name: '제안대로 회전' }).click()
  await expect(page.locator('.title .badge')).toHaveText('값 확인 필요')
  await page.reload()
  await expect(page.locator('.title .badge')).toHaveText('값 확인 필요')
  await expect.poll(() => page.locator('canvas').evaluate((c: HTMLCanvasElement) => c.width > c.height)).toBe(true)
})

test('잘린 도면: 위치와 재요청 문구를 보여 주고, 이유를 남기면 확인 처리된다', async ({ page }) => {
  await upload(page, 8)
  await expect(page.locator('.recent .badge')).toHaveText('원본 재요청')
  await open(page, 8)
  await expect(page.locator('.crop.right')).toBeVisible()
  await expect(page.getByLabel('재요청 문구')).toHaveValue(/오른쪽 테두리/)
  await page.screenshot({ path: 'test-results/cropped.png', fullPage: true })
  await page.getByRole('button', { name: '확인 처리' }).click()
  await page.getByLabel('문제가 없다고 본 이유').fill('발주처 양식임')
  await page.getByRole('button', { name: '저장' }).click()
  // 표제란이 잘려 나간 도면이므로, 잘림을 넘기더라도 판독 뒤에는 빠진 값이 드러나야 한다.
  await expect(page.locator('.title .badge')).toHaveText('보완 필요', { timeout: 20_000 })
  await expect(page.locator('.issues').first()).toContainText('없음')
  await expect(page.locator('.history')).toContainText('발주처 양식임')
})

test('암호 파일은 확인 처리할 수 없고, 다른 형식은 등록을 막는다', async ({ page }) => {
  await upload(page, 9)
  await open(page, 9)
  await expect(page.getByText('암호가 걸려 있어 열 수 없습니다.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '확인 처리' })).toHaveCount(0)
  await page.goto('#/add')
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: '가짜.pdf', mimeType: 'application/pdf', buffer: Buffer.from('<html>') })
  await expect(page.getByRole('alert')).toContainText('가짜.pdf')
})

test('백업, 전체 삭제, 복원', async ({ page }) => {
  await upload(page, 0, 2)
  await expect(page.locator('.recent .badge.duplicate')).toBeVisible()
  await page.goto('#/settings')
  const saving = page.waitForEvent('download')
  await page.getByRole('button', { name: '백업 파일 내려받기' }).click()
  const path = await (await saving).path()
  await page.getByRole('button', { name: '모든 도면 지우기' }).click()
  await page.getByRole('button', { name: '모두 지우기' }).click()
  await page.goto('#/')
  await expect(page.getByRole('heading', { name: /전문 솔루션에 넣기 전에/ })).toBeVisible()
  await page.goto('#/settings')
  await page.locator('input[type=file]').setInputFiles(path)
  await page.getByRole('button', { name: '복원', exact: true }).click()
  await expect(page.getByText('도면 2장을 되돌렸습니다')).toBeVisible()
  await page.goto('#/')
  await expect(page.getByRole('row')).toHaveCount(3)
})

test('기준을 바꾸면 기존 도면의 결과가 바로 바뀐다', async ({ page }) => {
  await upload(page, 4)
  await expect(page.locator('.recent .badge')).toHaveText('값 확인 필요')
  await page.goto('#/settings')
  await page.getByLabel('스캔 해상도: 보완 기준').fill('200')
  await page.getByRole('button', { name: '기준 저장' }).click()
  await expect(page.getByText('저장했습니다')).toBeVisible()
  await page.goto('#/')
  await expect(row(page, samples[4]!.name).locator('.badge')).toHaveText('보완 필요')
})

test('여러 쪽 PDF: 쪽마다 점검하고 해당 쪽에서 고친다', async ({ page }) => {
  await page.goto('#/add')
  await page.locator('input[type=file]').setInputFiles(fixture('multipage.pdf'))
  await expect(page.locator('.recent .badge')).toHaveText('원본 재요청')
  await page.locator('.recent a').click()
  const item = (name: string) => page.locator('.issues li').filter({ has: page.getByText(name, { exact: true }) })
  await expect(item('잘림 의심')).toHaveCount(1)
  await expect(item('회전 의심')).toHaveCount(1)
  await item('회전 의심').getByRole('button', { name: '2쪽 보기' }).click()
  await expect(page.getByRole('button', { name: '2쪽', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await item('회전 의심').getByRole('button', { name: '제안대로 회전' }).click()
  await expect(item('회전 의심')).toHaveCount(0)
  await item('잘림 의심').getByRole('button', { name: '3쪽 보기' }).click()
  await expect(page.locator('.crop.right')).toBeVisible()
})

test('조각난 저해상도 스캔은 재요청, 1×1 배경이 깔린 선 도면은 통과', async ({ page }) => {
  await page.goto('#/add')
  await page
    .locator('input[type=file]')
    .setInputFiles([fixture('strips-lowres.pdf'), fixture('vector-with-background.pdf')])
  await expect(page.locator('.recent li').filter({ hasText: 'strips' }).locator('.badge')).toHaveText('원본 재요청')
  await expect(page.locator('.recent li').filter({ hasText: 'vector' }).locator('.badge')).toHaveText('값 확인 필요')
})

test('도면을 해석하는 워커에서도 외부 연결이 차단된다', async ({ page }) => {
  await page.addInitScript(() => {
    Worker.prototype.terminate = () => undefined
  }) // 시험하는 동안 워커를 살려 둔다
  const results: Promise<string>[] = [],
    urls: string[] = []
  page.on('worker', w => {
    urls.push(w.url())
    results.push(
      w
        .evaluate(
          () =>
            new Promise<string>(done => {
              self.addEventListener('securitypolicyviolation', e =>
                done((e as SecurityPolicyViolationEvent).effectiveDirective),
              )
              fetch('https://example.com/').then(
                () => done('연결됨'),
                () => setTimeout(() => done('차단 아님'), 500),
              )
            }),
        )
        .catch((e: Error) => `오류: ${e.message}`),
    )
  })
  await upload(page, 4, 7)
  await expect(page.locator('.recent .badge:not(.queued)')).toHaveCount(2, { timeout: 30_000 })
  expect(urls.length).toBeGreaterThan(0)
  expect(urls.filter(u => !u.startsWith('blob:'))).toEqual([])
  expect(new Set(await Promise.all(results))).toEqual(new Set(['connect-src']))
})
