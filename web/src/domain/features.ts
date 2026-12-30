import { isPending, mustConfirm } from './reading'
import type { DrawingRecord, ItemKind } from './types'

export type FeatureKind = Extract<ItemKind, 'hole' | 'thread' | 'material' | 'dimension' | 'unit'>
export const FEATURE_KINDS: readonly FeatureKind[] = ['unit', 'material', 'hole', 'thread', 'dimension']

export interface Meaning {
  /** 표기 방식과 무관한 핵심 값. 예: 6xØ14 */
  readonly core: string
  /** 공차·깊이 등 덧붙은 조건. 없으면 빈 글자 */
  readonly detail: string
  /** 짝을 지을 때 쓰는 갈래(Ø, R, PCD 등)와 크기 */
  readonly group: string
  readonly size: number | null
}
export interface Feature extends Meaning {
  readonly kind: FeatureKind
  readonly text: string
  readonly ids: readonly string[]
  readonly confirmed: boolean
}
export interface Features {
  readonly values: readonly Feature[]
  /** 값 확인을 모두 마쳤는지 */
  readonly reviewed: boolean
  /** 확인을 마쳤고 비교하지 못한 구멍·치수도 없는지. 아니면 없는 값이 정말 없는 것인지 알 수 없다 */
  readonly settled: boolean
  /** 숫자는 있지만 종류를 몰라 비교하지 못한 값의 수 */
  readonly uncompared: number
}

