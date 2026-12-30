import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { partOf } from '../../src/identity/groups'
import { judge, type Request } from '../../src/identity/judge'
import { blockersOf, pairKey } from '../../src/identity/verdict'
import { parseVerdict } from '../../src/identity/schema'
import { createBackup, restoreBackup } from '../../src/storage/backup'
import * as repo from '../../src/storage/repository'
import { sha256 } from '../../src/domain/hash'
import {
  a,
  after,
  ALL,
  ask,
  b,
  buildParts,
  c,
  context,
  d,
  drawing,
  names,
  previewSame,
  statusOf,
} from './identityFixtures'

describe('동일품 판정', () => {
  it('두 도면의 순서와 관계없이 같은 판정이다', () => {
    expect(pairKey(a, b)).toBe(pairKey(b, a))
    const v = after(ALL, [b, a, 'same'])
    expect(statusOf(v, a, b)).toMatchObject({ result: 'same', stale: null, reason: '도면을 직접 비교함' })
    expect(statusOf(v, b, a)).toMatchObject({ result: 'same', stale: null })
    expect(statusOf(v, a, c)).toBeNull()
  })
  it('중요 차이가 있으면 동일품은 막고 비동일품과 추가 검토는 남길 수 있다', () => {
    const x = drawing('x', 'M20x2.5'),
      all = [a, x]
    expect(blockersOf(a, x, context(all)).map(q => q.code)).toEqual(['CRITICAL'])
    expect(() => after(all, [a, x, 'same'])).toThrow('중요 차이')
    expect(after(all, [a, x, 'different'], [a, x, 'hold'])[0]!.log.map(l => l.result)).toEqual(['different', 'hold'])
  })
  it('값 확인이 끝나지 않은 도면은 동일품으로 확정하지 않는다', () => {
    const x = drawing('x', 'M20x1.5', [['dimension', '80', 'pending']])
    expect(blockersOf(a, x, context([a, x]))).toMatchObject([{ code: 'NOT_READY', record: { id: 'x' } }])
    expect(() => after([a, x], [a, x, 'same'])).toThrow('확인')
  })
  it('같은 파일끼리는 판정하지 않는다', () => {
    const x = { ...a, id: 'copy' }
    expect(() => after([a, x], [a, x, 'same'])).toThrow('같은 파일')
  })
  it('이유가 없거나, 보고 있던 값이 바뀌었거나, 도면이 없으면 저장하지 않는다', () => {
    const j = (o: Partial<Request>) => () => judge(ALL, [], context(ALL), ask(a, b, 'same', o))
    expect(j({ reason: '  ' })).toThrow('이유')
    expect(j({ seen: 'old' })).toThrow('바뀌었습니다')
    expect(j({ b: 'none' })).toThrow('찾을 수 없습니다')
  })
  it('판정을 바꾸거나 취소해도 이력이 남는다', () => {
    const v = after(ALL, [a, b, 'same'], [a, b, 'cleared'])
    expect(v[0]!.log).toHaveLength(2)
    expect(statusOf(v, a, b)).toBeNull()
    expect(buildParts(ALL, v).parts).toEqual([])
    expect(() => after(ALL, [a, b, 'cleared'])).toThrow('취소할 판정')
  })
  it('판정한 뒤 값이 바뀌면 묶음에서 빼고 다시 확인하게 한다', () => {
    const v = after(ALL, [a, b, 'same']),
      changed = drawing('b', 'M20x1.5', [['dimension', '80']])
    expect(statusOf(v, a, changed)!.stale).toContain('바뀌')
    const p = buildParts([a, changed], v)
    expect(p.parts).toEqual([])
    expect(p.recheck).toHaveLength(1)
    const undone = {
      ...b,
      reading: { ...b.reading!, items: b.reading!.items.map(i => ({ ...i, status: 'pending' as const })) },
    }
    expect(statusOf(v, a, undone)!.stale).toContain('끝나지 않았습니다')
  })
})

