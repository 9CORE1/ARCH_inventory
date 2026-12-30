// 실제 Chrome에서 onnxruntime-web 속도와 결과 일치 확인. 사용: node bench.mjs <웹폴더> <node_modules>
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
const [web, mods] = process.argv.slice(2).map(p => path.resolve(p))
const { chromium } = createRequire(mods + '/')('playwright-core')
const types = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm', '.html': 'text/html' }
const srv = createServer(async (q, r) => {
  const file = path.join(web, path.normalize(new URL(q.url, 'http://x').pathname))
  if (!file.startsWith(web + path.sep)) return r.writeHead(403).end()
  try {
    r.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' })
    r.end(file.endsWith('index.html') ? '<!doctype html><title>bench</title>' : await readFile(file))
  } catch { r.end() }
}).listen(0, '127.0.0.1')
await new Promise(f => srv.once('listening', f))
const base = `http://127.0.0.1:${srv.address().port}`
const run = async ({ ep, threads }) => {
  const ort = await import(ep === 'webgpu' ? '/ort/ort.all.bundle.min.mjs' : '/ort/ort.bundle.min.mjs')
  ort.env.wasm.wasmPaths = '/ort/'; ort.env.wasm.numThreads = threads; ort.env.logLevel = 'error'
  const items = await (await fetch('/t/index.json')).json(), res = {}
  const f32 = async u => new Float32Array(await (await fetch(u)).arrayBuffer())
  for (const [tag, url] of [['det', '/det.onnx'], ['rec', '/rec.onnx'], ['emb', '/emb.onnx']]) {
    try {
      const t0 = performance.now(), s = await ort.InferenceSession.create(url, { executionProviders: [ep] }), load = performance.now() - t0
      const mine = items.map((x, i) => ({ ...x, i })).filter(x => x.tag === tag), times = []; let maxDiff = 0, argDiff = 0
      for (const pass of [0, 1]) {
        const t = performance.now()
        for (const m of mine) {
          const o = (await s.run({ [m.name]: new ort.Tensor('float32', await f32(`/t/${m.i}.in`), m.dims) }))[s.outputNames[0]]
          if (pass) continue
          const a = await o.getData(), b = await f32(`/t/${m.i}.out`), k = m.out.at(-1)
          for (let i = 0; i < b.length; i++) maxDiff = Math.max(maxDiff, Math.abs(a[i] - b[i]))
          if (tag === 'rec') for (let r = 0; r < b.length; r += k) { let x = 0, y = 0; for (let c = 1; c < k; c++) { if (a[r + c] > a[r + x]) x = c; if (b[r + c] > b[r + y]) y = c } argDiff += x !== y }
        }
        times.push(Math.round(performance.now() - t))
      }
      res[tag] = { n: mine.length, loadMs: Math.round(load), secondPassMs: times[1], maxDiff: +maxDiff.toFixed(4), ...(tag === 'rec' && { charDiff: argDiff }) }
    } catch (e) { res[tag] = { error: String(e).slice(0, 160) } }
  }
  return res
}
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--enable-unsafe-webgpu'] })
try {
  for (const cfg of [{ ep: 'wasm', threads: 1 }, { ep: 'wasm', threads: 4 }, { ep: 'webgpu', threads: 1 }]) {
    const page = await browser.newPage(); await page.goto(base + '/index.html')
    const limit = new Promise(f => setTimeout(() => f({ error: '25초 초과' }), 25000))
    console.log(JSON.stringify(cfg), JSON.stringify(await Promise.race([page.evaluate(run, cfg).catch(e => ({ error: String(e).slice(0, 200) })), limit]))); await page.close()
  }
} finally { await browser.close(); srv.close(); srv.closeAllConnections() }
