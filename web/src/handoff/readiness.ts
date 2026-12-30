import { decisionOf } from '../domain/decisions'
import type { DrawingRecord, Evaluation } from '../domain/types'

export type BlockerCode = 'NOT_READY' | 'CHOICE_STALE' | 'REFERENCE_MISSING' | 'REFERENCE_NOT_READY'
export interface Blocker {
  readonly code: BlockerCode
  readonly name: string
  /** 고치러 갈 상대 도면 */ readonly other: DrawingRecord | null
}
type Evaluations = ReadonlyMap<string, Evaluation>

const originalOf = (sha256: string, all: readonly DrawingRecord[], evaluations: Evaluations) => {
  const same = all.filter(r => r.sha256 === sha256)
  return same.find(r => evaluations.get(r.id)?.grade !== 'duplicate') ?? same[0]
}
/** 사람이 비교 대상으로 고른 도면. 지워졌으면 record가 없다. */
export const referencesOf = (target: DrawingRecord, all: readonly DrawingRecord[], evaluations: Evaluations) =>
  (target.decisions ?? [])
    .filter(d => d.choice === 'selected')
    .map(d => ({ name: d.name, record: originalOf(d.sha256, all, evaluations) ?? null }))

/** 고른 뒤 지워져 더는 비교할 수 없는 선택. 제외한 기록은 내보내기를 막지 않으므로 건드리지 않는다. */
export const missingChoices = (r: DrawingRecord, all: readonly DrawingRecord[]) =>
  (r.decisions ?? []).filter(d => d.choice === 'selected' && !all.some(x => x.sha256 === d.sha256))

/** 받는 쪽이 덜 확인된 값을 믿지 않도록, 도면과 비교 대상이 모두 준비됐을 때만 내보낸다. */
export function blockersOf(
  target: DrawingRecord,
  all: readonly DrawingRecord[],
  evaluations: Evaluations,
): readonly Blocker[] {
  const own: readonly Blocker[] =
    evaluations.get(target.id)?.grade === 'ready' ? [] : [{ code: 'NOT_READY', name: target.name, other: null }]
  return [
    ...own,
    ...referencesOf(target, all, evaluations).flatMap(({ name, record }): Blocker[] => {
      if (!record) return [{ code: 'REFERENCE_MISSING', name, other: null }]
      if (evaluations.get(record.id)?.grade !== 'ready') return [{ code: 'REFERENCE_NOT_READY', name, other: record }]
      return decisionOf(target, record)?.stale ? [{ code: 'CHOICE_STALE', name, other: record }] : []
    }),
  ]
}
