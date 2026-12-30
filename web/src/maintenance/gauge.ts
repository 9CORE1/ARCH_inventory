import { newId } from '../domain/id'
import { itemsOf, unitProblem } from '../analysis/inputs'
import { rangesOf } from '../analysis/limits'
import type { DrawingRecord } from '../domain/types'
import { numbersOf } from '../handoff/numbers'
import { isBasisGone } from './checks'
import { daysBetween, pastDay } from './days'
import { log, onPart, partOf } from './equipment'
import type { Equipment, Gauge, Gauging, Part, Side } from './types'

export const MAX_GAUGES = 50,
  MAX_RECORDS = 1000,
  MAX_SPOT = 50
const MAX_SIZE = 100_000
const exact = (n: number) => Math.round(n * 1e6) / 1e6
const mm = (n: number) => `${exact(n)} mm`
const isSize = (n: number) => n > 0 && n <= MAX_SIZE

export type GaugeOption = Pick<Gauge, 'label' | 'basis' | 'lower' | 'upper'>
/** 도면에 적힌 개수. 2 이상이면 어느 자리를 잰 값인지 구분해야 한다. */
export const countOf = (o: Pick<Gauge, 'basis'>): number => numbersOf(o.basis.kind, o.basis.text).quantity ?? 1
export const gaugeName = (g: Pick<Gauge, 'label' | 'spot'>): string => (g.spot ? `${g.label} ${g.spot}` : g.label)
/** 자리를 구분하지 않고 넣은 옛 기록. 다른 자리의 값이 섞여 있을 수 있다. */
export const isSpotMissing = (g: Gauge): boolean => !g.spot && countOf(g) > 1

/** 연결한 도면에서 잴 수 있는 치수. 사람이 확정했고 공차를 숫자로 풀 수 있는 것만 준다. */
export function gaugeOptions(record: DrawingRecord): {
  readonly options: readonly GaugeOption[]
  readonly problem: string | null
} {
  const problem = unitProblem(record)
  if (problem) return { options: [], problem }
  const items = [...itemsOf(record, 'dimension'), ...itemsOf(record, 'hole')].filter(i => i.status === 'confirmed')
  const found = items.flatMap(i =>
    rangesOf(i.kind, i.text).flatMap(r =>
      'problem' in r || r.lower <= 0 || r.lower >= r.upper
        ? []
        : [{ label: r.label, basis: { kind: i.kind, text: i.text }, lower: r.lower, upper: r.upper }],
    ),
  )
  return { options: found.filter((o, n) => found.findIndex(x => x.label === o.label) === n), problem: null }
}

/** same: 지금 도면에도 있음, changed: 지금 도면에 없거나 mm가 아님, none: 연결한 도면이 없음 */
export type Basis = 'same' | 'changed' | 'none'
export const basisOf = (g: Gauge, drawing: DrawingRecord | undefined): Basis =>
  !drawing ? 'none' : unitProblem(drawing) !== null || isBasisGone(g, drawing) ? 'changed' : 'same'

const gaugesOf = (p: Part) => p.gauges ?? []
function gaugeOf(e: Equipment, partId: string, id: string): Gauge {
  const g = gaugesOf(partOf(e, partId)).find(x => x.id === id)
  if (!g) throw new Error('잴 곳을 찾을 수 없습니다. 이미 지워졌을 수 있습니다.')
  return g
}
const onGauge = (e: Equipment, partId: string, id: string, f: (g: Gauge) => Gauge) =>
  onPart(e, partId, p => ({ ...p, gauges: gaugesOf(p).map(g => (g.id === id ? f(g) : g)) }))
const titleOf = (e: Equipment, partId: string, g: Gauge) => `${partOf(e, partId).name} ${gaugeName(g)}`

