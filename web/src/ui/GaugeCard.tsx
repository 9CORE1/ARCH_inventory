import { useState, type FormEvent } from 'react'
import { dayOf } from '../maintenance/days'
import {
  addGauging,
  changeSince,
  currentRecords,
  gaugeName,
  isSpotMissing,
  judgeGauge,
  removeGauge,
  replacedOn,
  setWearLimit,
  type Basis,
  type GaugeState,
} from '../maintenance/gauge'
import type { Gauge, Part, Side } from '../maintenance/types'
import type { Change } from './EquipmentPage'
import { GaugeChart } from './GaugeChart'
import { GaugeRecords } from './GaugeRecords'
import { Confirm } from './parts'
import { SideField } from './SideField'
import { useOnce } from './useOnce'

const STATES: Record<GaugeState, readonly [string, string]> = {
  none: ['재지 않음', ''],
  waiting: ['교체 뒤 재지 않음', ''],
  ok: ['공차 안', 'selected'],
  beyond: ['공차 벗어남', 'different'],
  worn: ['한계 안', 'check'],
  limit: ['사용 한계 넘음', 'critical'],
  opposite: ['반대쪽으로 벗어남', 'different'],
}
/** 도면이 바뀌었으면 좋은 결과를 그대로 보여 주지 않는다. 나쁜 결과는 숨기지 않는다. */
export function GaugeTag({ state, basis }: { state: GaugeState; basis: Basis }) {
  const hide = basis === 'changed' && (state === 'ok' || state === 'worn')
  return (
    <>
      {!hide && <span className={`tag ${STATES[state][1]}`}>{STATES[state][0]}</span>}
      {basis === 'changed' && <span className="tag fix">도면 바뀜: 다시 확인</span>}
    </>
  )
}
export const BASIS_NOTE: Record<Basis, string> = {
  same: '',
  changed: '지금 연결한 도면에서 이 치수(mm)를 확인할 수 없습니다. 넣을 당시의 도면 공차로 비교한 결과입니다.',
  none: '연결한 도면이 없습니다. 넣을 당시의 도면 공차로 비교한 결과입니다.',
}

interface Props {
  part: Part
  gauge: Gauge
  basis: Basis
  today: string
  change: Change
}
export function GaugeCard({ part, gauge: g, basis, today, change }: Props) {
  const [deleting, setDeleting] = useState(false),
    j = judgeGauge(g, part),
    current = currentRecords(g, part),
    diff = changeSince(g, part),
    name = gaugeName(g)
  return (
    <div className="gauge" role="group" aria-label={`${name} 실측`}>
      <div className="row">
        <strong>{name}</strong>
        <GaugeTag state={j.state} basis={basis} />
      </div>
      <p>
        {j.last && (
          <>
            <strong>{j.last.v} mm</strong> <span className="muted">({j.last.day})</span>{' '}
          </>
        )}
        {j.text}.{diff && ` 지금 부품은 처음 잰 뒤 ${diff} 변했습니다.`}
      </p>
      {BASIS_NOTE[basis] && <p className="muted small">{BASIS_NOTE[basis]}</p>}
      {isSpotMissing(g) && (
        <p className="notice">
          여러 곳에 있는 치수인데 잴 자리를 구분하지 않았습니다. 다른 자리의 값이 섞였을 수 있으니, 자리마다 따로
          추가하세요.
        </p>
      )}
      <GaugingForm part={part} gauge={g} today={today} change={change} />
      {current.length > 1 && <GaugeChart gauge={g} records={current} />}
      {g.records.length > 0 && <GaugeRecords part={part} gauge={g} current={current} change={change} />}
      <details>
        <summary>사용 한계 {g.wearLimit === null ? '정하기' : `${g.wearLimit} mm`}</summary>
        <LimitForm key={g.wearLimit} part={part} gauge={g} change={change} />
        <button className="danger" onClick={() => setDeleting(true)}>
          이 치수 빼기
        </button>
      </details>
      {deleting && (
        <Confirm
          title="이 치수를 뺄까요?"
          action="빼기"
          onClose={() => setDeleting(false)}
          onConfirm={() => void change((e, at) => removeGauge(e, part.id, g.id, at))}
        >
          {name}의 실측값 {g.records.length}개와 사용 한계가 지워집니다.
        </Confirm>
      )}
    </div>
  )
}

type FormProps = Pick<Props, 'part' | 'gauge' | 'change'>
function GaugingForm({ part, gauge, today, change }: FormProps & { today: string }) {
  const [v, setV] = useState(NaN),
    [picked, setPicked] = useState<string | null>(null),
    [note, setNote] = useState(''),
    [side, setSide] = useState<Side>(),
    { busy, once } = useOnce()
  const day = picked ?? today,
    asksSide = replacedOn(part, day)
  const save = async () => {
    const ok = await change((e, at) =>
      addGauging(e, part.id, gauge.id, { v, day, note, side: asksSide ? side : undefined }, dayOf(Date.now()), at),
    )
    if (ok) {
      setV(NaN)
      setPicked(null)
      setNote('')
      setSide(undefined)
    }
  }
  return (
    <form
      className="row"
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        once(save)
      }}
    >
      <label>
        잰 값(mm){' '}
        <input
          type="number"
          step="any"
          required
          value={Number.isNaN(v) ? '' : v}
          onChange={e => setV(e.target.valueAsNumber)}
        />
      </label>
      <label>
        잰 날 <input type="date" required max={today} value={day} onChange={e => setPicked(e.target.value)} />
      </label>
      {asksSide && <SideField label="이날 교체함. 잰 부품" value={side} onChange={setSide} />}
      <label>
        메모 <input maxLength={200} value={note} onChange={e => setNote(e.target.value)} />
      </label>
      <button className="primary" disabled={busy}>
        실측값 저장
      </button>
    </form>
  )
}

function LimitForm({ part, gauge, change }: FormProps) {
  const [v, setV] = useState(gauge.wearLimit ?? NaN),
    { busy, once } = useOnce()
  const save = (value: number | null) =>
    once(() => change((e, at) => setWearLimit(e, part.id, gauge.id, value, gauge.wearLimit, at)))
  return (
    <>
      <p className="muted small">
        도면 공차는 새 부품의 기준입니다. 언제까지 써도 되는지는 도면에 없으므로 제조사 자료나 사내 기준을 보고
        정하세요. 구멍처럼 닳아서 커지는 곳은 상한({gauge.upper})보다 크게, 축처럼 작아지는 곳은 하한({gauge.lower})보다
        작게 정합니다.
      </p>
      <form
        className="row"
        onSubmit={e => {
          e.preventDefault()
          save(v)
        }}
      >
        <label>
          사용 한계(mm){' '}
          <input
            type="number"
            step="any"
            required
            value={Number.isNaN(v) ? '' : v}
            onChange={e => setV(e.target.valueAsNumber)}
          />
        </label>
        <button disabled={busy}>한계 저장</button>
        {gauge.wearLimit !== null && (
          <button type="button" disabled={busy} onClick={() => save(null)}>
            한계 지우기
          </button>
        )}
      </form>
    </>
  )
}
