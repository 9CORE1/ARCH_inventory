import { compare, type Comparison } from './compare'
import { featuresOf } from './features'
import { valuesOf } from './reading'
import { plainNumber } from './readingIssues'
import { NO_RULES, type Rules } from './rules'
import type { DrawingRecord } from './types'

export interface Candidate {
  readonly record: DrawingRecord
  readonly comparison: Comparison
  readonly sameNumber: boolean
}
const MIN_SHARED = 2

const numberOf = (r: DrawingRecord) => plainNumber(r.reading ? (valuesOf(r.reading, 'drawingNo')[0] ?? '') : '')
const keyCache = new WeakMap<object, ReadonlySet<string>>()
export function shapeKeys(r: DrawingRecord): ReadonlySet<string> {
  const features = featuresOf(r),
    known = keyCache.get(features)
  if (known) return known
  const keys = new Set(
    features.values.filter(f => f.kind !== 'material' && f.kind !== 'unit').map(f => `${f.kind}|${f.core}`),
  )
  keyCache.set(features, keys)
  return keys
}
export const isComparable = (r: DrawingRecord): boolean => shapeKeys(r).size > 0

/** 중요 차이가 없는 도면을 먼저, 그 안에서는 겹치는 값의 비율이 높은 순으로 보여 준다. 차이가 있는 도면도 숨기지 않는다. */
export function findCandidates(
  target: DrawingRecord,
  all: readonly DrawingRecord[],
  rules: Rules = NO_RULES,
): readonly Candidate[] {
  const keys = shapeKeys(target),
    no = numberOf(target),
    unique = new Map(
      all.filter(r => r.id !== target.id && r.sha256 !== target.sha256 && isComparable(r)).map(r => [r.sha256, r]),
    )
  if (keys.size === 0) return []
  // 사람이 고르거나 제외한 도면은 값이 바뀌어 겹치지 않게 되더라도 목록에서 사라지지 않게 한다.
  const decided = new Set(target.decisions?.map(d => d.sha256))
  return [...unique.values()]
    .map(record => {
      const other = shapeKeys(record),
        shared = [...keys].filter(k => other.has(k)).length,
        sameNumber = no !== '' && numberOf(record) === no
      return {
        record,
        sameNumber,
        listed: sameNumber || decided.has(record.sha256) || shared >= Math.min(MIN_SHARED, keys.size, other.size),
      }
    })
    .filter(c => c.listed)
    .map(({ record, sameNumber }) => ({ record, sameNumber, comparison: compare(target, record, rules) }))
    .sort(
      (a, b) =>
        Number(a.comparison.critical > 0) - Number(b.comparison.critical > 0) ||
        ratio(b.comparison) - ratio(a.comparison) ||
        a.comparison.critical - b.comparison.critical,
    )
}
const ratio = (c: Comparison) => c.same / Math.max(1, c.total)
