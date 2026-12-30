import { expect, test, type Page } from '@playwright/test'

const DATA = new URL('../../../sample-data/basic/pdf/', import.meta.url).pathname
const load = async (page: Page, ...names: string[]) => {
  await page.goto('#/add')
  await expect(page.locator('input[type=file]')).toBeAttached()
  const before = await page.locator('.recent .badge').count()
  await page.locator('input[type=file]').setInputFiles(names.map(n => `${DATA}${n}.pdf`))
  await expect(page.locator('.recent .badge:not(.queued)')).toHaveCount(before + names.length, { timeout: 40_000 })
}
/** 값 확인은 reading.spec이 시험하므로 저장소에서 확정하고, 재질만 시험할 이름으로 바꾼다. */
const confirmAll = async (page: Page, materials: Record<string, string> = {}) => {
  await page.evaluate(
    names =>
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
                  items: r.reading.items.map((i: { kind: string; text: string }) => ({
                    ...i,
                    text: i.kind === 'material' ? (names[r.name] ?? i.text) : i.text,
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
    materials,
  )
  await page.reload()
}
const compare = async (page: Page, a: string, b: string) => {
  await page.goto('#/candidates')
  await page.getByRole('link', { name: `${a}.pdf` }).click()
  await page.getByRole('link', { name: `${b}.pdf` }).click()
  await expect(page.getByRole('heading', { name: '동일품 판정' })).toBeVisible()
}
const same = async (page: Page) => {
  const panel = page.locator('.verdict')
  await panel.getByLabel('판정한 이유').fill('같음')
  for (const box of await panel.getByRole('checkbox').all()) await box.check()
  await panel.getByRole('button', { name: '동일품', exact: true }).click()
  await expect(panel.locator('.tag').first()).toHaveText('동일품')
}

test('표기만 다른 재질을 규칙으로 등록하면 동일품으로 확정할 수 있고, 규칙을 끄면 다시 확인하게 한다', async ({
  page,
}) => {
  await load(page, 'P01_A', 'P01_B')
  await confirmAll(page, { 'P01_A.pdf': 'SS400', 'P01_B.pdf': 'SS275' })
  await compare(page, 'P01_A', 'P01_B')
  await expect(page.locator('.verdict')).toContainText('중요 차이가 1건')
  await page.screenshot({ path: 'test-results/rule-offer.png', fullPage: true })
  await page.getByLabel('같게 보는 이유').fill('KS 규격 이름이 바뀜')
  await page.getByRole('button', { name: '규칙으로 등록' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '등록' }).click()
  await expect(page.locator('.diff')).toContainText('표기 규칙: 재질 SS275 = SS400')
  await expect(page.locator('.verdict')).toContainText('동일품 검토 가능')
  await same(page)
  await page.goto('#/settings')
  await page.getByRole('button', { name: '기준 저장', exact: true }).click()
  await expect(page.getByText('저장했습니다. 모든 도면')).toBeVisible()
  await page.goto('#/parts')
  await expect(page.locator('.part')).toHaveCount(1)
  await page.getByRole('button', { name: '쓰지 않기' }).click()
  await expect(page.locator('.part')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '다시 확인할 판정 1건' })).toBeVisible()
  await page.getByText('쓰지 않는 규칙 1개').click()
  await page.getByLabel('같게 보는 이유').fill('다시 확인함')
  await page.getByRole('button', { name: '규칙으로 등록' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '등록' }).click()
  await expect(page.locator('.part')).toHaveCount(1)
  await expect(page.getByText('앞선 결정 2건')).toBeVisible()
})

test('동일품 쌍의 표기 차이를 제안하고, 새 도면에서 하나만 다른 값을 알린다', async ({ page }) => {
  await load(page, 'P01_A', 'P01_B')
  await confirmAll(page, { 'P01_A.pdf': 'GC200', 'P01_B.pdf': 'FC200' })
  await compare(page, 'P01_A', 'P01_B')
  await same(page)
  await page.goto('#/parts')
  await expect(page.getByRole('heading', { name: '등록을 검토할 규칙 1개' })).toBeVisible()
  await page.screenshot({ path: 'test-results/rules.png', fullPage: true })
  await page.getByLabel('같게 보는 이유').fill('KS와 JIS 이름')
  await page.getByRole('button', { name: '규칙으로 등록' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '등록' }).click()
  await expect(page.getByRole('heading', { name: '쓰고 있는 규칙 1개' })).toBeVisible()
  await load(page, 'P01N_A')
  await confirmAll(page, { 'P01_A.pdf': 'GC200', 'P01_B.pdf': 'FC200', 'P01N_A.pdf': 'GC200' })
  await page.goto('#/')
  await page.getByRole('link', { name: 'P01N_A.pdf' }).click()
  const note = page.locator('.suspect')
  await expect(note).toContainText('이 도면은 6-Ø12, 묶음의 2장은 모두 6-Ø14입니다')
  await note.getByRole('button').click()
  await expect(page.locator('.editing').getByLabel('값', { exact: true })).toHaveValue('6-Ø12')
  await page.screenshot({ path: 'test-results/suspect.png', fullPage: true })
  await page.goto('#/candidates')
  await page.getByRole('link', { name: 'P01N_A.pdf' }).click()
  await expect(page.locator('.matches')).toContainText('동일품 2장')
})
