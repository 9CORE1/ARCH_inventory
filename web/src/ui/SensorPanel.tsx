import { useState, type FormEvent } from 'react'
import { decodeCsv, MAX_CSV_BYTES, parseReadings } from '../maintenance/csv'
import {
  addSensor,
  changeSensor,
  closeAlert,
  importReadings,
  removeSensor,
  RESULTS,
  seenOf,
  toggleSuspect,
  type ImportResult,
} from '../maintenance/equipment'
import type { SensorSettings } from '../maintenance/schema'
import { judge, needsAction } from '../maintenance/signal'
import type { Closure, Equipment, Measurement, Sensor } from '../maintenance/types'
import type { Change } from './EquipmentPage'
import { explain, formatT, LevelTag, VirtualTag } from './levels'
import { SuspectParts } from './PartPanel'
import { Confirm, formatTime } from './parts'
import { TrendChart } from './TrendChart'
import type { DrawingsStore } from './useDrawings'

interface Props {
  store: DrawingsStore
  equipment: Equipment
  sensor: Sensor
  now: number
  change: Change
}
const summary = (r: ImportResult, duplicates: number) =>
  `새 값 ${r.added}개를 넣었습니다.${r.changed ? ` 같은 시각의 값 ${r.changed}개는 바꿨습니다.` : ''}${r.replacedVirtual ? ' 가상 값과 그 처리 기록은 지웠습니다.' : ''}${duplicates ? ` 똑같은 줄 ${duplicates}개는 하나로 합쳤습니다.` : ''}${r.closed ? ` ${r.closed}개는 이미 처리한 기간의 값입니다${r.reopened ? `. 그중 ${r.reopened}개가 기준을 넘어 다시 알립니다` : ''}.` : ''}${r.dropped ? ` 가득 차서 오래된 값 ${r.dropped}개를 지웠습니다.` : ''}`

