import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_CATEGORIES, removeCategory, saveCategory } from '../../src/domain/categories'
import { DEFAULT_SETTINGS } from '../../src/domain/settings'
import { createBackup, restoreBackup } from '../../src/storage/backup'
import * as repo from '../../src/storage/repository'
import { sha256 } from '../../src/domain/hash'
import { record } from './fixtures'

const at = '2026-12-29T09:00:00.000Z',
  bytes = (n: number) => Uint8Array.of(37, 80, 68, 70, n)
beforeEach(async () => {
  await repo.clearAll()
  await repo.saveSettings(DEFAULT_SETTINGS)
  for (const [i, id] of ['a', 'b'].entries())
    await repo.create(record({ id, name: `${id}.pdf`, size: 5, sha256: await sha256(bytes(i)) }), bytes(i))
})
const saved = async () => (await repo.findAll()).map(r => r.category?.id ?? null)

describe('분류 저장소', () => {
  it('여러 장을 한 번에 정하고, 하나라도 바뀌었으면 아무것도 저장하지 않는다', async () => {
    await repo.classifyAll([{ id: 'a', seen: null, seenName: '', to: 'cover' }], at)
    expect(await saved()).toEqual(['cover', null])
    await expect(
      repo.classifyAll(
        [
          { id: 'b', seen: null, seenName: '', to: 'plate' },
          { id: 'a', seen: null, seenName: '', to: 'plate' },
        ],
        at,
      ),
    ).rejects.toThrow('다른 곳')
    expect(await saved()).toEqual(['cover', null])
    await expect(
      repo.classifyAll(
        [
          { id: 'b', seen: null, seenName: '', to: 'plate' },
          { id: '없음', seen: null, seenName: '', to: 'plate' },
        ],
        at,
      ),
    ).rejects.toThrow('찾을 수 없')
    expect(await saved()).toEqual(['cover', null])
  })
  it('쓰는 분류는 저장하는 순간의 도면을 보고 막는다', async () => {
    await repo.classifyAll([{ id: 'a', seen: null, seenName: '', to: 'cover' }], at)
    await expect(repo.updateCategories((all, records) => removeCategory(all, 'cover', records))).rejects.toThrow('1장')
    await repo.updateCategories(all => saveCategory(all, { id: 'x', name: '실', words: [] }))
    expect((await repo.loadSettings()).categories).toHaveLength(DEFAULT_CATEGORIES.length + 1)
  })
  it('백업하고 복원하면 분류 목록과 도면의 분류가 함께 돌아온다', async () => {
    await repo.updateCategories(all => saveCategory(all, { id: 'x', name: '실', words: ['SEAL'] }))
    await repo.classifyAll([{ id: 'a', seen: null, seenName: '', to: 'x' }], at)
    const backup = await createBackup()
    await repo.clearAll()
    await repo.saveSettings(DEFAULT_SETTINGS)
    await restoreBackup(backup)
    expect((await repo.loadSettings()).categories.at(-1)).toMatchObject({ id: 'x', name: '실' })
    expect((await saved()).filter(Boolean)).toEqual(['x'])
  })
})
