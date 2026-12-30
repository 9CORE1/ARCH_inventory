import { describe, expect, it } from 'vitest'
import { compare } from '../../src/domain/compare'
import { featuresOf } from '../../src/domain/features'
import { activeRules, NO_RULES, offerFor, withRule } from '../../src/domain/rules'
import { DEFAULT_SETTINGS, fillMissing, parseSettings } from '../../src/domain/settings'
import type { DrawingRecord, ItemKind } from '../../src/domain/types'
import * as groups from '../../src/identity/groups'
import { matchParts, proposalsFrom } from '../../src/identity/match'
import { blockersOf, statusOf as status } from '../../src/identity/verdict'
import { judge } from '../../src/identity/judge'
import { a, after, ask, b, buildParts, c, context, drawing } from './identityFixtures'

const one = (kind: ItemKind, text: string) =>
  featuresOf(drawing('q', 'M5', [[kind, text]])).values.find(f => f.text === text)!
const offer = (kind: ItemKind, x: string, y: string) => offerFor(one(kind, x), one(kind, y))
const with_ = (r: DrawingRecord, from: string, to: string): DrawingRecord => ({
  ...r,
  reading: { ...r.reading!, items: r.reading!.items.map(i => (i.text === from ? { ...i, text: to } : i)) },
})
const rule = (key: string, approved = true) => ({ key, label: key, reason: '현장 확인', at: 't', approved })

describe('표기 규칙으로 등록할 수 있는 차이', () => {
  it.each([
    ['material', 'SS400', 'SS275'],
    ['material', 'GC200', 'FC200'],
    ['hole', '6-Ø15', '6-Ø15 THRU'],
    ['hole', '6-Ø15 관통', '6-Ø15 드릴 관통'],
    ['thread', 'M20', 'M20x2.5'],
    ['thread', '4-M8', '4-M8 TAP'],
  ] as const)('%s %s = %s', (k, x, y) => {
    expect(offer(k, x, y)).not.toBeNull()
    expect(offer(k, x, y)).toEqual(offer(k, y, x))
  })
  it.each([
    ['hole', '6-Ø15', '6-Ø12'],
    ['hole', '6-Ø15', '8-Ø15'],
    ['hole', '6-Ø15', '6-Ø15 깊이 20'],
    ['hole', '6-Ø15', '6-Ø15 리머'],
    ['hole', '6-Ø15', '6-Ø15 H7'],
    ['thread', 'M20', 'M20x1.5'],
    ['thread', 'M20x1.5', 'M20x2.5'],
    ['dimension', 'Ø41', 'Ø41 H7'],
    ['dimension', '80', '81'],
    ['material', 'SS400', 'SS400 '],
  ] as const)('숫자나 가공이 다른 %s %s / %s는 등록할 수 없다', (k, x, y) => expect(offer(k, x, y)).toBeNull())
  it('구멍 규칙은 크기와 관계없이 쓰고, 재질 규칙은 그 두 이름에만 쓴다', () => {
    expect(offer('hole', '6-Ø15', '6-Ø15 THRU')!.key).toBe(offer('hole', '4-Ø9 THRU', '4-Ø9')!.key)
    expect(offer('material', 'GC200', 'FC200')!.key).not.toBe(offer('material', 'GC250', 'FC250')!.key)
  })
})

