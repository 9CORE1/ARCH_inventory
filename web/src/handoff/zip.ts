export interface ZipEntry {
  readonly path: string
  readonly data: Uint8Array
}
const MAX_ZIP_BYTES = 0xffffffff - 1,
  MAX_FILES = 0xfffe,
  UTF8_NAMES = 0x0800

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (const b of data) c = TABLE[(c ^ b) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
/** [값, 바이트 수]를 작은 자리부터 적는다. */
function pack(fields: readonly (readonly [number, 2 | 4])[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(fields.reduce((n, [, size]) => n + size, 0)),
    view = new DataView(out.buffer)
  let at = 0
  for (const [value, size] of fields) {
    if (size === 2) view.setUint16(at, value, true)
    else view.setUint32(at, value, true)
    at += size
  }
  return out
}

/** 압축하지 않는 ZIP. 도면 파일은 이미 압축돼 있어 크기 차이가 작다. */
export async function makeZip(entries: Iterable<ZipEntry> | AsyncIterable<ZipEntry>, now: Date): Promise<Blob> {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1),
    date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  const body: Blob[] = [],
    index: Uint8Array<ArrayBuffer>[] = [],
    used = new Set<string>()
  let offset = 0
  for await (const { path, data } of entries) {
    if (used.has(path)) throw new Error('전달 자료에 같은 이름의 파일이 있습니다.')
    used.add(path)
    const name = new Uint8Array(new TextEncoder().encode(path)),
      common = [
        [UTF8_NAMES, 2],
        [0, 2],
        [time, 2],
        [date, 2],
        [crc32(data), 4],
        [data.length, 4],
        [data.length, 4],
        [name.length, 2],
        [0, 2],
      ] as const
    const head = pack([[0x04034b50, 4], [20, 2], ...common])
    index.push(pack([[0x02014b50, 4], [20, 2], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]]), name)
    body.push(new Blob([head, name, data.slice()]))
    offset += head.length + name.length + data.length
    if (offset > MAX_ZIP_BYTES || used.size > MAX_FILES)
      throw new Error('전달 자료가 너무 큽니다. 도면을 나눠 내보내세요.')
  }
  const size = index.reduce((n, b) => n + b.length, 0)
  if (offset + size > MAX_ZIP_BYTES) throw new Error('전달 자료가 너무 큽니다. 도면을 나눠 내보내세요.')
  return new Blob(
    [
      ...body,
      ...index,
      pack([
        [0x06054b50, 4],
        [0, 2],
        [0, 2],
        [used.size, 2],
        [used.size, 2],
        [size, 4],
        [offset, 4],
        [0, 2],
      ]),
    ],
    { type: 'application/zip' },
  )
}
