import { newId } from '../domain/id'
import { addDays, daysBetween, pastDay } from './days'
import { log, onPart, partOf, required } from './equipment'
import { inOrder, markReplaced, replacedOn, type Sides } from './gauge'
import type { Equipment, Part, Task, Work } from './types'

export const MAX_TASKS = 50,
  MAX_EVERY = 3650,
  MAX_WORKS = 1000,
  SOON = 7
const tasksOf = (p: Part) => p.tasks ?? []
const worksOf = (p: Part) => p.works ?? []
function taskOf(p: Part, id: string): Task {
  const t = tasksOf(p).find(x => x.id === id)
  if (!t) throw new Error('일정을 찾을 수 없습니다. 이미 지워졌을 수 있습니다.')
  return t
}

/** 부품에 한 일을 남긴다. 교체면 같은 날 잰 값이 어느 부품의 것인지도 정한다. */
function record(e: Equipment, p: Part, w: Omit<Work, 'id'>, sides: Sides | undefined, text: string): Equipment {
  if (worksOf(p).length >= MAX_WORKS)
    throw new Error(`한 부품에 기록을 ${MAX_WORKS}개까지 남길 수 있습니다. 오래된 기록을 지우세요.`)
  const marked = w.replaced ? markReplaced(p, w.day, sides) : { part: p, text: '' },
    works = [...worksOf(p), { id: newId(), ...w }]
  return log(
    onPart(e, p.id, () => ({ ...marked.part, works })),
    `${p.name} ${text}(${w.day})${w.note && `: ${w.note}`}${marked.text && `. 같은 날 실측: ${marked.text}`}`,
    w.at,
  )
}

export type NewTask = Omit<Task, 'id'> & { readonly sides?: Sides | undefined }
/** 교체 일정의 "마지막으로 바꾼 날"은 교체한 사실이므로 기록으로도 남겨, 실측 판단과 어긋나지 않게 한다. */
export function addTask(e: Equipment, partId: string, t: NewTask, today: string, at: string): Equipment {
  const p = partOf(e, partId),
    name = required(t.name, '할 일'),
    from = pastDay(t.from, today, t.replaces ? '마지막으로 바꾼 날' : '마지막으로 한 날')
  if (!Number.isInteger(t.every) || t.every < 1 || t.every > MAX_EVERY)
    throw new Error(`주기는 1~${MAX_EVERY}일 사이의 정수로 입력하세요.`)
  if (tasksOf(p).length >= MAX_TASKS) throw new Error(`한 부품에 일정을 ${MAX_TASKS}개까지 넣을 수 있습니다.`)
  if (t.replaces && tasksOf(p).some(x => x.replaces))
    throw new Error(
      '부품 전체를 바꾸는 일정은 하나만 넣을 수 있습니다. 씰이나 볼트처럼 일부만 바꾸는 일이면 체크를 풀고 넣으세요.',
    )
  const next: Task = { id: newId(), name, every: t.every, from, replaces: t.replaces }
  const added = log(
    onPart(e, partId, x => ({ ...x, tasks: [...tasksOf(x), next] })),
    `${p.name} 일정 추가: ${name}, ${t.every}일마다`,
    at,
  )
  if (!t.replaces || replacedOn(p, from)) return added
  return record(
    added,
    partOf(added, partId),
    { taskId: next.id, name, day: from, note: '일정을 만들 때 적음', replaced: true, at },
    t.sides,
    '교체 기록',
  )
}
export function removeTask(e: Equipment, partId: string, id: string, at: string): Equipment {
  const p = partOf(e, partId),
    t = taskOf(p, id)
  return log(
    onPart(e, partId, x => ({ ...x, tasks: tasksOf(x).filter(y => y.id !== id) })),
    `${p.name} 일정 삭제: ${t.name}`,
    at,
  )
}

