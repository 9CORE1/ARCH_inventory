import * as pdfjs from 'pdfjs-dist'
import { summarizeImages, type PlacedImage, type TextRun } from './classify'
import { pdfWorkerUrl } from './pdfWorker'
import type { Run } from './textRuns'

const asset = (dir: string) => new URL(`pdfjs/${dir}/`, document.baseURI).href
export type PdfDocument = pdfjs.PDFDocumentProxy
export type PdfPage = pdfjs.PDFPageProxy

/** pdf.js가 버퍼를 가져가므로 복사본을 넘긴다. */
export async function openPdf(bytes: Uint8Array): Promise<PdfDocument> {
  pdfjs.GlobalWorkerOptions.workerSrc = await pdfWorkerUrl()
  return pdfjs.getDocument({
    data: bytes.slice(),
    cMapUrl: asset('cmaps'),
    standardFontDataUrl: asset('standard_fonts'),
    iccUrl: asset('iccs'),
    wasmUrl: asset('wasm'),
  }).promise
}

export const isPasswordError = (e: unknown): boolean => e instanceof Error && e.name === 'PasswordException'
export const isInvalidPdfError = (e: unknown): boolean => e instanceof Error && e.name === 'InvalidPDFException'

export async function readText(page: PdfPage): Promise<{ chars: number; runs: TextRun[] }> {
  const viewport = page.getViewport({ scale: 1 }),
    { items } = await page.getTextContent()
  const runs = items.flatMap(item => {
    if (!('str' in item)) return []
    const [a, b] = pdfjs.Util.transform(viewport.transform, item.transform) as number[],
      chars = item.str.replace(/\s/g, '').length
    return chars ? [{ angle: (Math.atan2(b!, a!) * 180) / Math.PI, chars }] : []
  })
  return { chars: runs.reduce((n, r) => n + r.chars, 0), runs }
}

/** 지정한 방향으로 세운 화면에서의 글자 위치 */
export async function readRuns(
  page: PdfPage,
  rotation: number,
): Promise<{ runs: Run[]; width: number; height: number }> {
  const viewport = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 }),
    { items } = await page.getTextContent()
  const runs = items.flatMap((item): Run[] => {
    if (!('str' in item) || !item.str.trim()) return []
    const [a, b, c, d, x, y] = pdfjs.Util.transform(viewport.transform, item.transform) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ]
    return [
      { text: item.str, x, y, width: item.width, height: Math.hypot(c, d), angle: (Math.atan2(b, a) * 180) / Math.PI },
    ]
  })
  return { runs, width: viewport.width, height: viewport.height }
}

type Matrix = readonly number[]
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]
export interface Graphics {
  readonly imageCoverage: number
  readonly dpi: number | null
  readonly paths: number
}

const multiply = (a: Matrix, b: Matrix): Matrix => pdfjs.Util.transform([...a], [...b]) as number[]

function place(m: Matrix, width: number, area: number): PlacedImage {
  const [a, b, c, d] = m as [number, number, number, number]
  return { coverage: Math.abs(a * d - b * c) / area, dpi: width / (Math.hypot(a, b) / 72), width }
}

/** 이미지 그리기 명령 하나가 놓는 이미지들 */
function imagesOf(fn: number, args: readonly unknown[], matrix: Matrix, area: number): PlacedImage[] {
  const { OPS } = pdfjs,
    first = args[0] as { width?: number } | string
  if (fn === OPS.paintInlineImageXObjectGroup)
    return (args[1] as { transform: Matrix; w: number }[]).map(e => place(multiply(matrix, e.transform), e.w, area))
  if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageMaskXObject) {
    const width = typeof first === 'object' ? first.width : args[1]
    return typeof width === 'number' ? [place(matrix, width, area)] : []
  }
  return []
}

/** 그리기 명령을 따라가며 이미지의 면적·해상도와 선의 수를 구한다. */
export async function readGraphics(page: PdfPage): Promise<Graphics> {
  const { fnArray, argsArray } = await page.getOperatorList(),
    { OPS } = pdfjs
  const [x0, y0, x1, y1] = page.view as [number, number, number, number],
    area = Math.abs((x1 - x0) * (y1 - y0))
  const images: PlacedImage[] = [],
    stack: Matrix[] = []
  let matrix = IDENTITY,
    paths = 0
  fnArray.forEach((fn: number, i: number) => {
    const args = (argsArray[i] ?? []) as readonly unknown[]
    if (fn === OPS.save) stack.push(matrix)
    else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd) matrix = stack.pop() ?? IDENTITY
    else if (fn === OPS.transform) matrix = multiply(matrix, args as Matrix)
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(matrix)
      if (args[0]) matrix = multiply(matrix, args[0] as Matrix)
    } else if (fn === OPS.constructPath) paths++
    else images.push(...imagesOf(fn, args, matrix, area))
  })
  return { ...summarizeImages(images), paths }
}

export async function renderPage(
  page: PdfPage,
  longEdge: number,
  canvas: HTMLCanvasElement,
  rotation = 0,
): Promise<void> {
  const base = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 })
  const viewport = page.getViewport({
    scale: longEdge / Math.max(base.width, base.height),
    rotation: (page.rotate + rotation) % 360,
  })
  canvas.width = Math.max(1, Math.round(viewport.width))
  canvas.height = Math.max(1, Math.round(viewport.height))
  await page.render({ canvas, viewport, background: '#ffffff' }).promise
}
