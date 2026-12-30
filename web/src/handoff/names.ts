export type FileExt = 'pdf' | 'png' | 'jpg'
const MAX_NAME = 80,
  MAX_BYTES = 230

const bytesOf = (s: string) => new TextEncoder().encode(s).length
/** 파일 이름은 보통 255바이트까지다. 글자가 중간에 잘리지 않게 줄인다. */
const shorten = (chars: readonly string[]) =>
  chars.slice(0, MAX_NAME).reduce((s, c) => (bytesOf(s + c) <= MAX_BYTES ? s + c : s), '')

export const extOf = (b: Uint8Array): FileExt =>
  b[0] === 0x89 && b[1] === 0x50 ? 'png' : b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : 'pdf'

/** 압축을 풀 때 문제가 되는 글자를 없애고, 이름이 아니라 실제 내용에 맞는 확장자를 붙인다. */
export function safeName(name: string, ext: FileExt): string {
  const own = ext === 'jpg' ? /\.jpe?g$/i : new RegExp(`\\.${ext}$`, 'i')
  const base = shorten([
    ...name
      .normalize('NFC')
      .replace(own, '')
      .replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, '_')
      .replace(/^[.\s]+|[.\s]+$/g, ''),
  ])
  return `${base || '도면'}.${ext}`
}
