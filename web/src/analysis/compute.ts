import { ANALYSIS_KEYS, type AnalysisKey, type PartType, type Role } from '../domain/partKinds'
import type { Settings } from '../domain/settings'
import type { DrawingRecord, ReadingItem } from '../domain/types'
import { COARSE } from '../domain/threads'
import { numbersOf, splitCondition } from '../handoff/numbers'
import { densityOf, hasRole, holesOf, itemsOf, pcdOf, roleName, roleSize, unitProblem } from './inputs'
import { needsPage, scoped } from './options'
import { isPcd } from './roles'
import { consistencyOf, need, rough, round, stepsOf, volumeOf } from './shape'
import { rangesOf } from './limits'
import { generalTolerance, gradeIn } from './tolerance'

export type Method = 'extract' | 'calculate' | 'estimate'
export interface Line {
  readonly label: string
  readonly value: string
  /** 어떤 값과 가정으로 나온 결과인지 */ readonly basis: string
  readonly warn: boolean
}
export interface Result {
  readonly key: AnalysisKey
  readonly status: 'done' | 'missing'
  readonly lines: readonly Line[]
  /** 결과를 내지 못한 이유 */ readonly missing: readonly string[]
}
type Outcome = Omit<Result, 'key'>
interface Context {
  readonly record: DrawingRecord
  readonly type: PartType
  readonly settings: Settings
}

export const CATALOG: Readonly<Record<AnalysisKey, { readonly label: string; readonly method: Method }>> = {
  material: { label: '재질', method: 'extract' },
  hole: { label: '구멍', method: 'extract' },
  thread: { label: '나사', method: 'extract' },
  tolerance: { label: '공차가 적힌 치수', method: 'extract' },
  roughness: { label: '표면거칠기', method: 'extract' },
  note: { label: '주석', method: 'extract' },
  limits: { label: '허용 한계 치수', method: 'calculate' },
  general: { label: '일반공차', method: 'calculate' },
  tap: { label: '나사 기초 구멍', method: 'calculate' },
  pitch: { label: '구멍 간격', method: 'calculate' },
  consistency: { label: '치수 앞뒤 확인', method: 'calculate' },
  volume: { label: '부피', method: 'estimate' },
  weight: { label: '중량', method: 'estimate' },
  stock: { label: '소재 크기', method: 'estimate' },
}

const line = (label: string, value: string, basis: string, warn = false): Line => ({ label, value, basis, warn })
const done = (lines: readonly Line[]): Outcome => ({ status: 'done', lines, missing: [] }),
  missing = (...why: readonly string[]): Outcome => ({ status: 'missing', lines: [], missing: why })
const uniqueBy = (items: readonly ReadingItem[]) =>
  items.filter((i, n) => items.findIndex(x => x.text === i.text) === n)
const NOT_FOUND = '읽은 값에서 찾지 못함(도면에 없는지 직접 확인)'

const extract = (items: readonly ReadingItem[]): Outcome =>
  items.length === 0
    ? missing(NOT_FOUND)
    : done(uniqueBy(items).map(i => line('', i.status === 'confirmed' ? i.text : `${i.text} (확인 안 함)`, '')))
const toleranceOf = (i: ReadingItem) => {
  const n = numbersOf(i.kind, i.text)
  return { nominal: n.nominal, tolerance: splitCondition(n.condition).tolerance }
}
/** 숫자로 풀지 못했지만 공차가 적힌 것으로 보이는 표기. 모따기(C1)와 반지름(R5)은 뺀다. */
const LOOKS_TOLERATED = /\d.*(?:±|[+-]\s*\d*\.\d|\s(?![CR])[A-Za-z]{1,2}\d{1,2}\b)/
const hasTolerance = (i: ReadingItem) => {
  const t = toleranceOf(i)
  return t.tolerance !== null || (t.nominal === null && LOOKS_TOLERATED.test(i.text))
}
const dimensions = (r: DrawingRecord) => uniqueBy(itemsOf(r, 'dimension').filter(i => i.status === 'confirmed'))
const sized = (r: DrawingRecord) => [...itemsOf(r, 'dimension'), ...itemsOf(r, 'hole')]

function limits({ record }: Context): Outcome {
  const unit = unitProblem(record),
    dims = uniqueBy(sized(record).filter(i => i.status === 'confirmed' && hasTolerance(i)))
  if (unit) return missing(unit)
  if (dims.length === 0) return missing('공차가 적힌 치수(확정한 값)')
  return done(
    dims.flatMap(i =>
      rangesOf(i.kind, i.text).map(r =>
        'problem' in r
          ? line(r.label, '계산하지 못함', r.problem, true)
          : line(r.label, `${r.lower} ~ ${r.upper} mm`, r.fromTable ? 'ISO 286 표' : '적힌 공차'),
      ),
    ),
  )
}

