import { describe, expect, it } from 'vitest'
import { parseText } from '../../src/domain/parse'

const kind = (s: string) => parseText(s).kind,
  value = (s: string) => parseText(s).text

describe('도면 표기 해석', () => {
  it.each([
    ['6-Ø14', 'hole'],
    ['8xØ7', 'hole'],
    ['4 × ⌀9 THRU', 'hole'],
    ['M20x1.5', 'thread'],
    ['M12×1.25-6H', 'thread'],
    ['4-M6', 'thread'],
    ['Ø120', 'dimension'],
    ['Ø40 H7', 'dimension'],
    ['Ø55 +0.03 0', 'dimension'],
    ['110 ±0.05', 'dimension'],
    ['14', 'dimension'],
    ['R2', 'dimension'],
    ['t10', 'dimension'],
    ['PCD 95', 'dimension'],
    ['P.C.D 95', 'dimension'],
    ['40x12', 'dimension'],
    ['1.5x45°', 'dimension'],
    ['120°', 'dimension'],
    ['S 22 0 -0.33', 'dimension'],
    ['S45C', 'material'],
    ['SCM440', 'material'],
    ['SUS316L', 'material'],
    ['AL6061-T6', 'material'],
    ['SS400', 'material'],
    ['GC250', 'material'],
    ['Ra 3.2', 'roughness'],
    ['1:1', 'other'],
    ['A-1007', 'other'],
    ['BH301581013', 'other'],
    ['2026.12.29', 'other'],
    ['NOTE', 'other'],
    ['1. SHARP EDGES TO BE REMOVED', 'note'],
    ['2. 일반공차는 KS B ISO 2768-m 적용', 'note'],
  ])('%s → %s', (s, k) => expect(kind(s)).toBe(k))

  it('맨 앞 0은 Ø를 잘못 읽은 것으로 보고 바로잡되, 바로잡았음을 남긴다', () => {
    expect(['0120', '6-014', '040 H7', ',035', 'O45 h6'].map(value)).toEqual([
      'Ø120',
      '6-Ø14',
      'Ø40 H7',
      'Ø35',
      'Ø45 h6',
    ])
    expect(parseText('0120').corrected).toBe(true)
    expect(parseText('Ø120').corrected).toBe(false)
  })
  it('소수, 0, 날짜, 도번은 바꾸지 않는다', () => {
    expect(['0.5', '0', '2026.01.05', 'BH301581013', 'DK-0423'].map(value)).toEqual([
      '0.5',
      '0',
      '2026.01.05',
      'BH301581013',
      'DK-0423',
    ])
  })
  it('치수선 끝이 문장부호로 읽힌 것을 뺀다', () =>
    expect([',t10,', '_26', "14'"].map(value)).toEqual(['t10', '26', '14']))
  it('띄어쓰기가 사라져도 공차를 알아본다', () =>
    expect(['Ø55+0.030', 'Ø40H7', '110±0.05'].map(kind)).toEqual(['dimension', 'dimension', 'dimension']))
  it('빈 글자는 기타', () => expect(parseText('  ')).toEqual({ kind: 'other', text: '', corrected: false }))
})