describe('규칙을 쓴 비교', () => {
  const x = with_(b, 'S45C', 'SS275'),
    y = with_(a, 'S45C', 'SS400'),
    key = offer('material', 'SS400', 'SS275')!.key,
    rules = new Set([key])
  it('중요 차이가 사라지고, 어떤 규칙인지 밝힌다. 규칙이 없으면 도면 그대로 비교한다', () => {
    expect(compare(y, x).critical).toBe(1)
    const r = compare(y, x, rules)
    expect(r.critical).toBe(0)
    expect(r.rows.find(q => q.kind === 'material')).toMatchObject({
      level: 'same',
      reason: '표기 규칙: 재질 SS275 = SS400',
    })
  })
  it('규칙을 등록하면 동일품으로 확정할 수 있고, 규칙을 끄면 다시 확인하게 한다', () => {
    const all = [y, x]
    expect(blockersOf(y, x, context(all))).toHaveLength(1)
    const v = [judge(all, [], context(all, rules), ask(y, x, 'same', { seenRules: [key] }))]
    expect(status(v, y, x, context(all, rules))!.stale).toBeNull()
    expect(status(v, y, x, context(all))!.stale).toContain('표기 규칙')
    expect(groups.buildParts(all, v, context(all)).parts).toEqual([])
  })
  it('규칙은 이어 붙이지 않는다', () => {
    const z = with_(c, 'S45C', 'SM400A')
    expect(compare(y, z, rules).critical).toBe(1)
  })
  it('설정에 저장되고, 쓰지 않기로 한 것도 남으며, 이전 백업이면 지금 규칙을 지킨다', () => {
    const s = withRule(withRule(DEFAULT_SETTINGS, rule(key)), rule('coarse', false))
    expect([...activeRules(s)]).toEqual([key])
    expect(withRule(s, rule(key, false)).rules).toHaveLength(2)
    expect(activeRules(withRule(s, rule(key, false)))).toEqual(NO_RULES)
    expect(parseSettings(JSON.parse(JSON.stringify(s)))).toEqual(s)
    const { rules: _r, ...old } = DEFAULT_SETTINGS
    expect(fillMissing(old, s).rules).toEqual(s.rules)
  })
  it('동일품 쌍의 표기 차이를 제안하고, 비동일품에서도 나왔으면 알린다', () => {
    const p = with_(a, 'S45C', 'GC200'),
      q = with_(b, 'S45C', 'FC200'),
      r = with_(with_(c, 'S45C', 'FC200'), '6-Ø14', '6-Ø16'),
      all = [p, q, r],
      parts = buildParts(all, after(all, [p, q, 'same'], [p, r, 'different'])),
      found = proposalsFrom(parts, new Set())
    expect(found).toMatchObject([{ support: [{}], against: [{}] }])
    expect(proposalsFrom(parts, new Set([found[0]!.key]))).toEqual([])
  })
})

describe('확정된 부품과 비교', () => {
  const extra = [
      ['dimension', '80'],
      ['dimension', 'Ø41 H7'],
    ] as const,
    p = drawing('p', 'M20x1.5', extra),
    q = drawing('q', 'M20x1.5', extra),
    parts = buildParts([p, q], after([p, q], [p, q, 'same'])),
    fresh = drawing('n', 'M20x1.5', extra),
    match = (t: DrawingRecord) => matchParts(t, parts, NO_RULES)
  it('값이 모두 같으면 의심할 값이 없다', () =>
    expect(match(fresh)).toMatchObject([{ suspect: null, comparison: { critical: 0 } }]))
  it.each([
    ['6-Ø14', '6-Ø74'],
    ['80', '60'],
    ['Ø120', '120'],
    ['Ø41 H7', 'Ø41 67'],
    ['S45C', 'S46C'],
    ['M20x1.5', 'M20x7.5'],
  ])('하나만 다르면(%s→%s) 어느 값인지 알린다', (from, to) =>
    expect(match(with_(fresh, from, to))[0]!.suspect).toMatchObject({
      text: to,
      expected: from,
      ids: [expect.any(String)],
    }),
  )
  it('빠진 값도 알리고, 둘 이상 다르면 단정하지 않는다', () => {
    const lost = { ...fresh, reading: { ...fresh.reading!, items: fresh.reading!.items.filter(i => i.text !== '80') } }
    expect(match(lost)[0]!.suspect).toMatchObject({ text: null, expected: '80', ids: [] })
    expect(match(with_(with_(fresh, '80', '60'), 'Ø120', 'Ø126'))[0]!.suspect).toBeNull()
  })
  it('묶음의 도면끼리도 다른 값이면 의심하지 않는다', () => {
    const q2 = drawing('q', 'M20x1.5', [
        ['dimension', '82'],
        ['dimension', 'Ø41 H7'],
      ]),
      ps = buildParts([p, q2], after([p, q2], [p, q2, 'same']))
    expect(matchParts(with_(fresh, '80', '60'), ps, NO_RULES)[0]!.suspect).toBeNull()
  })
  it('이미 묶였거나 비동일품으로 판정한 도면에는 묻지 않는다', () => {
    expect(match(p)).toEqual([])
    const n = with_(fresh, '80', '60'),
      all = [p, q, n]
    expect(matchParts(n, buildParts(all, after(all, [p, q, 'same'], [n, p, 'different'])), NO_RULES)).toEqual([])
  })
  it('겹치는 값이 적은 부품은 보여 주지 않는다', () =>
    expect(
      match(
        drawing('z', 'M5', []).reading
          ? { ...fresh, reading: { ...fresh.reading!, items: fresh.reading!.items.slice(0, 2) } }
          : fresh,
      ),
    ).toEqual([]))
})
