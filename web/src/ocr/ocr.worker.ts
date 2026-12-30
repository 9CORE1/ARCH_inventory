import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm'
import type { Box } from './image'
import { readImage, type OcrModels, type OcrResult } from './engine'

export interface OcrAssets {
  readonly wasm: ArrayBuffer
  readonly detector: ArrayBuffer
  readonly recognizer: ArrayBuffer
  readonly characters: readonly string[]
}
export type OcrRequest =
  | { readonly type: 'load'; readonly assets: OcrAssets }
  | {
      readonly type: 'read'
      readonly rgba: ArrayBuffer
      readonly w: number
      readonly h: number
      readonly known: readonly Box[]
    }
export type OcrReply =
  | { readonly type: 'loaded' }
  | { readonly type: 'progress'; readonly done: number; readonly total: number }
  | { readonly type: 'result'; readonly result: OcrResult }
  | { readonly type: 'error'; readonly message: string }

let models: OcrModels | null = null
const reply = (r: OcrReply) => self.postMessage(r)

async function load(a: OcrAssets): Promise<OcrModels> {
  // 실행 파일을 직접 넘겨 워커가 네트워크를 쓰지 않게 한다.
  env.wasm.numThreads = 1
  env.wasm.wasmBinary = a.wasm
  env.logLevel = 'error'
  const open = (model: ArrayBuffer) => InferenceSession.create(new Uint8Array(model), { logSeverityLevel: 3 })
  return {
    detector: await open(a.detector),
    recognizer: await open(a.recognizer),
    characters: a.characters,
    tensor: (data, dims) => new Tensor('float32', data, dims),
  }
}

function toGray(rgba: ArrayBuffer, w: number, h: number): Uint8Array {
  const src = new Uint8ClampedArray(rgba),
    out = new Uint8Array(w * h)
  for (let i = 0; i < out.length; i++) out[i] = src[i * 4]! * 0.299 + src[i * 4 + 1]! * 0.587 + src[i * 4 + 2]! * 0.114
  return out
}

async function handle(m: OcrRequest): Promise<void> {
  if (m.type === 'load') {
    models = await load(m.assets)
    reply({ type: 'loaded' })
    return
  }
  if (!models) throw new Error('문자 인식 모델이 준비되지 않았습니다.')
  reply({
    type: 'result',
    result: await readImage(models, { data: toGray(m.rgba, m.w, m.h), w: m.w, h: m.h }, m.known, (done, total) =>
      reply({ type: 'progress', done, total }),
    ),
  })
}
self.onmessage = ({ data }: MessageEvent<OcrRequest>) => {
  handle(data).catch((e: unknown) => reply({ type: 'error', message: String(e) }))
}
