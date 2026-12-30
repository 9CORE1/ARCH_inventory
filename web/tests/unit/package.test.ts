import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { sha256 } from '../../src/domain/hash'
import type { ItemKind } from '../../src/domain/types'
import { createPackage } from '../../src/handoff/package'
import * as repo from '../../src/storage/repository'
import { record } from './fixtures'

const data = new TextEncoder().encode('%PDF-1.7 원본'),
  values: readonly (readonly [ItemKind, string])[] = [
    ['drawingNo', 'X-1'],
    ['material', 'S45C'],
    ['unit', 'mm'],
    ['dimension', '80'],
  ]
const ready = async (status: 'confirmed' | 'pending' = 'confirmed') =>
  record({
    id: 'a',
    name: '../도면.pdf',
    sha256: await sha256(data),
    reading: {
      status: 'done',
      engine: 'e',
      readAt: 't',
      pages: [{ page: 1, rotation: 0 }],
      hidden: 0,
      emptyLabels: [],
      items: values.map(([kind, text], i) => ({
        id: `t${i}`,
        page: 1,
        kind,
        text,
        raw: text,
        source: 'ocr',
        confidence: 0.9,
        bbox: [0, 0, 1, 1],
        turn: 0,
        corrected: false,
        incomplete: false,
        status,
      })),
    },
  })
beforeEach(() => repo.clearAll())

describe('저장된 자료로 전달 자료 만들기', () => {
  it('원본과 설명 파일을 모두 담고, 경로가 밖으로 나가지 않는다', async () => {
    await repo.create(await ready(), data)
    const zip = await (await createPackage(['a'], new Date())).blob.text()
    for (const name of [
      '읽어보세요.txt',
      '보고서.html',
      '값목록.csv',
      'handoff.json',
      'handoff.schema.json',
      'drawings/D001__도면.pdf',
    ])
      expect(zip).toContain(name)
    expect(zip).toContain('%PDF-1.7 원본')
    expect(zip).not.toContain('drawings/D001_../')
  })
  it('원본이 등록할 때와 다르면 만들지 않는다', async () => {
    await repo.create(await ready(), Uint8Array.of(1))
    await expect(createPackage(['a'], new Date())).rejects.toThrow('원본')
  })
  it('화면을 연 뒤 확인이 취소되거나 지워진 도면은 만들지 않는다', async () => {
    await expect(createPackage(['a'], new Date())).rejects.toThrow('지워진')
    await repo.create(await ready('pending'), data)
    await expect(createPackage(['a'], new Date())).rejects.toThrow('아직')
  })
})
it('중복으로 등록한 파일이 손상돼도 정상 원본으로 만든다', async () => {
  const r = await ready()
  await repo.create(r, data)
  await repo.create({ ...r, id: 'z', addedAt: '2999-01-01T00:00:00.000Z' }, Uint8Array.of(1))
  await expect(createPackage(['a'], new Date())).resolves.toBeDefined()
})
