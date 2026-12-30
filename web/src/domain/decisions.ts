import { featuresOf } from './features'
import type { Choice, DrawingRecord } from './types'

/** 비교에 쓰인 값. 값이 바뀌면 이전 선택을 그대로 믿지 않게 한다. */
export const basisOf = (a: DrawingRecord, b: DrawingRecord) =>
  [a, b]
    .map(r =>
      featuresOf(r)
        .values.map(f => `${f.kind}|${f.core}|${f.detail}|${f.ids.length}`)
        .sort()
        .join(';'),
    )
    .join(' // ')

/** 복원하면 ID가 바뀌므로 상대 도면은 파일 내용(sha256)으로 기억한다. null이면 선택을 지운다. */
export function decide(r: DrawingRecord, other: DrawingRecord, choice: Choice | null, at: string): DrawingRecord {
  const rest = (r.decisions ?? []).filter(d => d.sha256 !== other.sha256)
  return {
    ...r,
    decisions: choice
      ? [...rest, { sha256: other.sha256, name: other.name, choice, basis: basisOf(r, other), at }]
      : rest,
  }
}

export function decisionOf(
  r: DrawingRecord,
  other: DrawingRecord,
): { readonly choice: Choice; readonly stale: boolean } | null {
  const d = r.decisions?.find(x => x.sha256 === other.sha256)
  return d ? { choice: d.choice, stale: d.basis !== basisOf(r, other) } : null
}
