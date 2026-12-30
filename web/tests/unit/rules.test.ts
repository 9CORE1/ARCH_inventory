import { describe, expect, it } from 'vitest'
import { summarize } from '../../src/domain/summary'
import { evaluateAll } from '../../src/domain/evaluate'
import { DEFAULT_SETTINGS, parseSettings } from '../../src/domain/settings'
import { classifyPage, dominantRotation, paperName } from '../../src/inspect/classify'
import { checkFile, MAX_FILE_BYTES } from '../../src/inspect/fileCheck'
import { resupplyMessage } from '../../src/domain/messages'
import { evaluate } from '../../src/domain/evaluate'
import { page, record } from './fixtures'

describe('PDF 종류', () => {
  it('글자 → 스캔 → 선으로 바뀐 글자 순으로 판단한다', () => {
    expect(classifyPage({ chars: 200, imageCoverage: 1, paths: 900 })).toBe('text')
    expect(classifyPage({ chars: 3, imageCoverage: 0.9, paths: 0 })).toBe('scan')
    expect(classifyPage({ chars: 0, imageCoverage: 0.1, paths: 300 })).toBe('outlined')
    expect(classifyPage({ chars: 0, imageCoverage: 0, paths: 4 })).toBe('unknown')
  })
  it('글자 방향의 다수결로 회전을 정하고, 애매하면 판단하지 않는다', () => {
    expect(
      dominantRotation([
        { angle: 0, chars: 80 },
        { angle: -90, chars: 20 },
      ]),
    ).toBe(0)
    expect(
      dominantRotation([
        { angle: 90, chars: 80 },
        { angle: 0, chars: 20 },
      ]),
    ).toBe(270)
    expect(dominantRotation([{ angle: 180, chars: 50 }])).toBe(180)
    expect(
      dominantRotation([
        { angle: 0, chars: 50 },
        { angle: 90, chars: 50 },
      ]),
    ).toBeNull()
    expect(dominantRotation([{ angle: 0, chars: 4 }])).toBeNull()
  })
  it('용지 이름은 방향과 무관하고 비규격은 크기로 표시한다', () => {
    expect([paperName(594, 420), paperName(297, 420.4), paperName(500, 333), paperName(null, null)]).toEqual([
      'A2',
      'A3',
      '500×333mm',
      '알 수 없음',
    ])
  })
})

describe('파일 확인', () => {
  const bytes = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0))
  it('확장자가 아니라 내용으로 형식을 확인한다', () => {
    expect(checkFile(bytes('%PDF-1.7 ....'), 100)).toEqual({ ok: true, type: 'pdf' })
    expect(checkFile(bytes('\u0089PNG\r\n\u001a\n...'), 100)).toEqual({ ok: true, type: 'image' })
    expect(checkFile(Uint8Array.of(0xff, 0xd8, 0xff, 0xe0), 100)).toEqual({ ok: true, type: 'image' })
    expect(checkFile(bytes('<html>'), 100).ok).toBe(false)
  })
  it('빈 파일과 너무 큰 파일을 막는다', () => {
    expect(checkFile(new Uint8Array(), 0).ok).toBe(false)
    expect(checkFile(bytes('%PDF-'), MAX_FILE_BYTES + 1).ok).toBe(false)
  })
})

describe('설정', () => {
  it('올바른 값만 받아들인다', () => {
    expect(parseSettings({ ...DEFAULT_SETTINGS, warnDpi: 200 }).warnDpi).toBe(200)
    expect(() => parseSettings({ ...DEFAULT_SETTINGS, minDpi: 'abc' })).toThrow()
    expect(() => parseSettings({ ...DEFAULT_SETTINGS, minDpi: 300, warnDpi: 100 })).toThrow()
  })
})

describe('현황 집계와 재요청 문구', () => {
  const low = record({ id: 'b', name: 'b.pdf', sha256: 'b'.repeat(64), pages: [page({ kind: 'scan', dpi: 40 })] })
  const list = [record(), low, record({ id: 'q', sha256: 'c'.repeat(64), status: 'queued', pages: [] })]
  it('등급별 건수와 사유 순위를 센다(참고 사항은 제외)', () => {
    const s = summarize(list, evaluateAll(list, DEFAULT_SETTINGS))
    expect(s.counts).toEqual({ ready: 0, passed: 1, fix: 0, resupply: 1, duplicate: 0 })
    expect(s.queued).toBe(1)
    expect(s.reasons).toEqual([{ code: 'LOW_RES', count: 1 }])
  })
  it('재요청 문구에 파일명과 이유가 들어가고 동일품 판정 표현은 없다', () => {
    const t = resupplyMessage(low, evaluate(low, DEFAULT_SETTINGS, null))
    expect(t).toContain('b.pdf')
    expect(t).toContain('해상도')
    expect(t).not.toMatch(/동일품|합격/)
  })
})
