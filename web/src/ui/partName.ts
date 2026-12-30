import { valuesOf } from '../domain/reading'
import type { DrawingRecord, ItemKind } from '../domain/types'

export const firstOf = (r: DrawingRecord, kind: ItemKind): string =>
  (r.reading ? valuesOf(r.reading, kind)[0] : undefined) ?? '-'
export const partName = (members: readonly DrawingRecord[]): string =>
  [...new Set(members.map(r => firstOf(r, 'name')).filter(n => n !== '-'))].join(' / ') || '품명 없음'
