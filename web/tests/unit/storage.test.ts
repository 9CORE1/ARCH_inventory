import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../src/domain/settings'
import * as repo from '../../src/storage/repository'
import { record } from './fixtures'

const data = Uint8Array.of(37, 80, 68, 70, 0, 255)
beforeEach(() => repo.clearAll())

describe('브라우저 저장소', () => {
  it('도면과 원본을 함께 저장하고 함께 지운다', async () => {
    await repo.create(record(), data)
    expect(await repo.findAll()).toEqual([record()])
    expect(await repo.loadFile('a')).toEqual(data)
    await repo.remove('a')
    expect(await repo.findAll()).toEqual([])
    expect(await repo.loadFile('a')).toBeNull()
  })
  it('갱신은 최신 값을 기준으로 하고 없는 도면은 오류', async () => {
    await repo.create(record(), data)
    await Promise.all([
      repo.update('a', r => ({ ...r, history: [...r.history, { at: '1', text: '가' }] })),
      repo.update('a', r => ({ ...r, history: [...r.history, { at: '2', text: '나' }] })),
    ])
    expect((await repo.findAll())[0]!.history).toHaveLength(2)
    await expect(repo.update('없음', r => r)).rejects.toThrow()
  })
  it('설정이 없거나 깨졌으면 기본값', async () => {
    expect(await repo.loadSettings()).toEqual(DEFAULT_SETTINGS)
    await repo.updateSettings(s => ({ ...s, allowanceLength: 9 }))
    expect(await repo.updateSettings(s => ({ ...s, allowanceDiameter: 3 }))).toMatchObject({
      allowanceLength: 9,
      allowanceDiameter: 3,
    })
    await expect(repo.updateSettings(s => ({ ...s, minDpi: 9999 }))).rejects.toThrow()
    expect((await repo.loadSettings()).allowanceDiameter).toBe(3)
    await repo.saveSettings({ ...DEFAULT_SETTINGS, warnDpi: 180 })
    expect((await repo.loadSettings()).warnDpi).toBe(180)
  })
})
