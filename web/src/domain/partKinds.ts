/** 발표자료의 부품(플랜지 허브 3·5쪽, 관 이음 7쪽, 링 플랜지 8쪽)에 판재를 더했다. */
export const PART_TYPES = ['flange', 'ring', 'stepped', 'plate', 'other'] as const
export type PartType = (typeof PART_TYPES)[number]
export const ANALYSIS_KEYS = [
  'material',
  'hole',
  'thread',
  'tolerance',
  'roughness',
  'note',
  'limits',
  'general',
  'tap',
  'pitch',
  'consistency',
  'volume',
  'weight',
  'stock',
] as const
export type AnalysisKey = (typeof ANALYSIS_KEYS)[number]

export const SINGLE_ROLES = [
  'od',
  'hubOd',
  'bore',
  'length',
  'flangeT',
  'width',
  'height',
  'thickness',
  'acrossFlats',
  'none',
] as const
/** segD2, segL2: 왼쪽에서 둘째 단의 지름과 길이. none: 계산에 쓰지 않는 치수 */
export type Role = (typeof SINGLE_ROLES)[number] | `segD${number}` | `segL${number}`
export const MAX_STEPS = 12
export const isRole = (s: string): s is Role =>
  (SINGLE_ROLES as readonly string[]).includes(s) || (/^seg[DL][1-9]\d?$/.test(s) && Number(s.slice(4)) <= MAX_STEPS)

export interface AnalysisChoice {
  readonly partType: PartType
  readonly items: readonly AnalysisKey[]
  /** 여러 쪽 도면에서 분석할 쪽. all은 모든 쪽이 한 부품이라는 뜻이고, 없으면 아직 고르지 않은 것이다 */
  readonly page?: number | 'all' | undefined
  /** 다른 종류로 바꾸기 전에 골라 둔 항목 */
  readonly kept?: Readonly<Partial<Record<PartType, readonly AnalysisKey[]>>> | undefined
}
const EXTRACT = ['material', 'hole', 'thread', 'tolerance'] as const,
  CALC = ['limits', 'general', 'consistency'] as const,
  ESTIMATE = ['volume', 'weight', 'stock'] as const
export const DEFAULT_PROFILES: Readonly<Record<PartType, readonly AnalysisKey[]>> = {
  flange: [...EXTRACT, ...CALC, 'pitch', ...ESTIMATE],
  ring: [...EXTRACT, ...CALC, 'pitch', ...ESTIMATE],
  stepped: [...EXTRACT, ...CALC, 'tap', ...ESTIMATE],
  plate: [...EXTRACT, ...CALC, ...ESTIMATE],
  other: [...EXTRACT, 'limits', 'general'],
}
