import type { Bbox, ItemKind, Rotation } from './types'

type Field = Extract<ItemKind, 'drawingNo' | 'name' | 'material' | 'revision' | 'unit' | 'scale'>
const LABELS: Record<Field, readonly string[]> = {
  drawingNo: ['도번', '도면번호', 'DWGNO', 'DWGNUMBER', 'DRAWINGNO', 'DRAWINGNUMBER'],
  name: ['품명', '명칭', '부품명', 'TITLE', 'PARTNAME', 'DRAWINGTITLE'],
  material: ['재질', '재료', 'MATERIAL', 'MATL'],
  revision: ['개정', '개정번호', 'REV', 'REVNO', 'REVISION'],
  unit: ['단위', 'UNIT', 'UNITS'],
  scale: ['척도', '축척', 'SCALE'],
}
const ENTRIES = Object.entries(LABELS).flatMap(([field, names]) => names.map(name => [field as Field, name] as const))
const MIN_FUZZY = 4,
  MAX_RIGHT_GAP = 0.12,
  MAX_BELOW_LINES = 1.5
const key = (s: string) => s.toUpperCase().replace(/[^A-Z가-힣]/g, '')

function withinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < Math.min(a.length, b.length) && a[i] === b[i]) i++
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i)
}
/** 짧은 이름은 정확히, 긴 이름은 한 글자 오독까지 허용한다. */
export function labelOf(text: string): Field | null {
  if (/\d/.test(text)) return null
  const k = key(text)
  return (
    (ENTRIES.find(([, n]) => n === k) ??
      ENTRIES.find(([, n]) => n.length >= MIN_FUZZY && k.length >= 3 && withinOneEdit(k, n)))?.[0] ?? null
  )
}

export interface Placed {
  readonly page: number
  readonly text: string
  readonly upright: Bbox
  /** 읽으려면 시계 방향으로 돌려야 하는 각도 */ readonly turn: Rotation
}
export interface TitleBlock {
  /** 글자 순번 → 항목과 값 */ readonly values: ReadonlyMap<number, { readonly field: Field; readonly text: string }>
  readonly labels: ReadonlySet<number>
  readonly empty: readonly Field[]
}

const overlap = (a0: number, a1: number, b0: number, b1: number) =>
  (Math.min(a1, b1) - Math.max(a0, b0)) / Math.max(1e-9, Math.min(a1 - a0, b1 - b0))

/** 한두 글자는 상자가 정사각형이라 세로 글자로 잘못 판단될 수 있어 세로 여부를 따지지 않는다. */
function findValue(label: Placed, texts: readonly Placed[], isFree: (i: number) => boolean): number | null {
  const [x0, y0, x1, y1] = label.upright,
    height = y1 - y0
  const pick = (score: (b: Bbox) => number | null) =>
    texts
      .map((t, i) => ({
        i,
        d: t.page === label.page && (t.turn % 180 === 0 || t.text.length <= 2) && isFree(i) ? score(t.upright) : null,
      }))
      .filter((c): c is { i: number; d: number } => c.d !== null)
      .sort((a, b) => a.d - b.d)[0]?.i ?? null
  const right = pick(b =>
    overlap(y0, y1, b[1], b[3]) > 0.5 && b[0] >= x1 - height / 2 && b[0] - x1 < MAX_RIGHT_GAP ? b[0] - x1 : null,
  )
  return (
    right ??
    pick(b =>
      overlap(x0, x1, b[0], b[2]) > 0.3 && b[1] >= y1 - height / 2 && b[1] - y1 < height * MAX_BELOW_LINES
        ? b[1] - y1
        : null,
    )
  )
}

export function readTitleBlock(texts: readonly Placed[]): TitleBlock {
  const values = new Map<number, { field: Field; text: string }>(),
    labels = new Set<number>(),
    found: { i: number; field: Field }[] = []
  texts.forEach((t, i) => {
    const inline = /^([^:：]{2,20})[:：]\s*(\S.*)$/.exec(t.text),
      field = inline ? labelOf(inline[1]!) : null
    if (inline && field) {
      values.set(i, { field, text: inline[2]!.trim() })
      return
    }
    const label = labelOf(t.text)
    if (label) {
      labels.add(i)
      found.push({ i, field: label })
    }
  })
  const empty = found
    .filter(({ i, field }) => {
      const v = findValue(texts[i]!, texts, n => !labels.has(n) && !values.has(n))
      if (v !== null) values.set(v, { field, text: texts[v]!.text.trim() })
      return v === null
    })
    .map(f => f.field)
  return { values, labels, empty: [...new Set(empty)] }
}
