import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { analyze } from '../../src/analysis/compute'
import { limitsOf, generalTolerance } from '../../src/analysis/tolerance'
import { guessPartType, suggestRoles } from '../../src/analysis/roles'
import { ANALYSIS_KEYS, type AnalysisKey, type PartType, type Role } from '../../src/domain/partKinds'
import { rolesFor } from '../../src/analysis/options'
import { confirmItem, hasHumanWork, setRoles } from '../../src/domain/reading'
import { parseRecord } from '../../src/domain/schema'
import { DEFAULT_SETTINGS, parseSettings } from '../../src/domain/settings'
import { parseText } from '../../src/domain/parse'
import type { Bbox, DrawingRecord, ItemKind, ReadingItem } from '../../src/domain/types'
import { record } from './fixtures'

type V = readonly [ItemKind, string, (Role | null)?, ReadingItem['status']?]
const drawing = (values: readonly V[], boxes?: readonly Bbox[]): DrawingRecord =>
  record({
    reading: {
      status: 'done',
      engine: 'e',
      readAt: 't',
      pages: [{ page: 1, rotation: 0 }],
      hidden: 0,
      emptyLabels: [],
      items: values.map(([kind, text, role, status = 'confirmed'], i) => ({
        id: `t${i}`,
        page: 1,
        kind,
        text,
        raw: text,
        source: 'pdf',
        confidence: null,
        bbox: boxes?.[i] ?? [i / 100, 0, i / 100 + 0.01, 0.01],
        turn: 0,
        corrected: false,
        incomplete: false,
        status,
        ...(role ? { role } : {}),
      })),
    },
  })
const run = (d: DrawingRecord, partType: PartType, key: AnalysisKey) =>
  analyze({ ...d, analysis: { partType, items: ANALYSIS_KEYS } }, DEFAULT_SETTINGS).find(r => r.key === key)!
const HUB: readonly V[] = [
  ['material', 'S45C'],
  ['unit', 'mm'],
  ['hole', '6-Ø14'],
  ['dimension', 'PCD 95'],
  ['dimension', '80', 'length'],
  ['dimension', '14', 'flangeT'],
  ['dimension', 'Ø120', 'od'],
  ['dimension', 'Ø40 H7', 'bore'],
  ['dimension', 'Ø70', 'hubOd'],
]
const swap = (from: string, ...to: readonly V[]): readonly V[] => HUB.flatMap(v => (v[1] === from ? to : [v]))
const values = (r: ReturnType<typeof run>) => r.lines.map(l => l.value)

describe('허용 한계', () => {
  // ISO 286-2 표의 값
  it.each([
    [40, 'H7', 0.025, 0],
    [25, 'H8', 0.033, 0],
    [62, 'G7', 0.04, 0.01],
    [45, 'h6', 0, -0.016],
    [40, 'h7', 0, -0.025],
    [32, 'k6', 0.018, 0.002],
    [20, 'g6', -0.007, -0.02],
    [50, 'f7', -0.025, -0.05],
    [30, 'p6', 0.035, 0.022],
    [100, 'js7', 0.0175, -0.0175],
    [10, 'm6', 0.015, 0.006],
    [80, 'n6', 0.039, 0.02],
    [18, 'H7', 0.018, 0],
    [18.5, 'H7', 0.021, 0],
  ] as const)('Ø%d %s', (size, fit, upper, lower) => {
    const r = limitsOf(size, fit)!
    expect(r.upper).toBeCloseTo(upper, 6)
    expect(r.lower).toBeCloseTo(lower, 6)
  })
  it.each([
    ['±0.05', 0.05, -0.05],
    ['+0.03 0', 0.03, 0],
    ['0/-0.33', 0, -0.33],
    ['+0.021/+0.008', 0.021, 0.008],
  ] as const)('적힌 공차 %s', (t, upper, lower) => expect(limitsOf(22, t)).toEqual({ upper, lower }))
  it.each(['K7', 'P9', 'z6', '+0.10', 'H20'])('표에 없거나 한쪽만 적힌 %s는 계산하지 않는다', t =>
    expect(limitsOf(40, t)).toBeNull(),
  )
  it('500을 넘는 크기는 표에 없다', () => expect(limitsOf(501, 'H7')).toBeNull())
  // ISO 2768-1 표의 값
  it.each([
    ['m', 80, 0.3],
    ['m', 14, 0.2],
    ['m', 120, 0.3],
    ['m', 121, 0.5],
    ['f', 6, 0.05],
    ['c', 30, 0.5],
    ['v', 400, 2.5],
    ['v', 401, 4],
    ['m', 0.4, null],
    ['v', 2, null],
  ] as const)('일반공차 %s %d', (grade, size, want) => expect(generalTolerance(grade, size)).toBe(want))
})

