import type { Bbox, Rotation } from './types'

/** 시계 방향으로 돌린 화면에서의 위치. 좌표는 0~1 비율 */
export function rotateBox([x0, y0, x1, y1]: Bbox, rotation: Rotation): Bbox {
  if (rotation === 90) return [1 - y1, x0, 1 - y0, x1]
  if (rotation === 180) return [1 - x1, 1 - y1, 1 - x0, 1 - y0]
  return rotation === 270 ? [y0, 1 - x1, y1, 1 - x0] : [x0, y0, x1, y1]
}
export const unrotateBox = (b: Bbox, rotation: Rotation): Bbox => rotateBox(b, ((360 - rotation) % 360) as Rotation)

const clamp = (v: number) => Math.min(1, Math.max(0, v))
export const clampBox = ([x0, y0, x1, y1]: Bbox): Bbox => [clamp(x0), clamp(y0), clamp(x1), clamp(y1)]

/** 기울기를 바로잡은 그림의 위치를 원래 그림의 위치로 되돌린다. skewDeg는 시계 방향이 양수 */
export function unskewBox([x0, y0, x1, y1]: Bbox, skewDeg: number, w: number, h: number): Bbox {
  const a = (skewDeg * Math.PI) / 180,
    cos = Math.cos(a),
    sin = Math.sin(a)
  const points = [
      [x0, y0],
      [x1, y0],
      [x0, y1],
      [x1, y1],
    ].map(([x, y]) => {
      const dx = (x! - 0.5) * w,
        dy = (y! - 0.5) * h
      return [0.5 + (dx * cos - dy * sin) / w, 0.5 + (dx * sin + dy * cos) / h] as const
    }),
    xs = points.map(p => p[0]),
    ys = points.map(p => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}
