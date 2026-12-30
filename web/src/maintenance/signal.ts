import { gapOf, stepOf, trendOf, type Reach } from './trend'
import type { Level, Measurement, OpenAlert, Sensor } from './types'

/** 잡음 하나로 알리지 않도록, 3번 연속이거나 10번 가운데 5번 이상 넘어야 알린다. */
export const CONSECUTIVE = 3,
  WINDOW = 10,
  WINDOW_HITS = 5
const MIN_STALE = 3_600_000,
  STEP_POINTS = 60

export interface Judgement {
  readonly level: Level
  /** 이 단계의 알림이 시작된 측정 시각 */
  readonly since: number | null
  /** 마지막 측정값도 이 단계의 기준을 넘고 있는지 */
  readonly current: boolean
  /** 마지막 측정값이 지금 넘고 있는 기준 */
  readonly over: 'warn' | 'alarm' | null
  /** 자주 넘지 않아 알림까지는 가지 않은 초과 측정값 수 */
  readonly spikes: number
  readonly stale: boolean
  /** 알림을 처리한 뒤 새 측정값을 기다리는 중 */
  readonly waiting: boolean
  /** 최근 추세가 그대로 이어질 때 기준에 닿는 시각. 수명 예측이 아니다. passed면 이미 지난 시각이다. */
  readonly reach: (Reach & { readonly passed: boolean }) | null
  readonly trendChecked: boolean
  readonly last: Measurement | null
  /** 지금 값과 기준으로는 뜨지 않지만 처리하지 않아 남겨 둔 알림 */
  readonly kept: OpenAlert | null
}

function firstOver(over: readonly boolean[]): number | null {
  let run = 0,
    hits = 0
  for (const [i, hit] of over.entries()) {
    run = hit ? run + 1 : 0
    hits += Number(hit) - Number(over[i - WINDOW] ?? false)
    if (run >= CONSECUTIVE || hits >= WINDOW_HITS)
      return over.indexOf(true, run >= CONSECUTIVE && hits < WINDOW_HITS ? i - run + 1 : Math.max(0, i - WINDOW + 1))
  }
  return null
}

/** 마지막 처리 뒤의 값만 본다. 한 번 뜬 알림은 값이 내려가도 사람이 처리할 때까지 남긴다. */
export function judge(sensor: Sensor, now: number): Judgement {
  const until = Math.max(...sensor.closures.map(c => c.until), -Infinity),
    sign = sensor.direction === 'low' ? -1 : 1
  const points = sensor.readings.filter(r => r.t > until).map(r => ({ t: r.t, v: r.v * sign })),
    warn = sensor.warn * sign,
    alarm = sensor.alarm * sign,
    last = sensor.readings.at(-1) ?? null
  const stale = last !== null && now - last.t > gapOf(stepOf(sensor.readings.slice(-STEP_POINTS)), MIN_STALE)
  const alarmAt = firstOver(points.map(p => p.v >= alarm)),
    warnAt = firstOver(points.map(p => p.v >= warn)),
    found = alarmAt !== null ? ('alarm' as const) : warnAt !== null ? ('warn' as const) : null
  const kept =
      sensor.alert && (found === null || (found === 'warn' && sensor.alert.level === 'alarm')) ? sensor.alert : null,
    alert = kept?.level ?? found
  const trend = trendOf(sensor, points, warn, alarm),
    reach = alert === 'alarm' || !trend.reach ? null : { ...trend.reach, passed: trend.reach.at < now }
  const end = points.at(-1)?.v ?? -Infinity,
    over = end >= alarm ? ('alarm' as const) : end >= warn ? ('warn' as const) : null,
    spikes = alert ? 0 : points.filter(p => p.v >= warn).length
  return {
    level: alert ?? (reach || spikes > 0 ? 'watch' : points.length < CONSECUTIVE || stale ? 'unknown' : 'ok'),
    since: kept ? kept.since : found ? points[(alarmAt ?? warnAt)!]!.t : null,
    current: over === 'alarm' || (over === 'warn' && alert !== 'alarm'),
    over,
    spikes,
    stale,
    reach,
    trendChecked: trend.checked,
    last,
    kept,
    waiting: points.length === 0 && sensor.closures.length > 0,
  }
}

export const isAlert = (l: Level): boolean => l === 'warn' || l === 'alarm'
/** 사람이 확인하고 처리할 상태 */
export const needsAction = (l: Level): boolean => l === 'watch' || isAlert(l)
const ORDER: readonly Level[] = ['ok', 'unknown', 'watch', 'warn', 'alarm']
export const severity = (l: Level): number => ORDER.indexOf(l)
export const worstLevel = (levels: readonly Level[]): Level =>
  levels.length === 0 ? 'unknown' : ORDER[Math.max(...levels.map(severity))]!
export const equipmentLevel = (sensors: readonly Sensor[], now: number): Level =>
  worstLevel(sensors.map(s => judge(s, now).level))
