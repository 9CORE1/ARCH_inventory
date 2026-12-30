import { describe, expect, it } from 'vitest'
import { evaluate, evaluateAll } from '../../src/domain/evaluate'
import { rotateBox, unrotateBox, unskewBox } from '../../src/domain/geometry'
import {
  addItem,
  buildReading,
  confirmItem,
  ignoreItem,
  mustConfirm,
  reopenItem,
  type RawText,
} from '../../src/domain/reading'
import { nextOf, reviewGroups } from '../../src/domain/review'
import { parseRecord } from '../../src/domain/schema'
import { DEFAULT_SETTINGS } from '../../src/domain/settings'
import type { Bbox, DrawingRecord, Reading } from '../../src/domain/types'
import { mergeRuns } from '../../src/inspect/textRuns'
import { record } from './fixtures'

const at = (text: string, x: number, y: number, o: Partial<RawText> = {}): RawText => ({
  page: 1,
  text,
  upright: [x, y, x + text.length * 0.008, y + 0.012],
  turn: 0,
  confidence: 0.99,
  incomplete: false,
  source: 'ocr',
  ...o,
})
const title = [
  at('품명', 0.66, 0.95),
  at('플랜지 허브', 0.72, 0.95),
  at('도번', 0.83, 0.95),
  at('A-1007', 0.88, 0.95),
  at('재질', 0.66, 0.92),
  at('S45C', 0.72, 0.92),
  at('단위', 0.66, 0.89),
  at('mm', 0.72, 0.89),
  at('개정', 0.83, 0.89),
  at('0', 0.88, 0.89),
]
const same = (b: Bbox) => b
const build = (
  texts: readonly RawText[] = [...title, at('0120', 0.3, 0.3), at('6-Ø14', 0.4, 0.3)],
  unread: { page: number; upright: Bbox }[] = [],
) =>
  buildReading(texts, {
    unread,
    hidden: 0,
    pages: [{ page: 1, rotation: 0 }],
    toPage: same,
    engine: 'test',
    readAt: 't',
  })
const byKind = (r: Reading, k: string) => r.items.filter(i => i.kind === k).map(i => i.text)
const confirmAll = (r: Reading) => r.items.reduce((acc, i) => confirmItem(acc, i.id, i.text, i.kind), r)
const drawing = (reading: Reading, o: Partial<DrawingRecord> = {}) =>
  record({ name: 'A-1007 플랜지.pdf', reading, ...o })
const run = (r: DrawingRecord) => evaluate(r, DEFAULT_SETTINGS, null)

describe('표제란', () => {
  it('이름 칸 오른쪽의 값을 연결하고 이름 칸은 목록에서 뺀다', () => {
    const r = build()
    expect([
      byKind(r, 'drawingNo'),
      byKind(r, 'name'),
      byKind(r, 'material'),
      byKind(r, 'unit'),
      byKind(r, 'revision'),
    ]).toEqual([['A-1007'], ['플랜지 허브'], ['S45C'], ['mm'], ['0']])
    expect(r.items.some(i => ['도번', '품명'].includes(i.text))).toBe(false)
  })
  it('영문 양식, 한 글자 오독, 아래쪽 값, 한 칸에 같이 적힌 값', () => {
    const r = build([
      at('DHG NO.', 0.7, 0.95),
      at('BH301581013', 0.8, 0.95),
      at('MATERIAL', 0.7, 0.9),
      at('SUS316L', 0.7, 0.918),
      at('UNT: mm', 0.7, 0.86),
    ])
    expect([byKind(r, 'drawingNo'), byKind(r, 'material'), byKind(r, 'unit')]).toEqual([
      ['BH301581013'],
      ['SUS316L'],
      ['mm'],
    ])
  })
  it('한 글자 값이 세로 글자로 판단돼도 연결한다', () =>
    expect(byKind(build([at('REV.', 0.7, 0.9), at('0', 0.76, 0.9, { turn: 90 })]), 'revision')).toEqual(['0']))
  it('도번은 Ø 보정을 하지 않고, 치수는 보정하면서 AI 원문을 남긴다', () => {
    const r = build([at('도번', 0.8, 0.9), at('0120', 0.86, 0.9), at('0120', 0.2, 0.2)])
    expect(byKind(r, 'drawingNo')).toEqual(['0120'])
    expect(r.items.find(i => i.kind === 'dimension')).toMatchObject({ text: 'Ø120', raw: '0120', corrected: true })
  })
  it('칸은 있는데 값이 비면 읽지 못한 것으로 구분한다', () => {
    const r = drawing(build([...title.filter(t => t.text !== 'S45C')]))
    expect(run(r).issues.find(i => i.code === 'NO_MATERIAL')?.detail).toContain('칸은 찾았지만')
    expect(run(drawing(build([at('Ø10', 0.2, 0.2)]))).issues.find(i => i.code === 'NO_MATERIAL')?.detail).toContain(
      '찾지 못했습니다',
    )
  })
})