describe('부품 묶음', () => {
  it('이어진 판정을 한 부품으로 묶고, 도번이 달라도 찾는다', () => {
    const p = buildParts(ALL, after(ALL, [a, b, 'same'], [b, c, 'same']))
    expect(p.parts).toHaveLength(1)
    expect(names(p.parts[0]!.members)).toBe('abc')
    expect(p.parts[0]!.links).toHaveLength(2)
    expect(names(partOf(p, c)?.members)).toBe('abc')
    expect(partOf(p, d)).toBeUndefined()
  })
  it('비동일품 기록과 모순되면 동일품으로 확정하지 않고, 어느 쌍인지 알린다', () => {
    const v = after(ALL, [a, b, 'same'], [a, c, 'different'])
    expect(previewSame(ALL, v, b, c).conflicts).toMatchObject([{ kind: 'judged' }])
    expect(() => judge(ALL, v, context(ALL), ask(b, c, 'same'))).toThrow(/a\.pdf.*c\.pdf|c\.pdf.*a\.pdf/)
  })
  it('묶인 뒤 비동일품 기록이 생기면 묶음으로 쓰지 않고 충돌로 보여 준다', () => {
    const p = buildParts(ALL, after(ALL, [a, b, 'same'], [b, c, 'same'], [a, c, 'different']))
    expect(p.parts).toEqual([])
    expect(p.conflicted).toHaveLength(1)
    expect(p.conflicted[0]!.conflicts).toMatchObject([{ kind: 'judged' }])
    expect(partOf(p, a)).toBeUndefined()
  })
  it('이웃끼리는 확인 필요여도 양 끝이 중요 차이면 묶지 않는다', () => {
    const x = drawing('x', 'M20x2.5'),
      y = drawing('y', 'M20'),
      z = drawing('z', 'M20x1.5'),
      all = [x, y, z],
      v = after(all, [x, y, 'same'])
    expect(previewSame(all, v, y, z).conflicts).toMatchObject([{ kind: 'critical' }])
    expect(() => judge(all, v, context(all), ask(y, z, 'same'))).toThrow('중요 차이')
  })
  it('비동일품을 동일품으로 고칠 때 자기 기록과 부딪히지 않는다', () =>
    expect(buildParts(ALL, after(ALL, [a, b, 'different'], [a, b, 'same'])).parts).toHaveLength(1))
  it('지워진 도면은 묶음에 넣지 않고, 다시 등록하면 되살린다', () => {
    const v = after(ALL, [a, b, 'same'], [b, c, 'same'])
    expect(buildParts([a, c], v).parts).toEqual([])
    expect(buildParts([a, c, { ...b, id: 'again' }], v).parts[0]!.members).toHaveLength(3)
  })
  it('같은 파일을 두 번 등록해도 한 장으로 센다', () => {
    const copy = { ...a, id: 'copy', addedAt: '2027-01-01T00:00:00.000Z' },
      p = buildParts([copy, ...ALL], after(ALL, [a, b, 'same']))
    expect(names(p.parts[0]!.members)).toBe('ab')
    expect(partOf(p, copy)).toBeDefined()
  })
  it('추가 검토는 따로 모은다', () => expect(buildParts(ALL, after(ALL, [a, b, 'hold'])).holds).toHaveLength(1))
})

describe('저장', () => {
  const bytes = (n: number) => new Uint8Array([n, 2, 3, 4]),
    make = async (id: string, n: number) => {
      const r = drawing(id, 'M20x1.5', [], { size: 4, sha256: await sha256(bytes(n)) })
      await repo.create(r, bytes(n))
      return r
    }
  beforeEach(async () => {
    await repo.clearAll()
  })
  it('판정과 두 도면의 이력을 함께 저장하고, 거절되면 아무것도 바꾸지 않는다', async () => {
    const [x, y] = [await make('x', 1), await make('y', 2)]
    await repo.saveVerdict(ask(x, y, 'same'))
    expect(await repo.findVerdicts()).toHaveLength(1)
    for (const r of await repo.findAll()) expect(r.history.at(-1)!.text).toMatch(/동일품 판정: [xy]\.pdf/)
    await expect(repo.saveVerdict(ask(x, y, 'different', { reason: '' }))).rejects.toThrow('이유')
    expect((await repo.findVerdicts())[0]!.log).toHaveLength(1)
    expect((await repo.findAll())[0]!.history).toHaveLength(1)
  })
  it('백업에 담고 복원하며, 판정이 없던 때의 백업이면 지금 판정을 둔다', async () => {
    const [x, y] = [await make('x', 1), await make('y', 2)],
      before = await createBackup()
    await repo.saveVerdict(ask(x, y, 'same'))
    const withVerdict = await createBackup()
    await repo.clearAll()
    expect(await repo.findVerdicts()).toEqual([])
    await restoreBackup(withVerdict)
    expect(buildParts(await repo.findAll(), await repo.findVerdicts()).parts).toHaveLength(1)
    await restoreBackup(before)
    expect(await repo.findVerdicts()).toEqual([])
    const text = new TextDecoder('latin1').decode(await before.arrayBuffer())
    expect(text).toContain('"verdicts":[]')
  })
  it('형식이 틀린 판정은 받지 않는다', () => {
    const v = after(ALL, [a, b, 'same'])[0]!
    expect(parseVerdict(JSON.parse(JSON.stringify(v)))).toEqual(v)
    expect(() => parseVerdict({ ...v, pair: 'x' })).toThrow()
    expect(() => parseVerdict({ ...v, log: [] })).toThrow()
  })
})
