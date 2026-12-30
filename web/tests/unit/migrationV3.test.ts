import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../src/domain/settings'
import { sha256 } from '../../src/domain/hash'
import { restoreBackup } from '../../src/storage/backup'
import * as repo from '../../src/storage/repository'
import { ask, drawing } from './identityFixtures'

const make = (id: string, sha: string) => drawing(id, 'M20x1.5', [], { size: 1, sha256: sha })
it('7단계까지 쓰던 저장소와 백업을 그대로 쓰고, 판정이 없던 백업은 지금 판정을 지킨다', async () => {
  const old = await openDB('drawing-precheck', 2, {
    upgrade(d) {
      d.createObjectStore('drawings', { keyPath: 'id' })
      d.createObjectStore('files')
      d.createObjectStore('settings')
      d.createObjectStore('equipment', { keyPath: 'id' })
    },
  })
  const files = [Uint8Array.of(1), Uint8Array.of(2)],
    [x, y] = [make('x', await sha256(files[0]!)), make('y', await sha256(files[1]!))]
  for (const [i, r] of [x, y].entries()) {
    await old.put('drawings', r)
    await old.put('files', files[i]!, r.id)
  }
  old.close()
  expect(await repo.findAll()).toHaveLength(2)
  await repo.saveVerdict(ask(x, y, 'same'))
  const before = await repo.findVerdicts()
  const make7 = (verdicts?: unknown) => {
    const header = new TextEncoder().encode(
        JSON.stringify({ settings: DEFAULT_SETTINGS, records: [x, y], equipment: [], verdicts }),
      ),
      prefix = new Uint8Array(12)
    prefix.set(new TextEncoder().encode('DPRECHK1'))
    new DataView(prefix.buffer).setUint32(8, header.length)
    return new Blob([prefix, header, ...files])
  }
  await restoreBackup(make7())
  expect(await repo.findVerdicts()).toEqual(before)
  await expect(restoreBackup(make7([before[0], before[0]]))).rejects.toThrow('복원하지 않았습니다')
  expect(await repo.findVerdicts()).toEqual(before)
})
