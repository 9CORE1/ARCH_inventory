import { readFile } from 'node:fs/promises'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/** 배포본은 같은 주소 밖으로 연결할 수 없다. 도면이 외부로 나가지 않게 하는 장치. */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "connect-src 'self' blob:",
  "img-src 'self' data: blob:",
  "font-src 'self' data: blob:",
  "style-src 'self' 'unsafe-inline'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')
const csp: Plugin = {
  name: 'csp',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
  ],
}

/**
 * 개발 서버는 .mjs에 자기 코드(/@vite/client)를 끼워 넣는데, blob으로 실행하는 PDF 워커는 그 주소를 찾지 못한다.
 * 개발할 때만 워커 원본을 그대로 보낸다. 배포본에는 영향이 없다.
 */
const PDF_WORKER = '/node_modules/pdfjs-dist/build/pdf.worker.min.mjs'
const rawPdfWorker: Plugin = {
  name: 'raw-pdf-worker',
  apply: 'serve',
  configureServer: server => {
    server.middlewares.use((req, res, next) => {
      if (req.url !== PDF_WORKER) return next()
      readFile(new URL(`.${PDF_WORKER}`, import.meta.url)).then(
        file => res.setHeader('Content-Type', 'text/javascript').end(file),
        next,
      )
    })
  },
}

export default defineConfig({
  base: './',
  plugins: [react(), csp, rawPdfWorker],
  worker: { format: 'es' },
  build: { target: 'es2023' },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    coverage: {
      include: [
        'src/domain/**',
        'src/inspect/{classify,fileCheck,pixels}.ts',
        'src/storage/**',
        'src/handoff/**',
        'src/maintenance/**',
        'src/analysis/**',
        'src/identity/**',
        'src/catalog/**',
        'src/model3d/{solid,geometry}.ts',
      ],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
})
