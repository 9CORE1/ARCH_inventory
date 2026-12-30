import type { DrawingRecord, Evaluation, Grade, IssueCode } from './types'

export interface Summary {
  readonly counts: Readonly<Record<Grade, number>>
  readonly queued: number
  readonly reasons: readonly { readonly code: IssueCode; readonly count: number }[]
}

/** 사유는 도면 수로 센다. 한 도면의 여러 쪽에 같은 문제가 있어도 1건이다. */
export function summarize(records: readonly DrawingRecord[], evaluations: ReadonlyMap<string, Evaluation>): Summary {
  const all = [...evaluations.values()],
    count = (g: Grade) => all.filter(e => e.grade === g).length
  const codes = all
    .filter(e => e.grade !== 'duplicate')
    .flatMap(e => [...new Set(e.issues.filter(i => i.severity !== 'info').map(i => i.code))])
  return {
    counts: {
      ready: count('ready'),
      passed: count('passed'),
      fix: count('fix'),
      resupply: count('resupply'),
      duplicate: count('duplicate'),
    },
    queued: records.filter(r => r.status === 'queued').length,
    reasons: [...new Set(codes)]
      .map(code => ({ code, count: codes.filter(c => c === code).length }))
      .sort((a, b) => b.count - a.count),
  }
}