/** 뜻이 같은 표기. 부품이 달라질 수 있는 것은 넣지 않는다. */
const ALIASES: readonly (readonly [RegExp, string])[] = [
  [/P\.?\s?C\.?\s?D\b\.?/gi, 'PCD'],
  [/관통|\bTHROUGH\b|\bTHRU\b/gi, ' THRU '],
  [/깊이|\bDEEP\b|\bDEPTH\b|\bDP(?=[\s\d]|$)|↧/gi, ' DP '],
  [/드릴|\bDRILL\b/gi, ' DRILL '],
  [/탭|\bTAP\b/gi, ' TAP '],
  [/리머|\bREAMER\b/gi, ' REAMER '],
  [/⌴|\bC['’.]?\s?BORE\b/gi, ' ⌴ '],
  [/⌵|\bC['’.]?\s?SINK\b/gi, ' ⌵ '],
]
const UNITS: readonly (readonly [string, RegExp])[] = [
  ['mm', /^(?:mm|㎜|밀리미터|millimet(?:er|re)s?)$/i],
  ['inch', /^(?:in|inch|inches|인치|"|″)\.?$/i],
]
const CAST_IRON: Readonly<Record<string, string>> = { FC: 'GC', FCD: 'GCD' }

export const clean = (s: string) =>
  s
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[øΦφ⌀∅]/g, 'Ø')
    .replace(/×/g, 'x')
    .replace(/[–−]/g, '-')
const unify = (s: string) => ALIASES.reduce((t, [from, to]) => t.replace(from, to), s)
const num = (s: string) => String(Number(s))
/** 숫자·낱말·기호로 나눈다. 띄어쓰기·괄호·0.10과 0.1의 차이만 없애고, 모르는 기호는 버리지 않는다. H7과 h7은 뜻이 다르므로 짧은 낱말의 대소문자는 지킨다. */
const detailOf = (s: string) =>
  (unify(s).match(/[±+-]?\s*\d+(?:\.\d+)?|[A-Za-z가-힣]+|[^\s\w가-힣()[\]/,.'\-]/g) ?? [])
    .map(t => t.replace(/\s/g, ''))
    .map(t => (/\d/.test(t) ? t.replace(/\d.*/, num) : t.length > 2 ? t.toUpperCase() : t))
    .join(' ')
/** M20-6H, AL6061-T6의 이음표는 음수 기호가 아니다. */
const suffixOf = (s: string) => detailOf(s.replace(/^\s*-\s*/, ''))

function material(text: string): Meaning {
  const m = /^([A-Z]+)(\d+(?:[A-Z]+(?!\d))?)(.*)$/.exec(text.toUpperCase().replace(/\s/g, ''))
  if (!m) return { core: text.toUpperCase(), detail: '', group: '', size: null }
  // KS 이름과 JIS 이름이 같은 재질: STS304 = SUS304, SM45C = S45C. 두 자리 이하인 STS3은 공구강이라 다르다.
  const family =
    m[1] === 'STS' && /^\d{3}/.test(m[2]!)
      ? 'SUS'
      : m[1] === 'SM' && /^\d{2}C$/.test(m[2]!)
        ? 'S'
        : m[1] === 'A' && /^\d{4}$/.test(m[2]!)
          ? 'AL'
          : m[1]!
  // 주철은 규격마다 이름이 다르다. 같은 재질일 수 있지만 단정하지 않도록 원래 이름을 조건으로 남긴다.
  const iron = CAST_IRON[family]
  return {
    core: (iron ?? family) + m[2]!,
    detail: [iron ? family : '', suffixOf(m[3]!)].filter(Boolean).join(' '),
    group: '',
    size: null,
  }
}
function hole(text: string): Meaning | null {
  const m = /^(?:(\d+)\s*[-xX]\s*)?Ø\s*(\d+(?:\.\d+)?)(.*)$/.exec(text)
  return m && { core: `${num(m[1] ?? '1')}xØ${num(m[2]!)}`, detail: detailOf(m[3]!), group: '', size: Number(m[2]) }
}
function thread(text: string): Meaning | null {
  const m = /^(?:(\d+)\s*[-xX]\s*)?M\s*(\d+(?:\.\d+)?)(?:\s*(?:[xX]|P(?=\s*\d))\s*(\d+(?:\.\d+)?))?(.*)$/i.exec(text)
  return (
    m && {
      core: `${num(m[1] ?? '1')}xM${num(m[2]!)}`,
      detail: [m[3] ? `P${num(m[3])}` : '', suffixOf(m[4]!)].filter(Boolean).join(' '),
      group: '',
      size: Number(m[2]),
    }
  )
}
function dimension(text: string): Meaning | null {
  const m =
    /^\(?(SØ|SR|Ø|R|C|S|t|T|□|P\.?\s?C\.?\s?D\.?)?\s*(\d+(?:\.\d+)?)(?:\s*[xX]\s*(\d+(?:\.\d+)?))?(°?)(.*)$/.exec(text)
  if (!m) return null
  const group = (m[1] ?? '').replace(/[.\s]/g, '').replace('T', 't') + (m[3] ? 'x' : '') + m[4]!
  return {
    core: `${group}:${num(m[2]!)}${m[3] ? `x${num(m[3])}` : ''}`,
    detail: detailOf(m[5]!),
    group,
    size: Number(m[2]),
  }
}

export function parseFeature(kind: FeatureKind, raw: string): Meaning {
  const text = clean(raw),
    plain: Meaning = { core: text.toLowerCase(), detail: '', group: '?', size: null }
  if (kind === 'unit') return { ...plain, core: UNITS.find(([, p]) => p.test(text))?.[0] ?? text.toLowerCase() }
  if (kind === 'material') return material(text)
  const pcd = kind === 'dimension' ? /^Ø?\s*(\d+(?:\.\d+)?)\s*P\.?\s?C\.?\s?D\.?$/i.exec(text) : null
  if (pcd) return dimension(`PCD ${pcd[1]}`)!
  return (kind === 'hole' ? hole(text) : kind === 'thread' ? thread(text) : dimension(text)) ?? plain
}

const HOLE_WORDS = /\b(?:THRU|DP|DRILL|TAP|REAMER)\b|[⌴⌵]/
/** 항목을 치수로 잘못 골랐거나 'Ø14 THRU'처럼 치수로 읽혔어도, 나사와 구멍은 중요 차이로 다뤄야 하므로 표기를 보고 정한다. */
export function effectiveKind(kind: FeatureKind, raw: string): FeatureKind {
  const text = clean(raw)
  if (kind !== 'dimension' && kind !== 'hole') return kind
  if (/^(?:\d+\s*[-xX]\s*)?M\s*\d/.test(text)) return 'thread'
  return /^\d+\s*[-xX]\s*Ø\s*\d/.test(text) || (/^Ø\s*\d/.test(text) && HOLE_WORDS.test(unify(text))) ? 'hole' : kind
}

const isFeature = (k: ItemKind): k is FeatureKind => (FEATURE_KINDS as readonly ItemKind[]).includes(k)
/** 주석 속에 구멍·나사가 적혀 있으면 그 값은 비교되지 않은 것이다. */
const VALUE_IN_NOTE = /Ø|\bM\d|\b(?:THRU|DRILL|TAP|REAMER|HOLES?)\b|구멍|나사/i
const cache = new WeakMap<object, Features>()

/** 판독값을 비교할 수 있는 형태로 바꾼다. 같은 값은 하나로 묶고 적힌 횟수는 ids로 남긴다. */
export function featuresOf(r: DrawingRecord): Features {
  const reading = r.reading
  if (!reading || reading.status !== 'done') return { values: [], reviewed: false, settled: false, uncompared: 0 }
  const known = cache.get(reading)
  if (known) return known
  const used = reading.items.filter(i => i.status !== 'ignored'),
    groups = new Map<string, Feature>()
  for (const i of used) {
    if (!isFeature(i.kind) || !i.text.trim()) continue
    const kind = effectiveKind(i.kind, i.text),
      meaning = parseFeature(kind, i.text),
      key = `${kind}|${meaning.core}|${meaning.detail}`,
      same = groups.get(key),
      confirmed = i.status === 'confirmed'
    groups.set(
      key,
      same
        ? { ...same, ids: [...same.ids, i.id], confirmed: same.confirmed && confirmed }
        : { ...meaning, kind, text: i.text, ids: [i.id], confirmed },
    )
  }
  // 쪽 수처럼 판독값 밖의 정보에 달린 판단은 여기 넣지 않는다. 캐시가 낡은 결과를 돌려주게 된다.
  const skipped = used.filter(
    i => !isFeature(i.kind) && i.kind !== 'drawingNo' && (i.kind === 'roughness' || mustConfirm(i)),
  )
  const doubtful =
    reading.hidden > 0 ||
    reading.items.some(isPending) ||
    skipped.some(
      i => i.kind === 'unread' || i.kind === 'other' || (i.kind === 'note' && VALUE_IN_NOTE.test(unify(i.text))),
    )
  const result = {
    values: [...groups.values()],
    reviewed: !reading.items.some(isPending),
    settled: !doubtful,
    uncompared: skipped.length,
  }
  cache.set(reading, result)
  return result
}
