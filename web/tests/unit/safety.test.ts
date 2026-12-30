import { describe, expect, it } from 'vitest'
import { acknowledge, saveReading } from '../../src/domain/changes'
import { evaluate } from '../../src/domain/evaluate'
import { buildReading, confirmItem, mustConfirm, type RawText } from '../../src/domain/reading'
import { DEFAULT_SETTINGS } from '../../src/domain/settings'
import type { DrawingRecord, Reading } from '../../src/domain/types'
import { readImage, type OcrModels } from '../../src/ocr/engine'
import { coveredShare } from '../../src/ocr/missed'
import { page, record } from './fixtures'

const raw = (text: string, n: number, p = 1): RawText => ({
  page: p,
  text,
  upright: [0.1, 0.05 * n, 0.3, 0.05 * n + 0.01],
  turn: 0,
  confidence: 0.99,
  incomplete: false,
  source: 'ocr',
})
const build = (texts: RawText[], o: Partial<Parameters<typeof buildReading>[1]> = {}) =>
  buildReading(texts, {
    unread: [],
    hidden: 0,
    pages: [{ page: 1, rotation: 0 }],
    toPage: b => b,
    engine: 'e',
    readAt: 't',
    ...o,
  })
const BASE = ['도번: A-1007', '재질: S45C', '단위: mm', 'Ø10'].map((t, i) => raw(t, i + 1))
const confirmed = (r: Reading) =>
  r.items.reduce((acc, i) => (i.kind === 'unread' ? acc : confirmItem(acc, i.id, i.text, i.kind)), r)
const run = (o: Partial<DrawingRecord>) => evaluate(record({ name: 'A-1007.pdf', ...o }), DEFAULT_SETTINGS, null)
const codes = (o: Partial<DrawingRecord>) => run(o).issues.map(i => i.code)

describe('확인 없이 넘어가면 안 되는 표기', () => {
  it.each([
    'Ø25 H7 +0.021 0',
    'Ø120 H7 (+0.035/0)',
    '100 ±0.05 (2개소)',
    '12.5 (4 PLACES)',
    '6-Ø14 EQ SP ON PCD 95',
    "4-Ø9 C'BORE Ø14 DP 8.6",
    'Ø12 H7 깊이 20 관통',
    '4-M10 THRU ALL',
    'M10x1.5 THRU ALL',
    '키홈 폭 8 깊이 4 P9',
    'TAPER 1:10',
    '구배 1:50',
    '1:10',
    'ØIO',
    '2. 일반공차는 KS B ISO 2768-m 적용',
  ])('%s', t => expect(build([raw(t, 1)]).items.every(mustConfirm)).toBe(true))
  it.each(['1. SHARP EDGES TO BE REMOVED', '척도 1:2', 'SCALE 1:1', '2026.12.29', 'NOTE'])('%s는 참고 값', t =>
    expect(build([raw(t, 1)]).items.some(mustConfirm)).toBe(false),
  )
  it('종류도 알아본다', () =>
    expect(
      build(['4-M10 THRU ALL', '6-Ø14 EQ SP ON PCD 95', 'Ø25 H7 +0.021 0'].map((t, i) => raw(t, i))).items.map(
        i => i.kind,
      ),
    ).toEqual(['thread', 'hole', 'dimension']))
})

describe('읽지 않은 부분은 의뢰 가능이 되지 않는다', () => {
  const pages = [page(), page({ page: 2 })],
    both = [
      { page: 1, rotation: 0 },
      { page: 2, rotation: 0 },
    ] as const
  it('기준: 모두 확정하면 의뢰 가능', () => expect(run({ reading: confirmed(build(BASE)) }).grade).toBe('ready'))
  it('값이 하나도 없는 쪽', () => {
    expect(codes({ pageCount: 2, pages, reading: confirmed(build(BASE, { pages: both })) })).toEqual(['NO_TEXT'])
  })
  it('재점검으로 늘어난 쪽은 확인 처리로도 넘길 수 없다', () =>
    expect(run({ pageCount: 2, pages, reading: confirmed(build(BASE)) }).issues).toMatchObject([
      { code: 'UNREAD_PAGES', canAcknowledge: false },
    ]))
  it('판독 뒤 방향이 바뀐 쪽', () =>
    expect(codes({ rotations: { 1: 90 }, reading: confirmed(build(BASE)) })).toContain('READ_ROTATED'))
  it('후보가 너무 많아 다 표시하지 못했을 때', () =>
    expect(codes({ reading: confirmed(build(BASE, { hidden: 7 })) })).toEqual(['UNREAD_MORE']))
})

