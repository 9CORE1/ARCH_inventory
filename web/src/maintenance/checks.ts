import type { DrawingRecord, ReadingItem } from '../domain/types'
import { clean } from '../domain/features'
import type { Check } from './types'

/** 끼워맞춤은 치수 뒤에 붙을 때만 인정한다. Ø가 없으면 C1(모따기), R5, M8과 헷갈리는 글자를 뺀다. */
const FIT_OR_TOLERANCE =
  /^(?:Ø\s*\d+(?:\.\d+)?\s*(?:js|JS|[a-hj-nprstA-HJ-NPRST])|\d+(?:\.\d+)?\s*(?:js|JS|[a-hj-nprstABD-HJKLNPST]))(?:1[0-8]|[1-9])(?!\d)|±|[+-]\s*\d*\.\d/
const RULES: readonly {
  readonly when: (i: ReadingItem, text: string) => boolean
  readonly text: (t: string) => string
}[] = [
  { when: i => i.kind === 'hole', text: t => `구멍 ${t}: 변형과 균열 확인` },
  { when: i => i.kind === 'thread', text: t => `나사 ${t}: 풀림과 나사산 손상 확인` },
  {
    when: (i, t) => i.kind === 'dimension' && FIT_OR_TOLERANCE.test(t),
    text: t => `공차 치수 ${t}: 마모를 실측해 비교`,
  },
  { when: i => i.kind === 'material', text: t => `재질 ${t}: 교체품의 재질 확인` },
]
const same = (a: Check['basis'], i: ReadingItem) => a?.kind === i.kind && a.text === i.text
const confirmed = (r: DrawingRecord) => r.reading?.items.filter(i => i.status === 'confirmed') ?? []

/** 사람이 확정한 도면 값에서만 제안한다. 넣을지는 사람이 정한다. */
export function suggestChecks(record: DrawingRecord, existing: readonly Check[]): readonly Omit<Check, 'id'>[] {
  const items = confirmed(record).filter(
    (i, n, all) =>
      all.findIndex(x => x.kind === i.kind && x.text === i.text) === n && !existing.some(c => same(c.basis, i)),
  )
  return RULES.flatMap(rule =>
    items
      .filter(i => rule.when(i, clean(i.text)))
      .map(i => ({ text: rule.text(i.text), basis: { kind: i.kind, text: i.text } })),
  )
}
/** 근거로 삼은 값이 지금 연결한 도면에 확정된 값으로 있는지 */
export const isBasisGone = (c: Check | Pick<Check, 'basis'>, record: DrawingRecord): boolean =>
  c.basis !== null && !confirmed(record).some(i => same(c.basis, i))
