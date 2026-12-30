import { describe, expect, it } from 'vitest'
import { analyze } from '../../src/analysis/compute'
import { guessPartType, suggestRoles } from '../../src/analysis/roles'
import { ANALYSIS_KEYS, type AnalysisKey, type PartType, type Role } from '../../src/domain/partKinds'
import { applySuggested, changeType, scoped } from '../../src/analysis/options'
import { setRoles } from '../../src/domain/reading'
import { parseRecord } from '../../src/domain/schema'
import { numbersOf } from '../../src/handoff/numbers'
import { DEFAULT_SETTINGS, fillMissing } from '../../src/domain/settings'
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

const onPage = (d: DrawingRecord, from: number, page: number): DrawingRecord => ({
  ...d,
  reading: { ...d.reading!, items: d.reading!.items.map((i, n) => (n >= from ? { ...i, page } : i)) },
})
const mm: V = ['unit', 'mm'],
  NOTE: V = ['note', 'ISO 2768-m'],
  basisOf = (r: ReturnType<typeof run>) => r.lines.map(l => l.basis).join()

describe('공차와 가공 표기를 나눈다', () => {
  it.each([
    ['dimension', 'Ø20 H7 THRU', '20 ~ 20.021 mm'],
    ['dimension', 'Ø10 +0.1/0 깊이 20', '10 ~ 10.1 mm'],
    ['dimension', 'Ø8 H7 ⌴Ø12', '8 ~ 8.015 mm'],
    ['dimension', 'Ø40 m6', '40.009 ~ 40.025 mm'],
    ['hole', '4-Ø10 H7', '10 ~ 10.015 mm'],
  ] as const)('%s %s', (kind, text, want) => {
    const d = drawing([mm, NOTE, [kind, text]])
    expect(values(run(d, 'flange', 'limits'))).toEqual([want])
    expect(run(d, 'flange', 'general').lines).toEqual([])
    expect(values(run(d, 'flange', 'tolerance'))).toEqual([text])
  })
  it.each(['Ø40 M7', 'Ø40 H7 (+0.025/0)', '80 +0.10'])('풀지 못한 공차 %s도 빠뜨리지 않고 알린다', text => {
    const d = drawing([mm, NOTE, ['dimension', text]])
    expect(run(d, 'flange', 'limits').lines).toMatchObject([{ label: text, value: '계산하지 못함', warn: true }])
    expect(run(d, 'flange', 'general').lines).toEqual([])
    expect(values(run(d, 'flange', 'tolerance'))).toEqual([text])
  })
  it('반지름과 모따기에는 길이 공차표를 쓰지 않는다', () =>
    expect(
      run(drawing([mm, NOTE, ['dimension', 'SR20'], ['dimension', 'R5'], ['dimension', 'C1']]), 'flange', 'general')
        .lines,
    ).toEqual([]))
  it('전달 자료: M20x3의 3은 길이일 수 있어 피치로 보지 않고, Ø9 M8은 나사일 수 있다', () => {
    expect(numbersOf('thread', 'M20x3').nominal).toBeNull()
    expect(numbersOf('thread', 'M20x2.5').pitch).toBe(2.5)
    expect(numbersOf('dimension', 'Ø9 M8').nominal).toBeNull()
    expect(numbersOf('dimension', 'Ø40 m6').condition).toBe('m6')
  })
})

