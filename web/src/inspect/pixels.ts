import type { PixelMetrics, Rotation } from '../domain/types'

const WORK_EDGE = 1200,
  INK_LEVEL = 0.7,
  MAX_SKEW = 5,
  MIN_INK = 0.0005
const FRAME_ZONE = 0.15,
  FRAME_COVERAGE = 0.55
const CORNER_SIZE = 0.28,
  CORNER_INSET = 0.04,
  MIN_RUN = 24,
  CORNER_LEAD = 1.6
const MAX_POINTS = 40000,
  MIN_EDGES = 200

interface Gray {
  readonly data: Uint8Array
  readonly w: number
  readonly h: number
}
interface Points {
  readonly xs: Int32Array
  readonly ys: Int32Array
}

function histogram(data: Uint8Array): Uint32Array {
  const h = new Uint32Array(256)
  for (const v of data) h[v]!++
  return h
}
/** 가장 흔한 밝기를 종이 색으로 본다. */
const paperLevel = (h: Uint32Array): number => h.indexOf(h.reduce((a, b) => Math.max(a, b), 0))

/** 가는 선이 사라지지 않도록 칸마다 가장 어두운 값을 남기며 줄인다. */
function shrink({ data, w, h }: Gray): Gray {
  const f = Math.ceil(Math.max(w, h) / WORK_EDGE)
  if (f <= 1) return { data, w, h }
  const nw = Math.floor(w / f),
    nh = Math.floor(h / f),
    out = new Uint8Array(nw * nh).fill(255)
  for (let y = 0; y < nh * f; y++) {
    const row = Math.floor(y / f) * nw
    for (let x = 0; x < nw * f; x++) {
      const i = row + Math.floor(x / f),
        v = data[y * w + x]!
      if (v < out[i]!) out[i] = v
    }
  }
  return { data: out, w: nw, h: nh }
}

function inkPoints(ink: Uint8Array, w: number, count: number): Points {
  const xs = new Int32Array(count),
    ys = new Int32Array(count)
  for (let i = 0, n = 0; i < ink.length; i++)
    if (ink[i]) {
      xs[n] = i % w
      ys[n++] = Math.floor(i / w)
    }
  return { xs, ys }
}

function lineScore({ xs, ys }: Points, step: number, w: number, h: number, deg: number): number {
  const t = Math.tan((deg * Math.PI) / 180),
    pad = Math.ceil(w * Math.abs(t)),
    bins = new Float64Array(h + 2 * pad + 2)
  for (let i = 0; i < xs.length; i += step) bins[Math.round(ys[i]! - (xs[i]! - w / 2) * t) + pad]!++
  return bins.reduce((sum, v) => sum + v * v, 0)
}

/** 가로선이 가장 가지런해지는 각도 */
function findSkew(p: Points, w: number, h: number): number {
  const step = Math.max(1, Math.floor(p.xs.length / MAX_POINTS))
  const search = (center: number, range: number, by: number): number => {
    const n = Math.round(range / by),
      angles = Array.from({ length: 2 * n + 1 }, (_, i) => center + (i - n) * by)
    return angles.map(a => ({ a, s: lineScore(p, step, w, h, a) })).reduce((x, y) => (y.s > x.s ? y : x)).a
  }
  return Math.round(search(search(0, MAX_SKEW, 0.25), 0.25, 0.05) * 100) / 100
}

function hasLine(bins: Float64Array, from: number, to: number, length: number): boolean {
  for (let i = Math.max(1, from); i < Math.min(bins.length, to); i++)
    if (bins[i]! + bins[i - 1]! >= length * FRAME_COVERAGE) return true
  return false
}

function findFrame({ xs, ys }: Points, w: number, h: number, skew: number): PixelMetrics['frame'] {
  const t = Math.tan((skew * Math.PI) / 180),
    pad = Math.ceil(Math.max(w, h) * Math.abs(t)) + 2
  const rows = new Float64Array(h + 2 * pad),
    cols = new Float64Array(w + 2 * pad)
  for (let i = 0; i < xs.length; i++) {
    rows[Math.round(ys[i]! - (xs[i]! - w / 2) * t) + pad]!++
    cols[Math.round(xs[i]! + (ys[i]! - h / 2) * t) + pad]!++
  }
  const zoneH = h * FRAME_ZONE,
    zoneW = w * FRAME_ZONE
  return {
    top: hasLine(rows, 0, pad + zoneH, w),
    bottom: hasLine(rows, Math.floor(pad + h - zoneH), rows.length, w),
    left: hasLine(cols, 0, pad + zoneW, h),
    right: hasLine(cols, Math.floor(pad + w - zoneW), cols.length, h),
  }
}