describe('계산', () => {
  it('끼워맞춤과 적힌 공차의 한계 치수를 낸다', () =>
    expect(run(drawing([...HUB, ['dimension', '22 0/-0.33']]), 'flange', 'limits').lines).toMatchObject([
      { label: 'Ø40 H7', value: '40 ~ 40.025 mm' },
      { label: '22 0/-0.33', value: '21.67 ~ 22 mm' },
    ]))
  it('일반공차는 주석에 등급이 있을 때만 붙인다', () => {
    expect(run(drawing(HUB), 'flange', 'general')).toMatchObject({ status: 'missing' })
    const r = run(drawing([...HUB, ['note', '2. 일반공차는 KS B ISO 2768-m 적용']]), 'flange', 'general')
    expect(r.lines).toContainEqual(expect.objectContaining({ label: '80', value: '±0.3 mm' }))
    expect(r.lines.some(l => l.label.includes('H7'))).toBe(false)
    expect(run(drawing([...HUB, ['note', 'ISO 2768-m'], ['note', 'ISO 2768-f']]), 'flange', 'general').status).toBe(
      'missing',
    )
  })
  it('구멍 간격과 바깥 여유', () => {
    const r = run(drawing(HUB), 'flange', 'pitch')
    expect(values(r)).toEqual(['47.5 mm', '5.5 mm'])
    expect(r.lines[0]!.basis).toContain('등간격')
  })
  it('PCD나 구멍 묶음이 여럿이면 짝을 지어내지 않는다', () =>
    expect(run(drawing([...HUB, ['hole', '4-Ø9']]), 'flange', 'pitch').status).toBe('missing'))
  it('나사 기초 구멍', () => {
    expect(
      values(
        run(
          drawing([
            ['unit', 'mm'],
            ['thread', 'M20x1.5'],
            ['thread', '4-M8'],
            ['thread', 'M9'],
          ]),
          'stepped',
          'tap',
        ),
      ),
    ).toEqual(['18.5 mm', '6.8 mm', '계산하지 못함'])
  })
  it('치수 앞뒤가 맞는지 확인한다', () => {
    expect(run(drawing(HUB), 'flange', 'consistency').lines.every(l => !l.warn)).toBe(true)
    expect(
      run(drawing(swap('PCD 95', ['dimension', 'PCD 115'])), 'flange', 'consistency').lines.some(l => l.warn),
    ).toBe(true)
    const shaft = (total: string): readonly V[] => [
      ['unit', 'mm'],
      ['dimension', total, 'length'],
      ['dimension', '40', 'segL1'],
      ['dimension', '90', 'segL2'],
      ['dimension', '50', 'segL3'],
    ]
    expect(run(drawing(shaft('180')), 'stepped', 'consistency').lines[0]!.warn).toBe(false)
    expect(run(drawing(shaft('190')), 'stepped', 'consistency').lines[0]).toMatchObject({ warn: true })
  })
})

