import { useState, type FormEvent } from 'react'
import { dayOf } from '../maintenance/days'
import { DEMO_NAME, demoEquipment } from '../maintenance/demo'
import { newEquipment } from '../maintenance/equipment'
import { equipmentLevel, judge, needsAction, severity } from '../maintenance/signal'
import { explain, LevelTag, VirtualTag } from './levels'
import { linkTo } from './parts'
import { UpkeepList, upkeepCount } from './UpkeepList'
import type { DrawingsStore } from './useDrawings'
import { useEquipment, useNow } from './useEquipment'

export function MaintenancePage({ store }: { store: DrawingsStore }) {
  const { items, create } = useEquipment(store),
    now = useNow(),
    today = dayOf(now)
  if (!items) return <p className="muted">불러오는 중…</p>
  const alerts = items
    .flatMap(e => e.sensors.map(sensor => ({ e, sensor, j: judge(sensor, now) })))
    .filter(a => needsAction(a.j.level))
    .sort((a, b) => severity(b.j.level) - severity(a.j.level))
  const demo = () =>
    create(
      demoEquipment(
        store.records.filter(r => store.evaluations.get(r.id)?.grade !== 'duplicate'),
        Date.now(),
      ),
    )
  return (
    <>
      <div className="title">
        <h1>예지보전</h1>
        {!items.some(e => e.name === DEMO_NAME) && <button onClick={() => void demo()}>가상 설비 불러오기</button>}
      </div>
      <p className="muted">
        설비의 측정값이 정한 기준을 넘거나 꾸준히 나빠지면 알리고, 살펴볼 부품의 도면으로 이어 줍니다. 잰 값을 도면
        공차와 비교하고, 정기 점검과 교체 날짜도 알려 줍니다. 고장 원인이나 남은 수명을 판정하지 않습니다.
      </p>
      {alerts.length > 0 && (
        <section>
          <h2>확인할 알림 {alerts.length}건</h2>
          <ul className="candidates">
            {alerts.map(({ e, sensor, j }) => (
              <li key={sensor.id}>
                <div>
                  <a href={linkTo('equipment', e.id)}>
                    {e.name}: {sensor.name}
                  </a>
                  <p>{explain(sensor, j, now)}</p>
                </div>
                <div className="row">
                  {sensor.source === 'virtual' && <VirtualTag />}
                  <LevelTag level={j.level} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <UpkeepList store={store} items={items} today={today} />
      {items.length === 0 ? (
        <section className="empty">
          <p>등록한 설비가 없습니다. 아래에서 설비를 등록하거나, 가상 설비로 먼저 살펴보세요.</p>
        </section>
      ) : (
        <section>
          <h2>설비 {items.length}대</h2>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>센서 상태</th>
                  <th>설비</th>
                  <th>위치</th>
                  <th>센서</th>
                  <th>할 일</th>
                  <th>도면을 연결한 부품</th>
                </tr>
              </thead>
              <tbody>
                {items.map(e => (
                  <tr key={e.id}>
                    <td>
                      <LevelTag level={equipmentLevel(e.sensors, now)} />
                    </td>
                    <td>
                      <a href={linkTo('equipment', e.id)}>{e.name}</a>
                    </td>
                    <td>{e.place || '-'}</td>
                    <td>{e.sensors.length}개</td>
                    <td>{upkeepCount(store, e, today)}건</td>
                    <td>
                      {e.parts.filter(p => p.sha256).length}/{e.parts.length}개
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <NewEquipment onCreate={(name, place) => create(newEquipment(name, place, new Date().toISOString()))} />
    </>
  )
}

function NewEquipment({ onCreate }: { onCreate: (name: string, place: string) => Promise<boolean> }) {
  const [name, setName] = useState(''),
    [place, setPlace] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (await onCreate(name, place)) {
      setName('')
      setPlace('')
    }
  }
  return (
    <section>
      <h2>설비 등록</h2>
      <form className="row" onSubmit={e => void submit(e)}>
        <label>
          설비 이름 <input required maxLength={100} value={name} onChange={e => setName(e.target.value)} />
        </label>
        <label>
          위치 <input maxLength={100} value={place} onChange={e => setPlace(e.target.value)} />
        </label>
        <button className="primary">등록</button>
      </form>
    </section>
  )
}
