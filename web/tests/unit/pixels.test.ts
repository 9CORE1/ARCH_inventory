import { describe, expect, it } from 'vitest'
import { measure } from '../../src/inspect/pixels'

const W = 1200,
  H = 848
type Img = Uint8Array
const blank = (w = W, h = H): Img => new Uint8Array(w * h).fill(240)
const fill = (g: Img, w: number, x0: number, y0: number, x1: number, y1: number): void => {
  for (let y = y0; y < y1; y++) g.fill(20, y * w + x0, y * w + x1)
}
const box = (g: Img, w: number, x: number, y: number, bw: number, bh: number, t = 2): void => {
  fill(g, w, x, y, x + bw, y + t)
  fill(g, w, x, y + bh - t, x + bw, y + bh)
  fill(g, w, x, y, x + t, y + bh)
  fill(g, w, x + bw - t, y, x + bw, y + bh)
}
const sheet = (): Img => {
  const g = blank()
  box(g, W, 20, 20, W - 40, H - 40)
  box(g, W, 300, 200, 300, 250)
  for (let i = 0; i < 4; i++) {
    box(g, W, 850, 720 + i * 25, 100, 25)
    box(g, W, 950, 720 + i * 25, 230, 25)
  }
  return g
}
const turnCw = (g: Img, w: number, h: number): Img =>
  Uint8Array.from({ length: w * h }, (_, i) => g[(h - 1 - (i % h)) * w + Math.floor(i / h)]!)
const shear = (g: Img, deg: number): Img => {
  const t = Math.tan((deg * Math.PI) / 180)
  return Uint8Array.from({ length: W * H }, (_, i) => {
    const x = i % W,
      y = Math.floor(i / W),
      sy = Math.round(y - (x - W / 2) * t),
      sx = Math.round(x + (y - H / 2) * t)
    return sx < 0 || sy < 0 || sx >= W || sy >= H ? 240 : g[sy * W + sx]!
  })
}
const blurBy = (g: Img, r: number, stride: number): Img =>
  Uint8Array.from(g, (_, i) => {
    let s = 0
    for (let d = -r; d <= r; d++) s += g[Math.min(g.length - 1, Math.max(0, i + d * stride))]!
    return s / (2 * r + 1)
  })
const blur = (g: Img, r: number): Img => blurBy(blurBy(g, r, 1), r, W)
const all = { top: true, right: true, bottom: true, left: true }

describe('도면 이미지 측정', () => {
  it('정상 도면: 네 테두리, 기울기 0, 회전 없음', () => {
    const m = measure(sheet(), W, H, false)
    expect(m).toMatchObject({ frame: all, rotationByLayout: 0, sharpness: null })
    expect(Math.abs(m.skewDeg)).toBeLessThan(0.15)
  })
  it('빈 페이지는 잉크가 거의 없고 방향을 판단하지 않는다', () => {
    const m = measure(blank(), W, H, true)
    expect(m.inkRatio).toBe(0)
    expect(m.rotationByLayout).toBeNull()
    expect(m.skewDeg).toBe(0)
  })
  it.each([[1.2], [-2.5]])('기울기 %f도를 부호까지 찾고 테두리를 유지한다', deg => {
    const m = measure(shear(sheet(), deg), W, H, false)
    expect(Math.abs(m.skewDeg - deg)).toBeLessThan(0.25)
    expect(m.frame).toEqual(all)
  })
  it('시계 방향 90·180·270도 회전을 되돌릴 각도로 돌려준다', () => {
    const a = turnCw(sheet(), W, H),
      b = turnCw(a, H, W),
      c = turnCw(b, W, H)
    expect(
      [measure(a, H, W, false), measure(b, W, H, false), measure(c, H, W, false)].map(m => m.rotationByLayout),
    ).toEqual([270, 180, 90])
  })
  it('오른쪽이 잘리면 그쪽 테두리만 없다', () => {
    const w = 1000,
      g = blank(w),
      s = sheet()
    for (let y = 0; y < H; y++) g.set(s.subarray(y * W, y * W + w), y * w)
    expect(measure(g, w, H, false).frame).toEqual({ ...all, right: false })
  })
  it('흐린 이미지의 선명도가 확실히 낮다', () => {
    const a = measure(sheet(), W, H, true).sharpness!,
      b = measure(blur(sheet(), 4), W, H, true).sharpness!
    expect(a).toBeGreaterThan(0.6)
    expect(b).toBeLessThan(a / 2)
  })
  it('크기가 맞지 않으면 오류', () => expect(() => measure(new Uint8Array(5), 10, 10, false)).toThrow())
})
