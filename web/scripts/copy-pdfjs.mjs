// pdf.js가 쓰는 글꼴·문자표·이미지 해독기를 앱에 포함한다(외부 주소에서 받지 않기 위함).
import { cp, mkdir, rm } from 'node:fs/promises'
const from = new URL('../node_modules/pdfjs-dist/', import.meta.url),
  to = new URL('../public/pdfjs/', import.meta.url)
await rm(to, { recursive: true, force: true })
await mkdir(to, { recursive: true })
await Promise.all(
  ['cmaps', 'standard_fonts', 'iccs', 'wasm'].map(d =>
    cp(new URL(`${d}/`, from), new URL(`${d}/`, to), { recursive: true, force: true }).catch(e => {
      if (e.code !== 'ENOENT') throw e
    }),
  ),
)
