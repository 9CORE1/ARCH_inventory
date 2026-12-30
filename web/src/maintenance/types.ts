import type { HistoryEntry, ItemKind } from '../domain/types'

/** ok는 '정상'이 아니라 정한 기준 안에 있다는 뜻이다. unknown은 판단할 자료가 모자란 상태다. */
export type Level = 'ok' | 'unknown' | 'watch' | 'warn' | 'alarm'
export type Direction = 'high' | 'low'
export interface Measurement {
  readonly t: number
  readonly v: number
}
/** fixed: 정비함, normal: 확인했으나 이상 없음 */
export interface Closure {
  readonly at: string
  /** 이 시각까지의 측정값은 처리했다 */ readonly until: number
  readonly level: Level
  readonly result: 'fixed' | 'normal'
  readonly note: string
}
/** 값이나 기준이 바뀌어도 사람이 처리할 때까지 남기는 알림. limit·direction은 알릴 때의 기준 */
export interface OpenAlert {
  readonly level: 'warn' | 'alarm'
  readonly since: number
  readonly limit: number
  readonly direction: Direction
  /** 이미 처리한 기간에 뒤늦게 들어온 값 때문인지 */ readonly late: boolean
}
export interface Sensor {
  readonly id: string
  readonly name: string
  readonly unit: string
  /** high: 높을수록 위험(진동·온도), low: 낮을수록 위험(압력·유량) */
  readonly direction: Direction
  readonly warn: number
  readonly alarm: number
  /** 이상이 있을 때 살펴볼 부품. 사람이 정한다. */
  readonly partIds: readonly string[]
  readonly source: 'virtual' | 'csv' | null
  /** 시각 순서, 같은 시각 없음 */
  readonly readings: readonly Measurement[]
  readonly closures: readonly Closure[]
  readonly alert?: OpenAlert | undefined
  /** 값이나 기준이 바뀔 때마다 늘어난다. 본 것과 다른 상태를 처리하지 않게 한다. */
  readonly revision?: number | undefined
}
/** basis는 근거가 된 도면 값. 사람이 직접 쓴 항목이면 null */
export interface Check {
  readonly id: string
  readonly text: string
  readonly basis: { readonly kind: ItemKind; readonly text: string } | null
}
/** 교체한 날에 잰 값이 교체 전 부품의 것인지 새 부품의 것인지 */
export type Side = 'before' | 'after'
/** 잰 값. day는 잰 날, at은 적은 시각. side는 교체한 날에 잰 값에만 있다. */
export interface Gauging {
  readonly id: string
  readonly at: string
  readonly day: string
  readonly v: number
  readonly note: string
  readonly side?: Side | undefined
}
/** 도면의 공차 치수 가운데 주기적으로 재는 곳(mm) */
export interface Gauge {
  readonly id: string
  readonly label: string
  readonly basis: { readonly kind: ItemKind; readonly text: string }
  readonly lower: number
  readonly upper: number
  /** 같은 치수가 여러 곳에 있을 때 잴 자리(예: 1번 구멍) */
  readonly spot?: string | undefined
  /** 사람이 정한 사용 한계. 도면 공차 바깥에 있으며, 어느 쪽인지로 닳는 방향을 안다. */
  readonly wearLimit: number | null
  /** 잰 날 순서 */
  readonly records: readonly Gauging[]
}
/** from: 일정을 만들 때 적은 마지막으로 한 날, every: 주기(일), replaces: 부품을 바꾸는 일정인지 */
export interface Task {
  readonly id: string
  readonly name: string
  readonly every: number
  readonly from: string
  readonly replaces: boolean
}
/** 한 일. taskId가 null이면 일정과 상관없이 적은 교체다. 적은 순서로 둔다. */
export interface Work {
  readonly id: string
  readonly taskId: string | null
  readonly name: string
  readonly day: string
  readonly at: string
  readonly note: string
  readonly replaced: boolean
}
export interface Part {
  readonly id: string
  readonly name: string
  /** 복원하면 도면 ID가 바뀌므로 파일 내용으로 연결한다. */
  readonly sha256: string | null
  readonly fileName: string | null
  readonly checks: readonly Check[]
  /** 아래 셋은 12단계에서 더했다. 그 전에 만든 부품에는 없다. */
  readonly gauges?: readonly Gauge[] | undefined
  readonly tasks?: readonly Task[] | undefined
  readonly works?: readonly Work[] | undefined
}
export interface Equipment {
  readonly id: string
  readonly name: string
  readonly place: string
  readonly addedAt: string
  readonly parts: readonly Part[]
  readonly sensors: readonly Sensor[]
  readonly history: readonly HistoryEntry[]
}
