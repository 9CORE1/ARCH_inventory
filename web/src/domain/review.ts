import { isPending, mustConfirm } from './reading'
import type { ItemKind, Reading, ReadingItem } from './types'

const ORDER: readonly ItemKind[] = ['drawingNo', 'material', 'thread', 'hole', 'dimension']
/** 틀렸을 가능성이 큰 값부터 보여 준다. PDF 글자는 신뢰도가 없으므로 뒤로 간다. */
const risk = (i: ReadingItem): number =>
  i.kind === 'unread' ? 0 : i.incomplete ? 1 : i.corrected ? 2 : i.confidence !== null && i.confidence < 0.9 ? 3 : 4
const rank = (i: ReadingItem) => {
  const n = ORDER.indexOf(i.kind)
  return n < 0 ? ORDER.length : n
}

export interface ReviewGroups {
  readonly pending: readonly ReadingItem[]
  readonly optional: readonly ReadingItem[]
  readonly confirmed: readonly ReadingItem[]
  readonly ignored: readonly ReadingItem[]
}
export function reviewGroups(r: Reading): ReviewGroups {
  const sorted = [...r.items].sort(
    (a, b) => risk(a) - risk(b) || rank(a) - rank(b) || (a.confidence ?? 1) - (b.confidence ?? 1),
  )
  return {
    pending: sorted.filter(isPending),
    optional: sorted.filter(i => i.status === 'pending' && !mustConfirm(i)),
    confirmed: sorted.filter(i => i.status === 'confirmed'),
    ignored: sorted.filter(i => i.status === 'ignored'),
  }
}

/** 방금 처리한 값의 다음 차례. 끝이면 남은 값의 처음으로 돌아간다. */
export const nextOf = (pending: readonly ReadingItem[], id: string): string | null => {
  const at = pending.findIndex(i => i.id === id)
  return pending[at + 1]?.id ?? pending.find(i => i.id !== id)?.id ?? null
}
