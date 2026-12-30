import { FEATURE_KINDS, featuresOf, type Feature, type FeatureKind, type Features } from './features'
import { NO_RULES, offerFor, withPitch, type Rules } from './rules'
import type { DrawingRecord } from './types'

/** critical: 구멍·나사·재질·단위가 다름, different: 그 밖의 값이 다름, check: 다른지 단정할 수 없음 */
export type Level = 'critical' | 'different' | 'check' | 'same'
export interface Row {
  readonly kind: FeatureKind
  readonly level: Level
  readonly a: Feature | null
  readonly b: Feature | null
  readonly reason: string
  /** 사람이 확인하지 않은 값이 들어 있음 */ readonly unconfirmed: boolean
  /** 같게 보는 데 쓴 표기 규칙 */ readonly rule?: string
}
export interface Comparison {
  readonly rows: readonly Row[]
  readonly critical: number
  readonly different: number
  readonly check: number
  /** 같은 값의 수와 비교한 값의 수. 단위는 세지 않는다 */
  readonly same: number
  readonly total: number
  /** 같은 값 가운데 사람이 확인하지 않은 값이 든 수 */ readonly sameUnconfirmed: number
  /** 표기 규칙으로 같게 본 수 */ readonly ruled: number
  readonly uncompared: { readonly a: number; readonly b: number }
}

const LEVELS: readonly Level[] = ['critical', 'check', 'different', 'same']
const MAX_PAIR_GAP = 0.35
/** 볼트 구멍 배치 지름은 치수로 읽히지만 구멍 위치를 정하므로 구멍과 같이 다룬다. */
const isCritical = (f: Feature) => f.kind !== 'dimension' || f.group === 'PCD'

const row = (a: Feature | null, b: Feature | null, level: Level, reason: string, kind = (a ?? b)!.kind): Row => ({
  kind,
  level,
  a,
  b,
  reason,
  unconfirmed: [a, b].some(f => f !== null && !f.confirmed),
})

const nameOf = (f: Feature) => `${f.kind}|${f.core}|${f.detail}`
/** 짝을 지은 값은 양쪽에서 빼고 나머지를 돌려준다. 똑같이 가까우면 이름순으로 정해, 도면에 적힌 순서나 비교 방향에 따라 결과가 달라지지 않게 한다. */
function pairUp(
  as: readonly Feature[],
  bs: readonly Feature[],
  fits: (a: Feature, b: Feature) => number | null,
  make: (a: Feature, b: Feature) => Row,
): { rows: Row[]; as: readonly Feature[]; bs: readonly Feature[] } {
  const options = as
    .flatMap(a =>
      bs.flatMap(b => {
        const gap = fits(a, b)
        return gap === null ? [] : [{ a, b, gap, name: [nameOf(a), nameOf(b)].sort().join('/') }]
      }),
    )
    .sort((x, y) => x.gap - y.gap || (x.name < y.name ? -1 : x.name > y.name ? 1 : 0))
  const usedA = new Set<Feature>(),
    usedB = new Set<Feature>(),
    rows: Row[] = []
  for (const { a, b } of options)
    if (!usedA.has(a) && !usedB.has(b)) {
      usedA.add(a)
      usedB.add(b)
      rows.push(make(a, b))
    }
  return { rows, as: as.filter(a => !usedA.has(a)), bs: bs.filter(b => !usedB.has(b)) }
}

const sameRow = (a: Feature, b: Feature): Row =>
  a.ids.length === b.ids.length || a.kind === 'material' || a.kind === 'unit'
    ? row(a, b, 'same', '')
    : row(a, b, 'check', `적힌 횟수가 다릅니다(${a.ids.length}번 / ${b.ids.length}번)`)