describe('구멍', () => {
  const vol = (...extra: readonly V[]) => run(drawing([...HUB, ...extra]), 'flange', 'volume')
  it('표기만 다른 같은 구멍은 한 번만 뺀다', () => {
    const r = vol(['hole', '6 - Ø14'], ['hole', '6xØ14'])
    expect(values(r)).toEqual(['299 cm³'])
    expect(basisOf(r)).toContain('여러 번 적힌')
    expect(run(drawing([...HUB, ['hole', '6 - Ø14']]), 'flange', 'pitch').status).toBe('done')
  })
  it('조건이 다르면 같은 구멍인지 묻는다', () =>
    expect(vol(['hole', '6-Ø14 THRU']).missing.join()).toContain('같은 구멍인지'))
  it('개수 없이 치수로 읽힌 구멍을 숨기지 않는다', () => {
    expect(vol(['dimension', 'Ø8 THRU']).missing.join()).toContain('Ø8 THRU')
    expect(vol(['dimension', 'Ø40 THRU', 'bore']).status).toBe('done')
  })
  it('빼지 않은 나사 구멍과 확인하지 않은 값을 알린다', () => {
    expect(basisOf(vol(['thread', '4-M12 TAP']))).toContain('4-M12 TAP')
    const r = vol(['unread', '', null, 'pending'])
    expect(r.lines[0]!.warn).toBe(true)
    expect(basisOf(r)).toContain('확인하지 않')
  })
  it('관통이라고 적힌 것과 관통으로 가정한 것을 나눈다', () => {
    expect(basisOf(vol())).toContain('6-Ø14은 깊이 표기가 없어 관통으로 보고 뺐습니다')
    const r = run(drawing(swap('6-Ø14', ['hole', '6-Ø14 H7 THRU'])), 'flange', 'volume')
    expect(values(r)).toEqual(['299 cm³'])
    expect(basisOf(r)).toContain('관통 구멍 6-Ø14 H7 THRU')
  })
  it('나사 구멍이 함께 있으면 PCD에 있는 것을 단정하지 않는다', () =>
    expect(
      run(drawing([mm, ['dimension', 'PCD 95'], ['thread', '4-M8'], ['hole', '2-Ø6']]), 'flange', 'pitch').status,
    ).toBe('missing'))
  it('여러 쪽이면 쪽을 고르기 전에는 섞지 않는다', () => {
    const d = onPage(drawing([...HUB, ['hole', '8-Ø20']]), HUB.length, 2)
    expect(run(d, 'flange', 'volume').missing.join()).toContain('쪽')
    const at = (page: number | 'all') =>
      analyze({ ...d, analysis: { partType: 'flange', items: ['volume'], page } }, DEFAULT_SETTINGS)[0]!
    expect(at(1).lines[0]!.value).toBe('299 cm³')
    expect(at('all').lines[0]!.value).toBe('264 cm³')
    expect(at(2).status).toBe('missing')
  })
})

describe('치수 모순이 있으면 추정하지 않는다', () => {
  const STEP = (total: string | null, ...rest: readonly V[]): readonly V[] => [
      mm,
      ['material', 'S45C'],
      ['dimension', 'Ø30', 'segD1'],
      ['dimension', '40', 'segL1'],
      ...(total ? [['dimension', total, 'length'] as V] : []),
      ...rest,
    ],
    TWO: readonly V[] = [
      ['dimension', 'Ø60', 'segD2'],
      ['dimension', '90', 'segL2'],
    ]
  it('일부 단만 정했거나 전체 길이를 모르면 중량이 나오지 않는다', () => {
    expect(run(drawing(STEP('100')), 'stepped', 'weight').status).toBe('missing')
    expect(run(drawing(STEP('100')), 'stepped', 'stock').status).toBe('missing')
    expect(run(drawing(STEP(null, ...TWO)), 'stepped', 'volume').missing).toContain('전체 길이')
  })
  it('내경이 어느 단보다 크면 알린다', () => {
    const d = drawing(STEP('130', ...TWO, ['dimension', 'Ø40', 'bore']))
    expect(run(d, 'stepped', 'consistency').lines[0]).toMatchObject({ warn: true })
    expect(run(d, 'stepped', 'weight').status).toBe('missing')
  })
  it('소재 크기도 모순이 있으면 내지 않는다', () => {
    expect(
      run(
        drawing([mm, ['dimension', 'Ø60', 'od'], ['dimension', 'Ø120', 'hubOd'], ['dimension', '80', 'length']]),
        'flange',
        'stock',
      ).status,
    ).toBe('missing')
    expect(run(drawing(STEP('50', ...TWO)), 'stepped', 'stock').status).toBe('missing')
    expect(values(run(drawing(STEP('130', ...TWO)), 'stepped', 'stock'))).toEqual(['Ø65 × 135 mm'])
  })
  it('반지름은 지름으로, 지름은 길이로 쓰지 않는다', () => {
    const d = (od: string, length: string) =>
      run(drawing([mm, ['dimension', od, 'od'], ['dimension', length, 'length']]), 'ring', 'stock')
    expect(d('R50', '10').missing.join()).toContain('R50')
    expect(d('Ø50', 'Ø10').status).toBe('missing')
    expect(d('Ø50', '10').status).toBe('done')
  })
  it('육각으로 정한 소재는 근거에 육각이라고 적는다', () => {
    const v: readonly V[] = [
      mm,
      ['dimension', '60', 'length'],
      ['dimension', 'Ø20', 'segD1'],
      ['dimension', '30', 'acrossFlats'],
    ]
    expect(basisOf(run(drawing(v), 'stepped', 'stock'))).toContain('육각')
  })
  it.each(['SS304', 'S45C 또는 AL6061', 'S45C/SCM440'])('재질 %s는 비중을 정하지 않는다', m =>
    expect(run(drawing(swap('S45C', ['material', m])), 'flange', 'weight').status).toBe('missing'),
  )
})

