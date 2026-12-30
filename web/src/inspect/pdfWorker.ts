import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

let ready: Promise<string> | null = null

/** 워커를 blob 주소로 실행한다. blob 워커는 문서의 CSP를 물려받아 외부 연결이 차단된다. */
export function pdfWorkerUrl(): Promise<string> {
  ready ??= fetch(workerUrl)
    .then(async r => {
      if (!r.ok) throw new Error('PDF 처리기를 불러오지 못했습니다.')
      return URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: 'text/javascript' }))
    })
    .catch((e: unknown) => {
      ready = null
      throw e
    })
  return ready
}
