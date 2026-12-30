import { READING_CODES } from './readingIssues'
import type { DrawingRecord, Issue, Reading, Rotation } from './types'

/** 방향이 바뀌면 이전 방향에 대한 확인 처리는 의미가 없으므로 지운다. */
export const rotatePage = (r: DrawingRecord, page: number, to: Rotation): DrawingRecord => ({
  ...r,
  rotations: { ...r.rotations, [page]: to },
  acknowledged: r.acknowledged.filter(a => a.key !== `ROTATED:${page}`),
})

/** 당시 심각도를 함께 남겨, 나중에 더 심각해지면 다시 드러나게 한다. */
export const acknowledge = (r: DrawingRecord, issue: Issue, reason: string, at: string): DrawingRecord => ({
  ...r,
  acknowledged: [
    ...r.acknowledged.filter(a => a.key !== issue.key),
    { key: issue.key, severity: issue.severity, reason, at },
  ],
})

/** 판독 결과를 저장한다. 판독하는 사이 사람이 값·방향을 바꿨거나 다시 점검했으면 덮어쓰지 않고 null을 돌려준다. */
export function saveReading(current: DrawingRecord, started: DrawingRecord, result: Reading): DrawingRecord | null {
  const state = (r: DrawingRecord) => JSON.stringify([r.rotations, r.pages, r.reading ?? null])
  if (state(current) !== state(started)) return null
  return {
    ...current,
    reading: result,
    acknowledged: current.acknowledged.filter(a => !READING_CODES.has(a.key.split(':')[0]!)),
  }
}
