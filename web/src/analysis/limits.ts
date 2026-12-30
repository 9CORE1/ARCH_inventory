import type { ItemKind } from '../domain/types'
import { numbersOf, splitCondition } from '../handoff/numbers'
import { round } from './shape'
import { limitsOf } from './tolerance'

export interface Range {
  readonly label: string
  readonly nominal: number
  readonly lower: number
  readonly upper: number
  /** 기호는 규격표에서, 숫자는 적힌 그대로 */ readonly fromTable: boolean
}
export type RangeResult = Range | { readonly label: string; readonly problem: string }

/** 공차가 적힌 표기의 허용 범위. 끼워맞춤 쌍(H7/g6)은 구멍과 축을 따로 준다. 풀지 못하면 이유를 준다. */
export function rangesOf(kind: ItemKind, text: string): readonly RangeResult[] {
  const n = numbersOf(kind, text),
    { tolerance } = splitCondition(n.condition),
    { nominal } = n
  if (nominal === null || tolerance === null) return [{ label: text, problem: '공차 표기를 확실히 풀 수 없습니다' }]
  const parts = tolerance.split(/(?<=[A-Za-z]\d{1,2})\/(?=[A-Za-z])/)
  return parts.map(p => {
    const l = limitsOf(nominal, p),
      label = parts.length > 1 ? `${text} (${p})` : text
    return l
      ? {
          label,
          nominal,
          lower: round(nominal + l.lower, 4),
          upper: round(nominal + l.upper, 4),
          fromTable: /^[A-Za-z]/.test(p),
        }
      : { label, problem: '표에 없는 기호이거나 한쪽 공차만 적혀 있습니다' }
  })
}
