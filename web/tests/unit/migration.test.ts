import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../src/domain/settings'
import { sha256 } from '../../src/domain/hash'
import { newEquipment } from '../../src/maintenance/equipment'
import { createBackup, restoreBackup } from '../../src/storage/backup'
import * as repo from '../../src/storage/repository'
import { record } from './fixtures'

const data = Uint8Array.of(37, 80, 68, 70)
it('5단계까지 쓰던 저장소를 열면 도면·원본·설정이 그대로이고 설비를 저장할 수 있다', async () => {
  const old = await openDB('drawing-precheck', 1, {
      upgrade(d) {
        d.createObjectStore('drawings', { keyPath: 'id' })
        d.createObjectStore('files')
        d.createObjectStore('settings')
      },
    }),
    r = record({ size: 4, sha256: await sha256(data) })
  await old.put('drawings', r)
  await old.put('files', data, 'a')
  await old.put('settings', { ...DEFAULT_SETTINGS, warnDpi: 180 }, 'current')
  old.close()
  expect(await repo.findAll()).toEqual([r])
  expect(await repo.loadFile('a')).toEqual(data)
  expect((await repo.loadSettings()).warnDpi).toBe(180)
  expect(await repo.findVerdicts()).toEqual([])
  const e = newEquipment('펌프', '', '2026-12-01')
  await repo.createEquipment(e)
  expect(await repo.findEquipment()).toEqual([e])
  await repo.updateEquipment(e.id, x => ({ ...x, name: '펌프 2' }))
  await expect(repo.updateEquipment('없음', x => x)).rejects.toThrow()
  expect((await repo.findEquipment())[0]!.name).toBe('펌프 2')
})
it('설비도 함께 백업하고 되돌린다', async () => {
  const saved = await repo.findEquipment(),
    backup = await createBackup()
  await repo.removeEquipment(saved[0]!.id)
  await repo.createEquipment(newEquipment('나중 설비', '', 't'))
  await restoreBackup(backup)
  expect(await repo.findEquipment()).toEqual(saved)
})
it('설비가 없던 때의 백업을 되돌리면 지금 있는 설비는 남긴다', async () => {
  const header = new TextEncoder().encode(
      JSON.stringify({ settings: DEFAULT_SETTINGS, records: [record({ size: 4, sha256: await sha256(data) })] }),
    ),
    prefix = new Uint8Array(12)
  prefix.set(new TextEncoder().encode('DPRECHK1'))
  new DataView(prefix.buffer).setUint32(8, header.length)
  await restoreBackup(new Blob([prefix, header, data]))
  expect((await repo.findEquipment()).map(e => e.name)).toEqual(['펌프 2'])
  expect(await repo.findAll()).toHaveLength(1)
})
it('도면을 모두 지워도 설비는 남는다', async () => {
  await repo.clearAll()
  expect(await repo.findEquipment()).toHaveLength(1)
})
