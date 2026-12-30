import { z } from 'zod'
import { categoriesSchema, DEFAULT_CATEGORIES, salvageCategories } from './categories'
import { ANALYSIS_KEYS, DEFAULT_PROFILES } from './partKinds'

const keys = z.array(z.enum(ANALYSIS_KEYS)).readonly(),
  allowance = z.number().min(0).max(100).default(5)

const decision = { reason: z.string().max(500), at: z.string(), approved: z.boolean() }
const ruleSchema = z.object({
  key: z.string().min(1).max(500),
  label: z.string().max(500),
  ...decision,
  /** 앞선 결정 */ log: z.array(z.object(decision)).readonly().default([]),
})
const fields = z.object({
  minDpi: z.number().min(10).max(1200),
  warnDpi: z.number().min(10).max(1200),
  minLongEdgePx: z.number().int().min(200).max(20000),
  warnLongEdgePx: z.number().int().min(200).max(20000),
  minSharpness: z.number().min(0).max(1),
  maxSkewDeg: z.number().min(0.5).max(5),
  requireUnit: z.boolean().default(true),
  /** 부품 종류마다 기본으로 켤 분석 항목 */
  profiles: z.object({ flange: keys, ring: keys, stepped: keys, plate: keys, other: keys }).default(DEFAULT_PROFILES),
  /** 소재 크기를 추정할 때 더하는 가공 여유(mm) */
  allowanceDiameter: allowance,
  allowanceLength: allowance,
  /** 사람이 정한 표기 규칙. approved가 아니면 쓰지 않기로 한 것이다 */
  rules: z.array(ruleSchema).readonly().default([]),
  /** 도면을 정리하는 분류 */
  categories: categoriesSchema.default(DEFAULT_CATEGORIES),
})
const schema = fields.refine(
  s => s.minDpi <= s.warnDpi && s.minLongEdgePx <= s.warnLongEdgePx,
  '재요청 기준은 보완 기준보다 클 수 없습니다',
)

export type Settings = Readonly<z.infer<typeof schema>>

/** 샘플 도면으로 정한 초기값. 실제 도면으로 다시 맞춰야 한다. */
export const DEFAULT_SETTINGS: Settings = {
  minDpi: 60,
  warnDpi: 100,
  minLongEdgePx: 1400,
  warnLongEdgePx: 2400,
  minSharpness: 0.2,
  maxSkewDeg: 2,
  requireUnit: true,
  profiles: DEFAULT_PROFILES,
  allowanceDiameter: 5,
  allowanceLength: 5,
  rules: [],
  categories: DEFAULT_CATEGORIES,
}
export const parseSettings = (value: unknown): Settings => schema.parse(value)

/** 저장된 설정의 일부가 잘못되어도 읽을 수 있는 값은 살린다. 사람이 등록한 규칙까지 잃지 않게 한다. */
export function salvage(value: unknown): Settings {
  const whole = schema.safeParse(value)
  if (whole.success) return whole.data
  const saved = z.record(z.string(), z.unknown()).catch({}).parse(value),
    rules = z
      .array(z.unknown())
      .catch([])
      .parse(saved.rules)
      .flatMap(r => {
        const one = ruleSchema.safeParse(r)
        return one.success ? [one.data] : []
      })
  const usable = Object.fromEntries(
      Object.entries(fields.shape).flatMap(([key, field]) => {
        const one = saved[key] === undefined ? null : field.safeParse(saved[key])
        return one?.success ? [[key, one.data]] : []
      }),
    ),
    kept = {
      ...usable,
      categories: usable.categories ?? salvageCategories(saved.categories) ?? DEFAULT_CATEGORIES,
      rules,
    },
    merged = schema.safeParse({ ...DEFAULT_SETTINGS, ...kept })
  if (merged.success) return merged.data
  const { minDpi, warnDpi, minLongEdgePx, warnLongEdgePx } = DEFAULT_SETTINGS
  return parseSettings({ ...DEFAULT_SETTINGS, ...kept, minDpi, warnDpi, minLongEdgePx, warnLongEdgePx })
}

/** 항목 분석이나 표기 규칙, 분류가 생기기 전의 백업에는 없는 설정. 없으면 지금 쓰는 값을 지킨다. */
export const fillMissing = (saved: unknown, now: Settings): Settings =>
  parseSettings({
    rules: now.rules,
    categories: now.categories,
    profiles: now.profiles,
    allowanceDiameter: now.allowanceDiameter,
    allowanceLength: now.allowanceLength,
    ...z.record(z.string(), z.unknown()).parse(saved),
  })
