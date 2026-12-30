import { components, resize, type Box, type Component, type Gray } from './image'

// 줄이면 글자가 치수선에 붙으므로 가능한 한 원본 해상도에서 찾는다.
const WORK_EDGE = 4000,
  INK = 0.62,
  MAX_FOUND = 40,
  JOIN_GAP = 0.55,
  GLYPH_RATIO = 0.52,
  KNOWN_MARGIN = 0.5
/** 비스듬하고 곧은 획은 글자가 아니라 파선·해칭 조각이다. 똑바로 선 획은 숫자 1일 수 있다. */
const MAX_LINE_THINNESS = 0.16,
  MIN_LINE_TILT = 6
const isDash = (c: Component) => c.thinness < MAX_LINE_THINNESS && c.tiltDeg > MIN_LINE_TILT
const overlaps = (a: Box, b: Box) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]
const grow = (b: Box, dx: number, dy = dx): Box => [b[0] - dx, b[1] - dy, b[2] + dx, b[3] + dy]
const union = (a: Box, b: Box): Box => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
]
const median = (v: readonly number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]
const scaleBox = (b: Box, f: number): Box => [b[0] * f, b[1] * f, b[2] * f, b[3] * f]
/** b가 a의 줄 안에 들어오는 비율(세로 글자는 가로 방향으로 본다) */
const inLine = (a: Box, b: Box, axis: 0 | 1) =>
  (Math.min(a[axis + 2]!, b[axis + 2]!) - Math.max(a[axis]!, b[axis]!)) / Math.max(1, b[axis + 2]! - b[axis]!)

export interface TextBox {
  readonly box: Box
  /** 상자 안에서 센 글자 덩어리 수 */ readonly glyphs: number
  /** 글자에 딱 맞춘 상자 */ readonly tight: Box
}
export interface GlyphCheck {
  /** 옆에 남은 글자까지 넓힌 상자 */ readonly boxes: readonly TextBox[]
  /** 어느 상자에도 속하지 않은 짧은 글자 후보 */ readonly missed: readonly Box[]
  /** 너무 많아 뺀 후보 수 */ readonly hidden: number
}

function findGlyphs(img: Gray, w: number, h: number, size: number): Box[] {
  const small = w === img.w && h === img.h ? img.data : resize(img, w, h),
    counts = new Uint32Array(256)
  for (const v of small) counts[Math.min(255, Math.round(v))]!++
  const paper = counts.indexOf(counts.reduce((a, b) => Math.max(a, b), 0))
  return components(
    Uint8Array.from(small, v => (v < paper * INK ? 1 : 0)),
    w,
    h,
  )
    .filter(c => {
      const {
        box: [x0, y0, x1, y1],
        area,
      } = c
      const bw = x1 - x0 + 1,
        bh = y1 - y0 + 1,
        long = Math.max(bw, bh),
        short = Math.min(bw, bh)
      return long >= size * 0.65 && long <= size * 1.5 && short >= size * 0.12 && area >= long * 1.2 && !isDash(c)
    })
    .map(c => c.box)
}

/** 넓힌 자리가 또 다른 글자와 닿을 수 있으므로 더 붙을 것이 없을 때까지 되풀이한다. */
function extend(box: Box, glyphs: readonly Box[], size: number): Box {
  const vertical = box[3] - box[1] > 1.2 * (box[2] - box[0]),
    axis = vertical ? 0 : 1,
    reach = size * JOIN_GAP
  const zone = vertical ? grow(box, 0, reach) : grow(box, reach, 0)
  const next = glyphs
    .filter(g => overlaps(zone, g) && inLine(box, g, axis) > 0.75)
    .reduce((b, g) => union(b, grow(g, size * 0.15)), box)
  // 줄 방향으로만 넓힌다.
  const kept: Box = vertical ? [box[0], next[1], box[2], next[3]] : [next[0], box[1], next[2], box[3]]
  return kept.every((v, i) => Math.abs(v - box[i]!) < 0.5) ? box : extend(kept, glyphs, size)
}

const areaOf = (b: Box) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1])
const shared = (a: Box, b: Box) =>
  areaOf([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])])
/** 넓히다가 같은 글자를 두 번 담게 된 상자를 없앤다. */
const withoutCovered = (boxes: readonly Box[]): readonly Box[] =>
  [...boxes]
    .sort((a, b) => areaOf(b) - areaOf(a))
    .reduce<readonly Box[]>((kept, b) => (kept.some(k => shared(k, b) > areaOf(b) * 0.6) ? kept : [...kept, b]), [])

/** 이미 읽은 글자들이 상자를 얼마나 덮는지. 검출 상자는 글자보다 크므로 글자 쪽에 여백을 준다. */
export const coveredShare = (b: Box, known: readonly Box[]) =>
  known.reduce((n, k) => n + shared(grow(k, KNOWN_MARGIN * Math.min(k[2] - k[0], k[3] - k[1])), b), 0) /
  Math.max(1, areaOf(b))

/** 검출 모델이 자르거나 놓친 글자를, 주변 글자와 크기가 비슷한 덩어리로 찾는다. */
export function checkGlyphs(img: Gray, found: readonly Box[], known: readonly Box[] = []): GlyphCheck {
  const scale = Math.min(1, WORK_EDGE / Math.max(img.w, img.h)),
    w = Math.round(img.w * scale),
    h = Math.round(img.h * scale)
  const boxes = found.map(b => scaleBox(b, scale)),
    read = known.map(b => scaleBox(b, scale)),
    line = median([...boxes, ...read].map(b => Math.min(b[2] - b[0], b[3] - b[1])))
  if (line === undefined) return { boxes: [], missed: [], hidden: 0 }
  const size = line * GLYPH_RATIO,
    glyphs = findGlyphs(img, w, h, size).filter(g => !read.some(b => overlaps(b, g))),
    extended = withoutCovered(boxes.map(b => extend(b, glyphs, size)))
  const groups = glyphs
    .filter(g => !extended.some(b => overlaps(b, g)))
    .reduce<readonly Box[]>((all, g) => {
      const near = all.filter(a => overlaps(grow(a, size * 0.45), g))
      return [...all.filter(a => !near.includes(a)), near.reduce(union, g)]
    }, [])
  const missed = groups.filter(b => {
    const short = Math.min(b[2] - b[0], b[3] - b[1])
    return short >= size * 0.3 && short <= size * 1.7
  })
  return {
    boxes: extended.map(b => {
      const inside = glyphs.filter(
        g => shared(b, g) > areaOf(g) * 0.5 && inLine(b, g, b[3] - b[1] > 1.2 * (b[2] - b[0]) ? 0 : 1) > 0.75,
      )
      return {
        box: scaleBox(b, 1 / scale),
        glyphs: inside.length,
        tight: scaleBox(grow(inside.length ? inside.reduce(union) : b, size * 0.2), 1 / scale),
      }
    }),
    hidden: Math.max(0, missed.length - MAX_FOUND),
    missed: missed.slice(0, MAX_FOUND).map(b => scaleBox(grow(b, size * 0.3), 1 / scale)),
  }
}
