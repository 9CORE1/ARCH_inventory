import { newId } from '../domain/id'
import type { DrawingRecord } from '../domain/types'
import { MAX_READINGS } from './csv'
import { sensorSettingsSchema, type SensorSettings } from './schema'
import { isAlert, judge, needsAction } from './signal'
import type { Check, Closure, Equipment, Level, Measurement, OpenAlert, Part, Sensor } from './types'

export const required = (text: string, what: string) => {
  const t = text.trim()
  if (!t) throw new Error(`${what}을(를) 입력하세요.`)
  return t.slice(0, 100)
}
export const log = (e: Equipment, text: string, at: string): Equipment => ({
  ...e,
  history: [...e.history, { at, text }],
})
export const onPart = (e: Equipment, id: string, f: (p: Part) => Part): Equipment => ({
  ...e,
  parts: e.parts.map(p => (p.id === id ? f(p) : p)),
})
export const partOf = (e: Equipment, id: string): Part => {
  const p = e.parts.find(x => x.id === id)
  if (!p) throw new Error('부품을 찾을 수 없습니다. 이미 지워졌을 수 있습니다.')
  return p
}
const onSensor = (e: Equipment, id: string, f: (s: Sensor) => Sensor): Equipment => ({
  ...e,
  sensors: e.sensors.map(s => (s.id === id ? f(s) : s)),
})
const sensorOf = (e: Equipment, id: string) => {
  const s = e.sensors.find(x => x.id === id)
  if (!s) throw new Error('센서를 찾을 수 없습니다. 이미 지워졌을 수 있습니다.')
  return s
}

export const newEquipment = (name: string, place: string, at: string): Equipment => ({
  id: newId(),
  name: required(name, '설비 이름'),
  place: place.trim().slice(0, 100),
  addedAt: at,
  parts: [],
  sensors: [],
  history: [{ at, text: '설비 등록' }],
})

const DIRECTIONS = { high: '높을수록 위험', low: '낮을수록 위험' } as const
/** 값이나 기준을 바꾸기 전후에 뜬 알림을 저장해, 사람이 처리하지 않은 알림이 계산 결과에 따라 사라지지 않게 한다. */
function keepAlert(before: Sensor, after: Sensor, now: number, late: OpenAlert | null = null): Sensor {
  const found = [before, after].flatMap((s): OpenAlert[] => {
    const j = judge(s, now)
    return isAlert(j.level)
      ? [
          j.kept ?? {
            level: j.level as OpenAlert['level'],
            since: j.since!,
            limit: s[j.level as OpenAlert['level']],
            direction: s.direction,
            late: false,
          },
        ]
      : []
  })
  const all = late ? [...found, late] : found,
    alert = all.find(a => a.level === 'alarm') ?? all[0]
  return { ...after, alert, revision: (before.revision ?? 0) + 1 }
}

function checkedSettings(s: SensorSettings): SensorSettings {
  const r = sensorSettingsSchema.safeParse(s)
  if (!r.success)
    throw new Error(
      '센서 이름과 기준을 확인하세요. 높을수록 위험하면 경고 기준이 주의 기준보다 높아야 하고, 낮을수록 위험하면 그 반대입니다.',
    )
  return r.data
}
export const newSensor = (s: SensorSettings): Sensor => ({
  id: newId(),
  ...checkedSettings(s),
  partIds: [],
  source: null,
  readings: [],
  closures: [],
})
export const addSensor = (e: Equipment, s: SensorSettings, at: string): Equipment =>
  log({ ...e, sensors: [...e.sensors, newSensor(s)] }, `센서 추가: ${s.name}`, at)
export const changeSensor = (e: Equipment, id: string, s: SensorSettings, at: string, now: number): Equipment => {
  const old = sensorOf(e, id),
    next = checkedSettings(s)
  return log(
    onSensor(e, id, x => keepAlert(x, { ...x, ...next }, now)),
    `센서 기준 변경: ${next.name} 주의 ${old.warn}→${next.warn}, 경고 ${old.alarm}→${next.alarm}, ${old.direction === next.direction ? '' : `${DIRECTIONS[old.direction]}→`}${DIRECTIONS[next.direction]}`,
    at,
  )
}
export const removeSensor = (e: Equipment, id: string, at: string): Equipment =>
  log({ ...e, sensors: e.sensors.filter(s => s.id !== id) }, `센서 삭제: ${sensorOf(e, id).name}`, at)
export const toggleSuspect = (e: Equipment, id: string, partId: string): Equipment =>
  onSensor(e, id, s => ({
    ...s,
    partIds: s.partIds.includes(partId) ? s.partIds.filter(p => p !== partId) : [...s.partIds, partId],
  }))

export const addPart = (e: Equipment, name: string, at: string): Equipment => {
  const n = required(name, '부품 이름')
  return log(
    { ...e, parts: [...e.parts, { id: newId(), name: n, sha256: null, fileName: null, checks: [] }] },
    `부품 추가: ${n}`,
    at,
  )
}
export const removePart = (e: Equipment, id: string, at: string): Equipment =>
  log(
    {
      ...e,
      parts: e.parts.filter(p => p.id !== id),
      sensors: e.sensors.map(s => ({ ...s, partIds: s.partIds.filter(p => p !== id) })),
    },
    `부품 삭제: ${e.parts.find(p => p.id === id)?.name ?? ''}`,
    at,
  )
