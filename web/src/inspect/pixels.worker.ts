import { measure } from './pixels'

export interface MeasureRequest {
  readonly rgba: ArrayBuffer
  readonly w: number
  readonly h: number
  readonly withSharpness: boolean
}

self.onmessage = ({ data }: MessageEvent<MeasureRequest>) => {
  try {
    const src = new Uint8ClampedArray(data.rgba),
      gray = new Uint8Array(data.w * data.h)
    for (let i = 0; i < gray.length; i++)
      gray[i] = src[i * 4]! * 0.299 + src[i * 4 + 1]! * 0.587 + src[i * 4 + 2]! * 0.114
    self.postMessage({ ok: true, metrics: measure(gray, data.w, data.h, data.withSharpness) })
  } catch (error) {
    self.postMessage({ ok: false, message: String(error) })
  }
}
