import { useState } from 'react'
import { dayOf } from '../maintenance/days'
import { currentRecords, replacedOn, sameDayRecords } from '../maintenance/gauge'
import { addTask, MAX_EVERY, type Done } from '../maintenance/schedule'
import type { Part, Side } from '../maintenance/types'
import type { Change } from './EquipmentPage'
import { pickedSides, SameDayFields } from './SideField'
import { useOnce } from './useOnce'

type Picked = Readonly<Record<string, Side | undefined>>
const usedCount = (p: Part) => (p.gauges ?? []).reduce((n, g) => n + currentRecords(g, p).length, 0)

interface DoneProps {
  part: Part
  replaces: boolean
  label: string
  action: string
  today: string
  onSubmit: (d: Done) => Promise<boolean>
}
export function DoneForm({ part, replaces, label, action, today, onSubmit }: DoneProps) {
  const [picked, setPicked] = useState<string | null>(null),
    [note, setNote] = useState(''),
    [sides, setSides] = useState<Picked>({}),
    { busy, once } = useOnce()
  const day = picked ?? today,
    asked = replaces ? sameDayRecords(part, day) : [],
    used = replaces ? usedCount(part) : 0
  const save = async () => {
    if (await onSubmit({ day, note, sides: pickedSides(asked, sides) })) {
      setPicked(null)
      setNote('')
      setSides({})
    }
  }
  return (
    <form
      className="row"
      onSubmit={e => {
        e.preventDefault()
        once(save)
      }}
    >
      <label>
        {label} <input type="date" required max={today} value={day} onChange={e => setPicked(e.target.value)} />
      </label>
      <SameDayFields items={asked} sides={sides} onChange={setSides} />
      <label>
        메모 <input maxLength={200} value={note} onChange={e => setNote(e.target.value)} />
      </label>
      <button className="primary" disabled={busy}>
        {action}
      </button>
      {used > 0 && <p className="muted small">교체 전에 잰 값은 기록으로 남지만, 새 부품의 판단에는 쓰지 않습니다.</p>}
    </form>
  )
}

const EMPTY = { name: '', every: NaN, from: '', replaces: false }
export function TaskForm({ part, today, change }: { part: Part; today: string; change: Change }) {
  const [form, setForm] = useState(EMPTY),
    [sides, setSides] = useState<Picked>({}),
    { busy, once } = useOnce(),
    asked = form.replaces && !replacedOn(part, form.from) ? sameDayRecords(part, form.from) : []
  const save = async () => {
    const ok = await change((e, at) =>
      addTask(e, part.id, { ...form, sides: pickedSides(asked, sides) }, dayOf(Date.now()), at),
    )
    if (ok) {
      setForm(EMPTY)
      setSides({})
    }
  }
  return (
    <form
      className="row"
      onSubmit={e => {
        e.preventDefault()
        once(save)
      }}
    >
      <label>
        할 일{' '}
        <input required maxLength={100} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
      </label>
      <label>
        주기(일){' '}
        <input
          type="number"
          required
          min={1}
          max={MAX_EVERY}
          step={1}
          value={Number.isNaN(form.every) ? '' : form.every}
          onChange={e => setForm({ ...form, every: e.target.valueAsNumber })}
        />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={form.replaces}
          onChange={e => setForm({ ...form, replaces: e.target.checked })}
        />
        이 부품 전체를 새것으로 바꾸는 일(씰·볼트만 바꾸면 체크하지 않음)
      </label>
      <label>
        {form.replaces ? '마지막으로 바꾼 날(없으면 설치한 날)' : '마지막으로 한 날'}{' '}
        <input
          type="date"
          required
          max={today}
          value={form.from}
          onChange={e => setForm({ ...form, from: e.target.value })}
        />
      </label>
      <SameDayFields items={asked} sides={sides} onChange={setSides} />
      <button disabled={busy}>일정 저장</button>
    </form>
  )
}