/** 사람이 등록한 규칙으로 같게 본 줄. 어떤 규칙을 썼는지 항상 밝힌다. */
function ruledRow(a: Feature, b: Feature): Row {
  const r = sameRow(a, b),
    offer = offerFor(a, b)!
  return { ...r, rule: offer.key, reason: [`표기 규칙: ${offer.label}`, r.reason].filter(Boolean).join('. ') }
}
function detailRow(a: Feature, b: Feature): Row {
  if (a.kind === 'material' && (!a.detail || !b.detail))
    return row(a, b, 'check', '재질 표기가 조금 다릅니다. 같은 재질인지 확인하세요')
  if (!a.detail || !b.detail)
    return row(
      a,
      b,
      'check',
      a.kind === 'thread' ? '피치나 조건이 한쪽에만 있습니다' : '공차나 조건이 한쪽에만 있습니다',
    )
  // 조건 일부만 겹치면(예: M20x1.5 와 M20x1.5-6H) 다르다고 단정하지 않는다.
  // 순서가 바뀌면 다른 뜻이 되므로(깊이 5 Ø14 / 깊이 10 Ø14) 이어진 부분이 그대로 들어 있을 때만 인정한다.
  const [x, y] = [` ${a.detail} `, ` ${b.detail} `]
  if (x.includes(y) || y.includes(x)) return row(a, b, 'check', '조건이 한쪽에 더 적혀 있습니다')
  return row(
    a,
    b,
    isCritical(a) ? 'critical' : 'different',
    a.kind === 'thread' ? '피치나 조건이 다릅니다' : '공차나 조건이 다릅니다',
  )
}
/** 규칙으로 채운 피치까지 넣어 비교하되, 화면에는 도면에 적힌 값을 그대로 보여 준다. */
function conditionRow(a: Feature, b: Feature, rules: Rules): Row {
  const [x, y] = [withPitch(a, rules), withPitch(b, rules)],
    r = detailRow(x, y)
  return x === a && y === b
    ? r
    : { ...r, a, b, rule: 'coarse', reason: `${r.reason}. 표기 규칙: 생략한 피치는 보통나사로 봄` }
}
const WORST = 100
/** 단정할 수 없는 짝을 먼저, 그 안에서는 조건이 많이 겹치는 짝을 먼저 고른다. */
function conditionGap(a: Feature, b: Feature, rules: Rules): number {
  const [x, y] = [a, b].map(f => withPitch(f, rules).detail.split(' ').filter(Boolean)) as [string[], string[]]
  return (
    (conditionRow(a, b, rules).level === 'check' ? 0 : WORST) +
    x.filter(w => !y.includes(w)).length +
    y.filter(w => !x.includes(w)).length
  )
}
const changedRow = (a: Feature, b: Feature): Row =>
  row(
    a,
    b,
    isCritical(a) ? 'critical' : 'different',
    a.kind === 'unit'
      ? '단위가 달라 숫자를 그대로 비교할 수 없습니다'
      : a.group === 'Ø'
        ? '값이 다릅니다. 구멍이면 중요 차이입니다'
        : '값이 다릅니다',
  )

function gapOf(a: Feature, b: Feature): number | null {
  if (a.group !== b.group) return null
  if (a.kind !== 'dimension')
    return a.size !== null && b.size !== null ? Math.abs(a.size - b.size) / Math.max(a.size, b.size, 1) : 0
  if (a.size === null || b.size === null) return null
  const gap = Math.abs(a.size - b.size) / Math.max(a.size, b.size, 1)
  return gap <= MAX_PAIR_GAP || a.group === 'PCD' ? gap : null
}

/** 짝이 없는 값: 상대 도면의 판독과 확인이 모두 끝났을 때만 없다고 본다. */
function loneRow(f: Feature, side: 'a' | 'b', settled: boolean): Row {
  const [a, b] = side === 'a' ? [f, null] : [null, f]
  if (f.kind === 'unit' || !settled)
    return row(a, b, 'check', '상대 도면에서 찾지 못했습니다. 읽지 못한 값일 수 있습니다')
  return row(a, b, isCritical(f) ? 'critical' : 'different', '한쪽 도면에만 있습니다')
}

interface Side {
  readonly features: Features
  readonly values: readonly Feature[]
  readonly settled: (kind: FeatureKind) => boolean
}
/** 읽지 않은 쪽이 있거나 칸만 찾고 값을 못 읽었으면, 없는 값을 없다고 단정하지 않는다. */
function sideOf(r: DrawingRecord): Side {
  const features = featuresOf(r),
    allRead = r.pages.every(p => r.reading?.pages.some(x => x.page === p.page)) && r.pages.length === r.pageCount
  return {
    features,
    values: features.values,
    settled: kind => features.settled && allRead && !r.reading?.emptyLabels.includes(kind),
  }
}