function general({ record }: Context): Outcome {
  const unit = unitProblem(record),
    notes = [...itemsOf(record, 'note'), ...itemsOf(record, 'other')].filter(i => gradeIn(i.text)),
    grades = [...new Set(notes.map(i => gradeIn(i.text)!))]
  if (unit) return missing(unit)
  if (grades.length !== 1)
    return missing(
      grades.length > 1
        ? `일반공차 등급(${grades.join(', ')}: 서로 다름)`
        : '일반공차 등급이 적힌 주석(예: ISO 2768-m)',
    )
  if (notes.some(i => i.status !== 'confirmed')) return missing('일반공차 주석 확정')
  const lines = dimensions(record)
    .filter(i => !hasTolerance(i) && !isPcd(i.text))
    .flatMap(i => {
      const n = numbersOf('dimension', i.text),
        t =
          n.nominal === null || ['R', 'C', 'SR'].includes(n.prefix ?? '')
            ? null
            : generalTolerance(grades[0]!, n.nominal)
      return t === null ? [] : [line(i.text, `±${t} mm`, `ISO 2768-${grades[0]!}`)]
    })
  return lines.length > 0 ? done(lines) : missing('공차가 없는 치수(확정한 값)')
}

function tap({ record }: Context): Outcome {
  const threads = uniqueBy(itemsOf(record, 'thread').filter(i => i.status === 'confirmed'))
  if (threads.length === 0) return missing('나사(확정한 값)')
  return done(
    threads.map(i => {
      const n = numbersOf('thread', i.text),
        pitch = n.pitch ?? COARSE[String(n.nominal)]
      return n.nominal === null || pitch === undefined
        ? line(i.text, '계산하지 못함', '피치를 확실히 알 수 없습니다', true)
        : line(
            i.text,
            `${round(n.nominal - pitch, 1)} mm`,
            `바깥지름 − 피치 ${pitch}${n.pitch === null ? '(보통나사)' : ''}. 암나사일 때만 해당하며, 실제 드릴 지름은 드릴표로 확인하세요`,
          )
    }),
  )
}

function pitch({ record }: Context): Outcome {
  const unit = unitProblem(record),
    pcd = pcdOf(record),
    { holes, problem } = holesOf(record),
    od = roleSize(record, 'od'),
    threads = itemsOf(record, 'thread').filter(i => numbersOf('thread', i.text).quantity !== null),
    why = [
      unit,
      pcd.problem,
      problem,
      threads.length > 0 && holes.length > 0
        ? `어느 구멍이 PCD에 있는지(${[...holes, ...threads].map(h => h.text).join(', ')})`
        : holes.length > 1
          ? `어느 구멍이 PCD에 있는지(${holes.map(h => h.text).join(', ')})`
          : !problem && holes.length === 0
            ? '구멍'
            : null,
    ].filter(x => typeof x === 'string')
  if (why.length > 0) return missing(...why)
  const { count, size, text } = holes[0]!
  if (count < 2) return missing('구멍 2개 이상')
  return done([
    line(
      '이웃한 구멍 중심 거리',
      `${round(pcd.size! * Math.sin(Math.PI / count), 2)} mm`,
      `PCD ${pcd.size}에 ${text}이 등간격일 때`,
    ),
    ...(od.size === undefined
      ? []
      : [
          line(
            '구멍 끝에서 바깥까지',
            `${round((od.size - pcd.size! - size) / 2, 2)} mm`,
            `전체 외경 ${od.size} 기준`,
            od.size - pcd.size! - size <= 0,
          ),
        ]),
  ])
}

