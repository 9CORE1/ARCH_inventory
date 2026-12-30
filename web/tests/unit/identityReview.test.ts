import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { compare } from '../../src/domain/compare'
import { sha256 } from '../../src/domain/hash'
import { DEFAULT_SETTINGS } from '../../src/domain/settings'
import type { DrawingRecord } from '../../src/domain/types'
import { withdraw } from '../../src/identity/judge'
import { parseVerdict } from '../../src/identity/schema'
import * as repo from '../../src/storage/repository'
import { a, after, ALL, ask, b, buildParts, c, drawing, names, previewSame, statusOf, type V } from './identityFixtures'
import { page, pixels } from './fixtures'

describe('판정이 지금도 맞는지', () => {
  const v = after(ALL, [a, b, 'same']),
    edit = (...extra: readonly V[]) => drawing('b', 'M20x1.5', extra)
  it.each([
    ['note', '4-M8 TAP 구멍'],
    ['note', '열처리 HRC 50'],
    ['roughness', 'Ra 0.8'],
    ['revision', 'B'],
    ['other', 'Ø99 ?'],
  ] as const)('비교하지 않는 값(%s %s)이 바뀌어도 다시 확인하게 한다', (kind, text) => {
    expect(statusOf(v, a, edit([kind, text]))!.stale).toContain('바뀌')
    expect(buildParts([a, edit([kind, text])], v).parts).toEqual([])
  })
  it('제외한 값은 판정에 영향을 주지 않는다', () =>
    expect(statusOf(v, a, edit(['note', '얼룩', 'ignored']))!.stale).toBeNull())
  const broken: Readonly<Record<string, Partial<DrawingRecord>>> = {
    '방향 변경': { rotations: { 1: 90 } },
    '재점검 실패': { status: 'failed' },
    잘림: { pages: [page({ pixels: pixels({ frame: { top: false, right: true, bottom: true, left: true } }) })] },
    '점검 안 한 쪽': { pageCount: 2 },
    '점검 중': { status: 'queued' },
  }
  it.each(Object.keys(broken))('준비되지 않은 도면(%s)은 묶음에서 빠지고, 그 도면을 거쳐 묶이지도 않는다', key => {
    const bad = { ...b, ...broken[key] },
      all = [a, bad, c]
    expect(buildParts(all, v)).toMatchObject({ parts: [], recheck: [{}] })
    expect(names(previewSame(all, v, a, c).members)).toBe('ac')
  })
})

describe('나사와 구멍', () => {
  it.each([
    ['M20x1.5', 'M20x2.5'],
    ['4-M8', '8-M12'],
    ['6-Ø14', '6-Ø16'],
  ])('치수로 저장된 %s / %s도 중요 차이다', (x, y) => {
    const p = drawing('p', 'M5', [['dimension', x]]),
      q = drawing('q', 'M5', [['dimension', y]])
    expect(compare(p, q).critical).toBeGreaterThan(0)
    expect(() => after([p, q], [p, q, 'same'])).toThrow('중요 차이')
  })
})