export function SensorPanel({ store, equipment, sensor: s, now, change }: Props) {
  const [message, setMessage] = useState(''),
    [deleting, setDeleting] = useState(false),
    j = judge(s, now)
  const load = async (file: File) => {
    setMessage('')
    let rows: readonly Measurement[] = [],
      duplicates = 0,
      done = ''
    const ok = await store.attempt(async () => {
      if (file.size > MAX_CSV_BYTES) throw new Error('5MB보다 큰 파일은 넣을 수 없습니다.')
      const parsed = parseReadings(decodeCsv(new Uint8Array(await file.arrayBuffer())), Date.now())
      rows = parsed.readings
      duplicates = parsed.duplicates
    })
    // 저장까지 끝났을 때만 넣었다고 알린다.
    if (
      ok &&
      (await change((e, at) => {
        const r = importReadings(e, s.id, rows, at, Date.now())
        done = summary(r, duplicates)
        return r.equipment
      }))
    )
      setMessage(done)
  }
  return (
    <section className="sensor" aria-label={s.name}>
      <div className="row">
        <h2>{s.name}</h2>
        <LevelTag level={j.level} />
        {s.source === 'virtual' && <VirtualTag />}
      </div>
      <p>{explain(s, j, now)}</p>
      {needsAction(j.level) && (
        <>
          <SuspectParts store={store} parts={equipment.parts.filter(p => s.partIds.includes(p.id))} />
          <CloseForm sensor={s} now={now} change={change} />
        </>
      )}
      {s.readings.length > 0 && <TrendChart sensor={s} />}
      <div className="row">
        <label className="button">
          측정값 CSV 넣기
          <input
            className="hidden"
            type="file"
            accept=".csv,.txt,.tsv"
            onChange={e => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void load(f)
            }}
          />
        </label>
        <span role="status">{message}</span>
      </div>
      <p className="muted small">첫 열에 시각, 둘째 열에 값을 넣습니다. 예: 2026-12-01 09:00,1.25</p>
      <details>
        <summary>기준과 의심 부품 설정</summary>
        <SensorForm
          initial={s}
          action="기준 저장"
          onSubmit={v => change((e, at) => changeSensor(e, s.id, v, at, Date.now()))}
        />
        <fieldset>
          <legend>이상이 있을 때 살펴볼 부품</legend>
          {equipment.parts.length === 0 ? (
            <p className="muted">먼저 아래에서 부품을 추가하세요.</p>
          ) : (
            equipment.parts.map(p => (
              <label key={p.id} className="check">
                <input
                  type="checkbox"
                  checked={s.partIds.includes(p.id)}
                  onChange={() => void change(e => toggleSuspect(e, s.id, p.id))}
                />
                {p.name}
              </label>
            ))
          )}
        </fieldset>
        <button className="danger" onClick={() => setDeleting(true)}>
          센서 삭제
        </button>
      </details>
      {s.closures.length > 0 && (
        <details>
          <summary>처리한 알림 {s.closures.length}건</summary>
          <ul>
            {s.closures.map(c => (
              <li key={c.at}>
                {formatTime(c.at)} <LevelTag level={c.level} /> {RESULTS[c.result]}: {c.note}{' '}
                <span className="muted">({formatT(c.until)}까지의 값)</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {deleting && (
        <Confirm
          title="센서를 삭제할까요?"
          action="삭제"
          onClose={() => setDeleting(false)}
          onConfirm={() => void change((e, at) => removeSensor(e, s.id, at))}
        >
          {s.name}의 측정값 {s.readings.length}개와 처리 기록이 지워집니다.
        </Confirm>
      )}
    </section>
  )
}

function CloseForm({ sensor, now, change }: { sensor: Sensor; now: number; change: Change }) {
  const [result, setResult] = useState<Closure['result']>('fixed'),
    [note, setNote] = useState(''),
    seen = seenOf(sensor, now)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void change((x, at) => closeAlert(x, sensor.id, result, note, seen, Date.now(), at))
  }
  return (
    <form className="row close" onSubmit={submit}>
      <label>
        결과{' '}
        <select value={result} onChange={e => setResult(e.target.value as Closure['result'])}>
          {Object.entries(RESULTS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className="grow">
        확인한 내용 <input required maxLength={100} value={note} onChange={e => setNote(e.target.value)} />
      </label>
      <button className="primary">알림 처리</button>
    </form>
  )
}

const EMPTY = { name: '', unit: '', direction: 'high' as const, warn: NaN, alarm: NaN }
export function NewSensor({ change }: { change: Change }) {
  const [round, setRound] = useState(0)
  return (
    <section>
      <details>
        <summary>센서 추가</summary>
        <SensorForm
          key={round}
          initial={EMPTY}
          action="센서 추가"
          onSubmit={async v => {
            const ok = await change((e, at) => addSensor(e, v, at))
            if (ok) setRound(round + 1)
            return ok
          }}
        />
      </details>
    </section>
  )
}
function SensorForm({
  initial,
  action,
  onSubmit,
}: {
  initial: SensorSettings
  action: string
  onSubmit: (s: SensorSettings) => Promise<boolean>
}) {
  const [form, setForm] = useState<SensorSettings>({
    name: initial.name,
    unit: initial.unit,
    direction: initial.direction,
    warn: initial.warn,
    alarm: initial.alarm,
  })
  const number = (k: 'warn' | 'alarm', label: string) => (
    <label>
      {label}{' '}
      <input
        type="number"
        step="any"
        required
        value={Number.isNaN(form[k]) ? '' : form[k]}
        onChange={e => setForm({ ...form, [k]: e.target.valueAsNumber })}
      />
    </label>
  )
  return (
    <form
      className="row"
      onSubmit={e => {
        e.preventDefault()
        void onSubmit(form)
      }}
    >
      <label>
        센서 이름{' '}
        <input required maxLength={100} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
      </label>
      <label>
        단위{' '}
        <input maxLength={20} size={6} value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} />
      </label>
      <label>
        위험한 방향{' '}
        <select
          value={form.direction}
          onChange={e => setForm({ ...form, direction: e.target.value as SensorSettings['direction'] })}
        >
          <option value="high">높을수록 위험</option>
          <option value="low">낮을수록 위험</option>
        </select>
      </label>
      {number('warn', '주의 기준')}
      {number('alarm', '경고 기준')}
      <button>{action}</button>
    </form>
  )
}
