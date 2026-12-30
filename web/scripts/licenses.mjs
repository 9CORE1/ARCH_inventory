// 배포본에 들어가는 라이브러리의 라이선스를 public/LICENSES.txt로 모은다. 라이브러리를 바꾸면 다시 실행한다: node scripts/licenses.mjs
import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'

const at = path => new URL(`../${path}`, import.meta.url)
const read = path => JSON.parse(readFileSync(at(path), 'utf8'))

// 패키지에 원문이 없어 공식 저장소의 같은 버전에서 받은 것. 버전이 바뀌면 원문도 다시 받는다.
const ORT = {
  version: '1.31.1',
  file: 'scripts/licenses/onnxruntime-1.31.1.txt',
  note: '원문 출처: https://github.com/microsoft/onnxruntime/blob/v1.31.1/LICENSE\n포함된 외부 코드의 고지는 ONNXRUNTIME-NOTICES.txt를 보세요.',
}
const SAVED = { 'onnxruntime-common': ORT, 'onnxruntime-web': ORT }
// 원본 저장소에도 원문이 없지만 배포본에 들어가지 않는 것. tests/unit/licenses.test.ts가 확인한다.
const UNUSED = {
  'guid-typescript':
    'onnxruntime-web의 WebGL용 파일에만 쓰이며, 이 앱의 배포본에 들어 있지 않습니다.\n원본: https://github.com/NicolasDeveloper/guid-typescript',
}

const visit = (name, seen) => {
  if (
    seen.has(name) ||
    name.startsWith('@types/') ||
    name === 'undici-types' ||
    !existsSync(at(`node_modules/${name}`))
  )
    return seen
  const next = Object.keys(read(`node_modules/${name}/package.json`).dependencies ?? {})
  return next.reduce((all, child) => visit(child, all), new Set([...seen, name]))
}

const textOf = (name, version) => {
  const folder = at(`node_modules/${name}/`)
  const files = readdirSync(folder).filter(f => /^(licen[sc]e|notice)/i.test(f))
  if (files.length > 0) return files.map(f => readFileSync(new URL(f, folder), 'utf8').trim()).join('\n\n')
  if (UNUSED[name]) return UNUSED[name]
  const saved = SAVED[name]
  if (saved?.version !== version)
    throw new Error(`${name} ${version}의 라이선스 원문이 없습니다. 공식 저장소에서 받아 scripts/licenses에 넣으세요.`)
  return `${saved.note}\n\n${readFileSync(at(saved.file), 'utf8').trim()}`
}

const names = [
  ...Object.keys(read('package.json').dependencies).reduce((all, name) => visit(name, all), new Set()),
].sort()
const parts = names.map(name => {
  const { version, license } = read(`node_modules/${name}/package.json`)
  return `${'='.repeat(70)}\n${name} ${version} (${license})\n\n${textOf(name, version)}\n`
})
writeFileSync(
  at('public/LICENSES.txt'),
  `이 앱에 들어 있는 오픈소스 라이브러리\n문자 인식 모델은 models/NOTICE.txt를 보세요.\n\n${parts.join('\n')}`,
)
copyFileSync(at('scripts/licenses/onnxruntime-1.31.1-notices.txt'), at('public/ONNXRUNTIME-NOTICES.txt'))
