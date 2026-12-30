import { execFileSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'

const DATA = new URL('../../../sample-data/basic/pdf/', import.meta.url).pathname
const load = async (page: Page, ...names: string[]) => {
  await page.goto('#/add')
  await page.locator('input[type=file]').setInputFiles(names.map(n => `${DATA}${n}.pdf`))
  await expect(page.locator('.recent .badge:not(.queued)')).toHaveCount(names.length, { timeout: 40_000 })
}
const confirmAll = async (page: Page, name: string) => {
  await page.goto('#/')
  await page.getByRole('link', { name: `${name}.pdf` }).click()
  await expect(page.locator('.values').first()).toBeVisible()
  for (let i = 0; i < 60 && (await page.locator('.title .badge').textContent()) !== '판별 의뢰 가능'; i++) {
    const left = page.getByText(/^확인 \d+\/\d+$/),
      before = await left.textContent()
    if ((await page.locator('.editing').count()) === 0) await page.locator('.values .value').first().click()
    await page.locator('.editing').getByRole('button', { name: '확정', exact: true }).click()
    await expect(left).not.toHaveText(before!)
  }
  await expect(page.locator('.title .badge')).toHaveText('판별 의뢰 가능')
}
const choose = async (page: Page, a: string, b: string) => {
  await page.goto('#/candidates')
  await page.getByRole('link', { name: `${a}.pdf` }).click()
  await page.getByRole('link', { name: `${b}.pdf` }).click()
  await page.getByRole('button', { name: '비교 대상으로 고르기' }).click()
  await expect(page.locator('.title .tag')).toHaveText('비교 대상')
}

test('확인을 마친 도면과 비교 대상을 묶어 내려받고, 보고서가 혼자 열린다', async ({ page, context }) => {
  test.setTimeout(90_000)
  await load(page, 'P01_A', 'P01N_A')
  await page.goto('#/handoff')
  await expect(page.getByText('아직 내보낼 수 있는 도면이 없습니다')).toBeVisible()
  await confirmAll(page, 'P01_A')
  await choose(page, 'P01_A', 'P01N_A')
  await page.goto('#/handoff')
  await expect(page.getByText('비교 대상 P01N_A.pdf의 확인이 끝나지 않았습니다.')).toBeVisible()
  await confirmAll(page, 'P01N_A')
  await page.goto('#/handoff')
  await page.getByLabel('P01_A.pdf 고르기').check()
  await page.screenshot({ path: 'test-results/handoff.png', fullPage: true })
  await page.getByRole('button', { name: '전달 자료 내려받기 (1장)' }).click()
  await expect(page.getByRole('dialog')).toContainText('반출해도 되는 도면인지')
  const saving = page.waitForEvent('download')
  await page.getByRole('button', { name: '내려받기', exact: true }).click()
  const zip = await (await saving).path()
  await expect(page.getByRole('status')).toContainText('도면 2장, 비교 쌍 1개')
  expect(execFileSync('unzip', ['-t', zip]).toString()).toContain('No errors detected')
  const read = (name: string) =>
    execFileSync(
      'python3',
      [
        '-I',
        '-c',
        'import zipfile,sys;sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]))',
        zip,
        name,
      ],
      { maxBuffer: 1e8 },
    )
  const json = JSON.parse(read('handoff.json').toString())
  expect(json.pairs[0].criticalDifferences).toMatchObject([{ kind: 'hole', target: '6-Ø14', reference: '6-Ø12' }])
  expect(json.drawings.flatMap((d: { features: { confirmed: boolean }[] }) => d.features).length).toBeGreaterThan(10)
  expect(read('drawings/D001_P01_A.pdf').subarray(0, 5).toString()).toBe('%PDF-')
  const report = await context.newPage()
  await report.setContent(read('보고서.html').toString())
  await expect(report.getByRole('heading', { name: '중요 차이 1건' })).toBeVisible()
  await report.screenshot({ path: 'test-results/report.png' })
  await page.getByRole('link', { name: 'P01_A.pdf' }).click()
  await page.getByText(/^처리 이력/).click()
  await expect(page.locator('.history')).toContainText('전달 자료로 내보냄')
})

test('비교 대상을 지웠으면 막고, 선택을 지우면 내보낼 수 있다', async ({ page }) => {
  test.setTimeout(90_000)
  await load(page, 'P01_A', 'P01_B')
  await confirmAll(page, 'P01_A')
  await choose(page, 'P01_A', 'P01_B')
  await page.locator('.pairview h2 a').last().click()
  await page.getByRole('button', { name: '도면 삭제' }).click()
  await page.getByRole('button', { name: '삭제', exact: true }).click()
  await expect(page.getByRole('heading', { name: '도면분석 대시보드' })).toBeVisible()
  await page.goto('#/handoff')
  await expect(page.getByLabel('P01_A.pdf 고르기')).toHaveCount(0)
  await page.getByRole('button', { name: '지워진 도면 선택 지우기' }).click()
  await expect(page.getByLabel('P01_A.pdf 고르기')).toBeVisible()
})
