import { describe, expect, it } from 'vitest'
import { findCandidates } from '../../src/domain/candidates'
import { decide, decisionOf } from '../../src/domain/decisions'
import { compare } from '../../src/domain/compare'
import { featuresOf, parseFeature } from '../../src/domain/features'
import { parseRecord } from '../../src/domain/schema'
import type { DrawingRecord, ItemKind, ReadingItem } from '../../src/domain/types'
import { page, record } from './fixtures'

type Value = readonly [ItemKind, string, ReadingItem['status']?]
const drawing = (id: string, values: readonly Value[], o: Partial<DrawingRecord> = {}): DrawingRecord =>
  record({
    id,
    name: `${id}.pdf`,
    sha256: id.padEnd(64, '0'),
    reading: {
      status: 'done',
      engine: 'e',
      readAt: 't',
      pages: [{ page: 1, rotation: 0 }],
      hidden: 0,
      emptyLabels: [],
      items: values.map(([kind, text, status = 'confirmed'], i) => ({
        id: `t${i}`,
        page: 1,
        kind,
        text,
        raw: text,
        source: 'pdf',
        confidence: null,
        bbox: [0, 0, 0.1, 0.1],
        turn: 0,
        corrected: false,
        incomplete: false,
        status,
      })),
    },
    ...o,
  })
const HUB: readonly Value[] = [
  ['material', 'S45C'],
  ['hole', '6-Ø14'],
  ['dimension', 'PCD 95'],
  ['dimension', '80'],
  ['dimension', 'Ø120'],
  ['dimension', 'Ø40 H7'],
]
const swap = (from: string, to: string, status?: ReadingItem['status']) =>
  HUB.map((v): Value => (v[1] === from ? [v[0], to, status] : v))
const rows = (a: readonly Value[], b: readonly Value[]) =>
  compare(drawing('a', a), drawing('b', b))
    .rows.filter(r => r.level !== 'same' && (r.a || r.b))
    .map(r => [r.level, r.a?.text ?? null, r.b?.text ?? null])

describe('값의 뜻으로 비교', () => {
  it.each([
    ['hole', '6-Ø14', '6 × ø14'],
    ['dimension', 'PCD 95', 'P.C.D 95'],
    ['thread', 'M20x1.5', 'M20 X 1.50'],
    ['dimension', '90 ±0.1', '90±0.10'],
    ['dimension', 'Ø55 +0.03 0', 'Ø55 (+0.03/0)'],
    ['material', 'SUS 304', 'STS304'],
    ['material', 'SM45C', 'S45C'],
  ] as const)('%s %s = %s', (k, a, b) => {
    const key = (t: string) => {
      const f = parseFeature(k, t)
      return `${f.core}|${f.detail}`
    }
    expect(key(a)).toBe(key(b))
  })
  it.each([
    ['dimension', 'Ø40 H7', 'Ø40 h7'],
    ['dimension', 'Ø40', 'R40'],
    ['hole', '6-Ø14', '4-Ø14'],
    ['thread', 'M20x1.5', 'M20x2.5'],
  ] as const)('%s %s ≠ %s', (k, a, b) => {
    const key = (t: string) => {
      const f = parseFeature(k, t)
      return `${f.core}|${f.detail}`
    }
    expect(key(a)).not.toBe(key(b))
  })
  it('제외한 값과 읽지 못한 글자는 비교에 쓰지 않는다', () =>
    expect(
      featuresOf(
        drawing('a', [
          ['hole', '6-Ø14', 'ignored'],
          ['unread', '', 'pending'],
          ['dimension', '80'],
        ]),
      ).values.map(f => f.text),
    ).toEqual(['80']))
})