it('도번이 바뀌면 이전 도번에 대한 확인 처리는 효력이 없다', () => {
  const first = record({ name: 'B-20077.pdf', reading: confirmed(build(BASE)) }),
    issue = evaluate(first, DEFAULT_SETTINGS, null).issues[0]!,
    done = acknowledge(first, issue, '이유', 't')
  expect(evaluate(done, DEFAULT_SETTINGS, null).grade).toBe('ready')
  const no = done.reading!.items.find(i => i.kind === 'drawingNo')!
  expect(
    evaluate(
      { ...done, reading: confirmItem(done.reading!, no.id, 'ZZ-99999', 'drawingNo') },
      DEFAULT_SETTINGS,
      null,
    ).issues.map(i => i.code),
  ).toEqual(['NAME_MISMATCH'])
})

describe('판독 결과 저장', () => {
  const before = record({ reading: build(BASE) }),
    result = build([raw('Ø99', 1)])
  it('그대로면 바꾸고, 이전 판독에 대한 확인 처리는 지운다', () => {
    const acknowledged = [
        { key: 'NO_UNIT:0', severity: 'fix', reason: 'x', at: 't' },
        { key: 'BLUR:1', severity: 'reject', reason: 'x', at: 't' },
      ] as const,
      r = { ...before, acknowledged }
    expect(saveReading(r, r, result)).toMatchObject({ reading: result, acknowledged: [{ key: 'BLUR:1' }] })
  })
  it('판독하는 사이 값 확정·회전·재점검이 있었으면 버린다', () => {
    const edited = { ...before, reading: confirmItem(before.reading!, 't0', 'A', 'drawingNo') }
    expect(
      [edited, { ...before, rotations: { 1: 90 as const } }, { ...before, pages: [] }].map(now =>
        saveReading(now, before, result),
      ),
    ).toEqual([null, null, null])
  })
})

describe('OCR이 찾고도 못 읽은 글자', () => {
  const W = 320,
    H = 320
  /** 지정한 자리를 글자로 검출하지만 아무것도 읽지 못하는 모델 */
  const model = (box: readonly [number, number, number, number]): OcrModels => {
    const session = (f: (dims: number[]) => { data: Float32Array; dims: number[] }) =>
      ({
        inputNames: ['x'],
        outputNames: ['y'],
        run: async (i: { x: { dims: number[] } }) => ({ y: f(i.x.dims) }),
      }) as unknown as OcrModels['detector']
    return {
      characters: ['A'],
      tensor: ((data: Float32Array, dims: number[]) => ({ data, dims })) as unknown as OcrModels['tensor'],
      detector: session(([, , h, w]) => ({
        dims: [1, 1, h!, w!],
        data: Float32Array.from({ length: h! * w! }, (_, i) => {
          const x = i % w!,
            y = Math.floor(i / w!)
          return x >= box[0] && x < box[2] && y >= box[1] && y < box[3] ? 0.9 : 0
        }),
      })),
      recognizer: session(() => ({ dims: [1, 1, 3], data: Float32Array.from([1, 0, 0]) })),
    }
  }
  const img = {
    w: W,
    h: H,
    data: new Uint8Array(W * H)
      .fill(255)
      .map((_, i) =>
        i % W >= 100 && i % W < 160 && Math.floor(i / W) >= 100 && Math.floor(i / W) < 120 && i % 3 === 0 ? 0 : 255,
      ),
  }
  it('위치를 남긴다', async () => {
    const r = await readImage(model([100, 100, 160, 120]), img)
    expect(r.texts).toEqual([])
    expect(r.unread).toHaveLength(1)
  })
  it('글자보다 넉넉한 검출 상자도 같은 글자로 보고, 옆의 다른 글자는 따로 본다', () => {
    expect(coveredShare([90, 85, 120, 125], [[98, 92, 112, 116]])).toBeGreaterThan(0.5)
    expect(coveredShare([120, 90, 180, 120], [[98, 92, 112, 116]])).toBeLessThan(0.1)
  })
  it('PDF에서 이미 읽은 자리는 다시 읽지 않는다', async () =>
    expect(await readImage(model([100, 100, 160, 120]), img, [[95, 95, 165, 125]])).toMatchObject({
      texts: [],
      unread: [],
    }))
})
