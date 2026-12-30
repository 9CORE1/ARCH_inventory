import { MAX_STEPS, type PartType, type Role } from '../domain/partKinds'
import { featuresOf } from '../domain/features'
import type { DrawingRecord } from '../domain/types'
import { hasRole, holesOf, itemsOf, pcdOf, roleName, roleSize, unitProblem, type Hole, type Input } from './inputs'
import type { Line } from './compute'

const area = (d: number) => (Math.PI / 4) * d * d,
  EPS = 1e-6
export const round = (n: number, digits = 3): number => Number(n.toFixed(digits))
/** 유효 숫자 세 자리. 추정값이 실제보다 정확해 보이지 않게 한다. */
export const rough = (n: number): number => Number(n.toPrecision(3))

export const stepsOf = (r: DrawingRecord): readonly number[] =>
  Array.from({ length: MAX_STEPS }, (_, i) => i + 1).filter(n => hasRole(r, `segD${n}`) || hasRole(r, `segL${n}`))
/** 여러 역할의 값을 한꺼번에 읽는다. 없는 것을 모두 알려 준다. */
export function need(
  r: DrawingRecord,
  roles: readonly Role[],
): { readonly at: (role: Role) => number; readonly problems: readonly string[] } {
  const found = new Map<Role, Input>(roles.map(role => [role, roleSize(r, role)]))
  return { at: role => found.get(role)!.size!, problems: [...found.values()].flatMap(i => i.problem ?? []) }
}

const less = (small: Role | string, a: number, big: Role | string, b: number): Line => ({
  label: `${small} < ${big}`,
  value: `${round(a)} < ${round(b)}`,
  basis: a < b ? '앞뒤가 맞습니다' : '앞뒤가 맞지 않습니다. 값이나 역할을 확인하세요',
  warn: a >= b,
})
const ORDERS: readonly (readonly [Role, Role])[] = [
  ['bore', 'hubOd'],
  ['hubOd', 'od'],
  ['bore', 'od'],
  ['flangeT', 'length'],
  ['thickness', 'width'],
  ['thickness', 'height'],
]

/** 읽은 치수끼리 모순이 없는지 본다. 잘못 읽은 값이나 잘못 정한 역할을 찾는 데 쓴다. */
export function consistencyOf(r: DrawingRecord): readonly Line[] {
  const size = (role: Role) => roleSize(r, role).size,
    steps = stepsOf(r),
    lengths = steps.map(n => size(`segL${n}`)),
    total = size('length'),
    sum = lengths.reduce<number>((n, l) => n + (l ?? 0), 0)
  const chain: readonly Line[] =
    total !== undefined && steps.length > 0 && lengths.every(l => l !== undefined)
      ? [
          {
            label: '단 길이의 합 = 전체 길이',
            value: `${round(sum)} / ${round(total)}`,
            basis:
              Math.abs(sum - total) < EPS
                ? '앞뒤가 맞습니다'
                : `${round(Math.abs(sum - total))} 차이가 납니다. 빠진 단이나 잘못 읽은 값을 확인하세요`,
            warn: Math.abs(sum - total) >= EPS,
          },
        ]
      : []
  const orders = ORDERS.flatMap(([a, b]) => {
    const x = size(a),
      y = size(b)
    return x !== undefined && y !== undefined && !(a === 'bore' && b === 'od' && size('hubOd') !== undefined)
      ? [less(roleName(a), x, roleName(b), y)]
      : []
  })
  const pcd = pcdOf(r).size,
    { holes } = holesOf(r),
    hole = holes.length === 1 ? holes[0]!.size : undefined,
    od = size('od'),
    inner = size('hubOd') ?? size('bore')
  const ring =
    pcd === undefined || hole === undefined
      ? []
      : [
          ...(od === undefined ? [] : [less('PCD + 구멍 지름', pcd + hole, '전체 외경', od)]),
          ...(inner === undefined
            ? []
            : [less(size('hubOd') === undefined ? '내경' : '허브 외경', inner, 'PCD − 구멍 지름', pcd - hole)]),
        ]
  const bore = size('bore'),
    bores = steps.flatMap(n => {
      const d = size(`segD${n}`)
      return bore === undefined || d === undefined ? [] : [less(roleName('bore'), bore, roleName(`segD${n}`), d)]
    })
  return [...chain, ...orders, ...bores, ...ring]
}

export interface Volume {
  readonly cm3: number
  readonly basis: string
  /** 확인하지 않은 값이 남아 있음 */ readonly warn: boolean
}
export type VolumeResult =
  | { readonly volume: Volume; readonly problems?: undefined }
  | { readonly volume?: undefined; readonly problems: readonly string[] }
const COMMON = '모따기·홈·나사산처럼 역할을 정하지 않은 모양은 넣지 않았습니다'

