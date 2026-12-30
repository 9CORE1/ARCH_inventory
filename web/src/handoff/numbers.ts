import { clean } from '../domain/features'
import { COARSE } from '../domain/threads'
import type { ItemKind } from '../domain/types'

export interface Numbers {
  readonly quantity: number | null
  readonly prefix: string | null
  readonly nominal: number | null
  readonly pitch: number | null
  readonly condition: string | null
}
const EMPTY: Numbers = { quantity: null, prefix: null, nominal: null, pitch: null, condition: null }

const N = String.raw`\d+(?:\.\d+)?`,
  SIGNED = String.raw`[+-]\s*${N}`,
  LIMIT = String.raw`(?:${SIGNED}|0)`
// 끼워맞춤 기호. C1(모따기), M8(나사), R5(반지름)와 헷갈리는 글자는 뺀다.
const FIT = String.raw`(?:js|JS|[d-hknprsD-HKNPS])(?:1[0-8]|[1-9])`,
  FIT_M = String.raw`m(?:1[0-8]|[1-9])`
// 부호가 하나뿐이면 '10 -20' 같은 범위와 헷갈리므로 0.x일 때만 공차로 본다.
const TOLERANCE = String.raw`(?:${FIT}(?:\/${FIT})?|±\s*${N}|(?:(?<=\s)|(?=\+))(?:${SIGNED}\s*[/ ]\s*${LIMIT}|0\s*\/\s*${SIGNED}|[+-]\s*0?\.\d+))`
const WORK = String.raw`(?:(?:THRU|관통|드릴|DRILL|TAP|탭|리머|REAMER|(?:깊이|DP|DEEP|↧|P\.?C\.?D\.?)\s*${N}|[⌴⌵]\s*Ø\s*${N})(?=[\s⌴⌵↧]|$)\s*)+`
const COUNT = String.raw`(?:(\d+)\s*[-x]\s*)?`,
  END = '$'
// m6은 축 기호지만 M6은 나사일 수 있으므로, 대소문자를 가리는 치수에서만 받는다.
const DIMENSION = new RegExp(String.raw`^(SØ|SR|PCD|Ø|R|C|t|□)?\s*(${N})\s*(${TOLERANCE}|${FIT_M})?${END}`)
const BORE = new RegExp(String.raw`^${COUNT}Ø\s*(${N})\s*((?:${TOLERANCE})?\s*(?:${WORK})?)${END}`, 'i')
const THREAD = new RegExp(
  String.raw`^${COUNT}M\s*(${N})(?:\s*(x|P)\s*(${N}))?\s*-?\s*((?:\d[gh](?:\d[gh])?)?\s*(?:${WORK})?)${END}`,
  'i',
)

/** M8x25의 25는 길이다. 보통나사 피치보다 큰 값은 피치로 보지 않는다. */
const isPitch = (size: number, pitch: number) => pitch > 0 && pitch <= (COARSE[String(size)] ?? size * 0.16 + 0.1)

const HEAD_TOLERANCE = new RegExp(String.raw`^\s(${TOLERANCE}|${FIT_M})(?=\s|$)(.*)$`)
/** 'H7 THRU'처럼 숫자 뒤에 적힌 조건을 공차와 가공 표기로 나눈다. */
export function splitCondition(condition: string | null): {
  readonly tolerance: string | null
  readonly work: string | null
} {
  const m = condition === null ? null : HEAD_TOLERANCE.exec(` ${condition}`)
  return m ? { tolerance: m[1]!, work: orNull(m[2]) } : { tolerance: null, work: condition }
}
const orNull = (s: string | undefined) => s?.trim() || null
const count = (s: string | undefined) => (s === undefined ? null : Number(s))

/** 표기 전체를 아는 형식으로 읽었을 때만 숫자를 준다. 하나라도 모르면 모두 비우고, 받는 쪽은 원문을 쓴다. */
export function numbersOf(kind: ItemKind, raw: string): Numbers {
  const text = clean(raw)
  if (kind === 'thread') {
    const m = THREAD.exec(text)
    if (!m || (m[3]?.toLowerCase() === 'x' && !isPitch(Number(m[2]), Number(m[4])))) return EMPTY
    return { quantity: count(m[1]), prefix: 'M', nominal: Number(m[2]), pitch: count(m[4]), condition: orNull(m[5]) }
  }
  if (kind !== 'hole' && kind !== 'dimension') return EMPTY
  const d = kind === 'dimension' ? DIMENSION.exec(text) : null
  if (d) return { ...EMPTY, prefix: d[1] ?? null, nominal: Number(d[2]), condition: orNull(d[3]) }
  const b = BORE.exec(text)
  return b ? { ...EMPTY, quantity: count(b[1]), prefix: 'Ø', nominal: Number(b[2]), condition: orNull(b[3]) } : EMPTY
}
