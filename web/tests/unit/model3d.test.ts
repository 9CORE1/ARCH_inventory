import { readFileSync } from 'node:fs'
import { Vector3, type BufferGeometry } from 'three'
import { describe, expect, it } from 'vitest'
import { volumeOf } from '../../src/analysis/shape'
import type { PartType, Role } from '../../src/domain/partKinds'
import type { DrawingRecord, ItemKind, ReadingItem } from '../../src/domain/types'
import { geometriesOf } from '../../src/model3d/geometry'
import { modelOf } from '../../src/model3d/solid'
import { record } from './fixtures'

type V = readonly [ItemKind, string, (Role | null)?, ReadingItem['status']?, number?]
const drawing = (partType: PartType, values: readonly V[]): DrawingRecord =>
  record({
    analysis: { partType, items: [] },
    pageCount: 2,
    reading: {
      status: 'done',
      engine: 'e',
      readAt: 't',
      pages: [{ page: 1, rotation: 0 }],
      hidden: 0,
      emptyLabels: [],
      items: values.map(([kind, text, role, status = 'confirmed', page = 1], i) => ({
        id: `t${i}`,
        page,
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
        ...(role ? { role } : {}),
      })),
    },
  })
const HUB: readonly V[] = [
  ['unit', 'mm'],
  ['hole', '6-Ø14'],
  ['dimension', 'PCD 95'],
  ['dimension', '80', 'length'],
  ['dimension', '14', 'flangeT'],
  ['dimension', 'Ø120', 'od'],
  ['dimension', 'Ø40 H7', 'bore'],
  ['dimension', 'Ø70', 'hubOd'],
]
const SHAFT: readonly V[] = [
  ['unit', 'mm'],
  ['dimension', '100', 'length'],
  ['dimension', 'Ø20', 'segD1'],
  ['dimension', '30', 'segL1'],
  ['dimension', 'Ø40', 'segD2'],
  ['dimension', '70', 'segL2'],
]
const PLATE: readonly V[] = [
  ['unit', 'mm'],
  ['dimension', '120', 'width'],
  ['dimension', '80', 'height'],
  ['dimension', 't10', 'thickness'],
]
const swap = (all: readonly V[], from: string, ...to: readonly V[]) => all.flatMap(v => (v[1] === from ? to : [v]))
const model = (type: PartType, vs: readonly V[]) => {
  const r = modelOf(drawing(type, vs))
  if (!r.model) throw new Error(r.problems.join())
  return r.model
}
const problems = (type: PartType, vs: readonly V[]) => modelOf(drawing(type, vs)).problems?.join() ?? ''
/** 닫힌 면이면 삼각형마다 원점과 만든 사면체의 부피를 더한 값이 부피와 같다. */
const meshVolume = (gs: readonly BufferGeometry[]) =>
  gs.reduce((sum, raw) => {
    const p = (raw.index ? raw.toNonIndexed() : raw).getAttribute('position'),
      at = (i: number) => new Vector3().fromBufferAttribute(p, i)
    return (
      sum +
      Array.from({ length: p.count / 3 }, (_, i) => at(i * 3).dot(at(i * 3 + 1).cross(at(i * 3 + 2))) / 6).reduce(
        (a, b) => a + b,
        0,
      )
    )
  }, 0) / 1000