describe('중요 차이', () => {
  it('표기만 다르면 차이가 없다', () =>
    expect(
      rows(HUB, [
        ['material', 'SM45C'],
        ['hole', '6xØ14'],
        ['dimension', 'P.C.D 95'],
        ['dimension', 'Ø120'],
        ['dimension', '80'],
        ['dimension', 'Ø40H7'],
      ]),
    ).toEqual([]))
  it.each([
    ['6-Ø14', '6-Ø12'],
    ['6-Ø14', '4-Ø14'],
    ['S45C', 'SUS304'],
    ['PCD 95', 'PCD 100'],
  ])('%s → %s', (a, b) => expect(rows(HUB, swap(a, b))).toEqual([['critical', a, b]]))
  it('나사 피치', () =>
    expect(
      rows(
        [
          ['thread', 'M20x1.5'],
          ['dimension', '80'],
        ],
        [
          ['thread', 'M20x2.5'],
          ['dimension', '80'],
        ],
      ),
    ).toEqual([['critical', 'M20x1.5', 'M20x2.5']]))
  it('나사 피치가 한쪽에만 있으면 단정하지 않는다', () =>
    expect(
      rows(
        [
          ['thread', 'M20'],
          ['dimension', '80'],
        ],
        [
          ['thread', 'M20x2.5'],
          ['dimension', '80'],
        ],
      ),
    ).toEqual([['check', 'M20', 'M20x2.5']]))
  it('치수와 공차 차이는 일반 차이, 한쪽에만 있는 공차는 확인 필요', () => {
    expect(rows(HUB, swap('80', '82'))).toEqual([['different', '80', '82']])
    expect(rows(HUB, swap('Ø40 H7', 'Ø40 H8'))).toEqual([['different', 'Ø40 H7', 'Ø40 H8']])
    expect(rows(HUB, swap('Ø40 H7', 'Ø40'))).toEqual([['check', 'Ø40 H7', 'Ø40']])
  })
  it('단위가 다르면 숫자를 비교할 수 없으므로 중요 차이다', () =>
    expect(rows([...HUB, ['unit', 'mm']], [...HUB, ['unit', 'inch']])).toEqual([['critical', 'mm', 'inch']]))
  it('상대 도면에 값이 없을 때: 확인을 마쳤으면 중요 차이, 아니면 확인 필요', () => {
    const none = HUB.filter(v => v[0] !== 'hole')
    expect(rows(HUB, none)).toEqual([['critical', '6-Ø14', null]])
    expect(
      rows(
        HUB,
        none.map((v): Value => (v[1] === '80' ? [v[0], v[1], 'pending'] : v)),
      ),
    ).toEqual([['check', '6-Ø14', null]])
  })
  it('아직 확인하지 않은 값에서 나온 차이는 표시해 둔다', () => {
    const c = compare(drawing('a', HUB), drawing('b', swap('6-Ø14', '6-Ø12', 'pending')))
    expect(c.rows.find(r => r.level === 'critical')?.unconfirmed).toBe(true)
    expect(c.critical).toBe(1)
  })
  it('같은 값이 적힌 횟수만 다르면 확인 필요', () =>
    expect(
      rows(
        [
          ['dimension', '110'],
          ['dimension', '110'],
        ],
        [['dimension', '110']],
      ),
    ).toEqual([['check', '110', '110']]))
  it('두 도면을 바꿔 비교해도 결과가 같다', () => {
    const f = (x: DrawingRecord, y: DrawingRecord) => {
      const c = compare(x, y)
      return [c.critical, c.different, c.check, c.same, c.total]
    }
    const a = drawing('a', HUB),
      b = drawing('b', swap('6-Ø14', '6-Ø12').slice(1))
    expect(f(a, b)).toEqual(f(b, a))
  })
  it('종류를 알 수 없는 숫자와 읽지 못한 글자는 비교하지 못한 값으로 센다', () =>
    expect(
      compare(drawing('a', [...HUB, ['other', '6267'], ['unread', '', 'pending']]), drawing('b', HUB)).uncompared,
    ).toEqual({ a: 2, b: 0 }))
})

describe('후보 찾기', () => {
  const target = drawing('t', HUB),
    twin = drawing('twin', [...swap('80', '81')]),
    fake = drawing('fake', swap('6-Ø14', '6-Ø12')),
    far = drawing('far', [
      ['material', 'S45C'],
      ['dimension', '7'],
      ['hole', '2-Ø5'],
    ])
  const ids = (all: readonly DrawingRecord[], t = target) => findCandidates(t, all).map(c => c.record.id)
  it('중요 차이가 없는 도면이 먼저, 차이가 있는 도면도 숨기지 않으며, 겹치는 값이 거의 없으면 뺀다', () =>
    expect(ids([far, fake, twin, target])).toEqual(['twin', 'fake']))
  it('같은 묶음에서는 겹치는 값이 많은 순', () =>
    expect(ids([drawing('less', [...HUB.slice(0, 5), ['dimension', '7'], ['dimension', '9']]), twin])).toEqual([
      'twin',
      'less',
    ]))
  it('도번이 같으면 값이 달라도 보여 준다', () => {
    const old = drawing('old', [
        ['drawingNo', 'A-1'],
        ['dimension', '5'],
      ]),
      c = findCandidates(drawing('t', [...HUB, ['drawingNo', 'a1']]), [old])
    expect(c).toHaveLength(1)
    expect(c[0]!.sameNumber).toBe(true)
  })
  it('같은 파일, 판독하지 않은 도면, 자기 자신은 뺀다', () =>
    expect(ids([target, { ...target, id: 'copy' }, record({ id: 'none', sha256: 'n'.repeat(64) })])).toEqual([]))
  it('같은 파일이 여러 번 등록돼 있으면 한 번만 보여 준다', () =>
    expect(ids([twin, { ...twin, id: 'twin2' }])).toHaveLength(1))
  it('도면이 많아도 빠르고, 비슷한 도면을 놓치지 않는다', () => {
    const many = Array.from({ length: 3000 }, (_, i) =>
      drawing(`n${i}`, [
        ['material', 'S45C'],
        ['hole', `${(i % 9) + 2}-Ø${(i % 30) + 3}`],
        ['dimension', `${i % 200}`],
        ['dimension', `Ø${i % 170}`],
        ['dimension', '80'],
      ]),
    )
    const at = performance.now(),
      found = ids([...many, twin])
    expect(found[0]).toBe('twin')
    expect(performance.now() - at).toBeLessThan(1000)
  })
})

