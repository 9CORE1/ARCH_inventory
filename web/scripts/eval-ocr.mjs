// 1단계 도면으로 브라우저용 OCR 코드의 정확도를 잰다. 사용: node scripts/eval-ocr.mjs <gray 색인.json> [묶음 이름]
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'

registerHooks({ resolve: (s, c, next) => next(/^\.\.?\//.test(s) && !/\.\w+$/.test(s) ? `${s}.ts` : s, c) })
const root = new URL('../', import.meta.url),
  norm = s => s.replace(/\s/g, '')
if (!isMainThread) {
  const ort = await import('onnxruntime-web/wasm')
  ort.env.wasm.numThreads = 1
  ort.env.logLevel = 'error'
  const { readImage } = await import(new URL('src/ocr/engine.ts', root)),
    { parseText } = await import(new URL('src/domain/parse.ts', root))
  const load = f =>
    ort.InferenceSession.create(new Uint8Array(readFileSync(new URL(`public/models/${f}`, root))), {
      logSeverityLevel: 3,
    })
  const m = {
    detector: await load('det.onnx'),
    recognizer: await load('rec-korean.onnx'),
    characters: JSON.parse(readFileSync(new URL('public/models/rec-korean.json', root), 'utf8')),
    tensor: (d, s) => new ort.Tensor('float32', d, s),
  }
  for (const j of workerData) {
    const t0 = performance.now(),
      { texts, unread } = await readImage(m, { data: new Uint8Array(readFileSync(j.file)), w: j.w, h: j.h })
    const at = (b, t) => {
      const x = (b[0] + b[2]) / 2 / j.w,
        y = (b[1] + b[3]) / 2 / j.h,
        [x0, y0, x1, y1] = t.bbox
      return x > x0 - 0.0015 && x < x1 + 0.0015 && y > y0 - 0.002 && y < y1 + 0.002
    }
    const rows = j.texts.map(t => {
      const hit = texts.filter(o => at(o.box, t)).sort((a, b) => (t.rot ? b.box[1] - a.box[1] : a.box[0] - b.box[0])),
        raw = hit.map(h => h.text).join(' ')
      return {
        set: j.set,
        kind: t.kind,
        truth: t.text,
        raw,
        ok: norm(parseText(raw).text) === norm(parseText(t.text).text),
        found: hit.length > 0,
        incomplete: hit.some(h => h.incomplete),
        flagged: unread.some(b => at(b, t)),
        recovered: hit.some(h => h.recovered),
        conf: Math.min(1, ...hit.map(h => h.confidence)),
      }
    })
    const extra = texts.filter(o => !j.texts.some(t => at(o.box, t)))
    const { buildReading } = await import(new URL('src/domain/reading.ts', root)),
      upright = b => [b[0] / j.w, b[1] / j.h, b[2] / j.w, b[3] / j.h]
    const reading = buildReading(
      texts.map(t => ({
        page: 1,
        text: t.text,
        upright: upright(t.box),
        turn: t.vertical ? 90 : 0,
        confidence: t.confidence,
        incomplete: t.incomplete,
        source: 'ocr',
      })),
      {
        unread: unread.map(b => ({ page: 1, upright: upright(b) })),
        hidden: 0,
        pages: [{ page: 1, rotation: 0 }],
        toPage: b => b,
        engine: 'eval',
        readAt: '',
      },
    )
    parentPort.postMessage({
      set: j.set,
      reading,
      rows,
      ms: performance.now() - t0,
      extra: extra.map(e => [e.text, e.recovered, +e.confidence.toFixed(2)]),
      falseUnread: unread.filter(b => !j.texts.some(t => at(b, t))).length,
      id: j.file,
    })
  }
} else {
  const jobs = JSON.parse(readFileSync(process.argv[2], 'utf8')).filter(
      j => !process.argv[3] || j.set === process.argv[3],
    ),
    N = 4,
    out = []
  await Promise.all(
    Array.from(
      { length: N },
      (_, i) =>
        new Promise((ok, no) =>
          new Worker(new URL(import.meta.url), { workerData: jobs.filter((_, n) => n % N === i) })
            .on('message', r => out.push(r))
            .on('error', no)
            .on('exit', ok),
        ),
    ),
  )
  const { rankReport } = await import('./rank.mjs')
  for (const set of [...new Set(jobs.map(j => j.set))]) {
    const pages = out.filter(o => o.set === set),
      rows = pages.flatMap(p => p.rows),
      dims = rows.filter(r => ['dimension', 'hole', 'thread'].includes(r.kind)),
      n = f => dims.filter(f).length
    console.log(
      `${set}: 전체 ${rows.filter(r => r.ok).length}/${rows.length} | 치수·구멍·나사 ${n(r => r.ok)}/${dims.length} | 못 찾음 ${n(r => !r.found)}(그중 위치 알림 ${n(r => !r.found && r.flagged)}) 보조로 찾음 ${n(r => r.recovered)} | 누락 의심: 오답 중 ${n(r => !r.ok && r.incomplete)}, 정답인데 ${rows.filter(r => r.ok && r.incomplete).length} | 장당 ${Math.round(pages.reduce((a, p) => a + p.ms, 0) / pages.length)}ms | 잘못된 알림 ${pages.reduce((a, p) => a + p.falseUnread, 0)} 잘못된 보조 글자 ${JSON.stringify(pages.flatMap(p => p.extra).filter(e => e[1]))}`,
    )
    console.log(
      '   후보:',
      await rankReport(pages.map(p => ({ part: /(\w\d\dN?)_[AB]\.g$/.exec(p.id)[1], reading: p.reading }))),
    )
    console.log(
      '   오답:',
      dims
        .filter(r => !r.ok)
        .map(r => `${r.truth}→${r.raw || '없음'}(${r.conf.toFixed(2)}${r.incomplete ? ' 의심' : ''})`)
        .join(', '),
    )
  }
}