describe('3D 모양은 부피 추정과 같은 값을 쓴다', () => {
  it.each([
    ['flange', HUB],
    ['ring', [...HUB.slice(0, 4), HUB[5]!, HUB[6]!]],
    ['stepped', SHAFT],
    ['stepped', [...SHAFT, ['dimension', 'Ø10', 'bore'] as V]],
    ['plate', PLATE],
  ] as const)('%s: 그린 모양의 부피가 계산한 부피와 0.5%% 안에서 같다 %#', (type, vs) => {
    const want = volumeOf(drawing(type, vs), type).volume!.cm3,
      got = meshVolume(geometriesOf(model(type, vs).solid))
    expect(Math.abs(got - want) / want).toBeLessThan(0.005)
  })
  it('겉 크기가 치수와 같고 가운데가 원점이다', () => {
    const boxes = geometriesOf(model('flange', HUB).solid).map(g => {
        g.computeBoundingBox()
        return g.boundingBox!
      }),
      all = boxes[0]!.clone().union(boxes[1]!),
      size = all.getSize(new Vector3())
    expect(size.x).toBeCloseTo(80)
    expect(size.y).toBeCloseTo(120)
    expect(size.z).toBeCloseTo(120, 0)
    expect(all.getCenter(new Vector3()).length()).toBeLessThan(0.1)
    expect(boxes[0]!.min.x).toBeCloseTo(-40)
    expect(boxes[0]!.max.x).toBeCloseTo(-26)
  })
  it('단은 정한 순서대로 왼쪽부터 놓는다', () =>
    expect(model('stepped', SHAFT).solid).toEqual({
      kind: 'round',
      bore: 0,
      sections: [
        { outer: 20, length: 30, holes: null },
        { outer: 40, length: 70, holes: null },
      ],
    }))
})

describe('모르면 그리지 않는다', () => {
  it('종류나 쪽을 정하지 않았으면 그리지 않는다', () => {
    expect(modelOf({ ...drawing('flange', HUB), analysis: undefined }).problems).toEqual(['부품 종류'])
    expect(problems('other', HUB)).toContain('기타')
    expect(problems('flange', [...HUB, ['dimension', '5', null, 'confirmed', 2]])).toContain('쪽')
  })
  it('치수가 모자라거나 확정 전이거나 앞뒤가 맞지 않거나 mm가 아니면 이유를 알린다', () => {
    expect(problems('flange', swap(HUB, 'Ø70'))).toContain('허브 외경')
    expect(problems('flange', swap(HUB, 'Ø120', ['dimension', 'Ø120', 'od', 'pending']))).toContain('전체 외경 확정')
    expect(problems('flange', swap(HUB, 'Ø40 H7', ['dimension', 'Ø75', 'bore']))).toContain('치수 앞뒤')
    expect(problems('stepped', swap(SHAFT, '70', ['dimension', '60', 'segL2']))).toContain('치수 앞뒤')
    expect(problems('plate', swap(PLATE, 'mm', ['unit', 'inch']))).toContain('단위')
  })
  it.each([
    [swap(HUB, 'PCD 95'), 'PCD'],
    [[...HUB, ['hole', '2-Ø6'] as V], '어느 구멍'],
    [swap(HUB, '6-Ø14', ['hole', '6-Ø14 DP 10']), '깊이'],
    [swap(HUB, '6-Ø14', ['hole', '1-Ø14']), '하나뿐'],
    [swap(HUB, '6-Ø14', ['hole', '24-Ø14']), '겹쳐'],
    [swap(HUB, '6-Ø14', ['hole', '6-Ø14', null, 'pending']), '구멍 확정'],
  ])('구멍 자리를 모르면 몸통만 그리고 이유를 적는다 %#', (vs, why) => {
    const m = model('flange', vs)
    expect(m.solid).toMatchObject({ sections: [{ holes: null }, { holes: null }] })
    expect(m.omitted.join()).toContain(why)
  })
  it('판재와 축의 구멍은 자리를 몰라 그리지 않는다', () => {
    expect(model('plate', [...PLATE, ['hole', '4-Ø9']]).omitted[0]).toContain('4-Ø9')
    expect(model('stepped', [...SHAFT, ['hole', '1-Ø5']]).omitted[0]).toContain('위치')
  })
  it('가정한 것과 그리지 않은 것, 남은 값을 모두 적는다', () => {
    const m = model('flange', [...HUB, ['dimension', 'R5'], ['dimension', '33', 'none']])
    expect(m.solid).toMatchObject({ bore: 40, sections: [{ holes: { count: 6, size: 14, pcd: 95 } }, { holes: null }] })
    expect(m.size).toBe('Ø120 × 80 mm')
    expect(m.assumed.join()).toContain('시작 각도')
    expect(m.assumed.join()).toContain('관통으로 봄')
    expect(m.omitted.join()).toContain('R5, 33')
    expect(m.unsettled).toBe(false)
    expect(model('flange', [...HUB, ['dimension', '7', null, 'pending']]).unsettled).toBe(true)
  })
})

