import { shapeKeys } from '../domain/candidates'
import { compare, type Comparison, type Row } from '../domain/compare'
import { clean, featuresOf, type Feature } from '../domain/features'
import { NO_RULES, offerFor, type Offer, type Rules } from '../domain/rules'
import type { DrawingRecord, ReadingItem } from '../domain/types'
import type { Link, Part, Parts } from './groups'

/** 다른 값은 모두 같은데 하나만 다를 때의 그 값. 잘못 읽은 것인지 다른 부품인지는 사람이 정한다. */
export interface Suspect {
  /** 이 도면에서 볼 자리. 값을 아예 찾지 못했으면 비어 있다 */
  readonly ids: readonly string[]
  readonly text: string | null
  /** 묶음의 모든 도면에 적힌 값 */
  readonly expected: string
  /** 이 도면에도 있지만 적힌 횟수가 적은 값인지 */ readonly repeated: boolean
  /** 묶음의 표기를 규칙으로 같게 봤는지 */ readonly ruled: boolean
  readonly source: ReadingItem['source'] | null
}
export interface PartMatch {
  readonly part: Part
  /** 가장 비슷한 도면 */ readonly nearest: DrawingRecord
  readonly comparison: Comparison
  readonly suspect: Suspect | null
}

const MIN_SHARED = 2,
  MIN_SAME_FOR_SUSPECT = 3
const sameMeaning = (a: Feature, b: Feature, rules: Rules) => {
  const offer = offerFor(a, b)
  return a.kind === b.kind && ((a.core === b.core && a.detail === b.detail) || (offer !== null && rules.has(offer.key)))
}
/** 적힌 횟수만 다른 것은 그린 방식의 차이로 본다. */
const differs = (r: Row, rules: Rules) =>
  r.level !== 'same' && (r.a !== null || r.b !== null) && !(r.a && r.b && sameMeaning(r.a, r.b, rules))

/** 한 글자를 바꾸거나 넣거나 빼면 같아지는지 */
function oneLetterApart(x: string, y: string): boolean {
  const [short, long] = x.length <= y.length ? [x, y] : [y, x],
    at = [...long].findIndex((c, i) => c !== short[i])
  return (
    long.length - short.length <= 1 &&
    (at < 0 || short.slice(short.length === long.length ? at + 1 : at) === long.slice(at + 1))
  )
}
/** 잘못 읽은 같은 값일 수 있는지. 관계없는 두 차이를 하나로 합치지 않는다. */
const alike = (a: Feature, b: Feature) =>
  a.kind !== 'unit' &&
  b.kind !== 'unit' &&
  ((a.size !== null && a.size === b.size) ||
    oneLetterApart(clean(a.text).replace(/ /g, ''), clean(b.text).replace(/ /g, '')))

interface Difference {
  readonly a: Feature | null
  readonly b: Feature
  readonly repeated: boolean
}
/** 'Ø120'을 '120'으로 읽으면 짝을 짓지 못해 양쪽에 하나씩 남는다. 비슷하면 한 값의 차이로 본다. */
function onlyDifference(c: Comparison, rules: Rules): Difference | null {
  const open = c.rows.filter(r => differs(r, rules)),
    [first, second] = open
  if (!first || open.length > 2) return null
  if (!second && first.b) return { a: first.a, b: first.b, repeated: false }
  if (!second) {
    // 두 번 적힌 값 하나를 잘못 읽으면, 그 값의 횟수가 줄고 모르는 값이 하나 남는다.
    const fewer = c.rows.filter(r => r.a && r.b && r.a.ids.length < r.b.ids.length && alike(first.a!, r.b))
    return fewer.length === 1 ? { a: first.a, b: fewer[0]!.b!, repeated: true } : null
  }
  const a = open.find(r => !r.b)?.a,
    b = open.find(r => !r.a)?.b
  return a && b && alike(a, b) ? { a, b, repeated: false } : null
}

