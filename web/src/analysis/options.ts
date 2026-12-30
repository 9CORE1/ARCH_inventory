import { MAX_STEPS, type AnalysisChoice, type AnalysisKey, type PartType, type Role } from '../domain/partKinds'
import type { Settings } from '../domain/settings'
import type { DrawingRecord, Reading, ReadingItem } from '../domain/types'

export const PART_LABELS: Readonly<Record<PartType, string>> = {
  flange: '플랜지·허브',
  ring: '링·원판',
  stepped: '축·관 이음(단차)',
  plate: '판재',
  other: '기타',
}

const FIXED: Readonly<Record<PartType, readonly Role[]>> = {
  flange: ['od', 'hubOd', 'bore', 'length', 'flangeT'],
  ring: ['od', 'bore', 'length'],
  stepped: ['length', 'bore', 'acrossFlats'],
  plate: ['width', 'height', 'thickness'],
  other: [],
}
const isStep = (role: Role) => role.startsWith('seg')
/** 이 부품 종류에서 쓰는 역할인지. 종류를 바꿔도 정해 둔 역할은 지우지 않고 계산에서만 뺀다. */
export const allows = (type: PartType, role: Role): boolean =>
  role === 'none' ? type !== 'other' : FIXED[type].includes(role) || (type === 'stepped' && isStep(role))

const FIRST_STEPS = 3
/** 고를 수 있는 역할. 단은 쓰고 있는 것보다 하나 더 보여 준다. */
export function rolesFor(r: DrawingRecord, type: PartType, suggested: Iterable<Role> = []): readonly Role[] {
  if (type === 'other') return []
  const used = [...(r.reading?.items.flatMap(i => i.role ?? []) ?? []), ...suggested]
    .filter(isStep)
    .map(role => Number(role.slice(4)))
  const count = type === 'stepped' ? Math.min(MAX_STEPS, Math.max(FIRST_STEPS, ...used.map(n => n + 1))) : 0
  return [
    ...FIXED[type],
    ...Array.from({ length: count }, (_, i) => [`segD${i + 1}`, `segL${i + 1}`] as Role[]).flat(),
    'none',
  ]
}

const ON_PAGE = new Set(['dimension', 'hole', 'thread'])
/** 치수·구멍·나사가 있는 쪽 */
export const pagesOf = (r: DrawingRecord): readonly number[] =>
  [...new Set(r.reading?.items.filter(i => ON_PAGE.has(i.kind) && i.status !== 'ignored').map(i => i.page) ?? [])].sort(
    (a, b) => a - b,
  )
/** 쪽마다 다른 부품일 수 있으므로, 여러 쪽에 치수가 있으면 사람이 먼저 쪽을 고른다. */
export const needsPage = (r: DrawingRecord, c: AnalysisChoice): boolean => c.page === undefined && pagesOf(r).length > 1

/** 고른 쪽의 치수와 이 종류에서 쓰는 역할만 남긴 도면. 재질·단위 같은 공통 값은 어느 쪽에 있어도 쓴다. */
export function scoped(r: DrawingRecord, { partType, page }: AnalysisChoice): DrawingRecord {
  if (!r.reading) return r
  const inPage = (i: ReadingItem) => page === undefined || page === 'all' || i.page === page || !ON_PAGE.has(i.kind)
  return {
    ...r,
    reading: {
      ...r.reading,
      items: r.reading.items
        .filter(inPage)
        .map(i => (i.role && !allows(partType, i.role) ? { ...i, role: undefined } : i)),
    },
  }
}

/** 이 종류에서 역할이 비어 있는 치수에만 제안을 넣는다. 그 사이 사람이 정한 역할은 덮지 않는다. */
export function applySuggested(r: Reading, type: PartType, suggested: ReadonlyMap<string, Role>): Reading {
  const taken = new Set(r.items.flatMap(i => (i.role && allows(type, i.role) ? [i.role] : [])))
  return {
    ...r,
    items: r.items.map(i => {
      const role = suggested.get(i.id)
      return role && i.kind === 'dimension' && !(i.role && allows(type, i.role)) && !taken.has(role)
        ? { ...i, role }
        : i
    }),
  }
}

/** 종류를 바꾼다. 지금 고른 항목은 남겨 두었다가 돌아오면 다시 쓴다. */
export const changeType = (now: AnalysisChoice, type: PartType, s: Settings): AnalysisChoice =>
  now.partType === type
    ? now
    : {
        ...now,
        partType: type,
        items: now.kept?.[type] ?? s.profiles[type],
        kept: { ...now.kept, [now.partType]: now.items },
      }

export const toggle = (items: readonly AnalysisKey[], key: AnalysisKey): readonly AnalysisKey[] =>
  items.includes(key) ? items.filter(k => k !== key) : [...items, key]
