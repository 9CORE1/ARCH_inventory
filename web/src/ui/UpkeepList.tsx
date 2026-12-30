import { gaugeName, gaugesToCheck, type GaugeAlert } from '../maintenance/gauge'
import { tasksDue, type DueTask } from '../maintenance/schedule'
import type { Equipment } from '../maintenance/types'
import { BASIS_NOTE, GaugeTag } from './GaugeCard'
import { drawingOf } from './partDrawing'
import { linkTo } from './parts'
import { DueTag } from './TaskPanel'
import type { DrawingsStore } from './useDrawings'

const checksOf = (store: DrawingsStore, items: readonly Equipment[]) => gaugesToCheck(items, p => drawingOf(store, p))
export const upkeepCount = (store: DrawingsStore, e: Equipment, today: string): number =>
  tasksDue([e], today).length + checksOf(store, [e]).length

/** 센서 알림과 별개로, 할 때가 된 일과 확인할 실측값을 모은다. */
export function UpkeepList({
  store,
  items,
  today,
}: {
  store: DrawingsStore
  items: readonly Equipment[]
  today: string
}) {
  const due = tasksDue(items, today),
    gauges = checksOf(store, items)
  return (
    <>
      {gauges.length > 0 && (
        <section>
          <h2>확인할 실측값 {gauges.length}건</h2>
          <ul className="candidates">
            {gauges.map(a => (
              <GaugeItem key={a.gauge.id} alert={a} />
            ))}
          </ul>
        </section>
      )}
      {due.length > 0 && (
        <section>
          <h2>할 때가 된 점검·교체 {due.length}건</h2>
          <ul className="candidates">
            {due.map(d => (
              <DueItem key={d.task.id} item={d} />
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
function GaugeItem({ alert: { equipment, part, gauge, judgement: j, basis } }: { alert: GaugeAlert }) {
  return (
    <li>
      <div>
        <a href={linkTo('equipment', equipment.id)}>
          {equipment.name}: {part.name} {gaugeName(gauge)}
        </a>
        <p>
          {j.last!.v} mm ({j.last!.day}). {j.text}. {BASIS_NOTE[basis]}
        </p>
      </div>
      <div className="row">
        <GaugeTag state={j.state} basis={basis} />
      </div>
    </li>
  )
}
function DueItem({ item: { equipment, part, task, due } }: { item: DueTask }) {
  return (
    <li>
      <div>
        <a href={linkTo('equipment', equipment.id)}>
          {equipment.name}: {part.name}
        </a>
        <p>
          {task.name} (예정일 {due.day})
        </p>
      </div>
      <DueTag due={due} />
    </li>
  )
}