describe('추정', () => {
  it('플랜지 부피와 중량', () => {
    expect(values(run(drawing(HUB), 'flange', 'volume'))).toEqual(['299 cm³'])
    expect(values(run(drawing(HUB), 'flange', 'weight'))).toEqual(['약 2.35 kg'])
  })
  it('단차 축은 단마다 더하고 구멍을 뺀다', () =>
    expect(
      values(
        run(
          drawing([
            ['unit', 'mm'],
            ['material', 'SCM440'],
            ['dimension', 'Ø30', 'segD1'],
            ['dimension', '40', 'segL1'],
            ['dimension', 'Ø45 h6', 'segD2'],
            ['dimension', '90', 'segL2'],
            ['dimension', '130', 'length'],
            ['dimension', 'Ø10', 'bore'],
          ]),
          'stepped',
          'volume',
        ),
      ),
    ).toEqual(['161 cm³']))
  it('판재', () =>
    expect(
      values(
        run(
          drawing([
            ['unit', 'mm'],
            ['material', 'SS400'],
            ['dimension', '150 ±0.1', 'width'],
            ['dimension', '90 ±0.1', 'height'],
            ['dimension', 't10', 'thickness'],
            ['hole', '4-Ø11'],
          ]),
          'plate',
          'weight',
        ),
      ),
    ).toEqual(['약 1.03 kg']))
  it('소재 크기는 설정한 여유를 더한다', () => {
    expect(values(run(drawing(HUB), 'flange', 'stock'))).toEqual(['Ø125 × 85 mm'])
    const d = drawing(HUB)
    expect(
      analyze(
        { ...d, analysis: { partType: 'flange', items: ['stock'] } },
        { ...DEFAULT_SETTINGS, allowanceDiameter: 3, allowanceLength: 2 },
      )[0]!.lines[0]!.value,
    ).toBe('Ø123 × 82 mm')
  })
  it('소재가 육각이면 모서리까지 들어가는 크기를 쓴다', () =>
    expect(
      values(
        run(
          drawing([
            ['unit', 'mm'],
            ['dimension', '60', 'length'],
            ['dimension', 'Ø21.8', 'segD1'],
            ['dimension', '22 0/-0.33', 'acrossFlats'],
          ]),
          'stepped',
          'stock',
        ),
      ),
    ).toEqual(['Ø30.4 × 65 mm']))
  it.each([
    ['외경이 없음', swap('Ø120'), '전체 외경'],
    ['확정하지 않음', swap('Ø120', ['dimension', 'Ø120', 'od', 'pending']), '확정'],
    ['값이 둘', [...HUB, ['dimension', 'Ø130', 'od'] as V], '서로 다름'],
    ['단위가 인치', swap('mm', ['unit', 'inch']), 'mm'],
    ['구멍 확정 전', swap('6-Ø14', ['hole', '6-Ø14', null, 'pending']), '구멍'],
    ['앞뒤가 안 맞음', swap('Ø70', ['dimension', 'Ø130', 'hubOd']), '치수 앞뒤'],
  ] as const)('숫자를 지어내지 않는다: %s', (_, v, word) => {
    const r = run(drawing(v), 'flange', 'weight')
    expect(r).toMatchObject({ status: 'missing', lines: [] })
    expect(r.missing.join()).toContain(word)
  })
  it('비중을 모르는 재질은 중량을 내지 않지만 부피는 낸다', () => {
    const d = drawing(swap('S45C', ['material', 'PEEK']))
    expect(run(d, 'flange', 'weight').status).toBe('missing')
    expect(run(d, 'flange', 'volume').status).toBe('done')
  })
  it('같은 값이 두 뷰에 있으면 하나로 본다', () =>
    expect(run(drawing([...HUB, ['dimension', 'Ø120', 'od']]), 'flange', 'volume').status).toBe('done'))
  it('깊이가 따로 적힌 구멍은 빼지 않고 알린다', () => {
    const r = run(drawing(swap('6-Ø14', ['hole', '6-Ø14 깊이 5'])), 'flange', 'volume')
    expect(values(r)).toEqual(['312 cm³'])
    expect(r.lines[0]!.basis).toContain('6-Ø14 깊이 5')
  })
})

describe('추출', () => {
  it('찾은 값과 찾지 못한 항목을 나눠 알린다', () => {
    expect(values(run(drawing(HUB), 'flange', 'material'))).toEqual(['S45C'])
    expect(run(drawing(HUB), 'flange', 'roughness')).toMatchObject({ status: 'missing' })
    expect(run(drawing([['material', 'S45C', null, 'pending']]), 'flange', 'material').lines[0]!.value).toContain(
      '확인 안 함',
    )
  })
  it('고른 항목만 정해진 순서로 낸다', () =>
    expect(
      analyze(
        { ...drawing(HUB), analysis: { partType: 'flange', items: ['weight', 'material'] } },
        DEFAULT_SETTINGS,
      ).map(r => r.key),
    ).toEqual(['material', 'weight']))
})

