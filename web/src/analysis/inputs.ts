import { effectiveKind, parseFeature } from '../domain/features'
import type { Role } from '../domain/partKinds'
import type { DrawingRecord, ItemKind, ReadingItem } from '../domain/types'
import { numbersOf, splitCondition } from '../handoff/numbers'
import { isPcd } from './roles'

const NAMES: Readonly<Record<string, string>> = {
  od: '전체 외경',
  hubOd: '허브 외경',
  bore: '내경',
  length: '전체 길이',
  flangeT: '플랜지 두께',
  width: '가로',
  height: '세로',
  thickness: '두께',
  acrossFlats: '육각 맞변',
  none: '계산에 쓰지 않음',
}
export const roleName = (r: Role): string => NAMES[r] ?? `${r.slice(4)}단 ${r.startsWith('segD') ? '지름' : '길이'}`

/** 계산에 쓸 값. 하나라도 모자라면 problem에 이유를 적고 계산하지 않는다. */
export type Input =
  { readonly size: number; readonly problem?: undefined } | { readonly size?: undefined; readonly problem: string }
export interface Hole {
  readonly text: string
  readonly count: number
  readonly size: number
  /** through: 관통이라고 적힘, assumed: 깊이 표기가 없음, unknown: 깊이나 가공이 따로 적힘 */
  readonly depth: 'through' | 'assumed' | 'unknown'
  readonly bored: boolean
  /** 도면에 적힌 횟수 */ readonly times: number
}

export const itemsOf = (r: DrawingRecord, kind: ItemKind): readonly ReadingItem[] =>
  r.reading?.items.filter(i => i.kind === kind && i.status !== 'ignored') ?? []
const distinct = <T>(xs: readonly T[]) => [...new Set(xs)]

/** 사람이 확정했고 숫자로 확실히 풀리는 하나의 값만 쓴다. */
function sizeFrom(
  items: readonly ReadingItem[],
  name: string,
  read: (i: ReadingItem) => number | null,
  usable: (i: ReadingItem) => boolean = () => true,
): Input {
  if (items.length === 0) return { problem: name }
  if (items.some(i => i.status !== 'confirmed')) return { problem: `${name} 확정` }
  const sizes = items.map(read)
  if (sizes.includes(null)) return { problem: `${name}(${items[sizes.indexOf(null)]!.text}은 숫자로 풀 수 없음)` }
  const odd = items.find(i => !usable(i))
  if (odd) return { problem: `${name}(${odd.text}은 이 역할에 쓸 수 없는 표기)` }
  const [size, other] = distinct(sizes)
  if (sizes.some(s => s === 0)) return { problem: `${name}(0보다 커야 함)` }
  return other !== undefined ? { problem: `${name}(${size}, ${other}: 값이 서로 다름)` } : { size: size! }
}
const isDiameter = (role: Role) => role === 'od' || role === 'hubOd' || role === 'bore' || role.startsWith('segD')
/** 반지름을 지름으로, 지름을 길이로 쓰면 틀린 숫자가 나온다. 개수·깊이·자리파기가 적힌 값은 하나의 단순한 지름이 아니다. */
function fits(role: Role, text: string): boolean {
  const { prefix, quantity, condition } = numbersOf('dimension', text),
    { work } = splitCondition(condition)
  if ((quantity !== null && quantity !== 1) || (work !== null && !(role === 'bore' && /^(?:THRU|관통)$/i.test(work))))
    return false
  return (
    prefix === null ||
    prefix ===
      (isDiameter(role) ? 'Ø' : role === 'thickness' || role === 'flangeT' ? 't' : role === 'acrossFlats' ? '□' : null)
  )
}
export const roleSize = (r: DrawingRecord, role: Role): Input =>
  sizeFrom(
    itemsOf(r, 'dimension').filter(i => i.role === role),
    roleName(role),
    i => numbersOf('dimension', i.text).nominal,
    i => fits(role, i.text),
  )
export const pcdOf = (r: DrawingRecord): Input =>
  sizeFrom(
    itemsOf(r, 'dimension').filter(i => isPcd(i.text)),
    'PCD',
    i => {
      const m = parseFeature('dimension', i.text)
      return m.group === 'PCD' ? m.size : null
    },
  )
export const hasRole = (r: DrawingRecord, role: Role): boolean => itemsOf(r, 'dimension').some(i => i.role === role)

/** 표와 비중이 mm 기준이므로 단위가 mm로 확정됐을 때만 계산한다. */
export function unitProblem(r: DrawingRecord): string | null {
  const units = itemsOf(r, 'unit')
  if (units.length === 0) return '단위(mm)'
  if (units.some(i => i.status !== 'confirmed')) return '단위 확정'
  return units.every(i => parseFeature('unit', i.text).core === 'mm')
    ? null
    : '단위가 mm인 도면(다른 단위는 계산하지 않음)'
}

