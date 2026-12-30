import { expect, test, type Page } from '@playwright/test'

const DATA = new URL('../../../sample-data/basic/pdf/', import.meta.url).pathname
const load = async (page: Page, ...names: string[]) => {
  await page.goto('#/add')
  await page.locator('input[type=file]').setInputFiles(names.map(n => `${DATA}${n}.pdf`))
  await expect(page.locator('.recent .badge:not(.queued)')).toHaveCount(names.length, { timeout: 40_000 })
}
/** 화면에서 하나씩 누르는 확인은 reading.spec이 시험하므로, 여기서는 저장소의 값을 확정으로 바꾼다. */
const confirmAll = async (page: Page) => {
  await page.evaluate(
    () =>
      new Promise<void>((ok, no) => {
        const q = indexedDB.open('drawing-precheck')
        q.onsuccess = () => {
          const tx = q.result.transaction('drawings', 'readwrite'),
            s = tx.objectStore('drawings'),
            g = s.getAll()
          g.onsuccess = () => {
            for (const r of g.result)
              s.put({
                ...r,
                reading: {
                  ...r.reading,
                  items: r.reading.items.map((i: { kind: string }) => ({
                    ...i,
                    status: i.kind === 'unread' ? 'ignored' : 'confirmed',
                  })),
                },
              })
          }
          tx.oncomplete = () => {
            q.result.close()
            ok()
          }
          tx.onerror = no
        }
      }),
  )
  await page.reload()
}
const compare = async (page: Page, a: string, b: string) => {
  await page.goto('#/candidates')
  await page.getByRole('link', { name: `${a}.pdf` }).click()
  await page.getByRole('link', { name: `${b}.pdf` }).click()
  await expect(page.getByRole('heading', { name: '동일품 판정' })).toBeVisible()
}
const panel = (page: Page) => page.locator('.verdict'),
  press = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true })

test('도번이 다른 두 도면을 동일품으로 확정하면 한 부품으로 묶이고, 취소하면 풀리며 이력이 남는다', async ({
  page,
}) => {
  await load(page, 'P01_A', 'P01_B')
  await compare(page, 'P01_A', 'P01_B')
  await expect(panel(page)).toContainText('값 확인이나 보완이 끝나지 않았습니다')
  await panel(page).getByLabel('판정한 이유').fill('형상과 치수가 같음')
  await expect(press(page, '동일품')).toBeDisabled()
  await confirmAll(page)
  await expect(panel(page)).toContainText('동일품 검토 가능')
  await panel(page).getByLabel('판정한 이유').fill('발주처만 다르고 형상과 치수가 같음')
  await expect(press(page, '동일품')).toBeDisabled()
  for (const box of await panel(page).getByRole('checkbox').all()) await box.check()
  await panel(page).screenshot({ path: 'test-results/verdict.png' })
  await press(page, '동일품').click()
  await expect(panel(page).getByText('판정을 저장했습니다: 동일품')).toBeFocused()
  await expect(panel(page).locator('.tag').first()).toHaveText('동일품')
  await page.goto('#/parts')
  await expect(page.locator('.part tbody tr')).toHaveCount(2)
  await expect(page.locator('.part')).toContainText('동일품 2장')
  await page.reload()
  await expect(page.locator('.part tbody tr')).toHaveCount(2)
  await page.screenshot({ path: 'test-results/parts.png', fullPage: true })
  await page.locator('.part').getByRole('link', { name: 'P01_A.pdf', exact: true }).click()
  await expect(page.getByRole('heading', { name: '동일품으로 판정한 도면' })).toBeVisible()
  await page.getByText(/^처리 이력/).click()
  await expect(page.locator('.history')).toContainText('동일품 판정: P01_B.pdf')
  await compare(page, 'P01_B', 'P01_A')
  await panel(page).getByLabel('판정한 이유').fill('다시 보니 확신이 없음')
  await press(page, '판정 취소').click()
  await panel(page).getByText('판정 이력 2건').click()
  await expect(panel(page).locator('.history')).toContainText('다시 보니 확신이 없음')
  await page.goto('#/parts')
  await expect(page.locator('.part')).toHaveCount(0)
})

test('다른 탭의 판정이 바로 보이고, 도면을 지워도 판정을 취소할 수 있다', async ({ page, context }) => {
  await load(page, 'P01_A', 'P01_B')
  await confirmAll(page)
  await compare(page, 'P01_A', 'P01_B')
  const other = await context.newPage()
  await other.goto(page.url())
  await compare(other, 'P01_A', 'P01_B')
  await page.getByLabel('판정한 이유').fill('적던 이유')
  await other.getByLabel('판정한 이유').fill('형상이 다름')
  await press(other, '비동일품').click()
  await expect(panel(page).locator('.tag').first()).toHaveText('비동일품')
  await expect(page.getByLabel('판정한 이유')).toHaveValue('적던 이유')
  await other.close()
  await page.goto('#/parts')
  await expect(page.getByRole('heading', { name: '비동일품 1건' })).toBeVisible()
  await page.goto('#/')
  await page.getByRole('link', { name: 'P01_B.pdf' }).click()
  await page.getByRole('button', { name: '도면 삭제' }).click()
  await page.getByRole('button', { name: '삭제', exact: true }).click()
  await expect(page.getByRole('heading', { name: '도면분석 대시보드' })).toBeVisible()
  await page.goto('#/parts')
  await page.getByRole('button', { name: '판정 취소' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '판정 취소' }).click()
  await expect(page.getByText('아직 판정한 도면이 없습니다')).toBeVisible()
})

test('중요 차이가 있으면 동일품을 막고, 판정이 모순되면 이유를 알린다', async ({ page }) => {
  await load(page, 'P01_A', 'P01_B', 'P01N_A')
  await confirmAll(page)
  await compare(page, 'P01_A', 'P01N_A')
  await expect(panel(page)).toContainText('중요 차이가 1건 있습니다')
  await panel(page).getByLabel('판정한 이유').fill('구멍이 다름')
  await expect(press(page, '동일품')).toBeDisabled()
  await press(page, '비동일품').click()
  await expect(panel(page).locator('.tag').first()).toHaveText('비동일품')
  await page.getByRole('link', { name: '← 후보 목록' }).click()
  await expect(page.locator('.candidates li').filter({ hasText: 'P01N_A' })).toContainText('비동일품')
  await expect(page.locator('.candidates li').filter({ hasText: 'P01_B' })).toContainText('동일품 검토 가능')
})

test('판정한 뒤 값을 고치면 묶음에서 빠지고 다시 확인할 판정으로 나온다', async ({ page }) => {
  await load(page, 'P01_A', 'P01_B')
  await confirmAll(page)
  await compare(page, 'P01_A', 'P01_B')
  await panel(page).getByLabel('판정한 이유').fill('같음')
  for (const box of await panel(page).getByRole('checkbox').all()) await box.check()
  await press(page, '동일품').click()
  await expect(panel(page).locator('.tag').first()).toHaveText('동일품')
  await page.locator('.pairview h2 a').last().click()
  await expect(page.locator('.pairview')).toHaveCount(0)
  await page.locator('.mark[title^="구멍"]').click()
  await page.locator('.editing').getByLabel('값', { exact: true }).fill('6xØ12')
  await page.getByRole('button', { name: '확정', exact: true }).click()
  await expect(page.locator('.mark[title="구멍 6xØ12"]')).toHaveCount(1)
  await page.goto('#/parts')
  await expect(page.locator('.part')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '다시 확인할 판정 1건' })).toBeVisible()
})
