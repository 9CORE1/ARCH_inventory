import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { compare } from '../../src/domain/compare'
import { NO_RULES, offerFor, withRule } from '../../src/domain/rules'
import { DEFAULT_SETTINGS, fillMissing, salvage } from '../../src/domain/settings'
import { featuresOf } from '../../src/domain/features'
import type { DrawingRecord, ItemKind } from '../../src/domain/types'
import { judge } from '../../src/identity/judge'
import { matchParts, offersIn, proposalsFrom } from '../../src/identity/match'
import { parseVerdict } from '../../src/identity/schema'
import { statusOf } from '../../src/identity/verdict'
import * as repo from '../../src/storage/repository'
import { after, ask, buildParts, context, drawing, type V } from './identityFixtures'

const one = (kind: ItemKind, text: string) =>
  featuresOf(drawing('q', 'M5', [[kind, text]])).values.find(f => f.text === text)!
const offer = (kind: ItemKind, x: string, y: string) => offerFor(one(kind, x), one(kind, y))
const edit = (r: DrawingRecord, from: string, to: string): DrawingRecord => {
  const at = r.reading!.items.findLastIndex(i => i.text === from)
  return {
    ...r,
    reading: { ...r.reading!, items: r.reading!.items.map((i, k) => (k === at ? { ...i, text: to } : i)) },
  }
}
const without = (r: DrawingRecord, text: string): DrawingRecord => ({
  ...r,
  reading: { ...r.reading!, items: r.reading!.items.filter(i => i.text !== text) },
})
const levels = (x: DrawingRecord, y: DrawingRecord, rules = NO_RULES) => {
  const c = compare(x, y, rules)
  return [c.critical, c.different, c.check, c.same]
}
const THRU = new Set(['word|hole|THRU']),
  COARSE = new Set(['coarse'])
const rule = { key: 'coarse', label: '보통나사', reason: '현장 확인', at: 't1', approved: true }

describe('가공이 다르면 낱말 규칙을 쓰지 않는다', () => {
  it.each([
    ['hole', '4-Ø8.5', '4-Ø8.5 TAP'],
    ['hole', '6-Ø15 깊이 20', '6-Ø15 관통 깊이 20'],
    ['hole', '6-Ø15 ⌴ Ø20', '6-Ø15 THRU ⌴ Ø20'],
    ['hole', '6-Ø15 리머', '6-Ø15 관통 리머'],
    ['thread', '4-M8 깊이 20', '4-M8 관통 깊이 20'],
  ] as const)('%s %s / %s', (k, x, y) => expect(offer(k, x, y)).toBeNull())
  it('공차만 남으면 등록할 수 있다', () => expect(offer('hole', '6-Ø15 H7', '6-Ø15 H7 THRU')).not.toBeNull())
  it('등록한 규칙도 깊이가 있는 구멍에는 쓰지 않는다', () =>
    expect(
      levels(
        drawing('p', 'M5', [['hole', '4-Ø9 깊이 20']]),
        drawing('q', 'M5', [['hole', '4-Ø9 관통 깊이 20']]),
        THRU,
      )[2],
    ).toBe(1))
})

describe('의심되는 값', () => {
  const extra: V[] = [
      ['dimension', '80'],
      ['dimension', 'Ø41 H7'],
    ],
    p = drawing('p', 'M20x1.5', extra),
    q = drawing('q', 'M20x1.5', extra),
    n = drawing('n', 'M20x1.5', extra),
    parts = buildParts([p, q], after([p, q], [p, q, 'same'])),
    suspect = (t: DrawingRecord) => matchParts(t, parts, NO_RULES)[0]?.suspect
  it('단위까지 다르면 하나만 다르다고 하지 않는다', () =>
    expect(suspect(edit(edit(n, 'mm', 'inch'), '80', '60'))).toBeNull())
  it('서로 관계없는 두 차이를 하나로 합치지 않는다', () => {
    const x = drawing('n', 'M20x1.5', [...extra, ['dimension', '35']])
    expect(suspect(without(x, 'M20x1.5'))).toBeNull()
  })
  it('두 번 적힌 값 하나를 잘못 읽은 것도 알린다', () => {
    const twice: V[] = [...extra, ['dimension', '80']],
      [x, y, z] = [drawing('p', 'M20x1.5', twice), drawing('q', 'M20x1.5', twice), drawing('n', 'M20x1.5', twice)],
      ps = buildParts([x!, y!], after([x!, y!], [x!, y!, 'same']))
    expect(matchParts(edit(z!, '80', '60'), ps, NO_RULES)[0]!.suspect).toMatchObject({
      text: '60',
      expected: '80',
      repeated: true,
    })
    expect(matchParts(z!, ps, NO_RULES)[0]!.suspect).toBeNull()
  })
  it('묶음의 표기를 규칙으로 같게 봤으면 밝힌다', () => {
    const y = edit(q, '6-Ø14', '6-Ø14 THRU'),
      ps = buildParts([p, y], after([p, y], [p, y, 'same']))
    expect(matchParts(edit(n, '6-Ø14', '6-Ø12'), ps, THRU)[0]!.suspect).toMatchObject({ ruled: true })
  })
})

