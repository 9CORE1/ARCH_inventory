import { clampBox, unrotateBox, unskewBox } from '../domain/geometry'
import { buildReading, type RawText } from '../domain/reading'
import type { Bbox, DrawingRecord, PageInspection, Reading, Rotation } from '../domain/types'
import type { OcrReader } from '../ocr/client'
import { drawImage, MAX_EDGE, MIN_EDGE } from './inspectFile'
import { openPdf, readRuns, renderPage, type PdfDocument } from './pdf'
import { mergeRuns, type Run } from './textRuns'

export const ENGINE = 'PP-OCRv5-mobile-korean/3.0'
/** 1단계 실험과 같은 해상도(A3 약 210dpi) */
const VECTOR_EDGE = 3509,
  MIN_SKEW_FIX = 0.2,
  DESCENT = 0.22,
  UNKNOWN_GLYPH = /[\uE000-\uF8FF\uFFFD]/

interface PageTexts {
  readonly hidden: number
  readonly texts: readonly RawText[]
  readonly unread: readonly { page: number; upright: Bbox }[]
  readonly toPage: (b: Bbox) => Bbox
}

/** 글자 밑줄의 시작점·방향·크기로 감싸는 상자를 구한다. */
function runBox(r: Run, w: number, h: number): Bbox {
  const a = (r.angle * Math.PI) / 180,
    cos = Math.cos(a),
    sin = Math.sin(a),
    up = r.height * (1 - DESCENT),
    down = r.height * DESCENT
  const points = [
    [0, -up],
    [r.width, -up],
    [0, down],
    [r.width, down],
  ].map(([x, y]) => [r.x + x! * cos - y! * sin, r.y + x! * sin + y! * cos] as const)
  const xs = points.map(p => p[0] / w),
    ys = points.map(p => p[1] / h)
  return clampBox([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)])
}

const turnOf = (angle: number) => ((((-Math.round(angle / 90) * 90) % 360) + 360) % 360) as Rotation

async function pdfTexts(doc: PdfDocument, page: number, rotation: Rotation): Promise<readonly RawText[]> {
  const { runs, width, height } = await readRuns(await doc.getPage(page), rotation)
  return mergeRuns(runs).map(r => ({
    page,
    text: r.text,
    upright: runBox(r, width, height),
    turn: turnOf(r.angle),
    confidence: null,
    incomplete: UNKNOWN_GLYPH.test(r.text),
    source: 'pdf',
  }))
}

/** 기울기를 바로잡은 새 그림 */
function straighten(source: HTMLCanvasElement, skewDeg: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  const c = canvas.getContext('2d', { willReadFrequently: true })
  if (!c) throw new Error('화면 메모리가 부족해 도면을 그리지 못했습니다.')
  c.fillStyle = '#ffffff'
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.translate(canvas.width / 2, canvas.height / 2)
  c.rotate((-skewDeg * Math.PI) / 180)
  c.drawImage(source, -canvas.width / 2, -canvas.height / 2)
  return canvas
}

async function fromImage(
  p: PageInspection,
  rotation: Rotation,
  draw: (canvas: HTMLCanvasElement) => Promise<unknown>,
  ocr: OcrReader,
  known: readonly RawText[] = [],
): Promise<PageTexts> {
  // PDF 글자의 위치는 정확하므로 기울기를 건드리지 않는다.
  const drawn = document.createElement('canvas'),
    skew = known.length === 0 && Math.abs(p.pixels.skewDeg) >= MIN_SKEW_FIX ? p.pixels.skewDeg : 0
  await draw(drawn)
  const canvas = skew === 0 ? drawn : straighten(drawn, skew),
    { width: w, height: h } = canvas
  try {
    const { texts, unread, hidden } = await ocr.read(
        canvas,
        known.map(({ upright: [x0, y0, x1, y1] }) => [x0 * w, y0 * h, x1 * w, y1 * h] as const),
      ),
      ratio = (b: readonly [number, number, number, number]): Bbox => clampBox([b[0] / w, b[1] / h, b[2] / w, b[3] / h])
    return {
      hidden,
      texts: [
        ...known,
        ...texts.map((t): RawText => ({
          page: p.page,
          text: t.text,
          upright: ratio(t.box),
          turn: t.vertical ? 90 : 0,
          confidence: t.confidence,
          incomplete: t.incomplete,
          source: 'ocr',
        })),
      ],
      unread: unread.map(b => ({ page: p.page, upright: ratio(b) })),
      toPage: b => clampBox(unrotateBox(unskewBox(b, skew, w, h), rotation)),
    }
  } finally {
    for (const c of [drawn, canvas]) {
      c.width = 0
      c.height = 0
    }
  }
}

const renderEdge = (p: PageInspection) =>
  p.dpi === null || p.widthMm === null || p.heightMm === null
    ? VECTOR_EDGE
    : Math.max(MIN_EDGE, Math.min(MAX_EDGE, (p.dpi * Math.max(p.widthMm, p.heightMm)) / 25.4))

async function readPage(
  p: PageInspection,
  record: DrawingRecord,
  bytes: Uint8Array,
  doc: PdfDocument | null,
  ocr: () => Promise<OcrReader>,
): Promise<PageTexts> {
  const rotation = record.rotations[String(p.page)] ?? 0
  if (!doc) return fromImage(p, rotation, c => drawImage(bytes, MAX_EDGE, c, rotation), await ocr())
  // 스캔 위에 얹힌 글자층은 스캐너가 읽은 값이라 믿지 않고 그림을 직접 읽는다.
  // 그 밖의 글자는 그대로 쓰되, 치수가 선이나 그림으로 섞여 있을 수 있어 나머지 자리도 살핀다.
  const known = p.kind === 'text' && p.dpi === null ? await pdfTexts(doc, p.page, rotation) : []
  return fromImage(
    p,
    rotation,
    async c => renderPage(await doc.getPage(p.page), renderEdge(p), c, rotation),
    await ocr(),
    known,
  )
}

export async function readDrawing(
  record: DrawingRecord,
  bytes: Uint8Array,
  ocr: () => Promise<OcrReader>,
  readAt: string,
): Promise<Reading> {
  const doc = record.pages.some(p => p.kind === 'image') ? null : await openPdf(bytes)
  try {
    let pages: ReadonlyMap<number, PageTexts> = new Map()
    for (const p of record.pages) pages = new Map([...pages, [p.page, await readPage(p, record, bytes, doc, ocr)]])
    const all = [...pages.values()]
    return buildReading(
      all.flatMap(p => p.texts),
      {
        unread: all.flatMap(p => p.unread),
        hidden: all.reduce((n, p) => n + p.hidden, 0),
        toPage: (b, page) => pages.get(page)!.toPage(b),
        engine: ENGINE,
        readAt,
        pages: record.pages.map(p => ({ page: p.page, rotation: record.rotations[String(p.page)] ?? 0 })),
      },
    )
  } finally {
    await doc?.loadingTask.destroy()
  }
}
