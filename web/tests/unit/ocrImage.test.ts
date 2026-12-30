import { describe, expect, it } from 'vitest'
import { components, crop, resize, turnRight, type Box, type Gray } from '../../src/ocr/image'
import { checkGlyphs } from '../../src/ocr/missed'

const gray = (rows: number[][]): Gray => ({ data: Uint8Array.from(rows.flat()), w: rows[0]!.length, h: rows.length })
/** 흰 바탕에 선분을 두께만큼 그린다. */
function sheet(lines: readonly (readonly [number, number, number, number])[], w = 400, h = 200, t = 2): Gray {
  const data = new Uint8Array(w * h).fill(255)
  for (const [x0, y0, x1, y1] of lines)
    for (let s = 0; s <= 100; s++)
      for (let dy = 0; dy < t; dy++)
        for (let dx = 0; dx < t; dx++)
          data[(Math.round(y0 + ((y1 - y0) * s) / 100) + dy) * w + Math.round(x0 + ((x1 - x0) * s) / 100) + dx] = 0
  return { data, w, h }
}
/** 네모 모양의 '글자' */
const glyph = (x: number, y: number) =>
  [
    [x, y, x + 10, y],
    [x + 10, y, x + 10, y + 18],
    [x + 10, y + 18, x, y + 18],
    [x, y + 18, x, y],
  ] as const

describe('그림 처리', () => {
  it('시계 방향 90도', () => {
    const r = turnRight(
      gray([
        [1, 2, 3],
        [4, 5, 6],
      ]),
    )
    expect([r.w, r.h, [...r.data]]).toEqual([2, 3, [4, 1, 5, 2, 6, 3]])
  })
  it('범위를 넘는 상자는 그림 안으로 자른다', () =>
    expect(
      crop(
        gray([
          [1, 2],
          [3, 4],
        ]),
        [-5, 1, 9, 9],
      ),
    ).toMatchObject({ w: 2, h: 1 }))
  it('줄일 때 평균을 낸다', () =>
    expect([
      ...resize(
        gray([
          [0, 100],
          [100, 200],
        ]),
        1,
        1,
      ),
    ]).toEqual([100]))
  it('대각선으로 닿은 덩어리는 하나로 본다', () =>
    expect(components(Uint8Array.from([1, 0, 0, 1]), 2, 2)).toHaveLength(1))
})

describe('검출 모델이 놓친 글자 찾기', () => {
  const found: Box = [20, 20, 60, 55] // 다른 글자의 줄 높이로 크기를 가늠한다.
  it('떨어진 글자는 알리고, 비스듬한 파선 조각은 알리지 않는다', () => {
    const r = checkGlyphs(sheet([...glyph(30, 28), ...glyph(200, 100), [300, 100, 317, 109]]), [found])
    expect(r.missed).toHaveLength(1)
    expect(r.missed[0]![0]).toBeGreaterThan(180)
    expect(r.missed[0]![2]).toBeLessThan(230)
  })
  it('숫자 1일 수 있는 똑바른 획은 남긴다', () =>
    expect(
      checkGlyphs(
        sheet([
          [204, 100, 204, 118],
          [204, 100, 199, 104],
        ]),
        [found],
      ).missed,
    ).toHaveLength(1))
  it('상자 바로 옆에 남은 글자까지 넓힌다', () => {
    const r = checkGlyphs(sheet([...glyph(14, 28), ...glyph(30, 28), ...glyph(46, 28)]), [[8, 20, 42, 55]])
    expect(r.boxes[0]!.box[2]).toBeGreaterThan(56)
    expect(r.boxes[0]!.glyphs).toBe(3)
    expect(r.missed).toEqual([])
  })
  it('찾은 글자가 없으면 크기를 알 수 없어 찾지 않는다', () =>
    expect(checkGlyphs(sheet([]), [])).toEqual({ boxes: [], missed: [], hidden: 0 }))
})