describe('규칙을 쓴 사실을 남긴다', () => {
  const p = drawing('p'),
    q = edit(drawing('q'), '6-Ø14', '6-Ø14 THRU'),
    all = [p, q],
    key = 'word|hole|THRU'
  it('규칙으로 같게 본 수를 센다', () => {
    expect(compare(p, q, THRU)).toMatchObject({ ruled: 1, critical: 0, check: 0 })
    expect(compare(p, q).ruled).toBe(0)
  })
  it('판정에 쓴 규칙을 끄면 다시 확인하게 하고, 이전 기록도 읽는다', () => {
    const v = judge(all, [], context(all, THRU), ask(p, q, 'same', { seenRules: [key] }))
    expect(v.log[0]!.rules).toEqual([key])
    expect(parseVerdict(v)).toEqual(v)
    expect(statusOf([v], p, q, context(all, THRU))!.stale).toBeNull()
    expect(statusOf([v], p, q, context(all))!.stale).toContain('표기 규칙')
    const { rules: _r, ...old } = v.log[0]!
    expect(statusOf([{ ...v, log: [old] }], p, q, context(all))!.stale).toBeNull()
  })
  it('보고 있던 규칙이 바뀌었으면 저장하지 않는다', () =>
    expect(() => judge(all, [], context(all, THRU), ask(p, q, 'same'))).toThrow('표기 규칙'))
  it('규칙을 켜고 끈 이력을 남긴다', () => {
    const s = withRule(withRule(DEFAULT_SETTINGS, rule), {
      ...rule,
      approved: false,
      reason: '쓰지 않기로 함',
      at: 't2',
    })
    expect(s.rules).toMatchObject([{ approved: false, log: [{ reason: '현장 확인', at: 't1', approved: true }] }])
  })
})

describe('짝짓기', () => {
  it('보통나사 규칙을 켜면 생략한 피치도 비교한다', () => {
    const [x, y, z] = [drawing('p', 'M20'), drawing('q', 'M20x1.5'), drawing('r', 'M20x2.5')]
    expect(compare(x!, y!).critical).toBe(0)
    expect(compare(x!, y!, COARSE).critical).toBe(1)
    expect(compare(x!, z!, COARSE)).toMatchObject({ critical: 0, check: 0, ruled: 1 })
  })
  it('값이 적힌 순서가 달라도 결과가 같다', () => {
    const texts = ['M20 TAP', 'M20x1.5 TAP', 'M20x2.5 TAP', 'M20', 'M20x1.5', 'M20x2.5-6H'],
      make = (id: string, ts: readonly string[]) =>
        drawing(
          id,
          'M5',
          ts.map((t): V => ['thread', t]),
        )
    for (const x of texts)
      for (const y of texts)
        for (const z of texts)
          for (const w of texts)
            for (const rules of [NO_RULES, COARSE]) {
              const first = levels(make('p', [x, y]), make('q', [z, w]), rules)
              expect([x, y, z, w, ...levels(make('p', [y, x]), make('q', [w, z]), rules)]).toEqual([
                x,
                y,
                z,
                w,
                ...first,
              ])
              expect(levels(make('q', [z, w]), make('p', [x, y]), rules)).toEqual(first)
            }
  })
  it('재질이 둘 이상 남으면 어느 것끼리 같은지 모르므로 제안하지 않는다', () => {
    const two = (id: string, m: string, n: string) => edit(drawing(id, 'M5', [['material', n]]), 'S45C', m),
      x = two('p', 'SS400', 'SCM440'),
      y = two('q', 'SCM435', 'SS275')
    expect(offersIn(compare(x, y))).toEqual([])
    expect(offersIn(compare(two('p', 'SS400', 'SCM440'), two('q', 'SS275', 'SCM440')))).toHaveLength(1)
    expect(
      proposalsFrom(
        {
          parts: [
            {
              members: [x, y],
              links: [{ a: x, b: y, status: { result: 'same', reason: '', at: '', basis: '', stale: null } }],
              conflicts: [],
              indirect: [],
            },
          ],
          different: [],
        },
        new Set(),
      ),
    ).toEqual([])
  })
})

describe('규칙을 잃지 않는다', () => {
  it('설정 하나가 잘못되어도 규칙과 나머지는 살린다', () => {
    const s = withRule({ ...DEFAULT_SETTINGS, allowanceLength: 9 }, rule)
    expect(salvage({ ...s, maxSkewDeg: 99 })).toEqual({ ...s, maxSkewDeg: DEFAULT_SETTINGS.maxSkewDeg })
    expect(salvage({ ...s, minDpi: 900 }).rules).toHaveLength(1)
    expect(salvage({ ...s, rules: [...s.rules, { key: 1 }] }).rules).toHaveLength(1)
    expect(salvage('깨짐')).toEqual(DEFAULT_SETTINGS)
  })
  it('이전 백업을 복원하는 사이 등록한 규칙을 지킨다', async () => {
    const { rules: _r, ...old } = DEFAULT_SETTINGS
    await repo.updateSettings(s => withRule(s, rule))
    await repo.replaceRecords([], now => fillMissing(old, now))
    expect((await repo.loadSettings()).rules).toHaveLength(1)
  })
})

it('묶음이 많아도 빠르게 찾는다', () => {
  const make = (id: string, i: number) =>
      drawing(
        id,
        'M5',
        Array.from({ length: 40 }, (_, k): V => ['dimension', `${1000 + i * 50 + k}`]),
      ),
    parts = Array.from({ length: 500 }, (_, i) => ({
      members: [make(`x${i}`, i), make(`y${i}`, i)],
      links: [],
      conflicts: [],
      indirect: [],
    })),
    t = make('n', 3)
  const store = { parts, different: [], recheck: [] }
  expect(matchParts(t, store, NO_RULES).length).toBeGreaterThan(0)
  // 다른 작업으로 컴퓨터가 바쁜 순간에 흔들리지 않도록 가장 빠른 값으로 본다.
  const took = Array.from({ length: 3 }, () => {
    const from = performance.now()
    matchParts(t, store, NO_RULES)
    return performance.now() - from
  })
  expect(Math.min(...took)).toBeLessThan(1000)
})