export function addGauge(e: Equipment, partId: string, o: GaugeOption, spotText: string, at: string): Equipment {
  const p = partOf(e, partId),
    spot = spotText.trim().slice(0, MAX_SPOT)
  if (!(o.lower > 0 && o.lower < o.upper)) throw new Error('하한이 0보다 큰 치수만 잴 수 있습니다.')
  if (!spot && countOf(o) > 1)
    throw new Error(`${o.label}은(는) 여러 곳에 있습니다. "1번 구멍"처럼 잴 자리를 입력하세요.`)
  if (gaugesOf(p).some(g => g.label === o.label && (g.spot ?? '') === spot))
    throw new Error('이미 넣은 자리입니다. 같은 치수의 다른 곳이면 잴 자리를 다르게 입력하세요.')
  if (gaugesOf(p).length >= MAX_GAUGES) throw new Error(`한 부품에 ${MAX_GAUGES}곳까지 넣을 수 있습니다.`)
  const next: Gauge = {
    id: newId(),
    label: o.label,
    basis: o.basis,
    lower: o.lower,
    upper: o.upper,
    wearLimit: null,
    records: [],
    ...(spot && { spot }),
  }
  return log(
    onPart(e, partId, x => ({ ...x, gauges: [...gaugesOf(x), next] })),
    `${p.name} 잴 곳 추가: ${gaugeName(next)}`,
    at,
  )
}
export function removeGauge(e: Equipment, partId: string, id: string, at: string): Equipment {
  const g = gaugeOf(e, partId, id)
  return log(
    onPart(e, partId, p => ({ ...p, gauges: gaugesOf(p).filter(x => x.id !== id) })),
    `${partOf(e, partId).name} 잴 곳 삭제: ${gaugeName(g)}, 실측값 ${g.records.length}개`,
    at,
  )
}

/** 사용 한계는 도면에 없는 값이라 사람이 정한다. 공차 안에 두면 새 부품도 한계에 걸린다. seen: 화면에서 본 한계 */
export function setWearLimit(
  e: Equipment,
  partId: string,
  id: string,
  value: number | null,
  seen: number | null,
  at: string,
): Equipment {
  const g = gaugeOf(e, partId, id)
  if (g.wearLimit !== seen) throw new Error('그사이 사용 한계가 바뀌었습니다. 바뀐 값을 확인한 뒤 다시 저장하세요.')
  if (value !== null && !isSize(value)) throw new Error('사용 한계를 0보다 큰 숫자로 입력하세요.')
  if (value !== null && value > g.lower && value < g.upper)
    throw new Error(
      `사용 한계 ${mm(value)}가 도면 공차 안(${g.lower} ~ ${g.upper})에 있습니다. 새 부품도 한계에 걸리므로 공차 바깥 값을 입력하세요.`,
    )
  return log(
    onGauge(e, partId, id, x => ({ ...x, wearLimit: value })),
    `${titleOf(e, partId, g)} 사용 한계: ${g.wearLimit ?? '없음'} → ${value ?? '없음'}`,
    at,
  )
}

export const inOrder = (a: Pick<Gauging, 'day' | 'at'>, b: Pick<Gauging, 'day' | 'at'>): number =>
  a.day.localeCompare(b.day) || a.at.localeCompare(b.at)
export const lastReplaced = (p: Part) =>
  [...(p.works ?? [])]
    .filter(w => w.replaced)
    .sort(inOrder)
    .at(-1) ?? null
export const replacedOn = (p: Part, day: string): boolean => (p.works ?? []).some(w => w.replaced && w.day === day)
const SIDES: Record<Side, string> = { before: '교체 전 부품', after: '교체한 새 부품' }

