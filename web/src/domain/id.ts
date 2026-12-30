const hex = (bytes: Uint8Array) => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('')

/** UUID v4. crypto.randomUUID는 HTTP 주소에 없으므로 어디서나 되는 getRandomValues로 만든다. */
export function newId(): string {
  const bytes = crypto
    .getRandomValues(new Uint8Array(16))
    .map((b, i) => (i === 6 ? (b & 0x0f) | 0x40 : i === 8 ? (b & 0x3f) | 0x80 : b))
  return [bytes.slice(0, 4), bytes.slice(4, 6), bytes.slice(6, 8), bytes.slice(8, 10), bytes.slice(10)]
    .map(hex)
    .join('-')
}
