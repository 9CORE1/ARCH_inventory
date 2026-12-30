import { describe, expect, it } from 'vitest'
import { evaluate, evaluateAll } from '../../src/domain/evaluate'
import { DEFAULT_SETTINGS } from '../../src/domain/settings'
import type { IssueCode } from '../../src/domain/types'
import { page, pixels, record } from './fixtures'

const run = (r = record(), dup: string | null = null) => evaluate(r, DEFAULT_SETTINGS, dup)
const codes = (r = record()): IssueCode[] => run(r).issues.map(i => i.code)

describe('등급 판정', () => {
  it('문제가 없으면 점검 통과', () => expect(run()).toMatchObject({ grade: 'passed', issues: [] }))

  it.each([
    ['encrypted', 'ENCRYPTED'],
    ['corrupt', 'CORRUPT'],
    ['unsupported', 'UNSUPPORTED'],
  ] as const)('열 수 없는 파일(%s)은 재요청이며 확인 처리할 수 없다', (openError, code) => {
    const r = record({
      openError,
      pages: [],
      pageCount: 0,
      acknowledged: [{ key: `${code}:0`, severity: 'reject', reason: 'x', at: '' }],
    })
    expect(run(r).grade).toBe('resupply')
    expect(run(r).issues[0]).toMatchObject({ code, canAcknowledge: false })
  })

  it('스캔 해상도: 거절 기준 미만은 재요청, 주의 기준 미만은 보완', () => {
    const at = (dpi: number) => run(record({ pages: [page({ kind: 'scan', dpi })] })).grade
    expect([at(40), at(DEFAULT_SETTINGS.minDpi), at(DEFAULT_SETTINGS.warnDpi)]).toEqual(['resupply', 'fix', 'passed'])
  })

  it('이미지 파일은 용지 크기를 모르므로 긴 변 픽셀로 본다', () => {
    const at = (longEdgePx: number) =>
      run(record({ pages: [page({ kind: 'image', longEdgePx, widthMm: null, heightMm: null })] })).grade
    expect([at(900), at(DEFAULT_SETTINGS.minLongEdgePx), at(3509)]).toEqual(['resupply', 'fix', 'passed'])
  })

  it('흐림·빈 페이지·테두리 일부 누락은 재요청', () => {
    expect(codes(record({ pages: [page({ kind: 'scan', dpi: 150, pixels: pixels({ sharpness: 0.01 }) })] }))).toContain(
      'BLUR',
    )
    expect(codes(record({ pages: [page({ pixels: pixels({ inkRatio: 0 }) })] }))).toEqual(['BLANK'])
    const cut = pixels({ frame: { top: true, right: false, bottom: true, left: true } })
    expect(run(record({ pages: [page({ pixels: cut })] }))).toMatchObject({
      grade: 'resupply',
      issues: [{ code: 'CROPPED' }],
    })
  })

  it('테두리가 전혀 없으면 양식 차이일 수 있어 참고로만 알린다', () => {
    const none = pixels({ frame: { top: false, right: false, bottom: false, left: false } })
    expect(run(record({ pages: [page({ pixels: none })] }))).toMatchObject({
      grade: 'passed',
      issues: [{ code: 'NO_FRAME', severity: 'info' }],
    })
  })

  it('회전은 글자 방향을 배치보다 우선하고, 사람이 바로잡으면 해소된다', () => {
    const p = page({ rotationByText: 270, pixels: pixels({ rotationByLayout: 90 }) })
    expect(run(record({ pages: [p] }))).toMatchObject({ grade: 'fix', issues: [{ code: 'ROTATED' }] })
    expect(run(record({ pages: [p], rotations: { '1': 270 } })).grade).toBe('passed')
    expect(run(record({ pages: [p], rotations: { '1': 90 } })).grade).toBe('fix')
  })

  it('방향을 판단할 수 없으면 회전 문제로 보지 않는다', () => {
    expect(
      codes(record({ pages: [page({ rotationByText: null, pixels: pixels({ rotationByLayout: null }) })] })),
    ).toEqual([])
  })

  it('잘렸거나 흐린 도면은 배치로 방향을 추정하지 않는다(글자 방향은 믿는다)', () => {
    const cut = pixels({ rotationByLayout: 180, frame: { top: true, right: true, bottom: false, left: true } })
    const blurred = pixels({ rotationByLayout: 90, sharpness: 0.1 })
    expect(codes(record({ pages: [page({ rotationByText: null, pixels: cut })] }))).toEqual(['CROPPED'])
    expect(codes(record({ pages: [page({ rotationByText: null, pixels: blurred })] }))).toEqual(['BLUR'])
    expect(codes(record({ pages: [page({ rotationByText: 180, pixels: cut })] }))).toEqual(['CROPPED', 'ROTATED'])
  })

  it('작은 기울기는 참고, 큰 기울기는 보완', () => {
    const at = (skewDeg: number) => run(record({ pages: [page({ pixels: pixels({ skewDeg }) })] }))
    expect(at(-1.2)).toMatchObject({ grade: 'passed', issues: [{ code: 'SKEW', severity: 'info' }] })
    expect(at(3.5).grade).toBe('fix')
  })

  it('확인 처리한 문제는 등급에서 빠지고 따로 남는다', () => {
    const r = record({
      pages: [page({ kind: 'scan', dpi: 90 })],
      acknowledged: [{ key: 'LOW_RES:1', severity: 'fix', reason: '글자 확인함', at: '' }],
    })
    expect(run(r).grade).toBe('passed')
    expect(run(r).acknowledged.map(i => i.code)).toEqual(['LOW_RES'])
  })

  it('점검하지 않은 페이지가 있으면 통과시키지 않는다', () => {
    expect(run(record({ pageCount: 40 }))).toMatchObject({ grade: 'fix', issues: [{ code: 'UNCHECKED_PAGES' }] })
  })
})

describe('중복', () => {
  const first = record({ id: '1', addedAt: '2026-12-29T00:00:00.000Z' })
  const second = record({ id: '2', addedAt: '2026-12-29T00:01:00.000Z' })
  it('같은 내용의 파일 중 나중 것만 중복이다', () => {
    const m = evaluateAll([second, first], DEFAULT_SETTINGS)
    expect([m.get('1')?.grade, m.get('2')?.grade, m.get('2')?.duplicateOf]).toEqual(['passed', 'duplicate', '1'])
  })
  it('원본을 지우면 중복이 풀린다', () =>
    expect(evaluateAll([second], DEFAULT_SETTINGS).get('2')?.grade).toBe('passed'))
  it('점검 전 도면은 결과에 넣지 않는다', () =>
    expect(evaluateAll([record({ status: 'queued', pages: [] })], DEFAULT_SETTINGS).size).toBe(0))
})