/** 교체한 날에 잰 값은 적은 순서로 앞뒤를 알 수 없으므로 어느 부품을 쟀는지 받는다. */
export interface NewGauging {
  readonly v: number
  readonly day: string
  readonly note: string
  readonly side?: Side | undefined
}
export function addGauging(
  e: Equipment,
  partId: string,
  id: string,
  { v, day, note, side }: NewGauging,
  today: string,
  at: string,
): Equipment {
  const g = gaugeOf(e, partId, id),
    onReplacedDay = replacedOn(partOf(e, partId), day)
  if (!isSize(v)) throw new Error('잰 값을 0보다 큰 숫자로 입력하세요.')
  if (g.records.length >= MAX_RECORDS)
    throw new Error(`한 곳에 ${MAX_RECORDS}개까지 적을 수 있습니다. 오래된 값을 지우세요.`)
  if (onReplacedDay && !side)
    throw new Error('이날 부품을 교체했습니다. 교체 전과 교체 뒤 가운데 어느 부품을 쟀는지 고르세요.')
  const next: Gauging = {
    id: newId(),
    at,
    day: pastDay(day, today, '잰 날'),
    v,
    note: note.trim().slice(0, 200),
    ...(onReplacedDay && side && { side }),
  }
  const text = `${titleOf(e, partId, g)} 실측 ${mm(v)}(${day}${next.side ? `, ${SIDES[next.side]}` : ''})${next.note && `: ${next.note}`}`
  return log(
    onGauge(e, partId, id, x => ({ ...x, records: [...x.records, next].sort(inOrder) })),
    text,
    at,
  )
}
const recordOf = (g: Gauge, id: string): Gauging => {
  const r = g.records.find(x => x.id === id)
  if (!r) throw new Error('이미 지워진 값입니다.')
  return r
}
export function removeGauging(e: Equipment, partId: string, id: string, recordId: string, at: string): Equipment {
  const g = gaugeOf(e, partId, id),
    r = recordOf(g, recordId)
  return log(
    onGauge(e, partId, id, x => ({ ...x, records: x.records.filter(y => y.id !== recordId) })),
    `${titleOf(e, partId, g)} 실측값 지움: ${mm(r.v)}(${r.day})${r.note && `: ${r.note}`}`,
    at,
  )
}
/** 교체한 날에 잰 값이 어느 부품의 것인지 바로잡는다. */
export function setSide(e: Equipment, partId: string, id: string, recordId: string, side: Side, at: string): Equipment {
  const g = gaugeOf(e, partId, id),
    r = recordOf(g, recordId)
  return log(
    onGauge(e, partId, id, x => ({ ...x, records: x.records.map(y => (y.id === recordId ? { ...y, side } : y)) })),
    `${titleOf(e, partId, g)} 실측 ${mm(r.v)}(${r.day}): ${SIDES[side]}의 값으로 바꿈`,
    at,
  )
}

/** 잰 값의 id마다 어느 부품을 쟀는지 */
export type Sides = Readonly<Record<string, Side>>
export interface SameDay {
  readonly gauge: Gauge
  readonly record: Gauging
}
/** 이날 교체를 적을 때 어느 부품을 쟀는지 물어야 할 값. 앞선 교체 전의 값으로 이미 정한 것은 다시 묻지 않는다. */
export function sameDayRecords(p: Part, day: string): readonly SameDay[] {
  const known = replacedOn(p, day)
  return gaugesOf(p).flatMap(gauge =>
    gauge.records.filter(r => r.day === day && !(known && r.side === 'before')).map(record => ({ gauge, record })),
  )
}
/** 같은 날 헌 부품과 새 부품을 모두 쟀을 수 있으므로 값마다 정한다. 정하지 않은 값이 있으면 적지 않는다. */
export function markReplaced(p: Part, day: string, sides: Sides = {}): { readonly part: Part; readonly text: string } {
  const asked = sameDayRecords(p, day),
    ids = new Set(asked.map(a => a.record.id))
  if (asked.some(a => !sides[a.record.id]))
    throw new Error('이날 잰 값이 있습니다. 값마다 교체 전과 교체 뒤 가운데 어느 부품을 쟀는지 고르세요.')
  const gauges = gaugesOf(p).map(g => ({
    ...g,
    records: g.records.map(r => (ids.has(r.id) ? { ...r, side: sides[r.id] } : r)),
  }))
  const text = asked.map(a => `${gaugeName(a.gauge)} ${mm(a.record.v)} ${SIDES[sides[a.record.id]!]}`).join(', ')
  return { part: asked.length > 0 ? { ...p, gauges } : p, text }
}
/** 지금 달린 부품을 잰 값. 교체하기 전 값은 다른 물건의 값이다. */
export function currentRecords(g: Gauge, p: Part): readonly Gauging[] {
  const from = lastReplaced(p)
  if (!from) return g.records
  return g.records.filter(r => (r.day !== from.day ? r.day > from.day : r.side ? r.side === 'after' : r.at > from.at))
}

