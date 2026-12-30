import type { Measurement, Sensor } from './types'

const HOUR = 3_600_000,
  DAY = 24 * HOUR
/** 최근의 빠른 변화와 느린 변화를 모두 보도록 여러 기간을 본다. */
const WINDOWS = [3 * DAY, 14 * DAY, Infinity],
  BUCKETS = 60,
  MIN_POINTS = 10
/** 한 번 뛴 계단은 0.5를 넘지 못한다. 점이 적을 때는 우연으로 나올 수 없을 만큼 뚜렷해야 한다. */
const MIN_STRENGTH = 0.6,
  SIGMAS = 3.5
const GAP_STEPS = 5

export interface Reach {
  readonly limit: 'warn' | 'alarm'
  readonly at: number
}
export interface Trend {
  readonly reach: Reach | null
  /** 추세를 볼 만큼 값이 있었는지 */ readonly checked: boolean
}

export const median = (xs: readonly number[]) => {
  const s = [...xs].sort((a, b) => a - b),
    m = s.length >> 1
  return s.length === 0 ? 0 : s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}
export const stepOf = (points: readonly Measurement[]) => median(points.slice(1).map((p, i) => p.t - points[i]!.t))
/** 이보다 오래 비면 측정이 끊긴 것으로 본다. */
export const gapOf = (step: number, least: number) => Math.max(step * GAP_STEPS, least)

/** 기간을 같은 길이로 나눠 구간마다 중앙값을 쓴다. 측정 간격이 짧아도 긴 기간의 변화를 볼 수 있다. */
function bucketed(points: readonly Measurement[]): readonly Measurement[] {
  if (points.length <= BUCKETS) return points
  const from = points[0]!.t,
    width = (points.at(-1)!.t - from) / BUCKETS,
    groups = new Map<number, Measurement[]>()
  for (const p of points) {
    const k = Math.min(BUCKETS - 1, Math.floor((p.t - from) / width)),
      g = groups.get(k)
    if (g) g.push(p)
    else groups.set(k, [p])
  }
  return [...groups.values()].map(g => ({ t: median(g.map(p => p.t)), v: median(g.map(p => p.v)) }))
}

function reachIn(raw: readonly Measurement[], warn: number, alarm: number): Reach | null {
  const points = bucketed(raw),
    n = points.length
  if (n < MIN_POINTS) return null
  // 모든 두 점의 기울기 중앙값(Theil–Sen)과 오르내림의 일관성(Kendall). 튀는 값에 잘 흔들리지 않는다.
  const slopes = points.flatMap((a, i) => points.slice(i + 1).map(b => (b.v - a.v) / (b.t - a.t))),
    slope = median(slopes),
    strength = slopes.reduce((s, x) => s + Math.sign(x), 0) / slopes.length
  if (slope <= 0 || strength < Math.max(MIN_STRENGTH, SIGMAS * Math.sqrt((2 * (2 * n + 5)) / (9 * n * (n - 1)))))
    return null
  const end = raw.at(-1)!.t,
    now = median(points.map(p => p.v - slope * (p.t - end))),
    limit = now < warn ? 'warn' : 'alarm',
    left = ((limit === 'warn' ? warn : alarm) - now) / slope
  // 본 기간보다 먼 미래는 어림하지 않는다.
  return left > 0 && left <= end - raw[0]!.t ? { limit, at: end + left } : null
}

const cache = new WeakMap<Sensor, Trend>()
/** points는 높을수록 위험하도록 부호를 맞춘 값. 결과는 sensor에만 달려 있어 화면을 다시 그릴 때 재사용한다. */
export function trendOf(sensor: Sensor, points: readonly Measurement[], warn: number, alarm: number): Trend {
  const known = cache.get(sensor)
  if (known) return known
  const gap = gapOf(stepOf(points), DAY),
    start = points.findLastIndex((p, i) => i > 0 && p.t - points[i - 1]!.t > gap),
    joined = points.slice(Math.max(0, start)),
    end = joined.at(-1)?.t ?? 0
  const found = WINDOWS.map(w =>
      reachIn(
        joined.filter(p => p.t >= end - w),
        warn,
        alarm,
      ),
    )
      .filter(r => r !== null)
      .sort((a, b) => a.at - b.at),
    result = { reach: found[0] ?? null, checked: joined.length >= MIN_POINTS }
  cache.set(sensor, result)
  return result
}
