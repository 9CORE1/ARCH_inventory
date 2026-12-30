import { z } from 'zod'
import { evaluateAll } from '../domain/evaluate'
import { sha256 } from '../domain/hash'
import * as repo from '../storage/repository'
import { buildHandoff, handoffSchema, type Handoff } from './handoff'
import { extOf, safeName } from './names'
import { reportHtml, valuesCsv } from './render'
import { makeZip, type ZipEntry } from './zip'

const encode = (s: string) => new TextEncoder().encode(s)
const README = `도면 사전 분석 전달 자료

- 보고서.html: 사람이 읽는 보고서. 브라우저로 열고 인쇄할 수 있습니다.
- 값목록.csv: 엑셀에서 여는 값 목록. 엑셀이 날짜나 수식으로 바꾸지 못하게 일부 값 앞에 '를 붙였습니다.
- handoff.json: 프로그램이 읽는 자료이며 값의 기준입니다. 형식은 handoff.schema.json에 있습니다.
- drawings/: 도면 원본. 파일명 앞의 번호(D001 등)가 다른 자료의 번호와 같습니다.
`

/** 원본은 한 장씩 읽어 넣고, 등록할 때와 내용이 같은지 확인한다. */
async function* entriesOf(h: Handoff, idOf: ReadonlyMap<string, string>): AsyncGenerator<ZipEntry> {
  yield { path: '읽어보세요.txt', data: encode(README) }
  yield { path: '보고서.html', data: encode(reportHtml(h)) }
  yield { path: '값목록.csv', data: encode(valuesCsv(h)) }
  yield { path: 'handoff.json', data: encode(JSON.stringify(h, null, 2)) }
  yield { path: 'handoff.schema.json', data: encode(JSON.stringify(z.toJSONSchema(handoffSchema), null, 2)) }
  for (const d of h.drawings) {
    const data = await repo.loadFile(idOf.get(d.file.sha256)!)
    if (!data || (await sha256(data)) !== d.file.sha256)
      throw new Error(`${d.file.name}: 원본이 없거나 등록할 때와 달라 내보내지 않았습니다.`)
    yield { path: `drawings/${d.id}_${safeName(d.file.name, extOf(data))}`, data }
  }
}

/** 화면에 보이던 값이 아니라 지금 저장된 값으로 다시 검사하고 만든다. */
export async function createPackage(
  targetIds: readonly string[],
  now: Date,
): Promise<{ readonly blob: Blob; readonly handoff: Handoff }> {
  const all = await repo.findAll(),
    targets = targetIds.map(id => all.find(r => r.id === id)).filter(r => r !== undefined)
  if (targets.length !== targetIds.length)
    throw new Error('고른 도면 가운데 지워진 도면이 있습니다. 목록을 다시 확인하세요.')
  const evaluations = evaluateAll(all, await repo.loadSettings()),
    handoff = buildHandoff(targets, all, evaluations, now.toISOString())
  // 같은 파일이 여러 번 등록됐으면 중복본이 아닌 원본의 파일을 담는다.
  const originals = all.filter(r => evaluations.get(r.id)?.grade !== 'duplicate')
  return { handoff, blob: await makeZip(entriesOf(handoff, new Map(originals.map(r => [r.sha256, r.id]))), now) }
}
