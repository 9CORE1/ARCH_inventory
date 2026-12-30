import { parseText } from './parse'
import type { Role } from './partKinds'
import { readTitleBlock, type Placed } from './titleBlock'
import type { Bbox, ItemKind, Reading, ReadingItem } from './types'

/** 사람이 반드시 확정해야 하는 항목. AI가 높은 신뢰도로 틀린 사례가 있어 예외를 두지 않는다. 단위가 틀리면 모든 숫자의 뜻이 바뀐다. */
const MUST_CONFIRM: ReadonlySet<ItemKind> = new Set<ItemKind>([
  'drawingNo',
  'material',
  'unit',
  'dimension',
  'hole',
  'thread',
  'unread',
])
/** 날짜와 척도는 숫자가 있어도 치수가 아니다. 테이퍼(1:10)와 헷갈리지 않도록 척도는 이름이 있을 때만 뺀다. */
const HARMLESS = /^(?:\d{4}[.\-/]\s?\d{1,2}[.\-/]\s?\d{1,2}\.?|(?:SCALE|척도|축척)\s*:?\s*\d+\s*:\s*\d+)$/i
const LIST_NUMBER = /^\d{1,2}[.)]\s+/
/** 깨져 읽힌 치수나 설명이 붙은 치수는 종류를 알 수 없으므로, 숫자나 Ø가 든 기타·주석도 확인하게 한다. */
const mayHoldValue = (text: string) => {
  const t = text.trim().replace(LIST_NUMBER, '')
  return /[\dØ]/.test(t) && !HARMLESS.test(t)
}
export const mustConfirm = (i: ReadingItem): boolean =>
  MUST_CONFIRM.has(i.kind) || ((i.kind === 'other' || i.kind === 'note') && mayHoldValue(i.text))
export const isPending = (i: ReadingItem): boolean => i.status === 'pending' && mustConfirm(i)

export interface RawText extends Placed {
  readonly confidence: number | null
  readonly incomplete: boolean
  readonly source: 'pdf' | 'ocr'
}
export interface ReadingSource {
  readonly unread: readonly { readonly page: number; readonly upright: Bbox }[]
  /** 너무 많아 표시하지 못한 글자 후보 수 */
  readonly hidden: number
  readonly pages: Reading['pages']
  /** 바로 세운 화면의 위치를 원래 쪽의 위치로 바꾼다. */
  readonly toPage: (b: Bbox, page: number) => Bbox
  readonly engine: string
  readonly readAt: string
}

export function buildReading(
  texts: readonly RawText[],
  { unread, hidden, pages, toPage, engine, readAt }: ReadingSource,
): Reading {
  const title = readTitleBlock(texts)
  const items = texts.flatMap((t, i): ReadingItem[] => {
    if (title.labels.has(i) || !t.text.trim()) return []
    const field = title.values.get(i),
      parsed = field ? { kind: field.field, text: field.text, corrected: false } : parseText(t.text)
    return [
      {
        id: `t${i}`,
        page: t.page,
        bbox: toPage(t.upright, t.page),
        turn: t.turn,
        ...parsed,
        raw: t.text,
        source: t.source,
        confidence: t.confidence,
        incomplete: t.incomplete,
        status: 'pending',
      },
    ]
  })
  const blanks = unread.map((u, i): ReadingItem => ({
    id: `u${i}`,
    page: u.page,
    bbox: toPage(u.upright, u.page),
    turn: 0,
    kind: 'unread',
    text: '',
    corrected: false,
    raw: null,
    source: 'ocr',
    confidence: null,
    incomplete: true,
    status: 'pending',
  }))
  return { status: 'done', engine, readAt, pages, hidden, items: [...items, ...blanks], emptyLabels: title.empty }
}

const change = (r: Reading, id: string, f: (i: ReadingItem) => ReadingItem): Reading => ({
  ...r,
  items: r.items.map(i => (i.id === id ? f(i) : i)),
})
function validText(text: string): string {
  const value = text.trim()
  if (!value) throw new Error('값을 입력하세요. 도면 값이 아니면 제외하세요.')
  return value
}

export const confirmItem = (r: Reading, id: string, text: string, kind: ItemKind): Reading => {
  const value = validText(text)
  return change(r, id, i => {
    const next = kind === 'unread' ? parseText(value).kind : kind
    return { ...i, text: value, kind: next, status: 'confirmed', role: next === 'dimension' ? i.role : undefined }
  })
}
/** 사람이 확인하거나 정한 것이 있는지. 다시 읽으면 사라지므로 먼저 물어본다. */
export const hasHumanWork = (r: Reading): boolean => r.items.some(i => i.status !== 'pending' || i.role !== undefined)
/** 치수의 역할을 정한다. null이면 지운다. */
export const setRoles = (r: Reading, roles: ReadonlyMap<string, Role | null>): Reading => ({
  ...r,
  items: r.items.map(i =>
    roles.has(i.id) && i.kind === 'dimension' ? { ...i, role: roles.get(i.id) ?? undefined } : i,
  ),
})
export const ignoreItem = (r: Reading, id: string): Reading => change(r, id, i => ({ ...i, status: 'ignored' }))
export const reopenItem = (r: Reading, id: string): Reading => change(r, id, i => ({ ...i, status: 'pending' }))

export function addItem(r: Reading, item: { page: number; bbox: Bbox; text: string; kind: ItemKind }): Reading {
  const next = 1 + Math.max(0, ...r.items.filter(i => i.id.startsWith('h')).map(i => Number(i.id.slice(1))))
  return {
    ...r,
    items: [
      ...r.items,
      {
        ...item,
        id: `h${next}`,
        text: validText(item.text),
        turn: 0,
        corrected: false,
        raw: null,
        source: 'human',
        confidence: null,
        incomplete: false,
        status: 'confirmed',
      },
    ],
  }
}

export const valuesOf = (r: Reading, kind: ItemKind): readonly string[] =>
  r.items.filter(i => i.kind === kind && i.status !== 'ignored').map(i => i.text)
