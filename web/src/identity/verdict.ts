import { basisOf } from '../domain/decisions'
import { clean } from '../domain/features'
import type { Rules } from '../domain/rules'
import type { DrawingRecord, Evaluation, ItemKind } from '../domain/types'
import { summaryOf } from './summary'
import type { Judgement, Verdict } from './types'

/** 판정이 맞는지 볼 때 쓰는 지금 상태 */
export interface Context {
  readonly evaluations: ReadonlyMap<string, Evaluation>
  readonly rules: Rules
}
/** 두 도면을 어느 쪽에서 열어도 같은 판정이 되도록 순서를 맞춘다. */
export const ordered = (a: DrawingRecord, b: DrawingRecord): readonly [DrawingRecord, DrawingRecord] =>
  a.sha256 <= b.sha256 ? [a, b] : [b, a]
export const pairKey = (a: DrawingRecord, b: DrawingRecord): string =>
  ordered(a, b)
    .map(r => r.sha256)
    .join('|')

/** 자동으로 비교하지 않지만 사람이 판정할 때 보는 값. 바뀌면 다시 확인해야 한다. */
const SEEN_BY_PERSON: ReadonlySet<ItemKind> = new Set(['note', 'other', 'roughness', 'revision', 'unread'])
const othersOf = (r: DrawingRecord) =>
  [
    `숨은 글자 ${r.reading?.hidden ?? 0}`,
    ...(
      r.reading?.items
        .filter(i => SEEN_BY_PERSON.has(i.kind) && i.status !== 'ignored')
        .map(i => `${i.kind}|${clean(i.text)}`) ?? []
    ).sort(),
  ].join(';')
export const basisFor = (a: DrawingRecord, b: DrawingRecord): string => {
  const [x, y] = ordered(a, b)
  return [basisOf(x, y), othersOf(x), othersOf(y)].join(' // ')
}

export interface Status extends Judgement {
  /** 판정을 더는 그대로 믿을 수 없는 이유 */ readonly stale: string | null
}
/** 저장된 판정이 지금 값에도 맞는지 본다. 취소한 판정은 없는 것으로 본다. */
export function statusFrom(v: Verdict | undefined, a: DrawingRecord, b: DrawingRecord, ctx: Context): Status | null {
  const last = v?.log.at(-1)
  if (!last || last.result === 'cleared') return null
  const waiting = [a, b].find(r => ctx.evaluations.get(r.id)?.grade !== 'ready')
  const stale =
    last.basis !== basisFor(a, b)
      ? '판정한 뒤 도면 값이 바뀌었습니다'
      : last.result !== 'same'
        ? null
        : waiting
          ? `${waiting.name}의 ${waiting.status === 'queued' ? '점검이' : '값 확인이나 보완이'} 끝나지 않았습니다`
          : last.rules?.some(k => !ctx.rules.has(k))
            ? '판정에 쓴 표기 규칙을 더는 쓰지 않습니다'
            : summaryOf(a, b, ctx.rules).critical > 0
              ? '중요 차이가 있습니다'
              : null
  return { ...last, stale }
}
export const statusOf = (all: readonly Verdict[], a: DrawingRecord, b: DrawingRecord, ctx: Context): Status | null => {
  const key = pairKey(a, b)
  return statusFrom(
    all.find(v => v.pair === key),
    a,
    b,
    ctx,
  )
}

export type Blocker =
  | { readonly code: 'SAME_FILE' }
  | { readonly code: 'NOT_READY'; readonly record: DrawingRecord }
  | { readonly code: 'CRITICAL'; readonly count: number }
/** 동일품으로 확정할 수 없는 이유. 비어 있어도 같은 부품이라는 뜻은 아니다. */
export function blockersOf(
  a: DrawingRecord,
  b: DrawingRecord,
  ctx: Context,
  critical = summaryOf(a, b, ctx.rules).critical,
): readonly Blocker[] {
  if (a.sha256 === b.sha256) return [{ code: 'SAME_FILE' }]
  return [
    ...[a, b]
      .filter(r => ctx.evaluations.get(r.id)?.grade !== 'ready')
      .map(record => ({ code: 'NOT_READY' as const, record })),
    ...(critical > 0 ? [{ code: 'CRITICAL' as const, count: critical }] : []),
  ]
}