/** sides: 교체한 날 이미 잰 값이 있을 때, 값마다 어느 부품의 것인지 */
export interface Done {
  readonly day: string
  readonly note: string
  readonly sides?: Sides | undefined
}
const tidy = (note: string) => note.trim().slice(0, 200)
/** 가장 나중에 적은 기록. 화면에서 본 것과 비교해 두 번 적는 것을 막는다. */
export const lastEntry = (p: Part): string | null => worksOf(p).at(-1)?.id ?? null
function checkSeen(p: Part, seen: string | null) {
  if (lastEntry(p) !== seen)
    throw new Error('그사이 이 부품의 점검·교체 기록이 바뀌었습니다. 기록을 확인한 뒤 다시 저장하세요.')
}
export function doTask(
  e: Equipment,
  partId: string,
  id: string,
  { day, note, sides }: Done,
  seen: string | null,
  today: string,
  at: string,
): Equipment {
  const p = partOf(e, partId),
    t = taskOf(p, id)
  checkSeen(p, seen)
  return record(
    e,
    p,
    { taskId: id, name: t.name, day: pastDay(day, today, '한 날'), note: tidy(note), replaced: t.replaces, at },
    sides,
    `${t.replaces ? '교체' : '점검'} 완료 ${t.name}`,
  )
}
export function replacePart(
  e: Equipment,
  partId: string,
  { day, note, sides }: Done,
  seen: string | null,
  today: string,
  at: string,
): Equipment {
  const p = partOf(e, partId)
  checkSeen(p, seen)
  return record(
    e,
    p,
    { taskId: null, name: '부품 교체', day: pastDay(day, today, '교체한 날'), note: tidy(note), replaced: true, at },
    sides,
    '부품 교체',
  )
}
export function removeWork(e: Equipment, partId: string, id: string, at: string): Equipment {
  const p = partOf(e, partId),
    w = worksOf(p).find(x => x.id === id)
  if (!w) throw new Error('이미 지워진 기록입니다.')
  const only = w.replaced && worksOf(p).filter(x => x.replaced && x.day === w.day).length === 1,
    base = tasksOf(p).find(t => t.replaces && t.from === w.day)
  if (only && base)
    throw new Error(`"${base.name}" 일정이 이 교체일부터 날짜를 셉니다. 일정을 먼저 삭제한 뒤 기록을 지우세요.`)
  return log(
    onPart(e, partId, x => ({ ...x, works: worksOf(x).filter(y => y.id !== id) })),
    `${p.name} 기록 지움: ${w.name}(${w.day})${w.note && `: ${w.note}`}`,
    at,
  )
}

export interface Due {
  /** 다음에 할 날 */ readonly day: string
  readonly left: number
  readonly state: 'late' | 'soon' | 'later'
}
/** 마지막으로 한 날부터 센다. 교체 일정은 따로 적은 교체도 보지만, 다른 일정으로 한 교체는 보지 않는다. */
export function dueOf(t: Task, p: Part, today: string): Due {
  const isOthers = (w: Work) => tasksOf(p).some(x => x.id === w.taskId)
  const done = worksOf(p)
    .filter(w => w.taskId === t.id || (t.replaces && w.replaced && !isOthers(w)))
    .map(w => w.day)
  const last = [t.from, ...done].reduce((a, b) => (a > b ? a : b)),
    day = addDays(last, t.every),
    left = daysBetween(today, day)
  return { day, left, state: left < 0 ? 'late' : left <= SOON ? 'soon' : 'later' }
}
export const newestFirst = (works: readonly Work[]): readonly Work[] => [...works].sort((a, b) => inOrder(b, a))
export interface DueTask {
  readonly equipment: Equipment
  readonly part: Part
  readonly task: Task
  readonly due: Due
}
/** 기한이 지났거나 7일 안에 할 일. 오래 지난 것부터 */
export function tasksDue(all: readonly Equipment[], today: string): readonly DueTask[] {
  const every = all.flatMap(equipment =>
    equipment.parts.flatMap(part =>
      tasksOf(part).map(task => ({ equipment, part, task, due: dueOf(task, part, today) })),
    ),
  )
  return every.filter(d => d.due.state !== 'later').sort((a, b) => a.due.left - b.due.left)
}
