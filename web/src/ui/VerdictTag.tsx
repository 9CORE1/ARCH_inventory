import { RESULT_LABELS } from '../identity/types'
import type { Status } from '../identity/verdict'

const TONES = { same: 'selected', different: 'critical', hold: 'check', cleared: '' } as const
export function VerdictTag({ status }: { status: Status | null }) {
  if (!status) return null
  return (
    <span className={`tag ${status.stale ? 'fix' : TONES[status.result]}`}>
      {RESULT_LABELS[status.result]}
      {status.stale && ': 다시 확인'}
    </span>
  )
}