/** 1-Ø14와 Ø14는 같은 구멍을 다르게 적은 것일 수 있다. */
const holeOrDimension = (h: Feature, d: Feature) =>
  h.kind === 'hole' && h.core === `1xØ${d.size}` && d.kind === 'dimension' && d.group === 'Ø' ? 0 : null
function pairAcross(a: Side, b: Side): { rows: Row[]; a: Side; b: Side } {
  const only = (x: Side, y: Side) => x.values.filter(f => !y.values.some(g => g.kind === f.kind && g.core === f.core))
  const make = (x: Feature, y: Feature) => row(x, y, 'check', '같은 구멍을 다르게 적은 것일 수 있습니다'),
    found = pairUp(
      only(a, b),
      only(b, a),
      (x, y) => holeOrDimension(x, y) ?? holeOrDimension(y, x),
      (x, y) => ({ ...make(x, y), kind: 'hole' }),
    )
  const without = (s: Side, side: 'a' | 'b'): Side => ({
    ...s,
    values: s.values.filter(f => !found.rows.some(r => r[side] === f)),
  })
  return { rows: found.rows, a: without(a, 'a'), b: without(b, 'b') }
}

function compareKind(kind: FeatureKind, a: Side, b: Side, rules: Rules): Row[] {
  const of = (s: Side) => s.values.filter(v => v.kind === kind)
  if ((kind === 'material' || kind === 'unit') && of(a).length + of(b).length === 0)
    return [row(null, null, 'check', '두 도면 모두에서 찾지 못해 비교하지 않았습니다', kind)]
  const exact = pairUp(of(a), of(b), (x, y) => (x.core === y.core && x.detail === y.detail ? 0 : null), sameRow)
  const ruled = pairUp(
    exact.as,
    exact.bs,
    (x, y) => {
      const offer = rules.size > 0 ? offerFor(x, y) : null
      return offer && rules.has(offer.key) ? 0 : null
    },
    ruledRow,
  )
  const core = pairUp(
      ruled.as,
      ruled.bs,
      (x, y) => (x.core === y.core ? conditionGap(x, y, rules) : null),
      (x, y) => conditionRow(x, y, rules),
    ),
    near = pairUp(core.as, core.bs, gapOf, changedRow)
  return [
    ...exact.rows,
    ...ruled.rows,
    ...core.rows,
    ...near.rows,
    ...near.as.map(f => loneRow(f, 'a', b.settled(kind))),
    ...near.bs.map(f => loneRow(f, 'b', a.settled(kind))),
  ]
}

/** 규칙을 넘기지 않으면 도면에 적힌 그대로 비교한다. */
export function compare(a: DrawingRecord, b: DrawingRecord, rules: Rules = NO_RULES): Comparison {
  const sa = sideOf(a),
    sb = sideOf(b),
    across = pairAcross(sa, sb),
    all = [...across.rows, ...FEATURE_KINDS.flatMap(k => compareKind(k, across.a, across.b, rules))],
    count = (l: Level) => all.filter(r => r.level === l).length
  const counted = all.filter(r => r.kind !== 'unit' && (r.a || r.b)),
    same = counted.filter(r => r.level === 'same')
  return {
    rows: [...all].sort((x, y) => LEVELS.indexOf(x.level) - LEVELS.indexOf(y.level)),
    critical: count('critical'),
    different: count('different'),
    check: count('check'),
    same: same.length,
    sameUnconfirmed: same.filter(r => r.unconfirmed).length,
    ruled: same.filter(r => r.rule).length,
    total: counted.length,
    uncompared: { a: sa.features.uncompared, b: sb.features.uncompared },
  }
}

export const rulesIn = (c: Comparison): readonly string[] =>
  [...new Set(c.rows.flatMap(r => (r.rule ? [r.rule] : [])))].sort()
/** 값이 바뀌어 줄 순서가 달라져도 같은 줄을 찾기 위한 이름 */
export const rowKey = (r: Row): string =>
  [r.kind, ...[r.a, r.b].map(f => (f ? `${f.core}|${f.detail}` : '-'))].join('||')
