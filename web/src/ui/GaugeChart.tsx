import { daysBetween } from '../maintenance/days'
import { gaugeName } from '../maintenance/gauge'
import type { Gauge, Gauging } from '../maintenance/types'

const W = 760,
  H = 200,
  LEFT = 64,
  RIGHT = 150,
  TOP = 14,
  BOTTOM = 28,
  LABEL_GAP = 15
const short = (day: string) => day.replaceAll('-', '.')

/** 선 이름이 겹치지 않게 위에서부터 자리를 띄운다. */
function spread(marks: readonly { readonly name: string; readonly y: number }[]) {
  return [...marks]
    .sort((a, b) => a.y - b.y)
    .reduce<readonly { readonly name: string; readonly y: number; readonly at: number }[]>(
      (done, m) => [...done, { ...m, at: Math.max(m.y, (done.at(-1)?.at ?? -Infinity) + LABEL_GAP) }],
      [],
    )
}

/** 지금 달린 부품을 잰 값. 도면 공차 범위를 띠로, 사용 한계를 점선으로 그린다. */
export function GaugeChart({ gauge: g, records }: { gauge: Gauge; records: readonly Gauging[] }) {
  const first = records[0]!.day,
    days = Math.max(1, daysBetween(first, records.at(-1)!.day)),
    values = [g.lower, g.upper, ...(g.wearLimit === null ? [] : [g.wearLimit]), ...records.map(r => r.v)]
  const min = values.reduce((a, b) => Math.min(a, b)),
    max = values.reduce((a, b) => Math.max(a, b)),
    pad = (max - min) * 0.12
  const x = (day: string) => LEFT + (daysBetween(first, day) / days) * (W - LEFT - RIGHT),
    y = (v: number) => TOP + ((max + pad - v) / (max - min + pad * 2)) * (H - TOP - BOTTOM)
  const marks = spread([
    { name: `도면 상한 ${g.upper}`, y: y(g.upper) },
    { name: `도면 하한 ${g.lower}`, y: y(g.lower) },
    ...(g.wearLimit === null ? [] : [{ name: `사용 한계 ${g.wearLimit}`, y: y(g.wearLimit) }]),
  ])
  return (
    <div className="chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${gaugeName(g)} 실측값 ${records.length}개의 변화. 마지막 값 ${records.at(-1)!.v} mm. 값은 아래 표에 있습니다.`}
      >
        <rect className="band" x={LEFT} width={W - LEFT - RIGHT} y={y(g.upper)} height={y(g.lower) - y(g.upper)} />
        {g.wearLimit !== null && (
          <line className="limit" x1={LEFT} x2={W - RIGHT} y1={y(g.wearLimit)} y2={y(g.wearLimit)} />
        )}
        {marks.map(m => (
          <text key={m.name} x={W - RIGHT + 8} y={m.at + 4}>
            {m.name}
          </text>
        ))}
        {[...new Set([first, records.at(-1)!.day])].map((d, i) => (
          <text key={d} x={x(d)} y={H - 8} textAnchor={i ? 'end' : 'start'}>
            {short(d)}
          </text>
        ))}
        <polyline
          className="series"
          points={records.map(r => `${x(r.day).toFixed(1)},${y(r.v).toFixed(1)}`).join(' ')}
        />
        {records.map(r => (
          <g key={r.id}>
            <title>{`${r.day}: ${r.v} mm`}</title>
            <circle className="hit" cx={x(r.day)} cy={y(r.v)} r={12} />
            <circle className="dot" cx={x(r.day)} cy={y(r.v)} r={4.5} />
          </g>
        ))}
      </svg>
    </div>
  )
}
