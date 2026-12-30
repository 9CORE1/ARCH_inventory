import type { OpenError, PageInspection, PixelMetrics } from '../domain/types'
import { classifyPage, dominantRotation, isImageBased } from './classify'
import { checkFile } from './fileCheck'
import {
  isInvalidPdfError,
  isPasswordError,
  openPdf,
  readGraphics,
  readText,
  renderPage,
  type PdfDocument,
  type PdfPage,
} from './pdf'
import type { MeasureRequest } from './pixels.worker'
import PixelWorker from './pixels.worker?worker&inline'

export const MAX_PAGES = 20
export const MIN_EDGE = 1000,
  MAX_EDGE = 4000
const VECTOR_EDGE = 1800,
  PT_TO_MM = 25.4 / 72
export interface FileInspection {
  readonly openError: OpenError | null
  readonly pageCount: number
  readonly pages: readonly PageInspection[]
}
type Measure = (canvas: HTMLCanvasElement, withSharpness: boolean) => Promise<PixelMetrics>

function startWorker(): { measure: Measure; stop: () => void } {
  const worker = new PixelWorker()
  const measure: Measure = (canvas, withSharpness) =>
    new Promise((resolve, reject) => {
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) {
        reject(new Error('화면 메모리가 부족해 도면을 그리지 못했습니다.'))
        return
      }
      const { width: w, height: h } = canvas,
        rgba = context.getImageData(0, 0, w, h).data.buffer
      worker.onmessage = ({ data }) => (data.ok ? resolve(data.metrics) : reject(new Error(data.message)))
      worker.onerror = e => reject(new Error(e.message || '이미지 측정에 실패했습니다.'))
      worker.postMessage({ rgba, w, h, withSharpness } satisfies MeasureRequest, [rgba])
    })
  return { measure, stop: () => worker.terminate() }
}

async function inspectPage(page: PdfPage, number: number, measure: Measure): Promise<PageInspection> {
  const [text, graphics] = await Promise.all([readText(page), readGraphics(page)])
  const facts = { ...graphics, chars: text.chars },
    kind = classifyPage(facts),
    view = page.getViewport({ scale: 1 })
  const dpi = isImageBased(facts) ? graphics.dpi : null
  const native =
    dpi === null ? VECTOR_EDGE : Math.max(MIN_EDGE, Math.min(MAX_EDGE, (dpi * Math.max(view.width, view.height)) / 72))
  const canvas = document.createElement('canvas')
  try {
    await renderPage(page, native, canvas)
    return {
      page: number,
      kind,
      dpi,
      longEdgePx: null,
      widthMm: view.width * PT_TO_MM,
      heightMm: view.height * PT_TO_MM,
      rotationByText: kind === 'text' ? dominantRotation(text.runs) : null,
      pixels: await measure(canvas, dpi !== null),
    }
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

/** 한 쪽의 오류로 다른 쪽 결과를 버리지 않는다. 빠진 쪽은 '점검하지 않은 쪽'으로 드러난다. */
async function tryPage(doc: PdfDocument, number: number, measure: Measure): Promise<readonly PageInspection[]> {
  try {
    const page = await doc.getPage(number)
    try {
      return [await inspectPage(page, number, measure)]
    } finally {
      page.cleanup()
    }
  } catch (error) {
    console.error(`${number}쪽 점검 실패:`, error)
    return []
  }
}

async function inspectPdf(bytes: Uint8Array, measure: Measure): Promise<FileInspection> {
  const doc = await openPdf(bytes).catch((e: unknown): OpenError => {
    if (isPasswordError(e)) return 'encrypted'
    if (isInvalidPdfError(e)) return 'corrupt'
    throw e // 메모리 부족 같은 일시적 오류를 파일 탓으로 돌리지 않는다.
  })
  if (typeof doc === 'string') return { openError: doc, pageCount: 0, pages: [] }
  try {
    const count = Math.min(doc.numPages, MAX_PAGES)
    let pages: readonly PageInspection[] = []
    for (let n = 1; n <= count; n++) pages = [...pages, ...(await tryPage(doc, n, measure))]
    return { openError: null, pageCount: doc.numPages, pages }
  } finally {
    await doc.loadingTask.destroy()
  }
}

export async function drawImage(
  bytes: Uint8Array,
  maxEdge: number,
  canvas: HTMLCanvasElement,
  rotation = 0,
): Promise<{ longEdge: number }> {
  const bitmap = await createImageBitmap(new Blob([bytes.slice()]))
  try {
    const longEdge = Math.max(bitmap.width, bitmap.height),
      scale = Math.min(1, maxEdge / longEdge)
    const w = Math.round(bitmap.width * scale),
      h = Math.round(bitmap.height * scale),
      turned = rotation % 180 !== 0
    canvas.width = turned ? h : w
    canvas.height = turned ? w : h
    const c = canvas.getContext('2d', { willReadFrequently: true })
    if (!c) throw new Error('화면 메모리가 부족해 도면을 그리지 못했습니다.')
    c.fillStyle = '#ffffff'
    c.fillRect(0, 0, canvas.width, canvas.height)
    c.translate(canvas.width / 2, canvas.height / 2)
    c.rotate((rotation * Math.PI) / 180)
    c.drawImage(bitmap, -w / 2, -h / 2, w, h)
    return { longEdge }
  } finally {
    bitmap.close()
  }
}

async function inspectImage(bytes: Uint8Array, measure: Measure): Promise<FileInspection> {
  const canvas = document.createElement('canvas'),
    drawn = await drawImage(bytes, MAX_EDGE, canvas)
  const page: PageInspection = {
    page: 1,
    kind: 'image',
    widthMm: null,
    heightMm: null,
    dpi: null,
    longEdgePx: drawn.longEdge,
    rotationByText: null,
    pixels: await measure(canvas, true),
  }
  return { openError: null, pageCount: 1, pages: [page] }
}

export async function inspectFile(bytes: Uint8Array): Promise<FileInspection> {
  const check = checkFile(bytes, bytes.length)
  if (!check.ok) return { openError: 'unsupported', pageCount: 0, pages: [] }
  const { measure, stop } = startWorker()
  try {
    return await (check.type === 'pdf' ? inspectPdf : inspectImage)(bytes, measure)
  } finally {
    stop()
  }
}
