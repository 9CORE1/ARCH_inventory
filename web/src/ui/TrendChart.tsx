import { useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { Measurement, Sensor } from '../maintenance/types'
import { gapOf, stepOf } from '../maintenance/trend'
import { formatT, LIMITS } from './levels'

const W = 760,
  H = 240,
  LEFT = 52,
  RIGHT = 132,
  TOP = 14,
  BOTTOM = 28,
  MAX_POINTS = 700,
  TABLE_ROWS = 50
const day = (t: number) => new Date(t).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })

/** 점이 많으면 구간마다 가장 작은 값과 큰 값을 남겨, 튀는 값이 그림에서 사라지지 않게 한다. */
function thin(
  points: readonly Measurement[],
  breaks: ReadonlySet<number>,
): readonly { readonly p: Measurement; readonly start: boolean }[] {
  if (points.length <= MAX_POINTS) return points.map((p, i) => ({ p, start: i === 0 || breaks.has(p.t) }))
  const size = Math.ceil(points.length / (MAX_POINTS / 2))
  return Array.from({ length: Math.ceil(points.length / size) }, (_, i) =>
    points.slice(i * size, (i + 1) * size),
  ).flatMap((part, i) => {
    const start = i === 0 || part.some(p => breaks.has(p.t))
    const low = part.reduce((a, b) => (b.v < a.v ? b : a)),
      high = part.reduce((a, b) => (b.v > a.v ? b : a))
    return (low.t === high.t ? [low] : low.t < high.t ? [low, high] : [high, low]).map((p, k) => ({
      p,
      start: start && k === 0,
    }))
  })
}
function ticksOf(low: number, high: number): readonly number[] {
  const raw = (high - low) / 4,
    base = 10 ** Math.floor(Math.log10(raw)),
    step = [1, 2, 2.5, 5, 10].map(m => m * base).find(s => s >= raw)!,
    first = Math.ceil(low / step)
  return Array.from({ length: Math.floor(high / step) - first + 1 }, (_, i) =>
    Number(((first + i) * step).toPrecision(10)),
  )
}
function scaleOf(s: Sensor) {
  const all = [s.warn, s.alarm, ...s.readings.map(r => r.v)],
    min = all.reduce((a, b) => Math.min(a, b)),
    max = all.reduce((a, b) => Math.max(a, b)),
    pad = (max - min) * 0.08,
    from = s.readings[0]!.t,
    to = Math.max(s.readings.at(-1)!.t, from + 1)
  return {
    low: min - pad,
    high: max + pad,
    x: (t: number) => LEFT + ((t - from) / (to - from)) * (W - LEFT - RIGHT),
    y: (v: number) => TOP + ((max + pad - v) / (max - min + pad * 2)) * (H - TOP - BOTTOM),
    t: (x: number) => from + ((x - LEFT) / (W - LEFT - RIGHT)) * (to - from),
  }
}
/** 측정이 끊긴 구간은 선으로 잇지 않는다. 끊김은 점을 줄이기 전의 값에서 찾는다. */
function pathOf(all: readonly Measurement[], { x, y }: ReturnType<typeof scaleOf>): string {
  const limit = gapOf(stepOf(all), 0),
    breaks = new Set(all.flatMap((p, i) => (i > 0 && p.t - all[i - 1]!.t > limit ? [p.t] : []))),
    points = thin(all, breaks)
  return points.map(({ p, start }) => `${start ? 'M' : 'L'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join('')
}

export function TrendChart({ sensor }: { sensor: Sensor }) {
  const [at, setAt] = useState<number | null>(null),
    rs = sensor.readings
  const { scale, path } = useMemo(() => {
    const scale = scaleOf(sensor)
    return { scale, path: pathOf(sensor.readings, scale) }
  }, [sensor])
  const picked = at === null ? undefined : rs[Math.min(at, rs.length - 1)],
    last = rs.at(-1)!
  const point = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect(),
      t = scale.t(((e.clientX - box.left) / box.width) * W),
      after = rs.findIndex(r => r.t >= t),
      i = after < 0 ? rs.length - 1 : after
    setAt(i > 0 && t - rs[i - 1]!.t < rs[i]!.t - t ? i - 1 : i)
  }
  const key = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (step) {
      e.preventDefault()
      setAt(Math.min(rs.length - 1, Math.max(0, (at ?? rs.length - 1) + step)))
    }
  }
  return (
    <div className="chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        tabIndex={0}
        aria-label={`${sensor.name} 추세. 마지막 값 ${last.v}${sensor.unit}`}
        onPointerMove={point}
        onPointerLeave={() => setAt(null)}
        onKeyDown={key}
        onBlur={() => setAt(null)}
      >
        {ticksOf(scale.low, scale.high).map(v => (
          <g key={v}>
            <line className="grid" x1={LEFT} x2={W - RIGHT} y1={scale.y(v)} y2={scale.y(v)} />
            <text x={LEFT - 8} y={scale.y(v) + 4} textAnchor="end">
              {v}
            </text>
          </g>
        ))}
        {[0, 0.25, 0.5, 0.75, 1].map(f => {
          const x = LEFT + f * (W - LEFT - RIGHT)
          return (
            <text key={f} x={x} y={H - 8} textAnchor="middle">
              {day(scale.t(x))}
            </text>
          )
        })}
        {(['warn', 'alarm'] as const).map(k => (
          <g key={k}>
            <line className="limit" x1={LEFT} x2={W - RIGHT} y1={scale.y(sensor[k])} y2={scale.y(sensor[k])} />
            <text x={W - RIGHT + 8} y={scale.y(sensor[k]) + 4}>
              {LIMITS[k]} {sensor[k]}
            </text>
          </g>
        ))}
        {sensor.closures
          .filter(c => c.until >= rs[0]!.t)
          .map(c => (
            <g key={c.at}>
              <line className="closed" x1={scale.x(c.until)} x2={scale.x(c.until)} y1={TOP} y2={H - BOTTOM} />
              <text x={scale.x(c.until) - 4} y={TOP + 10} textAnchor="end">
                알림 처리
              </text>
            </g>
          ))}
        <path className="series" d={path} />
        <circle className="dot" cx={scale.x(last.t)} cy={scale.y(last.v)} r={4} />
        {picked && (
          <g>
            <line className="cross" x1={scale.x(picked.t)} x2={scale.x(picked.t)} y1={TOP} y2={H - BOTTOM} />
            <circle className="dot" cx={scale.x(picked.t)} cy={scale.y(picked.v)} r={5} />
          </g>
        )}
      </svg>
      <p className="readout" aria-live="polite">
        <strong>
          {(picked ?? last).v}
          {sensor.unit}
        </strong>{' '}
        <span className="muted">
          {formatT((picked ?? last).t)}
          {picked ? '' : ' (마지막 값)'}
        </span>
      </p>
      <details>
        <summary>표로 보기</summary>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>측정 시각</th>
                <th>값({sensor.unit || '단위 없음'})</th>
              </tr>
            </thead>
            <tbody>
              {rs
                .slice(-TABLE_ROWS)
                .reverse()
                .map(r => (
                  <tr key={r.t}>
                    <td>{formatT(r.t)}</td>
                    <td>{r.v}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {rs.length > TABLE_ROWS && (
          <p className="muted small">
            전체 {rs.length}개 가운데 최근 {TABLE_ROWS}개입니다.
          </p>
        )}
      </details>
    </div>
  )
}