function suspectIn(target: DrawingRecord, part: Part, c: Comparison, rules: Rules): Suspect | null {
  const one = c.same >= MIN_SAME_FOR_SUSPECT ? onlyDifference(c, rules) : null
  if (!one) return null
  const least = one.repeated ? (c.rows.find(r => r.b === one.b)?.a?.ids.length ?? 0) + 1 : 1,
    found = part.members.map(m => featuresOf(m).values.find(f => sameMeaning(f, one.b, rules) && f.ids.length >= least))
  if (found.some(f => !f)) return null
  const ids = one.a?.ids ?? []
  return {
    ids,
    text: one.a?.text ?? null,
    expected: one.b.text,
    repeated: one.repeated,
    ruled: found.some(f => f!.core !== one.b.core || f!.detail !== one.b.detail),
    source: target.reading?.items.find(i => i.id === ids[0])?.source ?? null,
  }
}

/** 사람이 확정한 부품 묶음 가운데 비슷한 것을 찾는다. 새 도면을 자동으로 묶지는 않는다. */
export function matchParts(
  target: DrawingRecord,
  { parts, different, recheck }: Pick<Parts, 'parts' | 'different' | 'recheck'>,
  rules: Rules,
): readonly PartMatch[] {
  const apart = (l: Link) => l.status.result === 'different' && [l.a, l.b].some(r => r.sha256 === target.sha256),
    denied = new Set([...different, ...recheck].filter(apart).flatMap(l => [l.a.sha256, l.b.sha256]))
  const keys = shapeKeys(target),
    near = (r: DrawingRecord) => [...shapeKeys(r)].filter(k => keys.has(k)).length >= MIN_SHARED
  const open = parts.filter(
      p => !p.members.some(m => m.sha256 === target.sha256 || denied.has(m.sha256)) && p.members.some(near),
    ),
    gaps = (c: Comparison) => c.rows.filter(r => differs(r, rules)).length
  return open
    .flatMap((part): PartMatch[] => {
      const best = part.members
        .map(nearest => ({ nearest, comparison: compare(target, nearest, rules) }))
        .sort((x, y) => gaps(x.comparison) - gaps(y.comparison) || y.comparison.same - x.comparison.same)[0]
      return best && best.comparison.same >= MIN_SHARED
        ? [{ part, ...best, suspect: suspectIn(target, part, best.comparison, rules) }]
        : []
    })
    .sort((x, y) => gaps(x.comparison) - gaps(y.comparison) || y.comparison.same - x.comparison.same)
}

/** 이 비교에서 규칙으로 등록할 수 있는 차이. 남은 재질이 여럿이면 어느 것끼리 같은지 모르므로 제안하지 않는다. */
export function offersIn(c: Comparison): readonly Offer[] {
  const open = c.rows.filter(r => r.level !== 'same' && !r.rule),
    materials = open.filter(r => r.kind === 'material').length
  return [
    ...new Map(
      open.flatMap(r => {
        const offer = r.kind === 'material' && materials > 1 ? null : offerFor(r.a, r.b)
        return offer ? [[offer.key, offer] as const] : []
      }),
    ).values(),
  ]
}
/** 같은 차이가 나온 비동일품 쌍 */
export const againstOf = (key: string, different: readonly Link[]): readonly Link[] =>
  different.filter(l => offersIn(compare(l.a, l.b, NO_RULES)).some(o => o.key === key))

export interface Proposal extends Offer {
  /** 동일품으로 판정한 쌍 */ readonly support: readonly Link[]
  /** 같은 차이가 나온 비동일품 쌍 */ readonly against: readonly Link[]
}
/** 동일품으로 판정한 도면 사이에 남은 표기 차이를 규칙 후보로 모은다. 등록은 사람이 한다. */
export function proposalsFrom(
  { parts, different }: Pick<Parts, 'parts' | 'different'>,
  decided: ReadonlySet<string>,
): readonly Proposal[] {
  const offers = (links: readonly Link[]) =>
    links.flatMap(link =>
      offersIn(compare(link.a, link.b, NO_RULES))
        .filter(o => !decided.has(o.key))
        .map(offer => ({ offer, link })),
    )
  const support = offers(parts.flatMap(p => p.links)),
    against = offers(different),
    of = (list: typeof support, key: string) => [...new Set(list.filter(x => x.offer.key === key).map(x => x.link))]
  return [...new Map(support.map(x => [x.offer.key, x.offer])).values()]
    .map(o => ({ ...o, support: of(support, o.key), against: of(against, o.key) }))
    .sort((x, y) => y.support.length - x.support.length)
}