/** 맞지 않는 것만 하나씩 보여 주고, 맞는 것은 한 줄로 줄인다. */
function consistency({ record }: Context): Outcome {
  const lines = consistencyOf(record),
    wrong = lines.filter(l => l.warn),
    right = lines.filter(l => !l.warn)
  if (lines.length === 0) return missing('역할을 정하고 확정한 치수 2개 이상')
  return done([
    ...wrong,
    ...(right.length > 0 ? [line('', `${right.length}가지가 앞뒤가 맞음`, right.map(l => l.label).join(', '))] : []),
  ])
}
function volume({ record, type }: Context): Outcome {
  const v = volumeOf(record, type)
  return v.volume
    ? done([line('', `${rough(v.volume.cm3)} cm³`, v.volume.basis, v.volume.warn)])
    : missing(...v.problems)
}
function weight({ record, type }: Context): Outcome {
  const v = volumeOf(record, type),
    d = densityOf(record)
  if (!v.volume || d.size === undefined) return missing(...(v.problems ?? []), ...(d.problem ? [d.problem] : []))
  return done([
    line(
      '',
      `약 ${rough((v.volume.cm3 * d.size) / 1000)} kg`,
      `${d.name} 비중 ${d.size}. ${v.volume.basis}`,
      v.volume.warn,
    ),
  ])
}

function stock({ record, type, settings: s }: Context): Outcome {
  if (type === 'other') return missing('부품 종류')
  const flats = hasRole(record, 'acrossFlats'),
    numbers = stepsOf(record),
    steps = numbers.map(n => `segD${n}` as Role),
    sizes: readonly Role[] =
      type === 'plate'
        ? ['width', 'height', 'thickness']
        : type === 'stepped'
          ? [...steps, ...(flats ? ['acrossFlats' as const] : numbers.map(n => `segL${n}` as Role)), 'length']
          : ['od', 'length']
  const { at, problems } = need(record, sizes),
    unit = unitProblem(record),
    why = [
      ...(unit ? [unit] : []),
      ...problems,
      ...(type === 'stepped' && steps.length === 0 && !flats ? ['단 지름'] : []),
      ...(consistencyOf(record).some(l => l.warn) ? ['치수 앞뒤 확인(맞지 않는 값이 있음)'] : []),
    ]
  if (why.length > 0) return missing(...why)
  const allowance = `가공 여유 지름 ${s.allowanceDiameter}, 길이 ${s.allowanceLength}(설정에서 바꿀 수 있음)`
  if (type === 'plate')
    return done([
      line(
        '',
        `${round(at('width') + s.allowanceLength, 1)} × ${round(at('height') + s.allowanceLength, 1)} × t${round(at('thickness'), 1)} mm`,
        `${allowance}. 두께에는 여유를 더하지 않았습니다`,
      ),
    ])
  // 육각은 모서리까지 들어가야 하므로 맞변이 아니라 대각선 길이를 쓴다.
  const corner = flats ? at('acrossFlats') / Math.cos(Math.PI / 6) : 0,
    diameter = type === 'stepped' ? Math.max(...steps.map(at), corner) : at('od')
  const from =
    type !== 'stepped'
      ? `가장 큰 ${roleName('od')}`
      : corner > 0 && corner === diameter
        ? `육각 맞변 ${at('acrossFlats')}의 모서리 길이`
        : '가장 큰 단'
  return done([
    line(
      '',
      `Ø${round(diameter + s.allowanceDiameter, 1)} × ${round(at('length') + s.allowanceLength, 1)} mm`,
      `${from} 기준 환봉. ${flats ? '역할을 정한 단만 보았으므로 더 굵은 단이 없는지 확인하세요. ' : ''}${allowance}`,
    ),
  ])
}

const RUN: Readonly<Record<AnalysisKey, (c: Context) => Outcome>> = {
  material: c => extract(itemsOf(c.record, 'material')),
  hole: c => extract(itemsOf(c.record, 'hole')),
  thread: c => extract(itemsOf(c.record, 'thread')),
  tolerance: c => extract(sized(c.record).filter(hasTolerance)),
  roughness: c => extract(itemsOf(c.record, 'roughness')),
  note: c => extract(itemsOf(c.record, 'note')),
  limits,
  general,
  tap,
  pitch,
  consistency,
  volume,
  weight,
  stock,
}
/** 여러 치수를 함께 쓰므로 다른 부품의 값이 섞이면 안 되는 항목 */
const ONE_PART: ReadonlySet<AnalysisKey> = new Set(['pitch', 'consistency', 'volume', 'weight', 'stock'])
/** 고른 항목만 정해진 순서로 분석한다. */
export function analyze(record: DrawingRecord, settings: Settings): readonly Result[] {
  const choice = record.analysis
  if (!choice) return []
  const used = scoped(record, choice),
    blocked = needsPage(record, choice)
  return ANALYSIS_KEYS.filter(k => choice.items.includes(k)).map(key => ({
    key,
    ...(blocked && ONE_PART.has(key)
      ? missing('분석할 쪽(여러 쪽에 치수가 있음)')
      : RUN[key]({ record: used, type: choice.partType, settings })),
  }))
}