it('가상 도면의 정답 치수로 만든 모양은 정답 부피와 같다', () => {
  const area = (d: number) => (Math.PI / 4) * d * d,
    dim = (text: string | number, role: Role): V => ['dimension', String(text), role]
  const specs = ['basic', 'holdout']
    .flatMap(f =>
      (
        JSON.parse(readFileSync(new URL(`../../../sample-data/${f}/truth.json`, import.meta.url), 'utf8')) as {
          spec: {
            kind: string
            od: number
            hub: number
            bore: number
            length: number
            thick: number
            n: number
            hole: number
            pcd: number
            seg: [number, number][]
          }
        }[]
      ).map(t => t.spec),
    )
    .filter(s => s.kind !== 'plate')
  for (const s of specs) {
    const flange = s.kind === 'flange',
      vs: readonly V[] = flange
        ? [
            ['unit', 'mm'],
            ['hole', `${s.n}-Ø${s.hole}`],
            ['dimension', `PCD ${s.pcd}`],
            dim(`Ø${s.od}`, 'od'),
            dim(`Ø${s.hub}`, 'hubOd'),
            dim(`Ø${s.bore}`, 'bore'),
            dim(s.length, 'length'),
            dim(s.thick, 'flangeT'),
          ]
        : [
            ['unit', 'mm'],
            dim(
              s.seg.reduce((n, [, l]) => n + l, 0),
              'length',
            ),
            ...s.seg.flatMap(([d, l], i) => [dim(`Ø${d}`, `segD${i + 1}`), dim(l, `segL${i + 1}`)]),
          ]
    const want =
      (flange
        ? (area(s.od) - area(s.bore) - s.n * area(s.hole)) * s.thick +
          (area(s.hub) - area(s.bore)) * (s.length - s.thick)
        : s.seg.reduce((v, [d, l]) => v + area(d) * l, 0)) / 1000
    expect(
      Math.abs(meshVolume(geometriesOf(model(flange ? 'flange' : 'stepped', vs).solid)) - want) / want,
    ).toBeLessThan(0.005)
  }
  expect(specs.length).toBeGreaterThan(20)
})

