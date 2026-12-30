import { backLink, goBack } from './visits'
import { useState } from 'react'
import { addPart } from '../maintenance/equipment'
import { dayOf } from '../maintenance/days'
import { equipmentLevel } from '../maintenance/signal'
import type { Equipment } from '../maintenance/types'
import { LevelTag } from './levels'
import { PartPanel } from './PartPanel'
import { Confirm, formatTime } from './parts'
import { NewSensor, SensorPanel } from './SensorPanel'
import { UpkeepList } from './UpkeepList'
import type { DrawingsStore } from './useDrawings'
import { useEquipment, useNow } from './useEquipment'

export type Change = (f: (e: Equipment, at: string) => Equipment) => Promise<boolean>

export function EquipmentPage({ store, id }: { store: DrawingsStore; id: string | null }) {
  const { items, change: save, remove } = useEquipment(store),
    [deleting, setDeleting] = useState(false),
    [part, setPart] = useState(''),
    now = useNow()
  const e = items?.find(x => x.id === id)
  if (!items) return <p className="muted">불러오는 중…</p>
  if (!e)
    return (
      <section className="empty">
        <h1>설비를 찾을 수 없습니다</h1>
        <a className="button" href="#/maintenance">
          예지보전으로
        </a>
      </section>
    )
  const today = dayOf(now),
    change: Change = f => save(e.id, x => f(x, new Date().toISOString()))
  return (
    <>
      <a href="#/maintenance" onClick={backLink}>
        ← 예지보전
      </a>
      <div className="title">
        <h1>{e.name}</h1>
        <span className="row">
          <span className="muted small">센서 상태</span>
          <LevelTag level={equipmentLevel(e.sensors, now)} />
        </span>
      </div>
      {e.place && <p className="muted">{e.place}</p>}
      <UpkeepList store={store} items={[e]} today={today} />
      {e.sensors.map(s => (
        <SensorPanel key={s.id} store={store} equipment={e} sensor={s} now={now} change={change} />
      ))}
      <NewSensor change={change} />
      <h2>부품과 도면</h2>
      {e.parts.map(p => (
        <PartPanel key={p.id} store={store} part={p} today={today} change={change} />
      ))}
      <section>
        <form
          className="row"
          onSubmit={ev => {
            ev.preventDefault()
            void change((x, at) => addPart(x, part, at)).then(ok => {
              if (ok) setPart('')
            })
          }}
        >
          <label>
            부품 이름 <input required maxLength={100} value={part} onChange={ev => setPart(ev.target.value)} />
          </label>
          <button>부품 추가</button>
        </form>
      </section>
      <section>
        <details>
          <summary>설비 이력 {e.history.length}건</summary>
          <ol className="history">
            {e.history.map((h, i) => (
              <li key={i}>
                <time dateTime={h.at}>{formatTime(h.at)}</time> {h.text}
              </li>
            ))}
          </ol>
        </details>
      </section>
      <button className="danger" onClick={() => setDeleting(true)}>
        설비 삭제
      </button>
      {deleting && (
        <Confirm
          title="설비를 삭제할까요?"
          action="삭제"
          onClose={() => setDeleting(false)}
          onConfirm={() =>
            void remove(e.id).then(ok => {
              if (ok) goBack('#/maintenance')
            })
          }
        >
          {e.name}의 센서 측정값과 알림 처리 이력, 부품의 실측값과 점검·교체 기록이 지워집니다. 도면은 남습니다.
        </Confirm>
      )}
    </>
  )
}
