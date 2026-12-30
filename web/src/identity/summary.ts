import { compare, rulesIn } from '../domain/compare'
import { featuresOf } from '../domain/features'
import type { Rules } from '../domain/rules'
import type { DrawingRecord, Reading } from '../domain/types'

export interface PairSummary {
  readonly critical: number
  readonly different: number
  /** 이 비교에 쓰인 표기 규칙 */ readonly rules: readonly string[]
}
const MAX_PAIRS = 100_000
const tokens = new WeakMap<Reading, Map<string, number>>(),
  ids = new Map<string, number>(),
  pairs = new Map<string, PairSummary>()

/** 비교 결과를 정하는 내용이 같으면 같은 번호를 준다. 저장소에서 다시 읽은 도면도 다시 비교하지 않게 한다. */
function tokenOf(r: DrawingRecord): number {
  const pages = `${r.pageCount}|${r.pages.map(p => p.page).join()}`,
    known = r.reading ? tokens.get(r.reading)?.get(pages) : undefined
  if (known !== undefined) return known
  const f = featuresOf(r),
    key = JSON.stringify([
      pages,
      r.reading?.pages.map(p => p.page),
      r.reading?.emptyLabels,
      f.settled,
      f.values.map(v => [v.kind, v.core, v.detail, v.group, v.size, v.ids.length]),
    ]),
    id = ids.get(key) ?? ids.size
  ids.set(key, id)
  if (r.reading) tokens.set(r.reading, new Map([...(tokens.get(r.reading) ?? []), [pages, id]]))
  return id
}

/** 큰 묶음은 모든 쌍을 비교하므로 결과를 기억해 둔다. */
export function summaryOf(a: DrawingRecord, b: DrawingRecord, rules: Rules): PairSummary {
  const key =
      [tokenOf(a), tokenOf(b)].sort((x, y) => x - y).join('|') +
      [...rules]
        .sort()
        .map(k => `;${k}`)
        .join(''),
    known = pairs.get(key)
  if (known) return known
  const c = compare(a, b, rules),
    result = { critical: c.critical, different: c.different, rules: rulesIn(c) }
  if (pairs.size >= MAX_PAIRS) pairs.clear()
  pairs.set(key, result)
  return result
}
