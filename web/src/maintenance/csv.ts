import type { Measurement } from './types'

export const MAX_READINGS = 50_000,
  MAX_CSV_BYTES = 5 * 1024 * 1024
export const MIN_TIME = Date.UTC(2000, 0, 1),
  MAX_TIME = Date.UTC(2100, 0, 1)
const CLOCK_SKEW = 5 * 60_000,
  SHOWN_ERRORS = 3,
  MAX_CELL = 64

/** 한글 엑셀은 CSV를 EUC-KR로 저장하기도 한다. */
export function decodeCsv(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('euc-kr').decode(bytes)
  }
}

const LOCAL = /^(\d{4})[-./]\s?(\d{1,2})[-./]\s?(\d{1,2})\.?(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2})(\.\d{1,9})?)?)?$/,
  ZONED = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/
function timeOf(text: string): number | null {
  const z = ZONED.exec(text)
  if (z) {
    const t = Date.parse(text),
      day = new Date(Date.UTC(Number(z[1]), Number(z[2]) - 1, Number(z[3])))
    return Number.isNaN(t) || day.getUTCDate() !== Number(z[3]) ? null : t
  }
  const m = LOCAL.exec(text)
  if (!m) return null
  const [y, mo, d, h, mi, s] = [1, 2, 3, 4, 5, 6].map(i => Number(m[i] ?? 0)) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ],
    date = new Date(y, mo - 1, d, h, mi, s, Math.floor(Number(`0${m[7] ?? ''}`) * 1000))
  // 2월 30일이나 25시는 다른 날로 넘어가므로 거부한다.
  return date.getFullYear() === y &&
    date.getMonth() === mo - 1 &&
    date.getDate() === d &&
    date.getHours() === h &&
    mi < 60 &&
    s < 60
    ? date.getTime()
    : null
}
const valueOf = (text: string) => (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text) ? Number(text) : null)

/** 첫 열은 시각, 둘째 열은 값. 잘못된 줄을 몰래 건너뛰면 이상을 놓칠 수 있으므로 하나라도 있으면 전체를 거부한다. */
export function parseReadings(
  text: string,
  now: number,
): {
  readonly readings: readonly Measurement[]
  /** 시각과 값이 똑같아 하나로 합친 줄 수 */ readonly duplicates: number
} {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r\n|\r|\n/)
    .map((line, i) => ({
      no: i + 1,
      cells: line.split(line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',').map(c =>
        c
          .trim()
          .replace(/^"(.*)"$/, '$1')
          .trim(),
      ),
    }))
    .filter(l => l.cells.some(c => c !== ''))
  // 숫자가 든 첫 줄은 머리글이 아니라 깨진 측정값일 수 있다.
  const isHeader = (cells: readonly string[]) =>
    !/\d/.test(cells[0] ?? '') && valueOf((cells[1] ?? '').slice(0, MAX_CELL)) === null
  const body = lines[0] && isHeader(lines[0].cells) ? lines.slice(1) : lines
  if (body.length === 0) throw new Error('측정값이 없습니다. 첫 열에 시각, 둘째 열에 값을 넣으세요.')
  if (body.length > MAX_READINGS)
    throw new Error(`한 번에 ${MAX_READINGS.toLocaleString('ko-KR')}줄까지 넣을 수 있습니다.`)
  const rows = body
      .map(({ no, cells: all }) => ({ no, cells: all.map(c => (c.length > MAX_CELL ? '?' : c)) }))
      .map(({ no, cells }) => ({
        no,
        t: timeOf(cells[0] ?? ''),
        v: valueOf(cells[1] ?? ''),
        extra: cells.slice(2).some(c => c !== ''),
      })),
    wrong = rows.filter(
      r => r.t === null || r.v === null || !Number.isFinite(r.v) || r.extra || r.t < MIN_TIME || r.t > now + CLOCK_SKEW,
    )
  if (wrong.length > 0)
    throw new Error(
      `${wrong
        .slice(0, SHOWN_ERRORS)
        .map(r => `${r.no}번째 줄`)
        .join(
          ', ',
        )}${wrong.length > SHOWN_ERRORS ? ` 등 ${wrong.length}줄` : ''}을 읽을 수 없어 하나도 넣지 않았습니다. '2026-12-01 09:00,1.25'처럼 시각과 값 두 열만 있어야 하고, 앞으로 올 시각은 넣을 수 없습니다.`,
    )
  const sorted = rows.map(r => ({ t: r.t!, v: r.v! })).sort((a, b) => a.t - b.t),
    unique = sorted.filter((r, i) => i === 0 || r.t !== sorted[i - 1]!.t || r.v !== sorted[i - 1]!.v)
  if (unique.some((r, i) => i > 0 && r.t === unique[i - 1]!.t))
    throw new Error('같은 시각에 다른 값이 있어 넣지 않았습니다. 센서 하나의 값만 들어 있는지 확인하세요.')
  return { readings: unique, duplicates: sorted.length - unique.length }
}
