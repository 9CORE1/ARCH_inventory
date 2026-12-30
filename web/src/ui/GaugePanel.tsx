import { useState, type FormEvent } from 'react'
import type { DrawingRecord } from '../domain/types'
import { addGauge, basisOf, countOf, gaugeOptions, MAX_SPOT } from '../maintenance/gauge'
import type { Part } from '../maintenance/types'
import type { Change } from './EquipmentPage'
import { GaugeCard } from './GaugeCard'
import { linkTo } from './parts'
import { useOnce } from './useOnce'

interface Props {
  part: Part
  drawing: DrawingRecord | undefined
  today: string
  change: Change
}
export function GaugePanel({ part, drawing, today, change }: Props) {
  const gauges = part.gauges ?? []
  return (
    <>
      <h4>실측값과 도면 공차 비교</h4>
      {gauges.length === 0 && (
        <p className="muted">아직 없습니다. 도면에서 잴 치수를 고르면, 잰 값을 도면 공차와 비교합니다.</p>
      )}
      {gauges.map(g => (
        <GaugeCard key={g.id} part={part} gauge={g} basis={basisOf(g, drawing)} today={today} change={change} />
      ))}
      {drawing ? (
        <AddGauge part={part} drawing={drawing} change={change} />
      ) : (
        gauges.length === 0 && <p className="muted">먼저 도면을 연결하세요.</p>
      )}
    </>
  )
}

function AddGauge({ part, drawing, change }: { part: Part; drawing: DrawingRecord; change: Change }) {
  const [label, setLabel] = useState(''),
    [spot, setSpot] = useState(''),
    { busy, once } = useOnce(),
    { options, problem } = gaugeOptions(drawing)
  if (options.length === 0) {
    const why = problem
      ? `도면에서 확인이 필요합니다: ${problem}.`
      : '고를 치수가 없습니다. 사람이 확정했고 공차가 적힌 치수만 고를 수 있습니다.'
    return (
      <p className="muted">
        {why} <a href={linkTo('drawing', drawing.id)}>도면 값 확인하기</a>
      </p>
    )
  }
  const picked = options.find(o => o.label === label) ?? options[0]!,
    count = countOf(picked)
  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    once(async () => {
      if (await change((e, at) => addGauge(e, part.id, picked, spot, at))) setSpot('')
    })
  }
  return (
    <details open={(part.gauges ?? []).length === 0}>
      <summary>도면에서 잴 치수 고르기</summary>
      <form className="row" onSubmit={submit}>
        <label>
          치수{' '}
          <select value={picked.label} onChange={e => setLabel(e.target.value)}>
            {options.map(o => (
              <option key={o.label} value={o.label}>
                {o.label} ({o.lower} ~ {o.upper} mm)
              </option>
            ))}
          </select>
        </label>
        <label>
          잴 자리{' '}
          <input
            required={count > 1}
            maxLength={MAX_SPOT}
            placeholder="예: 1번 구멍"
            value={spot}
            onChange={e => setSpot(e.target.value)}
          />
        </label>
        <button disabled={busy}>잴 곳 추가</button>
      </form>
      <p className="muted small">
        {count > 1
          ? `이 치수는 도면에 ${count}곳입니다. 자리마다 따로 추가해야 값이 섞이지 않습니다.`
          : '같은 치수가 여러 곳에 있으면 잴 자리를 적어 따로 추가하세요.'}
      </p>
    </details>
  )
}