describe('제안', () => {
  const roles = (type: PartType, ...texts: readonly string[]) =>
    [...suggestRoles(drawing(texts.map(t => ['dimension', t] as const)), type)].map(
      ([id, role]) => `${texts[Number(id.slice(1))]}=${role}`,
    )
  it('가공 표기가 붙은 지름은 내경으로 제안하지 않는다', () => {
    expect(roles('flange', 'Ø120', 'Ø70', 'Ø14 THRU', '80', '14')).not.toContain('Ø14 THRU=bore')
    expect(roles('ring', 'Ø88', 'Ø9 THRU')).not.toContain('Ø9 THRU=bore')
  })
  it('전체 길이의 절반을 넘는 값은 두께로 제안하지 않는다', () =>
    expect(roles('flange', 'Ø120', 'Ø70', 'Ø40', '80', '66')).not.toContain('66=flangeT'))
  it('지름 글자가 그 단 가까이에 있을 때만 단으로 제안한다', () => {
    const at = (x: number): Bbox => [x, 0.1, x + 0.02, 0.12],
      v: readonly V[] = ['100', '30', '70', 'Ø30', 'Ø50'].map(t => ['dimension', t]),
      got = (a: number, b: number) => [
        ...suggestRoles(drawing(v, [at(0.3), at(0.1), at(0.5), at(a), at(b)]), 'stepped').values(),
      ]
    expect(got(0.1, 0.5)).toContain('segD2')
    expect(got(0.1, 0.12).filter(r => r.startsWith('segD'))).toEqual([])
  })
  it.each([
    ['베어링 하우징', null],
    ['BEARING HOUSING', null],
    ['SPRING SEAT', null],
    ['원판', 'ring'],
    ['BASE SHAFT', 'stepped'],
    ['기판 고정 축', 'stepped'],
    ['SHAFT BRACKET', 'plate'],
    ['압축기 커버', 'flange'],
    ['스핀들', 'stepped'],
  ] as const)('품명 %s', (name, want) => expect(guessPartType(drawing([['name', name]]))).toBe(want))
})

describe('사람의 선택을 잃지 않는다', () => {
  it('제안은 그 사이 정해진 역할을 덮지 않는다', () => {
    const r = setRoles(
        drawing(HUB).reading!,
        new Map<string, Role | null>([
          ['t4', 'none'],
          ['t5', null],
          ['t6', 'segD1'],
        ]),
      ),
      next = applySuggested(
        r,
        'flange',
        new Map<string, Role>([
          ['t4', 'length'],
          ['t5', 'flangeT'],
          ['t6', 'od'],
          ['t8', 'bore'],
        ]),
      )
    expect(next.items.map(i => i.role).slice(4)).toEqual(['none', 'flangeT', 'od', 'bore', 'hubOd'])
  })
  it('종류를 바꿨다가 돌아오면 고른 항목이 그대로다', () => {
    const start = { partType: 'flange' as const, items: ['weight' as const] },
      away = changeType(start, 'plate', DEFAULT_SETTINGS),
      back = changeType(away, 'flange', DEFAULT_SETTINGS)
    expect(away.items).toEqual(DEFAULT_SETTINGS.profiles.plate)
    expect(back.items).toEqual(['weight'])
    const d = { ...drawing(HUB), analysis: { ...away, page: 1 } }
    expect(parseRecord(JSON.parse(JSON.stringify(d)))).toEqual(d)
  })
  it('이전 백업에 없는 설정은 지금 값을 유지한다', () => {
    const { profiles: _p, allowanceDiameter: _d, allowanceLength: _l, ...old } = { ...DEFAULT_SETTINGS, minDpi: 77 },
      now = { ...DEFAULT_SETTINGS, allowanceLength: 9 }
    expect(fillMissing(old, now)).toMatchObject({ minDpi: 77, allowanceLength: 9 })
    expect(fillMissing({ ...now, allowanceLength: 3 }, now).allowanceLength).toBe(3)
  })
  it('고른 쪽의 치수만 남기고 재질 같은 공통 값은 그대로 쓴다', () => {
    const d = onPage(drawing(HUB), 4, 2)
    expect(scoped(d, { partType: 'flange', items: [], page: 2 }).reading!.items.map(i => i.text)).toEqual([
      'S45C',
      'mm',
      '80',
      '14',
      'Ø120',
      'Ø40 H7',
      'Ø70',
    ])
  })
})
