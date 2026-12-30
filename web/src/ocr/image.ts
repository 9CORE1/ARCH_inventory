export interface Gray {
  readonly data: Uint8Array
  readonly w: number
  readonly h: number
}
/** 픽셀 좌표 [왼쪽, 위, 오른쪽, 아래] */
export type Box = readonly [number, number, number, number]

/** 줄일 때는 면적 평균, 늘릴 때는 선형 보간 */
export function resize(src: Gray, w: number, h: number): Float32Array {
  const weights = (from: number, to: number) =>
    Array.from({ length: to }, (_, i): readonly (readonly [number, number])[] => {
      const scale = from / to
      if (scale <= 1) {
        const p = Math.min(from - 1, Math.max(0, (i + 0.5) * scale - 0.5)),
          a = Math.floor(p),
          b = Math.min(from - 1, a + 1)
        return [
          [a, 1 - (p - a)],
          [b, p - a],
        ]
      }
      const start = i * scale,
        end = Math.min(from, start + scale),
        out: (readonly [number, number])[] = []
      for (let k = Math.floor(start); k < end; k++)
        out.push([k, (Math.min(end, k + 1) - Math.max(start, k)) / (end - start)])
      return out
    })
  const cols = weights(src.w, w),
    rows = weights(src.h, h),
    mid = new Float32Array(w * src.h),
    out = new Float32Array(w * h)
  for (let x = 0; x < w; x++)
    for (const [k, f] of cols[x]!) for (let y = 0; y < src.h; y++) mid[y * w + x]! += src.data[y * src.w + k]! * f
  for (let y = 0; y < h; y++)
    for (const [k, f] of rows[y]!) for (let x = 0; x < w; x++) out[y * w + x]! += mid[k * w + x]! * f
  return out
}

export function crop(src: Gray, box: Box): Gray {
  const x0 = Math.max(0, Math.floor(box[0])),
    y0 = Math.max(0, Math.floor(box[1]))
  const w = Math.max(1, Math.min(src.w, Math.ceil(box[2])) - x0),
    h = Math.max(1, Math.min(src.h, Math.ceil(box[3])) - y0),
    data = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) data.set(src.data.subarray((y0 + y) * src.w + x0, (y0 + y) * src.w + x0 + w), y * w)
  return { data, w, h }
}

/** 시계 방향 90도 */
export const turnRight = ({ data, w, h }: Gray): Gray => ({
  w: h,
  h: w,
  data: Uint8Array.from({ length: w * h }, (_, i) => data[(h - 1 - (i % h)) * w + Math.floor(i / h)]!),
})

export interface Component {
  readonly box: Box
  readonly area: number
  /** 값의 평균 */ readonly mean: number
  /** 긴 방향 대비 두께. 곧은 획일수록 0에 가깝다 */ readonly thinness: number
  /** 가장 가까운 가로·세로축에서 벗어난 각도 */ readonly tiltDeg: number
}

/** 화소의 흩어진 정도(2차 모멘트)로 획의 두께 비율과 기울기를 구한다. */
function strokeShape(
  n: number,
  sx: number,
  sy: number,
  sxx: number,
  syy: number,
  sxy: number,
): { thinness: number; tiltDeg: number } {
  const a = sxx / n - (sx / n) ** 2 + 1 / 12,
    b = syy / n - (sy / n) ** 2 + 1 / 12,
    c = sxy / n - (sx * sy) / n / n
  const root = Math.hypot((a - b) / 2, c),
    mid = (a + b) / 2,
    angle = Math.abs(((Math.atan2(2 * c, a - b) / 2) * 180) / Math.PI)
  return { thinness: Math.sqrt(Math.max(0, mid - root) / (mid + root)), tiltDeg: Math.min(angle, 90 - angle) }
}

/** 8방향으로 이어진 덩어리 */
export function components(mask: Uint8Array, w: number, h: number, value?: Float32Array): Component[] {
  const seen = new Uint8Array(mask.length),
    stack = new Int32Array(mask.length),
    out: Component[] = []
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue
    let top = 0,
      area = 0,
      sum = 0,
      sx = 0,
      sy = 0,
      sxx = 0,
      syy = 0,
      sxy = 0,
      x0 = w,
      y0 = h,
      x1 = 0,
      y1 = 0
    stack[top++] = start
    seen[start] = 1
    while (top > 0) {
      const i = stack[--top]!,
        x = i % w,
        y = (i - x) / w
      sx += x
      sy += y
      sxx += x * x
      syy += y * y
      sxy += x * y
      area++
      sum += value ? value[i]! : 1
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
      for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++)
        for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
          const n = ny * w + nx
          if (mask[n] && !seen[n]) {
            seen[n] = 1
            stack[top++] = n
          }
        }
    }
    out.push({ box: [x0, y0, x1, y1], area, mean: sum / area, ...strokeShape(area, sx, sy, sxx, syy, sxy) })
  }
  return out
}
