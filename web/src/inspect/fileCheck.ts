export const MAX_FILE_BYTES = 100 * 1024 * 1024
export type FileCheck =
  { readonly ok: true; readonly type: 'pdf' | 'image' } | { readonly ok: false; readonly reason: string }

const startsWith = (b: Uint8Array, sig: readonly number[], at = 0) => sig.every((v, i) => b[at + i] === v)
const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d],
  PNG = [0x89, 0x50, 0x4e, 0x47],
  JPG = [0xff, 0xd8, 0xff]
const PDF_HEADER_SEARCH = 1024

export function checkFile(bytes: Uint8Array, size: number): FileCheck {
  if (size === 0) return { ok: false, reason: '빈 파일입니다.' }
  if (size > MAX_FILE_BYTES)
    return { ok: false, reason: `${MAX_FILE_BYTES / 1024 / 1024}MB보다 큰 파일은 등록할 수 없습니다.` }
  if (startsWith(bytes, PNG) || startsWith(bytes, JPG)) return { ok: true, type: 'image' }
  for (let i = 0; i < Math.min(PDF_HEADER_SEARCH, bytes.length); i++)
    if (startsWith(bytes, PDF, i)) return { ok: true, type: 'pdf' }
  return { ok: false, reason: 'PDF, PNG, JPG 파일만 등록할 수 있습니다.' }
}