/** 구멍으로 적힌 값. 'Ø14 THRU'처럼 치수로 읽힌 것도 역할을 정하지 않았으면 구멍으로 본다. */
export const holeItems = (r: DrawingRecord) => [
  ...itemsOf(r, 'hole'),
  ...itemsOf(r, 'dimension').filter(i => i.role === undefined && effectiveKind('dimension', i.text) === 'hole'),
]

/** 자리파기와 그 깊이, PCD를 뺀 나머지로 구멍의 깊이를 판단한다. '⌴ Ø20 DP 8'의 8은 자리파기의 깊이다. */
function depthOf(work: string | null): Hole['depth'] {
  const DEPTH = String.raw`(?:깊이|DP|DEEP|↧)\s*[\d.]+`,
    rest = (work ?? '')
      .replace(new RegExp(String.raw`[⌴⌵]\s*Ø\s*[\d.]+(?:\s*${DEPTH})?`, 'gi'), '')
      .replace(/P\.?C\.?D\.?\s*[\d.]+/gi, '')
      .trim()
  if (rest === '') return /[⌴⌵]/.test(work ?? '') ? 'unknown' : 'assumed'
  return /THRU|관통/i.test(rest) && !new RegExp(DEPTH, 'i').test(rest) ? 'through' : 'unknown'
}

function holeFrom(items: readonly ReadingItem[]): Hole | null {
  const text = items[0]!.text,
    n = numbersOf('hole', text),
    { work } = splitCondition(n.condition)
  if (!n.quantity || !n.nominal) return null
  return {
    text,
    count: n.quantity,
    size: n.nominal,
    depth: depthOf(work),
    bored: work !== null && /[⌴⌵]/.test(work),
    times: items.length,
  }
}

/** 표기만 다른 같은 구멍은 하나로 본다. 조건이 다르면 같은 구멍인지 사람에게 묻는다. */
export function holesOf(r: DrawingRecord): { readonly holes: readonly Hole[]; readonly problem: string | null } {
  const items = holeItems(r),
    stop = (problem: string) => ({ holes: [], problem })
  if (items.some(i => i.status !== 'confirmed')) return stop('구멍 확정')
  const read = items.map(item => ({ item, ...parseFeature('hole', item.text) })),
    keys = distinct(read.map(x => `${x.core}|${x.detail}`)),
    cores = distinct(read.map(x => x.core))
  const groups = keys.map(key => read.filter(x => `${x.core}|${x.detail}` === key).map(x => x.item)),
    mixed = cores
      .map(core =>
        distinct(read.filter(x => x.core === core).map(x => x.detail)).length > 1
          ? read.filter(x => x.core === core)
          : [],
      )
      .find(x => x.length > 0)
  const holes = groups.map(holeFrom),
    odd = groups[holes.indexOf(null)]?.[0]
  if (odd)
    return stop(
      `구멍(${odd.text}은 개수나 지름을 확실히 풀 수 없음. 하나뿐이면 1-Ø처럼 개수를 적거나, 내경이면 역할을 정하세요)`,
    )
  if (mixed)
    return stop(
      `구멍(${distinct(mixed.map(x => x.item.text)).join(', ')}이 같은 구멍인지 알 수 없음. 겹친 것은 '도면 값 아님'으로 빼세요)`,
    )
  return { holes: holes.filter(h => h !== null), problem: null }
}

/** 'S45C 또는 SUS304'처럼 재질을 여러 개 적은 것 */
export const isOpenMaterial = (text: string): boolean => /또는|및|\bOR\b|[,/+&]/i.test(text)

/** 재질별 비중(g/cm³). 규격 대표값이며 실제 값은 조금 다를 수 있다. */
const DENSITIES: readonly (readonly [RegExp, number])[] = [
  [/^SUS316/, 7.98],
  [/^SUS3/, 7.93],
  [/^SUS4/, 7.75],
  [/^(?:S\d{2}C|SM\d|SS(?:235|275|315|330|400|410|450|490|540|550)$|SCM|SNCM|SPCC|SPHC)/, 7.85],
  [/^SKD/, 7.7],
  [/^SUJ/, 7.83],
  [/^GCD/, 7.1],
  [/^GC\d/, 7.2],
  [/^AL5/, 2.68],
  [/^AL6/, 2.7],
  [/^AL7/, 2.8],
]
export function densityOf(r: DrawingRecord): Input & { readonly name?: string } {
  const items = itemsOf(r, 'material')
  if (items.length === 0) return { problem: '재질' }
  if (items.some(i => i.status !== 'confirmed')) return { problem: '재질 확정' }
  const open = items.find(i => isOpenMaterial(i.text))
  if (open) return { problem: `재질(${open.text}: 하나로 정해지지 않음)` }
  const cores = distinct(items.map(i => parseFeature('material', i.text).core)),
    density = DENSITIES.find(([p]) => p.test(cores[0]!))?.[1]
  if (cores.length > 1) return { problem: `재질(${cores.join(', ')}: 값이 서로 다름)` }
  return density === undefined
    ? { problem: `비중(${items[0]!.text}은 비중표에 없음)` }
    : { size: density, name: items[0]!.text }
}
