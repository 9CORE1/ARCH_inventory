export interface Limits {
  readonly upper: number
  readonly lower: number
}

/** 치수 구간의 위 끝(mm). 구간은 '초과 ~ 이하'다. */
const SIZES = [3, 6, 10, 18, 30, 50, 80, 120, 180, 250, 315, 400, 500]
/** ISO 286-1 표준 공차(µm) */
const IT: Readonly<Record<string, readonly number[]>> = {
  5: [4, 5, 6, 8, 9, 11, 13, 15, 18, 20, 23, 25, 27],
  6: [6, 8, 9, 11, 13, 16, 19, 22, 25, 29, 32, 36, 40],
  7: [10, 12, 15, 18, 21, 25, 30, 35, 40, 46, 52, 57, 63],
  8: [14, 18, 22, 27, 33, 39, 46, 54, 63, 72, 81, 89, 97],
  9: [25, 30, 36, 43, 52, 62, 74, 87, 100, 115, 130, 140, 155],
  10: [40, 48, 58, 70, 84, 100, 120, 140, 160, 185, 210, 230, 250],
  11: [60, 75, 90, 110, 130, 160, 190, 220, 250, 290, 320, 360, 400],
}
/** 축의 위 허용차(µm). 구멍 D~H는 부호를 뒤집은 아래 허용차다. */
const UPPER: Readonly<Record<string, readonly number[]>> = {
  d: [-20, -30, -40, -50, -65, -80, -100, -120, -145, -170, -190, -210, -230],
  e: [-14, -20, -25, -32, -40, -50, -60, -72, -85, -100, -110, -125, -135],
  f: [-6, -10, -13, -16, -20, -25, -30, -36, -43, -50, -56, -62, -68],
  g: [-2, -4, -5, -6, -7, -9, -10, -12, -14, -15, -17, -18, -20],
  h: SIZES.map(() => 0),
}
/** 축의 아래 허용차(µm). k는 5~7급에만 맞는다. */
const LOWER: Readonly<Record<string, readonly number[]>> = {
  k: [0, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4, 5],
  m: [2, 4, 6, 7, 8, 9, 11, 13, 15, 17, 20, 21, 23],
  n: [4, 8, 10, 12, 15, 17, 20, 23, 27, 31, 34, 37, 40],
  p: [6, 12, 15, 18, 22, 26, 32, 37, 43, 50, 56, 62, 68],
}
const mm = (micro: number) => micro / 1000

function fitLimits(size: number, letter: string, grade: string): Limits | null {
  const i = SIZES.findIndex(s => size <= s),
    it = IT[grade]?.[i]
  if (size <= 0 || i < 0 || it === undefined) return null
  if (letter === 'js' || letter === 'JS') return { upper: mm(it / 2), lower: -mm(it / 2) }
  const es = UPPER[letter.toLowerCase()]?.[i]
  // 구멍 K·M·N·P는 등급마다 보정값이 달라 표 없이 계산하지 않는다.
  if (es !== undefined)
    return letter === letter.toLowerCase()
      ? { upper: mm(es), lower: mm(es - it) }
      : { upper: mm(it - es), lower: es === 0 ? 0 : mm(-es) }
  const ei = LOWER[letter]?.[i]
  return ei === undefined || (letter === 'k' && Number(grade) > 7) ? null : { upper: mm(ei + it), lower: mm(ei) }
}

const N = String.raw`\d*\.?\d+`,
  PAIR = new RegExp(String.raw`^([+-]\s*${N}|0)\s*[/ ]\s*([+-]\s*${N}|0)$`)
const value = (s: string) => Number(s.replace(/\s/g, ''))
/** 끼워맞춤 기호나 적힌 공차를 위·아래 허용차로 바꾼다. 한쪽만 적힌 공차(+0.10)는 다른 쪽을 단정할 수 없으므로 null */
export function limitsOf(size: number, condition: string): Limits | null {
  const text = condition.trim(),
    fit = /^(js|JS|[A-Za-z])(\d{1,2})$/.exec(text),
    both = new RegExp(`^±\\s*(${N})$`).exec(text),
    pair = PAIR.exec(text)
  if (fit) return fitLimits(size, fit[1]!, fit[2]!)
  if (both) return { upper: Number(both[1]), lower: -Number(both[1]) }
  if (!pair) return null
  const [a, b] = [value(pair[1]!), value(pair[2]!)]
  return a > b ? { upper: a, lower: b } : null
}

export type Grade = 'f' | 'm' | 'c' | 'v'
const GENERAL_SIZES = [3, 6, 30, 120, 400, 1000, 2000, 4000]
/** ISO 2768-1 길이 치수의 일반공차(±mm) */
const GENERAL: Readonly<Record<Grade, readonly (number | null)[]>> = {
  f: [0.05, 0.05, 0.1, 0.15, 0.2, 0.3, 0.5, null],
  m: [0.1, 0.1, 0.2, 0.3, 0.5, 0.8, 1.2, 2],
  c: [0.2, 0.3, 0.5, 0.8, 1.2, 2, 3, 4],
  v: [null, 0.5, 1, 1.5, 2.5, 4, 6, 8],
}
export const generalTolerance = (grade: Grade, size: number): number | null =>
  size < 0.5 ? null : (GENERAL[grade][GENERAL_SIZES.findIndex(s => size <= s)] ?? null)
/** 'ISO 2768-mK'처럼 적힌 등급 */
export const gradeIn = (text: string): Grade | null =>
  (/2768(?:-1)?\s*[-–]?\s*([fmcv])(?![a-z])/.exec(text)?.[1] as Grade | undefined) ?? null