describe('묶음의 설명', () => {
  it('직접 판정하지 않은 쌍과 추가 검토 중인 쌍을 알린다', () => {
    const [p, q, r] = [
        ['p', 'Ø100'],
        ['q', 'Ø130'],
        ['r', 'Ø165'],
      ].map(([id, d]) => drawing(id!, 'M20x1.5', [['dimension', d!]])) as [DrawingRecord, DrawingRecord, DrawingRecord],
      all = [p, q, r],
      v = after(all, [p, r, 'hold'], [p, q, 'same'])
    expect(previewSame(all, v, q, r)).toMatchObject({ conflicts: [], indirect: [{ hold: true }] })
    const part = buildParts(all, after(all, [p, r, 'hold'], [p, q, 'same'], [q, r, 'same'])).parts[0]!
    expect(part.indirect).toHaveLength(1)
    expect(part.indirect[0]!.different).toBeGreaterThan(0)
  })
  it('간접 충돌이면 어떤 판정 때문에 이어지는지 알려 준다', () => {
    const x = drawing('x', 'M20x2.5'),
      y = drawing('y', 'M20'),
      all = [x, y, a],
      p = previewSame(all, after(all, [x, y, 'same']), y, a)
    expect(p.conflicts).toMatchObject([{ kind: 'critical' }])
    expect(p.via).toHaveLength(1)
    expect(names([p.via[0]!.a, p.via[0]!.b])).toBe('xy')
  })
  it('비동일품과, 도면이 지워진 판정도 찾을 수 있다', () => {
    const v = after(ALL, [a, b, 'different'], [a, c, 'same'])
    expect(buildParts(ALL, v).different).toHaveLength(1)
    expect(buildParts([a, b], v).orphans.map(o => o.names)).toHaveLength(1)
    const gone = v[1]!,
      done = withdraw(gone, 1, '지워짐', 't')
    expect(done.log).toHaveLength(2)
    expect(buildParts([a, b], [done]).orphans).toEqual([])
    expect(() => withdraw(gone, 0, '지워짐', 't')).toThrow('바뀌었습니다')
  })
  it('큰 묶음도 빠르게 다시 만든다', () => {
    const many = Array.from({ length: 60 }, (_, i) =>
        drawing(
          `m${i}`,
          'M20x1.5',
          Array.from({ length: 40 }, (_, k): V => ['dimension', `${100 + k}`]),
        ),
      ),
      v = many.slice(1).flatMap((m, i) => after([many[i]!, m], [many[i]!, m, 'same']))
    buildParts(many, v)
    const fresh = structuredClone(many),
      t = performance.now()
    expect(buildParts(fresh, v).parts[0]!.members).toHaveLength(60)
    expect(performance.now() - t).toBeLessThan(400)
  })
})

describe('저장', () => {
  const bytes = (n: number) => new Uint8Array([n, 2, 3, 4]),
    make = async (id: string, n: number, extra: readonly V[] = [], o: Partial<DrawingRecord> = {}) => {
      const r = drawing(id, 'M20x1.5', extra, { size: 4, sha256: await sha256(bytes(n)), ...o })
      await repo.create(r, bytes(n))
      return r
    }
  beforeEach(async () => {
    await repo.clearAll()
    await repo.saveSettings(DEFAULT_SETTINGS)
  })
  it('다른 탭에서 바뀐 판정을 못 본 채 덮거나 취소하지 않는다', async () => {
    const [x, y] = [await make('x', 1), await make('y', 2)]
    await repo.saveVerdict(ask(x, y, 'different'))
    for (const r of ['same', 'cleared'] as const)
      await expect(repo.saveVerdict(ask(x, y, r))).rejects.toThrow('다른 곳에서')
    expect((await repo.findVerdicts())[0]!.log).toHaveLength(1)
    await repo.saveVerdict(ask(x, y, 'same', { seenLog: 1 }))
    expect((await repo.findVerdicts())[0]!.log).toHaveLength(2)
  })
  it('저장된 최신 설정으로 검사한다', async () => {
    const [x, y] = [await make('x', 1), await make('y', 2)]
    for (const r of [x, y])
      await repo.update(r.id, q => ({
        ...q,
        reading: { ...q.reading!, items: q.reading!.items.filter(i => i.kind !== 'unit') },
      }))
    const [p, q] = await repo.findAll()
    await expect(repo.saveVerdict(ask(p!, q!, 'same'))).rejects.toThrow('끝나지 않았습니다')
    await repo.updateSettings(s => ({ ...s, requireUnit: false }))
    await repo.saveVerdict(ask(p!, q!, 'same'))
  })
  it('같은 파일의 사본에서는 판정하지 않는다', async () => {
    const x = await make('x', 1),
      y = await make('y', 2),
      copy = await make('z', 1, [], { addedAt: '2027-01-01T00:00:00.000Z' })
    await expect(repo.saveVerdict(ask(copy, y, 'different'))).rejects.toThrow('먼저 등록한')
    await repo.saveVerdict(ask(x, y, 'different'))
  })
  it('도면이 지워진 판정도 취소할 수 있다', async () => {
    const [x, y] = [await make('x', 1), await make('y', 2)],
      v = await repo.saveVerdict(ask(x, y, 'same'))
    await repo.remove('y')
    await repo.withdrawVerdict(v.pair, 1, 't')
    expect((await repo.findVerdicts())[0]!.log.at(-1)!.result).toBe('cleared')
  })
  it('순서가 뒤집힌 판정은 받지 않는다', () => {
    const v = after(ALL, [a, b, 'same'])[0]!
    expect(() => parseVerdict({ ...v, pair: v.pair.split('|').reverse().join('|') })).toThrow()
  })
})