/** none: 잰 적 없음, waiting: 교체한 뒤 재지 않음, ok: 공차 안, beyond: 공차를 벗어났고 한계를 정하지 않음, worn: 공차는 벗어났지만 한계 안, limit: 한계를 넘음, opposite: 닳는 방향과 반대로 벗어남 */
export type GaugeState = 'none' | 'waiting' | 'ok' | 'beyond' | 'worn' | 'limit' | 'opposite'
export interface GaugeJudgement {
  readonly state: GaugeState
  readonly last: Gauging | null
  readonly text: string
}
const needsLook = (s: GaugeState): boolean => s === 'beyond' || s === 'limit' || s === 'opposite'

/** 도면 공차는 새 부품의 기준이다. 벗어났다고 못 쓰는 것이 아니므로, 사용 한계가 없으면 쓸 수 있는지 말하지 않는다. */
function compare(g: Gauge, v: number): { readonly state: GaugeState; readonly text: string } {
  const above = exact(v - g.upper),
    below = exact(g.lower - v),
    limit = g.wearLimit
  if (above <= 0 && below <= 0) return { state: 'ok', text: `도면 공차(${g.lower} ~ ${g.upper} mm) 안` }
  const high = above > 0,
    out = high ? `도면 상한 ${g.upper} mm보다 ${mm(above)} 큼` : `도면 하한 ${g.lower} mm보다 ${mm(below)} 작음`
  if (limit === null)
    return { state: 'beyond', text: `${out}. 사용 한계를 정하지 않아 계속 쓸 수 있는지 판단할 수 없음` }
  if (high !== limit >= g.upper)
    return { state: 'opposite', text: `${out}. 사용 한계와 반대쪽이므로 잘못 쟀거나 다른 부품인지 확인` }
  const left = exact(high ? limit - v : v - limit)
  return left < 0
    ? { state: 'limit', text: `사용 한계 ${limit} mm를 ${mm(-left)} 넘음` }
    : { state: 'worn', text: `${out}. 사용 한계 ${limit} mm까지 ${mm(left)} 남음` }
}
export function judgeGauge(g: Gauge, p: Part): GaugeJudgement {
  const last = currentRecords(g, p).at(-1)
  if (last) return { last, ...compare(g, last.v) }
  return g.records.length > 0
    ? { state: 'waiting', last: null, text: '부품을 교체한 뒤 아직 재지 않음' }
    : { state: 'none', last: null, text: '아직 재지 않음' }
}
/** 지금까지의 변화만 말한다. 언제 한계에 닿을지는 예측하지 않는다. */
export function changeSince(g: Gauge, p: Part): string | null {
  const all = currentRecords(g, p),
    first = all[0],
    last = all.at(-1)
  if (!first || !last || first === last) return null
  const diff = exact(last.v - first.v)
  return `${daysBetween(first.day, last.day)}일 동안 ${diff > 0 ? '+' : ''}${mm(diff)}`
}

export interface GaugeAlert {
  readonly equipment: Equipment
  readonly part: Part
  readonly gauge: Gauge
  readonly judgement: GaugeJudgement
  readonly basis: Basis
}
/** 사람이 확인할 실측값. 사용 한계를 넘은 것부터. 도면이 바뀌어 기준을 믿을 수 없는 것도 넣는다. */
export function gaugesToCheck(
  all: readonly Equipment[],
  drawingOf: (p: Part) => DrawingRecord | undefined,
): readonly GaugeAlert[] {
  const found = all.flatMap(equipment =>
    equipment.parts.flatMap(part =>
      gaugesOf(part).map(gauge => ({
        equipment,
        part,
        gauge,
        judgement: judgeGauge(gauge, part),
        basis: basisOf(gauge, drawingOf(part)),
      })),
    ),
  )
  return found
    .filter(a => needsLook(a.judgement.state) || (a.judgement.last !== null && a.basis === 'changed'))
    .sort((a, b) => Number(b.judgement.state === 'limit') - Number(a.judgement.state === 'limit'))
}
