import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { z } from 'zod'
import type { OcrResult } from './engine'
import type { Box } from './image'
import type { OcrReply, OcrRequest } from './ocr.worker'
import OcrWorker from './ocr.worker?worker&inline'

const SILENCE_LIMIT_MS = 120_000
export interface OcrReader {
  readonly read: (canvas: HTMLCanvasElement, known?: readonly Box[]) => Promise<OcrResult>
  readonly stop: () => void
}

async function get(url: string): Promise<Response> {
  const r = await fetch(new URL(url, document.baseURI))
  if (!r.ok) throw new Error('문자 인식 모델을 불러오지 못했습니다.')
  return r
}
const buffer = async (url: string) => (await get(url)).arrayBuffer()

/** 모델은 크고 준비가 오래 걸리므로 여러 도면을 읽는 동안 하나의 워커를 계속 쓴다. */
export async function startOcr(): Promise<OcrReader> {
  const [wasm, detector, recognizer, characters] = await Promise.all([
    buffer(wasmUrl),
    buffer('models/det.onnx'),
    buffer('models/rec-korean.onnx'),
    get('models/rec-korean.json').then(async r => z.array(z.string()).parse(await r.json())),
  ])
  const worker = new OcrWorker()
  const ask = (request: OcrRequest, transfer: Transferable[]) =>
    new Promise<OcrReply>((resolve, reject) => {
      // 워커가 멈추면 대기열 전체가 멈추므로, 한동안 소식이 없으면 포기한다.
      const giveUp = () => reject(new Error('문자 인식이 응답하지 않습니다.'))
      let timer = setTimeout(giveUp, SILENCE_LIMIT_MS)
      worker.onmessage = ({ data }: MessageEvent<OcrReply>) => {
        clearTimeout(timer)
        if (data.type === 'progress') {
          timer = setTimeout(giveUp, SILENCE_LIMIT_MS)
          return
        }
        if (data.type === 'error') reject(new Error(data.message))
        else resolve(data)
      }
      worker.onerror = e => {
        clearTimeout(timer)
        reject(new Error(e.message || '문자 인식에 실패했습니다.'))
      }
      worker.postMessage(request, transfer)
    })
  try {
    await ask({ type: 'load', assets: { wasm, detector, recognizer, characters } }, [wasm, detector, recognizer])
  } catch (e) {
    worker.terminate()
    throw e
  }
  return {
    stop: () => worker.terminate(),
    read: async (canvas, known = []) => {
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) throw new Error('화면 메모리가 부족해 도면을 그리지 못했습니다.')
      const { width: w, height: h } = canvas,
        rgba = context.getImageData(0, 0, w, h).data.buffer,
        answer = await ask({ type: 'read', rgba, w, h, known }, [rgba])
      if (answer.type !== 'result') throw new Error('문자 인식 결과를 받지 못했습니다.')
      return answer.result
    },
  }
}