describe('완료 조건', () => {
  it('핵심 값을 모두 확정해야 의뢰 가능이고, 신뢰도가 높아도 자동으로 확정하지 않는다', () => {
    const r = build()
    expect(run(drawing(r))).toMatchObject({ grade: 'passed', pending: 5, issues: [] })
    const core = r.items.filter(i => ['drawingNo', 'material', 'unit', 'dimension', 'hole'].includes(i.kind))
    const done = core.reduce((acc, i) => confirmItem(acc, i.id, i.text, i.kind), r)
    expect(run(drawing(done))).toMatchObject({ grade: 'ready', pending: 0 })
    expect(run(drawing(reopenItem(done, core[0]!.id))).grade).toBe('passed')
  })
  it('판독 전에는 의뢰 가능이 아니다', () => expect(run(record()).grade).toBe('passed'))
  it('읽지 못한 글자는 값을 넣거나 제외해야 한다', () => {
    const r = confirmAll(build(undefined, [])),
      withUnread = build(undefined, [{ page: 1, upright: [0.5, 0.5, 0.51, 0.51] }]),
      id = withUnread.items.find(i => i.kind === 'unread')!.id
    expect(run(drawing(r)).grade).toBe('ready')
    const rest = withUnread.items
      .filter(i => i.id !== id)
      .reduce((acc, i) => confirmItem(acc, i.id, i.text, i.kind), withUnread)
    expect(run(drawing(rest)).pending).toBe(1)
    expect(run(drawing(ignoreItem(rest, id))).grade).toBe('ready')
    expect(confirmItem(rest, id, '9', 'dimension').items.find(i => i.id === id)).toMatchObject({
      text: '9',
      status: 'confirmed',
    })
  })
  it('종류를 알 수 없어도 숫자가 있으면 깨진 치수일 수 있으므로 반드시 확인한다', () => {
    const r = build([
      at('062 67', 0.2, 0.2),
      at('2026.12.29', 0.2, 0.3),
      at('SCALE 1:2', 0.2, 0.4),
      at('비고', 0.2, 0.5),
    ])
    expect(r.items.filter(mustConfirm).map(i => i.text)).toEqual(['Ø62 67'])
  })
  it('빈 값은 확정할 수 없다', () => expect(() => confirmItem(build(), build().items[0]!.id, '  ', 'name')).toThrow())
  it('필수 값을 제외하면 누락으로 드러난다', () => {
    const r = confirmAll(build()),
      id = r.items.find(i => i.kind === 'material')!.id
    expect(run(drawing(ignoreItem(r, id)))).toMatchObject({ grade: 'fix', issues: [{ code: 'NO_MATERIAL' }] })
  })
  it('사람이 추가한 값은 바로 확정이며 누락을 해소한다', () => {
    const r = confirmAll(build(title.filter(t => !['재질', 'S45C'].includes(t.text)).concat(at('Ø10', 0.2, 0.2))))
    expect(run(drawing(r)).grade).toBe('fix')
    const next = addItem(r, { page: 1, bbox: [0.1, 0.1, 0.2, 0.2], text: ' S45C ', kind: 'material' })
    expect(next.items.at(-1)).toMatchObject({ text: 'S45C', source: 'human', raw: null, status: 'confirmed' })
    expect(run(drawing(next)).grade).toBe('ready')
  })
  it('단위 필수 여부는 설정을 따른다', () => {
    const r = drawing(
      confirmAll(build(title.filter(t => !['단위', 'mm'].includes(t.text)).concat(at('Ø10', 0.2, 0.2)))),
    )
    expect(run(r).issues.map(i => i.code)).toEqual(['NO_UNIT'])
    expect(evaluate(r, { ...DEFAULT_SETTINGS, requireUnit: false }, null).grade).toBe('ready')
  })
  it('판독 실패는 확인 처리로 넘길 수 없다', () =>
    expect(run(drawing({ ...build([]), status: 'failed' })).issues[0]).toMatchObject({
      code: 'READ_FAILED',
      canAcknowledge: false,
    }))
})

