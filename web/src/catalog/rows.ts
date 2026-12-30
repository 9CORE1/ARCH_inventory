import { isRenamed, type Category } from '../domain/categories'
import type { DrawingRecord, Evaluation } from '../domain/types'
import { partOf, type Parts } from '../identity/groups'
import { listOf, MATERIAL_ORDER, materialOf, SIZE_ORDER, sizeOf, type Material, type Size } from './facts'
import { suggestAll, type Suggestion } from './suggest'

export interface Row {
  readonly record: DrawingRecord
  /** 사람이 정한 분류 */
  readonly category: Category | null
  readonly suggestion: Suggestion
  readonly suggested: Category | null
  readonly drawingNo: string
  readonly name: string
  readonly hole: string
  readonly thread: string
  readonly material: Material
  readonly size: Size
  /** 동일품으로 묶인 도면 수. 묶이지 않았으면 0 */
  readonly same: number
  /** 분류를 다시 봐야 하는 이유 */
  readonly warnings: readonly string[]
}
interface Context {
  readonly categories: readonly Category[]
  readonly parts: Parts
  readonly evaluations: ReadonlyMap<string, Evaluation>
}

/** 같은 파일을 두 번 등록한 것은 먼저 등록한 한 장만 보여 준다. */
export function buildRows(
  records: readonly DrawingRecord[],
  { categories, parts, evaluations }: Context,
): readonly Row[] {
  const used = records.filter(r => !evaluations.get(r.id)?.duplicateOf),
    suggestions = suggestAll(used, categories, parts),
    find = (id: string | null | undefined) => categories.find(c => c.id === id) ?? null
  const chosen = new Map(used.map(r => [r.sha256, find(r.category?.id)]))
  return used.map(record => {
    const category = chosen.get(record.sha256) ?? null,
      suggestion = suggestions.get(record.id)!,
      members = partOf(parts, record)?.members ?? []
    const apart =
      category !== null &&
      members.some(m => {
        const other = chosen.get(m.sha256)
        return !!other && other.id !== category.id
      })
    return {
      record,
      category,
      suggestion,
      suggested: find(suggestion.to),
      same: members.length,
      material: materialOf(record),
      size: sizeOf(record),
      drawingNo: listOf(record, 'drawingNo'),
      name: listOf(record, 'name'),
      hole: listOf(record, 'hole'),
      thread: listOf(record, 'thread'),
      warnings:
        category === null
          ? []
          : [
              ...(isRenamed(record) ? ['분류한 뒤 품명이 바뀜'] : []),
              ...(apart ? ['동일품으로 판정한 도면과 분류가 다름'] : []),
            ],
    }
  })
}

/** 분류하지 않았거나 다시 볼 도면. 바로 확정할 수 있는 제안을 먼저, 근거가 없는 것을 마지막에 둔다. */
export function waitingRows(rows: readonly Row[]): readonly Row[] {
  const rank = (r: Row) => (r.warnings.length > 0 ? 1 : r.suggested ? 0 : 2)
  return rows.filter(r => !r.category || r.warnings.length > 0).sort((a, b) => rank(a) - rank(b))
}

export type GroupBy = 'category' | 'material' | 'size'
export interface Group {
  readonly title: string
  readonly rows: readonly Row[]
}
export const NO_CATEGORY = '분류 필요'
export function groupRows(rows: readonly Row[], by: GroupBy, categories: readonly Category[]): readonly Group[] {
  const titleOf = (r: Row): string => (by === 'category' ? (r.category?.name ?? NO_CATEGORY) : r[by].group),
    order: readonly string[] =
      by === 'category'
        ? [...categories.map(c => c.name), NO_CATEGORY]
        : by === 'material'
          ? MATERIAL_ORDER
          : SIZE_ORDER
  // 사용자가 만든 분류 이름이 '분류 필요'여도 도면이 두 번 나오지 않게 한다.
  return [...new Set(order)]
    .map(title => ({ title, rows: rows.filter(r => titleOf(r) === title) }))
    .filter(g => g.rows.length > 0)
}

/** 띄어 쓴 낱말이 모두 들어 있는 도면을 찾는다. */
export function searchRows(rows: readonly Row[], query: string): readonly Row[] {
  const words = query.normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean)
  return rows.filter(r => {
    const text = [
      r.record.name,
      r.drawingNo,
      r.name,
      r.material.text,
      r.material.group,
      r.category?.name,
      r.hole,
      r.thread,
    ]
      .join('\n')
      .normalize('NFC')
      .toLowerCase()
    return words.every(w => text.includes(w))
  })
}
