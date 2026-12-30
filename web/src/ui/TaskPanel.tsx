import { useState } from 'react'
import { dayOf } from '../maintenance/days'
import {
  doTask,
  dueOf,
  lastEntry,
  newestFirst,
  removeTask,
  removeWork,
  replacePart,
  type Due,
} from '../maintenance/schedule'
import type { Part, Task, Work } from '../maintenance/types'
import type { Change } from './EquipmentPage'
import { Confirm } from './parts'
import { DoneForm, TaskForm } from './TaskForms'

const DUE = { late: 'critical', soon: 'different', later: 'selected' } as const
const dueText = ({ left }: Due) => (left < 0 ? `${-left}일 지남` : left === 0 ? '오늘' : `${left}일 남음`)
export const DueTag = ({ due }: { due: Due }) => <span className={`tag ${DUE[due.state]}`}>{dueText(due)}</span>

interface Props {
  part: Part
  today: string
  change: Change
}
export function TaskPanel({ part, today, change }: Props) {
  const tasks = part.tasks ?? [],
    works = part.works ?? [],
    seen = lastEntry(part)
  return (
    <>
      <h4>정기 점검·교체 일정</h4>
      {tasks.length === 0 && (
        <p className="muted">아직 없습니다. 주기를 정하면 할 때가 된 일을 예지보전 화면에서 알려 줍니다.</p>
      )}
      {tasks.length > 0 && (
        <ul className="candidates tasks">
          {tasks.map(t => (
            <TaskRow key={t.id} part={part} task={t} today={today} change={change} />
          ))}
        </ul>
      )}
      <details>
        <summary>일정 추가</summary>
        <TaskForm part={part} today={today} change={change} />
      </details>
      <details>
        <summary>일정과 상관없이 교체했을 때</summary>
        <p className="muted small">
          고장 등으로 부품 전체를 바꿨다면 적으세요. 씰이나 볼트만 바꿨다면 여기에 적지 마세요.
        </p>
        <DoneForm
          part={part}
          replaces
          label="교체한 날"
          action="교체 기록"
          today={today}
          onSubmit={d => change((e, at) => replacePart(e, part.id, d, seen, dayOf(Date.now()), at))}
        />
      </details>
      {works.length > 0 && (
        <details>
          <summary>점검·교체 기록 {works.length}건</summary>
          <ul>
            {newestFirst(works).map(w => (
              <WorkRow key={w.id} part={part} work={w} change={change} />
            ))}
          </ul>
        </details>
      )}
    </>
  )
}

function TaskRow({ part, task: t, today, change }: Props & { task: Task }) {
  const [open, setOpen] = useState(false),
    [deleting, setDeleting] = useState(false),
    due = dueOf(t, part, today),
    seen = lastEntry(part)
  const done = async (d: Parameters<typeof doTask>[3]) => {
    const ok = await change((e, at) => doTask(e, part.id, t.id, d, seen, dayOf(Date.now()), at))
    if (ok) setOpen(false)
    return ok
  }
  return (
    <li aria-label={t.name}>
      <div className="grow">
        <strong>{t.name}</strong> <DueTag due={due} /> {t.replaces && <span className="tag">부품 전체 교체</span>}
        <p className="muted small">
          다음 {due.day}, {t.every}일마다
        </p>
        {open && (
          <DoneForm
            part={part}
            replaces={t.replaces}
            label={t.replaces ? '교체한 날' : '한 날'}
            action="저장"
            today={today}
            onSubmit={done}
          />
        )}
      </div>
      <div className="row">
        <button aria-expanded={open} aria-label={`${t.name} ${open ? '접기' : '했음'}`} onClick={() => setOpen(!open)}>
          {open ? '접기' : '했음'}
        </button>
        <button className="link" aria-label={`${t.name} 일정 삭제`} onClick={() => setDeleting(true)}>
          삭제
        </button>
      </div>
      {deleting && (
        <Confirm
          title="일정을 삭제할까요?"
          action="삭제"
          onClose={() => setDeleting(false)}
          onConfirm={() => void change((e, at) => removeTask(e, part.id, t.id, at))}
        >
          {t.name} 일정이 지워집니다. 이미 한 기록은 남습니다.
        </Confirm>
      )}
    </li>
  )
}

function WorkRow({ part, work: w, change }: { part: Part; work: Work; change: Change }) {
  const [deleting, setDeleting] = useState(false)
  return (
    <li>
      {w.day} {w.replaced && <span className="tag">교체</span>} {w.name}
      {w.note && `: ${w.note}`}{' '}
      <button className="link" aria-label={`${w.day} ${w.name} 기록 지우기`} onClick={() => setDeleting(true)}>
        지우기
      </button>
      {deleting && (
        <Confirm
          title="기록을 지울까요?"
          action="지우기"
          onClose={() => setDeleting(false)}
          onConfirm={() => void change((e, at) => removeWork(e, part.id, w.id, at))}
        >
          {w.day} {w.name} 기록을 지웁니다.
          {w.replaced && ' 교체하지 않은 것이 되므로, 그 전에 잰 값을 다시 판단에 씁니다.'} 지웠다는 사실은 설비 이력에
          남습니다.
        </Confirm>
      )}
    </li>
  )
}