describe('사람의 선택', () => {
  const a = drawing('a', HUB),
    b = drawing('b', HUB)
  it('파일 내용으로 기억해 복원으로 ID가 바뀌어도 이어지고, 취소할 수 있다', () => {
    const chosen = decide(a, b, 'selected', 't')
    expect(decisionOf(chosen, { ...b, id: 'new' })).toEqual({ choice: 'selected', stale: false })
    expect(decisionOf(decide(chosen, b, 'excluded', 't'), b)?.choice).toBe('excluded')
    expect(decisionOf(decide(chosen, b, null, 't'), b)).toBeNull()
    expect(parseRecord(chosen).decisions).toHaveLength(1)
  })
  it('선택한 뒤 어느 한쪽의 값이 바뀌면 다시 확인하게 한다', () => {
    const chosen = decide(a, b, 'selected', 't'),
      changed = drawing('b', swap('6-Ø14', '6-Ø12'))
    expect(decisionOf(chosen, changed)?.stale).toBe(true)
    expect(decisionOf({ ...chosen, reading: changed.reading }, b)?.stale).toBe(true)
  })
})

describe('리뷰에서 재현된 사례', () => {
  const pair = (kind: ItemKind, a: string, b: string) =>
    rows(
      [
        [kind, a],
        ['dimension', '80'],
      ],
      [
        [kind, b],
        ['dimension', '80'],
      ],
    ).map(r => r[0])
  it.each([
    ['thread', 'M10 P1.5', 'M10 P1'],
    ['hole', '4-Ø9 DP10.5', '4-Ø9 DP10'],
    ['hole', '4-Ø9 Ø14.5 DP5', '4-Ø9 Ø14 DP5'],
    ['hole', '4-Ø9 깊이 5 Ø14 깊이 10', '4-Ø9 깊이 10 Ø14 깊이 5'],
    ['hole', '4-Ø9 ⌴Ø14', '4-Ø9 ⌵Ø14'],
    ['dimension', 'Ø14 THRU', 'Ø12 THRU'],
    ['dimension', 'Ø14 깊이 20', 'Ø14 THRU'],
    ['dimension', 'Ø95 PCD', 'Ø100 PCD'],
    ['unit', '㎜', '인치'],
    ['material', 'AL6061-T6', 'AL6061-T5'],
  ] as const)('중요 차이: %s %s / %s', (k, a, b) => expect(pair(k, a, b)).toEqual(['critical']))
  it.each([
    ['thread', 'M10x1.5', 'M10 P1.5'],
    ['thread', 'M8 DP20', 'M8 DP 20'],
    ['thread', 'M20-6H', 'M20 6H'],
    ['hole', '4-Ø9 THRU', '4-Ø9 관통'],
    ['hole', '4-Ø9 THRU', '4-Ø9 thru'],
    ['hole', '4-Ø9 깊이 10', '4-Ø9 DP 10'],
    ['hole', '4-Ø9 DP10.5', '4-Ø9 DP10.50'],
    ['hole', '6-Ø14 PCD 95', '6-Ø14 P.C.D 95'],
    ['material', 'AL6061', 'A6061'],
    ['material', 'AL6061-T6', 'AL6061 T6'],
    ['unit', 'mm', '㎜'],
    ['unit', 'inch', 'in'],
    ['dimension', 'Ø95 PCD', 'PCD 95'],
  ] as const)('같음: %s %s / %s', (k, a, b) => expect(pair(k, a, b)).toEqual([]))
  it.each([
    ['hole', '4-Ø5"', '4-Ø5'],
    ['dimension', 'Ø5"', 'Ø5'],
    ['material', 'GC200', 'FC200'],
    ['material', 'AL6061', 'AL6061-T6'],
    ['thread', 'M20x1.5', 'M20x1.5-6H'],
  ] as const)('확인 필요: %s %s / %s', (k, a, b) => expect(pair(k, a, b)).toEqual(['check']))
  it('1-Ø14와 Ø14는 같은 구멍일 수 있다', () =>
    expect(
      rows(
        [
          ['hole', '1-Ø14'],
          ['dimension', '80'],
        ],
        [
          ['dimension', 'Ø14'],
          ['dimension', '80'],
        ],
      ),
    ).toEqual([['check', '1-Ø14', 'Ø14']]))
  it('구멍일 수 있는 지름 차이는 이유에 알린다', () =>
    expect(
      compare(drawing('a', [['dimension', 'Ø14']]), drawing('b', [['dimension', 'Ø12']])).rows.find(
        r => r.level === 'different',
      )?.reason,
    ).toContain('구멍이면'))

  it('덜 읽은 도면에 없는 값은 없다고 단정하지 않는다', () => {
    const b = drawing(
        'b',
        HUB.filter(v => v[0] !== 'hole'),
      ),
      level = (x: DrawingRecord) => compare(drawing('a', HUB), x).rows.find(r => r.a?.text === '6-Ø14')?.level
    expect(level(b)).toBe('critical')
    expect(level({ ...b, reading: { ...b.reading!, hidden: 5 } })).toBe('check')
    expect(level({ ...b, pageCount: 2, pages: [page(), page({ page: 2 })] })).toBe('check')
    expect(level(drawing('b', [...HUB.filter(v => v[0] !== 'hole'), ['other', '6-14 DRILL']]))).toBe('check')
    expect(
      level(drawing('b', [...HUB.filter(v => v[0] !== 'hole'), ['note', '2. 일반공차는 KS B ISO 2768-m 적용']])),
    ).toBe('critical')
  })
  it('양쪽 모두 재질이 없으면 비교하지 못했음을 알리고, 거칠기도 비교하지 못한 값으로 센다', () => {
    const c = compare(
      drawing('a', [
        ['dimension', '80'],
        ['roughness', 'Ra1.6'],
      ]),
      drawing('b', [['dimension', '80']]),
    )
    expect(c.rows.filter(r => !r.a && !r.b).map(r => [r.kind, r.level])).toEqual([
      ['unit', 'check'],
      ['material', 'check'],
    ])
    expect(c.uncompared.a).toBe(1)
    expect(c.total).toBe(1)
  })
  it('같은 값 가운데 확인하지 않은 수를 따로 센다', () =>
    expect(compare(drawing('a', HUB), drawing('b', swap('80', '80', 'pending')))).toMatchObject({
      same: 6,
      sameUnconfirmed: 1,
    }))

  it('고른 도면은 겹치는 값이 없어져도 목록에 남는다', () => {
    const t = decide(drawing('t', HUB), drawing('x', HUB), 'selected', 't')
    expect(
      findCandidates(t, [
        drawing('x', [
          ['dimension', '7'],
          ['dimension', '9'],
        ]),
      ]).map(c => c.record.id),
    ).toEqual(['x'])
  })
  it('구멍이 다른 도면이 많아도 중요 차이가 없는 도면을 밀어내지 않는다', () => {
    const t = drawing('t', [
        ['hole', '6-Ø14'],
        ['dimension', '80'],
        ['dimension', '90'],
      ]),
      others = Array.from({ length: 70 }, (_, i) =>
        drawing(`n${i}`, [
          ['hole', '6-Ø12'],
          ['dimension', '80'],
          ['dimension', '90'],
        ]),
      )
    const rich = drawing('rich', [
      ['hole', '6-Ø14'],
      ['dimension', '80'],
      ['dimension', '90'],
      ...Array.from({ length: 9 }, (_, i): Value => ['dimension', `R${i + 1}`, 'pending']),
    ])
    expect(findCandidates(t, [...others, rich])[0]!.record.id).toBe('rich')
  })
  it('어느 쪽에서 찾아도 서로 나온다', () => {
    const t = drawing('t', HUB),
      one = drawing('one', [['hole', '6-Ø14']])
    expect([findCandidates(t, [one]).length, findCandidates(one, [t]).length]).toEqual([1, 1])
  })
  it('한글이 든 도번을 구분한다', () =>
    expect(
      findCandidates(
        drawing('t', [
          ['drawingNo', '가-100'],
          ['dimension', '80'],
        ]),
        [
          drawing('o', [
            ['drawingNo', '나-100'],
            ['dimension', '80'],
          ]),
        ],
      )[0]!.sameNumber,
    ).toBe(false))
})