describe('리뷰에서 찾은 문제', () => {
  const RING: readonly V[] = [
      ['unit', 'mm'],
      ['dimension', 'Ø120', 'od'],
      ['dimension', '20', 'length'],
    ],
    ring = (bore: string) => [...RING, ['dimension', bore, 'bore'] as V]
  it.each(['Ø40 DP 10', '4-Ø10', 'Ø40 THRU ⌴ Ø60', 'Ø40 PCD 80', 'Ø0'])(
    '내경 %s는 끝까지 뚫린 내경 하나가 아니므로 3D도 부피도 내지 않는다',
    t => {
      expect(problems('ring', ring(t))).toContain('내경')
      expect(volumeOf(drawing('ring', ring(t)), 'ring').volume).toBeUndefined()
    },
  )
  it.each(['Ø40', 'Ø40 H7', 'Ø40 THRU', 'Ø40 H7 THRU', '1-Ø40', 'Ø40 관통'])('내경 %s는 그린다', t =>
    expect(model('ring', ring(t)).solid).toMatchObject({ bore: 40 }),
  )
  it('단 지름에 개수가 있으면 쓰지 않는다', () =>
    expect(problems('stepped', swap(SHAFT, 'Ø20', ['dimension', '4-Ø20', 'segD1']))).toContain('1단 지름'))
  it.each([
    ['ring', swap(ring('Ø40'), '20', ['dimension', '0', 'length'])],
    ['plate', swap(PLATE, 't10', ['dimension', 't0', 'thickness'])],
    ['flange', swap(HUB, '14', ['dimension', '0', 'flangeT'])],
    ['stepped', [...SHAFT, ['dimension', 'Ø0', 'segD3'], ['dimension', '0', 'segL3']]],
  ] as const)('0인 치수가 있으면 3D도 부피도 내지 않는다: %s', (type, vs) => {
    expect(problems(type, vs)).toContain('0보다')
    expect(volumeOf(drawing(type, vs), type).volume).toBeUndefined()
  })
  it.each([
    [swap(HUB, '6-Ø14', ['hole', '200000-Ø0.0001']), '개가 넘어'],
    [swap(HUB, '6-Ø14', ['hole', '6-Ø0']), '풀 수 없음'],
    [[...HUB, ['thread', '4-M8'] as V], '나사'],
    [swap(HUB, '6-Ø14', ['hole', '6-Ø14 THRU PCD 100']), '서로 달라'],
    [swap(HUB, '6-Ø14', ['hole', '6-Ø14 THRU DP 10']), '깊이'],
  ])('구멍을 그리지 않고 이유를 적는다 %#', (vs, why) => {
    const m = model('flange', vs)
    expect(m.solid).toMatchObject({ sections: [{ holes: null }, { holes: null }] })
    expect(m.omitted.join()).toContain(why)
    expect(m.omitted.join()).toContain('PCD 95')
  })
  it.each(['6-Ø14 THRU PCD 95', '6-Ø14 PCD 95', '6-Ø14 THRU ⌴ Ø20 DP 8'])('구멍 %s는 그린다', t =>
    expect(model('flange', swap(HUB, '6-Ø14', ['hole', t])).solid).toMatchObject({
      sections: [{ holes: { count: 6 } }, {}],
    }),
  )
  it('관통과 깊이가 함께 적힌 구멍은 부피에서 빼지 않는다', () =>
    expect(
      volumeOf(drawing('flange', swap(HUB, '6-Ø14', ['hole', '6-Ø14 THRU DP 10'])), 'flange').volume!.basis,
    ).toContain('빼지 않았습니다'))
  it('쓴 값은 빠진 것으로 적지 않고, 쓰지 않은 값은 모두 적는다', () => {
    const drawn = model('flange', swap(HUB, '6-Ø14', ['dimension', '6-Ø14 THRU']))
    expect(drawn.solid).toMatchObject({ sections: [{ holes: { count: 6 } }, {}] })
    expect(drawn.omitted.join()).not.toMatch(/Ø14|PCD/)
    expect(model('flange', swap(HUB, '6-Ø14')).omitted.join()).toContain('PCD 95')
    expect(model('plate', [...PLATE, ['dimension', 'PCD 60'], ['dimension', 'Ø33', 'od']]).omitted.join()).toContain(
      'PCD 60, Ø33',
    )
  })
  it('속이 찬 축, 육각, 여러 번 적힌 구멍, 공차에 대한 가정을 적는다', () => {
    expect(model('stepped', SHAFT).assumed.join()).toContain('속이 찬')
    expect(model('stepped', [...SHAFT, ['dimension', 'Ø10', 'bore']]).assumed.join()).not.toContain('속이 찬')
    expect(model('stepped', [...SHAFT, ['dimension', '□24', 'acrossFlats']]).omitted.join()).toContain('육각')
    expect(model('flange', [...HUB, ['hole', '6xØ14']]).assumed.join()).toContain('하나로')
    expect(model('plate', PLATE).assumed.join()).toContain('기준 치수')
  })
})
