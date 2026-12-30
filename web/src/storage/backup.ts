import { newId } from '../domain/id'
import { z } from 'zod'
import { sha256 } from '../domain/hash'
import { parseRecord } from '../domain/schema'
import { DEFAULT_SETTINGS, fillMissing, type Settings } from '../domain/settings'
import { parseVerdict } from '../identity/schema'
import { parseEquipment } from '../maintenance/schema'
import { MAX_FILE_BYTES } from '../inspect/fileCheck'
import * as repo from './repository'

/** 형식: 표식(8) + 머리말 길이(4, 빅엔디언) + 머리말 JSON + 원본 파일들을 이어 붙인 것 */
const MAGIC = 'DPRECHK1',
  PREFIX = MAGIC.length + 4,
  MAX_HEADER_BYTES = 512 * 1024 * 1024
const headerSchema = z.object({
  settings: z.unknown(),
  records: z.array(z.unknown()),
  equipment: z.array(z.unknown()).optional(),
  verdicts: z.array(z.unknown()).optional(),
})

/** 원본을 한꺼번에 문자열로 만들지 않고 도면마다 Blob으로 넘겨 메모리를 아낀다. */
export async function createBackup(): Promise<Blob> {
  const { records, ...rest } = await repo.snapshot()
  let files: readonly Blob[] = []
  for (const record of records) {
    const file = await repo.loadFile(record.id)
    if (!file) throw new Error(`${record.name}의 원본을 찾지 못해 백업을 중단했습니다.`)
    files = [...files, new Blob([file.slice()])]
  }
  const header = new TextEncoder().encode(JSON.stringify({ ...rest, records })),
    prefix = new Uint8Array(PREFIX)
  if (header.length > MAX_HEADER_BYTES)
    throw new Error('도면이 너무 많아 한 파일로 백업할 수 없습니다. 끝난 도면을 정리한 뒤 다시 시도하세요.')
  prefix.set(new TextEncoder().encode(MAGIC))
  new DataView(prefix.buffer).setUint32(MAGIC.length, header.length)
  return new Blob([prefix, header, ...files], { type: 'application/octet-stream' })
}

async function readHeader(blob: Blob) {
  const prefix = await blob.slice(0, PREFIX).arrayBuffer()
  if (prefix.byteLength !== PREFIX || new TextDecoder().decode(prefix.slice(0, MAGIC.length)) !== MAGIC)
    throw new Error('백업 파일이 아님')
  const length = new DataView(prefix).getUint32(MAGIC.length)
  if (length > MAX_HEADER_BYTES) throw new Error('머리말이 너무 큼')
  const header = headerSchema.parse(JSON.parse(await blob.slice(PREFIX, PREFIX + length).text())),
    records = header.records.map(parseRecord)
  const offsets = records.map((_, i) => PREFIX + length + records.slice(0, i).reduce((n, r) => n + r.size, 0))
  const end = PREFIX + length + records.reduce((n, r) => n + r.size, 0)
  const verdicts = header.verdicts?.map(parseVerdict)
  if (new Set(verdicts?.map(v => v.pair)).size !== (verdicts?.length ?? 0)) throw new Error('같은 도면의 판정이 겹침')
  if (end !== blob.size || records.some(r => r.size > MAX_FILE_BYTES)) throw new Error('파일 크기가 맞지 않음')
  fillMissing(header.settings, DEFAULT_SETTINGS) // 원본을 옮기기 전에 잘못된 설정을 걸러낸다.
  return {
    settings: (now: Settings) => fillMissing(header.settings, now),
    equipment: header.equipment?.map(parseEquipment),
    verdicts,
    items: records.map((record, i) => ({ record, offset: offsets[i]! })),
  }
}

/** 새 ID로 원본을 하나씩 검증·저장한 뒤 마지막에 한 번에 바꾼다. 중간에 실패하면 기존 자료가 그대로 남는다. */
export async function restoreBackup(blob: Blob): Promise<number> {
  let saved: readonly string[] = []
  try {
    const { settings, equipment, verdicts, items } = await readHeader(blob),
      next = items.map(i => ({ ...i, record: { ...i.record, id: newId() } }))
    for (const { record, offset } of next) {
      const file = new Uint8Array(await blob.slice(offset, offset + record.size).arrayBuffer())
      if ((await sha256(file)) !== record.sha256) throw new Error(`${record.name}의 내용이 백업 당시와 다름`)
      saved = [...saved, record.id]
      await repo.stageFile(record.id, file)
    }
    await repo.replaceRecords(
      next.map(n => n.record),
      settings,
      equipment,
      verdicts,
    )
    return next.length
  } catch (error) {
    console.error('백업 복원 실패:', error)
    await repo.discardFiles(saved).catch((e: unknown) => console.error('임시 파일 정리 실패:', e))
    throw new Error('백업 파일이 올바르지 않거나 저장 공간이 부족해 복원하지 않았습니다. 기존 도면은 그대로입니다.')
  }
}