const list = (holes: readonly Hole[]) => holes.map(h => h.text).join(', ')
/** 무엇을 빼고 무엇을 빼지 않았는지 모두 적는다. */
function holeNotes(r: DrawingRecord, type: PartType, holes: readonly Hole[], cut: readonly Hole[]): readonly string[] {
  const through = cut.filter(h => h.depth === 'through'),
    assumed = cut.filter(h => h.depth === 'assumed'),
    kept = holes.filter(h => !cut.includes(h)),
    twice = holes.filter(h => h.times > 1),
    bored = cut.filter(h => h.bored)
  // 축의 나사는 대개 바깥 나사이므로 탭이라고 적힌 것만 구멍으로 본다.
  const taps = itemsOf(r, 'thread')
    .filter(i => type !== 'stepped' || /TAP|탭/i.test(i.text))
    .map(i => i.text)
  return [
    ...(through.length > 0 ? [`관통 구멍 ${list(through)}을 뺐습니다`] : []),
    ...(assumed.length > 0 ? [`${list(assumed)}은 깊이 표기가 없어 관통으로 보고 뺐습니다`] : []),
    ...(kept.length > 0 ? [`깊이나 방향을 알 수 없는 구멍 ${list(kept)}은 빼지 않았습니다`] : []),
    ...(bored.length > 0 ? [`${list(bored)}의 자리파기는 빼지 않았습니다`] : []),
    ...(taps.length > 0 ? [`나사 ${[...new Set(taps)].join(', ')}은 구멍이더라도 빼지 않았습니다`] : []),
    ...(twice.length > 0 ? [`여러 번 적힌 ${list(twice)}은 하나로 보았습니다`] : []),
  ]
}

export interface Body {
  readonly roles: readonly Role[]
  readonly at: (role: Role) => number
  readonly steps: readonly number[]
  readonly problems: readonly string[]
}
/** 모양을 정하는 치수. 부피 추정과 3D 미리보기가 같은 값과 조건을 쓴다. problems가 있으면 at을 쓰지 않는다. */
export function bodyOf(r: DrawingRecord, type: PartType): Body {
  const steps = stepsOf(r),
    roles: readonly Role[] =
      type === 'flange'
        ? ['od', 'hubOd', 'bore', 'length', 'flangeT']
        : type === 'ring'
          ? ['od', 'bore', 'length']
          : type === 'plate'
            ? ['width', 'height', 'thickness']
            : [
                ...steps.flatMap(n => [`segD${n}`, `segL${n}`] as Role[]),
                'length',
                ...(hasRole(r, 'bore') ? ['bore' as const] : []),
              ]
  if (type === 'other') return { roles, at: () => NaN, steps, problems: ['부품 종류(기타는 모양을 가정할 수 없음)'] }
  const { at, problems } = need(r, roles),
    unit = unitProblem(r),
    wrong = consistencyOf(r).some(l => l.warn)
  return {
    roles,
    at,
    steps,
    problems: [
      ...(unit ? [unit] : []),
      ...problems,
      ...(type === 'stepped' && steps.length === 0 ? ['단 지름과 길이'] : []),
      ...(steps.some((n, i) => n !== i + 1) && type === 'stepped' ? ['비어 있는 단'] : []),
      ...(wrong ? ['치수 앞뒤 확인(맞지 않는 값이 있음)'] : []),
    ],
  }
}

/** 확정한 치수로 단순한 모양을 가정해 부피를 어림한다. */
export function volumeOf(r: DrawingRecord, type: PartType): VolumeResult {
  const { at, steps, problems } = bodyOf(r, type),
    { holes, problem } = holesOf(r),
    all = [...problems, ...(problem && type !== 'other' ? [problem] : [])]
  if (all.length > 0) return { problems: all }
  const body =
    type === 'flange'
      ? (area(at('od')) - area(at('bore'))) * at('flangeT') +
        (area(at('hubOd')) - area(at('bore'))) * (at('length') - at('flangeT'))
      : type === 'ring'
        ? (area(at('od')) - area(at('bore'))) * at('length')
        : type === 'plate'
          ? at('width') * at('height') * at('thickness')
          : steps.reduce(
              (v, n) => v + (area(at(`segD${n}`)) - (hasRole(r, 'bore') ? area(at('bore')) : 0)) * at(`segL${n}`),
              0,
            )
  // 단차 축의 구멍은 뚫린 방향과 깊이를 알 수 없어 빼지 않는다.
  const depth =
      type === 'flange' ? at('flangeT') : type === 'ring' ? at('length') : type === 'plate' ? at('thickness') : 0,
    cut = holes.filter(h => h.depth !== 'unknown' && depth > 0),
    removed = cut.reduce((v, h) => v + h.count * area(h.size) * depth, 0)
  const shape = {
    flange: '플랜지와 허브를 원통 두 개로',
    ring: '속 빈 원통 하나로',
    stepped: `원통 ${steps.length}단으로`,
    plate: '직육면체로',
    other: '',
  }[type]
  if (body - removed <= 0) return { problems: ['치수 앞뒤 확인(부피가 0보다 작음)'] }
  const { settled } = featuresOf(r),
    notes = [
      `${shape} 보았습니다`,
      ...(hasRole(r, 'bore') ? ['내경은 끝까지 뚫렸다고 보았습니다'] : []),
      ...holeNotes(r, type, holes, cut),
      ...(hasRole(r, 'acrossFlats') ? ['육각 부분은 넣지 않았습니다'] : []),
      COMMON,
      ...(settled ? [] : ['확인하지 않았거나 뜻을 알 수 없는 값이 남아 있어 빠진 모양이 있을 수 있습니다']),
    ]
  return { volume: { cm3: (body - removed) / 1000, basis: notes.join('. '), warn: !settled } }
}
