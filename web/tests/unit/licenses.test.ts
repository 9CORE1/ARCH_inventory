import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const versionOf = (name: string): string => JSON.parse(read(`node_modules/${name}/package.json`)).version
const sectionOf = (name: string) =>
  read('public/LICENSES.txt')
    .split(`${'='.repeat(70)}\n`)
    .find(s => s.startsWith(`${name} `)) ?? ''

describe('라이선스 고지', () => {
  it('원문이 빠진 라이브러리가 없다', () => {
    expect(read('public/LICENSES.txt')).not.toContain('라이선스 파일이 없습니다')
  })

  it.each(['onnxruntime-web', 'onnxruntime-common'])('%s는 설치한 버전과 원문을 적는다', name => {
    expect(sectionOf(name)).toContain(`${name} ${versionOf(name)} (MIT)`)
    expect(sectionOf(name)).toContain('Copyright (c) Microsoft Corporation')
    expect(sectionOf(name)).toContain('Permission is hereby granted')
  })

  it('onnxruntime이 포함한 외부 코드의 고지를 함께 배포한다', () => {
    expect(read('public/ONNXRUNTIME-NOTICES.txt')).toContain('THIRD PARTY SOFTWARE NOTICES')
    expect(sectionOf('onnxruntime-web')).toContain('ONNXRUNTIME-NOTICES.txt')
  })

  // 원문이 없는 guid-typescript는 앱이 쓰는 wasm 파일에 들어 있지 않아야 한다.
  it('guid-typescript는 앱이 쓰는 파일에 들어 있지 않다', () => {
    expect(read('node_modules/onnxruntime-web/dist/ort.all.min.mjs')).toContain('createEmpty')
    expect(read('node_modules/onnxruntime-web/dist/ort.wasm.bundle.min.mjs')).not.toContain('createEmpty')
    expect(read('src/ocr/ocr.worker.ts')).toContain("from 'onnxruntime-web/wasm'")
    expect(sectionOf('guid-typescript')).toContain('배포본에 들어 있지 않습니다')
  })
})