/** 도면을 바꿔도 점검 항목은 지우지 않는다. 새 도면에 없는 값에서 온 항목은 화면에서 다시 확인하게 한다. */
export const linkDrawing = (e: Equipment, id: string, d: DrawingRecord | null, at: string): Equipment =>
  log(
    onPart(e, id, p => ({ ...p, sha256: d?.sha256 ?? null, fileName: d?.name ?? null })),
    `${e.parts.find(p => p.id === id)?.name ?? ''} 도면 연결: ${d?.name ?? '없음'}`,
    at,
  )
export const addCheck = (e: Equipment, id: string, c: Omit<Check, 'id'>): Equipment => {
  const text = required(c.text, '점검 항목')
  return onPart(e, id, p => ({ ...p, checks: [...p.checks, { ...c, text, id: newId() }] }))
}
export const removeCheck = (e: Equipment, id: string, checkId: string): Equipment =>
  onPart(e, id, p => ({ ...p, checks: p.checks.filter(c => c.id !== checkId) }))

export interface ImportResult {
  readonly equipment: Equipment
  readonly added: number
  readonly changed: number
  readonly replacedVirtual: boolean
  /** 이미 처리한 기간에 새로 들어온 수 */ readonly closed: number
  /** 그 가운데 기준을 넘어 다시 알린 수 */ readonly reopened: number
  /** 가득 차서 지운 오래된 값 */ readonly dropped: number
}
export function importReadings(
  e: Equipment,
  id: string,
  incoming: readonly Measurement[],
  at: string,
  now: number,
): ImportResult {
  const s = sensorOf(e, id),
    replacedVirtual = s.source === 'virtual',
    before = replacedVirtual ? [] : s.readings,
    closures = replacedVirtual ? [] : s.closures
  const old = new Map(before.map(r => [r.t, r.v])),
    readings = [...new Map([...old, ...incoming.map(r => [r.t, r.v] as const)])]
      .map(([t, v]) => ({ t, v }))
      .sort((a, b) => a.t - b.t)
  const added = incoming.filter(r => !old.has(r.t)).length,
    changed = incoming.filter(r => old.has(r.t) && old.get(r.t) !== r.v).length,
    until = Math.max(...closures.map(c => c.until), -Infinity)
  const over = (v: number, limit: number) => (s.direction === 'low' ? v <= limit : v >= limit),
    closed = incoming.filter(r => r.t <= until && old.get(r.t) !== r.v),
    lateOver = closed.filter(r => over(r.v, s.warn)),
    level = lateOver.some(r => over(r.v, s.alarm)) ? 'alarm' : 'warn'
  const late: OpenAlert | null =
    lateOver.length > 0
      ? {
          level,
          since: lateOver.reduce((t, r) => Math.min(t, r.t), Infinity),
          limit: s[level],
          direction: s.direction,
          late: true,
        }
      : null
  // 전체로 판단한 뒤에 줄여야 지워지는 값 속의 이상도 알림으로 남는다.
  const base: Sensor = { ...s, readings: before, closures, alert: replacedVirtual ? undefined : s.alert },
    next = keepAlert(base, { ...base, source: 'csv', readings }, now, late),
    dropped = Math.max(0, readings.length - MAX_READINGS)
  const equipment = log(
    onSensor(e, id, () => ({ ...next, readings: readings.slice(dropped) })),
    `${s.name} 측정값 넣음: 새 값 ${added}개, 바뀐 값 ${changed}개${replacedVirtual ? ' (가상 값은 지움)' : ''}${late ? `, 처리한 기간의 기준 초과 ${lateOver.length}개로 다시 알림` : ''}${dropped ? `, 오래된 값 ${dropped}개 정리` : ''}`,
    at,
  )
  return { equipment, added, changed, replacedVirtual, closed: closed.length, reopened: lateOver.length, dropped }
}

/** 사람이 화면에서 본 상태. 그 뒤에 값이나 기준이 바뀌었으면 처리하지 않는다. */
export interface Seen {
  readonly revision: number
  readonly level: Level
}
export const seenOf = (s: Sensor, now: number): Seen => ({ revision: s.revision ?? 0, level: judge(s, now).level })

export const RESULTS: Record<Closure['result'], string> = { fixed: '정비함', normal: '확인했으나 이상 없음' }
export function closeAlert(
  e: Equipment,
  id: string,
  result: Closure['result'],
  note: string,
  seen: Seen,
  now: number,
  at: string,
): Equipment {
  const s = sensorOf(e, id),
    { level, last } = judge(s, now)
  if ((s.revision ?? 0) !== seen.revision || level !== seen.level)
    throw new Error('그사이 측정값이나 기준이 바뀌었습니다. 바뀐 내용을 확인한 뒤 다시 처리하세요.')
  if (!needsAction(level) || !last) throw new Error('처리할 알림이 없습니다. 이미 처리했을 수 있습니다.')
  const text = required(note, '확인한 내용')
  return log(
    onSensor(e, id, x => ({
      ...x,
      alert: undefined,
      revision: (x.revision ?? 0) + 1,
      closures: [...x.closures, { at, until: Math.min(last.t, now), level, result, note: text }],
    })),
    `${s.name} 알림 처리(${RESULTS[result]}): ${text}`,
    at,
  )
}
