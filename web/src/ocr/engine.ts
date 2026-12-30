import type { InferenceSession, Tensor } from 'onnxruntime-web'
import { components, crop, resize, turnRight, type Box, type Gray } from './image'
import { checkGlyphs, coveredShare, type TextBox } from './missed'

const DETECT_EDGE = 1920,
  PIXEL_THRESHOLD = 0.3,
  BOX_THRESHOLD = 0.6,
  UNCLIP = 1.5,
  REC_HEIGHT = 48
const MEAN = [0.485, 0.456, 0.406],
  STD = [0.229, 0.224, 0.225]
const VERTICAL_RATIO = 1.5,
  SQUARE_RATIO = 1.25

export interface OcrModels {
  readonly detector: InferenceSession
  readonly recognizer: InferenceSession
  readonly characters: readonly string[]
  readonly tensor: (data: Float32Array, dims: number[]) => Tensor
}
export interface OcrText {
  readonly box: Box
  readonly text: string
  readonly confidence: number
  readonly vertical: boolean
  /** 검출 모델이 놓쳐 보조 검사로 찾은 글자 */ readonly recovered: boolean
  /** 상자 안의 글자 수보다 적게 읽음 */ readonly incomplete: boolean
}
export interface OcrResult {
  readonly texts: readonly OcrText[]
  /** 글자 같지만 읽지 못한 위치 */ readonly unread: readonly Box[]
  /** 너무 많아 뺀 후보 수 */ readonly hidden: number
}

const run = async (s: InferenceSession, t: Tensor) => (await s.run({ [s.inputNames[0]!]: t }))[s.outputNames[0]!]!

async function detect(m: OcrModels, img: Gray): Promise<Box[]> {
  const scale = Math.min(1, DETECT_EDGE / Math.max(img.w, img.h)),
    fit = (v: number) => Math.max(32, Math.round((v * scale) / 32) * 32)
  const w = fit(img.w),
    h = fit(img.h),
    small = resize(img, w, h),
    input = new Float32Array(3 * w * h)
  for (let c = 0; c < 3; c++)
    for (let i = 0; i < small.length; i++) input[c * w * h + i] = (small[i]! / 255 - MEAN[c]!) / STD[c]!
  const prob = (await run(m.detector, m.tensor(input, [1, 3, h, w]))).data as Float32Array
  return components(
    Uint8Array.from(prob, p => (p > PIXEL_THRESHOLD ? 1 : 0)),
    w,
    h,
    prob,
  ).flatMap(({ box: [x0, y0, x1, y1], mean }): Box[] => {
    const bw = x1 - x0,
      bh = y1 - y0
    if (Math.min(bw, bh) < 3 || mean < BOX_THRESHOLD) return []
    const d = (bw * bh * UNCLIP) / (2 * (bw + bh)),
      sx = img.w / w,
      sy = img.h / h
    return [[(x0 - d) * sx, (y0 - d) * sy, (x1 + d) * sx, (y1 + d) * sy]]
  })
}

async function recognize(m: OcrModels, img: Gray): Promise<{ text: string; confidence: number }> {
  const w = Math.max(REC_HEIGHT, Math.ceil((REC_HEIGHT * img.w) / img.h)),
    px = resize(img, w, REC_HEIGHT),
    input = new Float32Array(3 * px.length)
  for (let c = 0; c < 3; c++) for (let i = 0; i < px.length; i++) input[c * px.length + i] = px[i]! / 127.5 - 1
  const out = await run(m.recognizer, m.tensor(input, [1, 3, REC_HEIGHT, w])),
    data = out.data as Float32Array,
    size = out.dims[2]!
  if (size !== m.characters.length + 2) throw new Error('문자 인식 모델과 문자표가 맞지 않습니다.')
  let text = '',
    sum = 0,
    count = 0,
    previous = 0
  for (let t = 0; t < data.length; t += size) {
    let best = 0
    for (let c = 1; c < size; c++) if (data[t + c]! > data[t + best]!) best = c
    if (best !== 0 && best !== previous) {
      text += best === size - 1 ? ' ' : m.characters[best - 1]!
      sum += data[t + best]!
      count++
    }
    previous = best
  }
  return { text: text.trim(), confidence: count ? sum / count : 0 }
}

/** 세로로 긴 상자는 돌려서 읽고, 정사각형에 가까우면 양쪽으로 읽어 더 확실한 쪽을 쓴다. */
async function readBox(m: OcrModels, img: Gray, box: Box, recovered: boolean): Promise<Omit<OcrText, 'incomplete'>> {
  const piece = crop(img, box),
    ratio = piece.h / piece.w
  if (ratio > VERTICAL_RATIO) return { box, vertical: true, recovered, ...(await recognize(m, turnRight(piece))) }
  const flat = await recognize(m, piece)
  if (ratio < 1 / SQUARE_RATIO) return { box, vertical: false, recovered, ...flat }
  const turned = await recognize(m, turnRight(piece))
  return turned.confidence > flat.confidence + 0.1
    ? { box, vertical: true, recovered, ...turned }
    : { box, vertical: false, recovered, ...flat }
}

const letters = (s: string) => s.replace(/[\s.,'\-:·_]/g, '').length

/** AI가 글자를 빠뜨리면 신뢰도가 높아도 알 수 없으므로, 덩어리 수와 비교해 다시 읽는다. */
async function readChecked(m: OcrModels, img: Gray, { box, glyphs, tight }: TextBox): Promise<OcrText> {
  const first = await readBox(m, img, box, false)
  if (glyphs <= letters(first.text)) return { ...first, incomplete: false }
  const second = await readBox(m, img, tight, false)
  return letters(second.text) >= glyphs ? { ...second, box, incomplete: false } : { ...first, incomplete: true }
}

const NUMBER_LIKE = /^[ØRCt0]?\d{1,4}(?:\.\d+)?$/,
  RECOVER_CONFIDENCE = 0.8,
  MAX_COVERED = 0.5

/** known: PDF에서 글자로 이미 읽은 자리. 그 밖의 글자만 읽는다. */
export async function readImage(
  m: OcrModels,
  img: Gray,
  known: readonly Box[] = [],
  onProgress: (done: number, total: number) => void = () => undefined,
): Promise<OcrResult> {
  const found = (await detect(m, img)).filter(b => coveredShare(b, known) < MAX_COVERED)
  const { boxes, missed, hidden } = checkGlyphs(img, found, known),
    total = boxes.length + missed.length
  let texts: readonly OcrText[] = [],
    unread: readonly Box[] = []
  for (const [i, b] of boxes.entries()) {
    const t = await readChecked(m, img, b)
    if (t.text) texts = [...texts, t]
    else unread = [...unread, b.box]
    onProgress(i + 1, total)
  }
  for (const [i, box] of missed.entries()) {
    const t = await readBox(m, img, box, true)
    if (t.confidence >= RECOVER_CONFIDENCE && NUMBER_LIKE.test(t.text)) texts = [...texts, { ...t, incomplete: false }]
    else unread = [...unread, box]
    onProgress(boxes.length + i + 1, total)
  }
  return { texts, unread, hidden }
}