/** 구석 영역에서 표처럼 길게 이어진 가로·세로선의 양 */
function ruledAmount(ink: Uint8Array, w: number, x0: number, y0: number, side: number): number {
  const scan = (at: (a: number, b: number) => number) => {
    let sum = 0
    for (let a = 0; a < side; a++)
      for (let b = 0, run = 0; b <= side; b++) {
        if (b < side && ink[at(a, b)]) {
          run++
          continue
        }
        if (run >= MIN_RUN) sum += run
        run = 0
      }
    return sum
  }
  return scan((a, b) => (y0 + a) * w + x0 + b) + scan((a, b) => (y0 + b) * w + x0 + a)
}

/** 표제란은 보통 오른쪽 아래에 있으므로, 표가 있는 구석으로 방향을 추정한다. */
function rotationByTitleBlock(ink: Uint8Array, w: number, h: number): Rotation | null {
  const side = Math.floor(Math.min(w, h) * CORNER_SIZE),
    dx = Math.floor(w * CORNER_INSET),
    dy = Math.floor(h * CORNER_INSET)
  const right = w - dx - side,
    bottom = h - dy - side
  const corners: readonly (readonly [Rotation, number])[] = [
    [0, ruledAmount(ink, w, right, bottom, side)],
    [270, ruledAmount(ink, w, dx, bottom, side)],
    [180, ruledAmount(ink, w, dx, dy, side)],
    [90, ruledAmount(ink, w, right, dy, side)],
  ]
  const [best, second] = [...corners].sort((a, b) => b[1] - a[1])
  return best![1] >= MIN_RUN * 8 && best![1] >= second![1] * CORNER_LEAD ? best![0] : null
}

/** 획 경계에서 밝기가 한 픽셀 만에 얼마나 바뀌는지(대비 대비 비율)의 중앙값 */
function findSharpness({ data, w }: Gray, hist: Uint32Array, paper: number): number | null {
  let dark = 0
  for (let n = 0; dark < 255 && (n += hist[dark]!) < data.length * 0.001; dark++);
  const contrast = paper - dark,
    level = paper - contrast / 2,
    slopes: number[] = []
  if (contrast < 20) return null
  for (let i = 4; i < data.length - 4; i++) {
    if (i % w < 4 || i % w > w - 5 || data[i]! >= level || data[i - 1]! < level) continue
    let max = 0
    for (let k = -3; k <= 2; k++) max = Math.max(max, data[i + k - 1]! - data[i + k]!)
    slopes.push(max / contrast)
  }
  if (slopes.length < MIN_EDGES) return null
  return Math.min(1, Float64Array.from(slopes).sort()[slopes.length >> 1]!)
}

export function measure(data: Uint8Array, w: number, h: number, withSharpness: boolean): PixelMetrics {
  if (w < 1 || h < 1 || data.length !== w * h) throw new Error('이미지 크기와 데이터 길이가 맞지 않습니다')
  const hist = histogram(data),
    paper = paperLevel(hist),
    small = shrink({ data, w, h })
  const ink = small.data.map(v => (v < paper * INK_LEVEL ? 1 : 0)),
    count = ink.reduce((n, v) => n + v, 0)
  const inkRatio = count / ink.length
  if (inkRatio < MIN_INK) {
    return {
      inkRatio,
      sharpness: null,
      skewDeg: 0,
      rotationByLayout: null,
      frame: { top: false, right: false, bottom: false, left: false },
    }
  }
  const points = inkPoints(ink, small.w, count),
    skewDeg = findSkew(points, small.w, small.h)
  return {
    inkRatio,
    skewDeg,
    frame: findFrame(points, small.w, small.h, skewDeg),
    rotationByLayout: rotationByTitleBlock(ink, small.w, small.h),
    sharpness: withSharpness ? findSharpness({ data, w, h }, hist, paper) : null,
  }
}