describe('확인 순서', () => {
  it('읽지 못한 글자, 누락 의심, 보정한 값, 낮은 신뢰도 순으로 보여 준다', () => {
    const r = build(
      [
        at('Ø10', 0.1, 0.1),
        at('Ø11', 0.1, 0.2, { confidence: 0.6 }),
        at('012', 0.1, 0.3),
        at('Ø13', 0.1, 0.4, { incomplete: true }),
        at('비고', 0.1, 0.5),
      ],
      [{ page: 1, upright: [0.5, 0.5, 0.6, 0.6] }],
    )
    const g = reviewGroups(r)
    expect(g.pending.map(i => i.text)).toEqual(['', 'Ø13', 'Ø12', 'Ø11', 'Ø10'])
    expect(g.optional.map(i => i.text)).toEqual(['비고'])
  })
  it('처리한 뒤 다음 값으로, 끝이면 남은 처음 값으로 간다', () => {
    const p = reviewGroups(build([at('1', 0.1, 0.1), at('2', 0.1, 0.2), at('3', 0.1, 0.3)])).pending,
      [a, b, c] = p.map(i => i.id)
    expect([nextOf(p, a!), nextOf(p, c!), nextOf([p[1]!], b!)]).toEqual([b, a, null])
  })
})

describe('모순 검사', () => {
  const named = (name: string, no: string) =>
    run(
      drawing(build([...title.filter(t => t.text !== 'A-1007'), at(no, 0.88, 0.95), at('Ø10', 0.2, 0.2)]), { name }),
    ).issues.map(i => i.code)
  it('파일명과 도번: 구분 기호와 뒤에 붙은 번호는 무시한다', () => {
    expect(named('도면_A1280349761.pdf', 'A12-803497-6')).toEqual([])
    expect(named('BH311581423.pdf', 'BH311726385')).toEqual(['NAME_MISMATCH'])
    expect(named('스캔_001.pdf', 'A-1007')).toEqual([])
  })
  it('같은 도번·개정인데 내용이 다르면 나중 도면에 알린다', () => {
    const a = drawing(build(), { id: '1' }),
      b = drawing(build(), { id: '2', sha256: 'b'.repeat(64), addedAt: '2026-12-30T00:00:00.000Z' }),
      m = evaluateAll([b, a], DEFAULT_SETTINGS)
    expect(m.get('1')!.issues).toEqual([])
    expect(m.get('2')!.issues.map(i => i.code)).toEqual(['DUP_REVISION'])
  })
})

describe('좌표', () => {
  const b: Bbox = [0.1, 0.2, 0.3, 0.25],
    close = (x: Bbox, y: Bbox) => x.forEach((v, i) => expect(v).toBeCloseTo(y[i]!, 6))
  it('시계 방향 90도: 왼쪽 위가 오른쪽 위로 간다', () => close(rotateBox(b, 90), [0.75, 0.1, 0.8, 0.3]))
  it.each([0, 90, 180, 270] as const)('%d도 회전은 되돌리면 같다', r => close(unrotateBox(rotateBox(b, r), r), b))
  it('기울기 보정 전 위치로 되돌린다', () => {
    const p = unskewBox([0.9, 0.5, 0.9, 0.5], 1.2, 2, 1)
    expect(p[1]).toBeGreaterThan(0.5)
    expect(p[0]).toBeCloseTo(0.9, 3)
    close(unskewBox(b, 0, 2, 1), b)
  })
})

describe('PDF 글자 묶기', () => {
  const run1 = (text: string, x: number, o = {}) => ({
    text,
    x,
    y: 100,
    width: text.length * 5,
    height: 10,
    angle: 0,
    ...o,
  })
  it('쪼개진 글자는 잇고, 떨어진 칸과 다른 줄은 나눈다', () => {
    expect(
      mergeRuns([
        run1('Ø', 0),
        run1('12', 5),
        run1('0', 15),
        run1('H7', 23),
        run1('S45C', 90),
        run1('R2', 26, { y: 130 }),
      ]).map(r => r.text),
    ).toEqual(['Ø120 H7', 'S45C', 'R2'])
  })
  it('세로 글자도 읽는 방향으로 잇는다', () => {
    const v = (text: string, y: number) => ({ text, x: 50, y, width: 5, height: 10, angle: -90 })
    expect(mergeRuns([v('2', 95), v('1', 100)])).toMatchObject([{ text: '12', angle: -90, width: 10 }])
  })
})

it('판독값도 백업 형식을 통과하고, 예전 자료에는 없어도 된다', () => {
  expect(parseRecord(drawing(build())).reading?.items).toHaveLength(7)
  expect(parseRecord(record()).reading).toBeUndefined()
  const bad = build()
  expect(() => parseRecord(drawing({ ...bad, items: [{ ...bad.items[0]!, bbox: [0, 0, 9, 1] }] }))).toThrow()
})