describe('역할 제안', () => {
  const load = (set: string) =>
    JSON.parse(readFileSync(new URL(`../../../sample-data/${set}/truth.json`, import.meta.url), 'utf8')) as {
      id: string
      spec: { kind: string; name: string[]; [k: string]: unknown }
      texts: { text: string; kind: string; field: string | null; bbox: Bbox }[]
    }[]
  it.each(['basic', 'holdout'])('시험 도면(%s)의 치수를 틀리게 제안하지 않는다', set => {
    const wrong: string[] = []
    let right = 0,
      total = 0
    for (const d of load(set)) {
      const dims = d.texts.filter(t => ['dimension', 'hole', 'thread'].includes(t.kind)),
        r = drawing(
          dims.map(t => {
            const p = parseText(t.text)
            return [p.kind, p.text] as const
          }),
          dims.map(t => t.bbox),
        ),
        s = d.spec as unknown as Record<string, number> & { kind: string; seg: [number, number][] }
      const want = (role: Role): number | undefined => {
        const n = Number(role.slice(4)) - 1,
          seg = s.kind === 'shaft' ? (d.id.endsWith('_B') ? [...s.seg].reverse() : s.seg) : []
        return role.startsWith('segD')
          ? seg[n]?.[0]
          : role.startsWith('segL')
            ? seg[n]?.[1]
            : role === 'length' && s.kind === 'shaft'
              ? s.seg.reduce((a, x) => a + x[1], 0)
              : (
                  {
                    od: s.od,
                    hubOd: s.hub,
                    bore: s.bore,
                    length: s.length,
                    flangeT: s.thick,
                    width: s.w,
                    height: s.h,
                    thickness: s.thick,
                  } as Record<string, number | undefined>
                )[role]
      }
      const type = ({ flange: 'flange', shaft: 'stepped', plate: 'plate' } as const)[s.kind as 'flange']
      const got = suggestRoles(r, type)
      total += r.reading!.items.filter(i => i.kind === 'dimension' && !i.text.startsWith('PCD')).length
      for (const [id, role] of got) {
        const text = r.reading!.items.find(i => i.id === id)!.text,
          n = Number(/\d+(\.\d+)?/.exec(text)![0])
        if (want(role) === n || (s.kind === 'plate' && [s.w, s.h].includes(n))) right++
        else wrong.push(`${d.id} ${text}=${role}`)
      }
    }
    expect(wrong).toEqual([])
    expect(right / total).toBeGreaterThan(0.9)
  })
  it('부품 종류를 품명과 치수로 제안한다', () => {
    const g = (name: string, v: readonly V[] = HUB) => guessPartType(drawing([...v, ['name', name]]))
    expect([
      g('커플링 허브'),
      g('PIPE COUPLINGS', []),
      g('구동축', []),
      g('스페이서 링', [
        ['dimension', 'Ø88'],
        ['dimension', 'Ø36'],
      ]),
      g('고정 브래킷', []),
      g('알 수 없음', []),
    ]).toEqual(['flange', 'stepped', 'stepped', 'ring', 'plate', null])
  })
  it('치수가 많아 헷갈리면 제안하지 않는다', () =>
    expect(
      [
        ...suggestRoles(
          drawing(
            ['Ø8', 'Ø21.8', 'Ø10', 'Ø18.9', '60', '14', '4', '12', '7', '20.5', '7.2'].map(
              t => ['dimension', t] as const,
            ),
          ),
          'stepped',
        ).values(),
      ].filter(r => r.startsWith('seg')),
    ).toEqual([]))
})

describe('종류와 역할', () => {
  it('종류를 바꾸면 쓰지 않는 역할은 지우지 않고 계산에서만 뺀다', () => {
    const d = drawing([...HUB, ['dimension', '999', 'segL1'], ['dimension', '5', 'width']])
    expect(run(d, 'flange', 'consistency').lines.every(l => !l.warn)).toBe(true)
    expect(d.reading!.items.at(-1)!.role).toBe('width')
    expect(run(d, 'plate', 'volume').missing).toEqual(['세로', '두께'])
  })
  it('고를 수 있는 역할: 단은 쓰는 것보다 하나 더 보여 준다', () => {
    const r = drawing([['dimension', '5', 'segL4']])
    expect(rolesFor(r, 'stepped').at(-2)).toBe('segL5')
    expect(rolesFor(r, 'ring')).toEqual(['od', 'bore', 'length', 'none'])
    expect(rolesFor(r, 'other')).toEqual([])
    expect(rolesFor(drawing([['dimension', '5', 'segL12']]), 'stepped')).not.toContain('segL13')
  })
  it('역할만 정했어도 다시 읽기 전에 물어본다', () => {
    const plain = drawing([['dimension', '5', null, 'pending']]).reading!
    expect(hasHumanWork(plain)).toBe(false)
    expect(hasHumanWork(setRoles(plain, new Map([['t0', 'od']])))).toBe(true)
  })
})

describe('저장', () => {
  it('역할은 치수에만 남고, 값을 고쳐 확정해도 유지된다', () => {
    const r = setRoles(
      drawing(HUB).reading!,
      new Map([
        ['t6', 'bore'],
        ['t2', 'od'],
      ]),
    )
    expect(r.items[6]!.role).toBe('bore')
    expect(r.items[2]!.role).toBeUndefined()
    expect(confirmItem(r, 't6', 'Ø121', 'dimension').items[6]!.role).toBe('bore')
    expect(confirmItem(r, 't6', '4-Ø9', 'hole').items[6]!.role).toBeUndefined()
    expect(setRoles(r, new Map([['t6', null]])).items[6]!.role).toBeUndefined()
  })
  it('백업 형식을 통과하고, 이전 자료와 설정도 그대로 읽는다', () => {
    const d = { ...drawing(HUB), analysis: { partType: 'flange' as const, items: ['weight' as const] } }
    expect(parseRecord(JSON.parse(JSON.stringify(d)))).toEqual(d)
    expect(parseRecord(JSON.parse(JSON.stringify(record())))).toEqual(record())
    expect(() => parseRecord({ ...d, analysis: { partType: 'x', items: [] } })).toThrow()
    const { profiles: _p, allowanceDiameter: _d, allowanceLength: _l, ...old } = DEFAULT_SETTINGS
    expect(parseSettings(old)).toEqual(DEFAULT_SETTINGS)
  })
})
