import { isOpenMaterial, itemsOf, unitProblem } from '../analysis/inputs'
import { clean, effectiveKind, parseFeature } from '../domain/features'
import { mustConfirm } from '../domain/reading'
import type { DrawingRecord, ItemKind } from '../domain/types'
import { numbersOf } from '../handoff/numbers'

export const listOf = (r: DrawingRecord, kind: ItemKind): string =>
  [
    ...new Set(
      itemsOf(r, kind).map(i => (i.status === 'confirmed' || kind === 'name' ? i.text : `${i.text} (확인 안 함)`)),
    ),
  ].join(', ')

/** 재질 이름의 앞글자로 나눈다. 정리용이며 규격을 판정하지 않는다. */
const FAMILIES: readonly (readonly [string, RegExp])[] = [
  ['스테인리스강', /^SUS\d/],
  ['주철', /^GCD?\d/],
  ['알루미늄', /^(?:AL(?:$|-?\d|UMIN[UI])|ADC|AC\d)/],
  ['합금강', /^(?:SCM|SNCM|SCR|SNC|SUJ|SKD|SKS|SKH|STD|STS\d{1,2}(?!\d))/],
  ['구리 합금', /^(?:C[1-7]\d{3}|BC\d|BSBM|PBC|CAC)/],
  // SS304는 스테인리스를 뜻하기도 해 어느 쪽으로도 단정하지 않는다.
  ['탄소강', /^(?:S\d{2}C|SM\d|SS(?!3(?:0[34]|1[06]|21))\d|SPCC|SPHC|SPC|SC\d|SF\d|SK\d|STK|SGP|SB\d)/],
]
export const MATERIAL_ORDER = [
  '탄소강',
  '합금강',
  '스테인리스강',
  '주철',
  '알루미늄',
  '구리 합금',
  '그 밖의 재질',
  '재질 여러 개',
  '재질 확인 필요',
  '재질 없음',
] as const
export interface Material {
  readonly group: (typeof MATERIAL_ORDER)[number]
  readonly text: string
}
export function materialOf(r: DrawingRecord): Material {
  const items = itemsOf(r, 'material'),
    text = listOf(r, 'material')
  if (items.length === 0) return { group: '재질 없음', text: '' }
  if (items.some(i => i.status !== 'confirmed')) return { group: '재질 확인 필요', text }
  const cores = [...new Set(items.map(i => parseFeature('material', i.text).core))]
  if (cores.length > 1 || items.some(i => isOpenMaterial(i.text))) return { group: '재질 여러 개', text }
  return { group: (FAMILIES.find(([, p]) => p.test(cores[0]!))?.[0] ?? '그 밖의 재질') as Material['group'], text }
}

const LIMITS = [50, 100, 300, 1000] as const
const BUCKETS = ['50 mm 이하', '50~100 mm', '100~300 mm', '300~1000 mm', '1000 mm 초과'] as const
export const SIZE_ORDER = [...BUCKETS, '치수 확인 필요', '단위 확인 필요', '치수 없음'] as const
export interface Size {
  /** 읽은 길이·지름 가운데 가장 큰 값 */ readonly mm: number | null
  readonly group: (typeof SIZE_ORDER)[number]
}
const N = String.raw`\d+(?:\.\d+)?`,
  PRODUCT = new RegExp(`^${N}(?:\\s*[xX]\\s*${N}){1,2}$`)
/** 반지름·모따기·각도·PCD는 겉 크기가 아니다. */
const NOT_LENGTH = new RegExp(
  String.raw`P\.?\s?C\.?\s?D|^(?:\d+\s*[-xX]\s*)?(?:S?R|C)\s*${N}|^${N}\s*(?:°|도)|[xX]\s*${N}\s*°`,
  'i',
)
/** 길이와 지름. 표기 전체를 알 때만 숫자로 풀고, 모르는 표기가 있으면 null이다. 1,200을 1로 읽지 않는다. */
function lengthsIn(raw: string): readonly number[] | null {
  const text = clean(raw)
    .replace(/^\((.*)\)$/, '$1')
    .replace(/\s*mm$/i, '')
  if (NOT_LENGTH.test(text) || effectiveKind('dimension', text) !== 'dimension') return []
  if (PRODUCT.test(text)) return text.split(/x/i).map(Number)
  const { nominal } = numbersOf('dimension', text)
  return nominal === null ? null : [nominal]
}
/** 치수일 수도 있는 값이 남아 있는지 */
const isDoubtful = (r: DrawingRecord) =>
  !!r.reading &&
  (r.reading.hidden > 0 ||
    r.reading.items.some(
      i =>
        i.status !== 'ignored' &&
        mustConfirm(i) &&
        (i.kind === 'other' || (i.status === 'pending' && ['dimension', 'note', 'unread'].includes(i.kind))),
    ))
export function sizeOf(r: DrawingRecord): Size {
  // 잘못 읽었거나 풀지 못한 값 하나가 가장 큰 치수일 수 있으므로, 모두 알 때만 말한다.
  if (isDoubtful(r)) return { mm: null, group: '치수 확인 필요' }
  const items = itemsOf(r, 'dimension')
  if (items.length === 0) return { mm: null, group: '치수 없음' }
  if (unitProblem(r)) return { mm: null, group: '단위 확인 필요' }
  const found = items.map(i => lengthsIn(i.text)),
    lengths = found.flatMap(l => l ?? [])
  if (found.includes(null)) return { mm: null, group: '치수 확인 필요' }
  if (lengths.length === 0) return { mm: null, group: '치수 없음' }
  const mm = Math.max(...lengths),
    at = LIMITS.findIndex(limit => mm <= limit)
  return { mm, group: BUCKETS[at === -1 ? BUCKETS.length - 1 : at]! }
}
