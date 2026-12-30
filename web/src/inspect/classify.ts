import type { Rotation, SourceKind } from '../domain/types'

const MIN_TEXT_CHARS = 20,
  MIN_SCAN_COVERAGE = 0.5,
  MIN_OUTLINE_PATHS = 50,
  MIN_DIRECTION_CHARS = 10,
  MIN_DIRECTION_SHARE = 0.6
const PAPERS = [
  ['A0', 1189, 841],
  ['A1', 841, 594],
  ['A2', 594, 420],
  ['A3', 420, 297],
  ['A4', 297, 210],
] as const

export interface PageFacts {
  readonly chars: number
  readonly imageCoverage: number
  readonly paths: number
}

export function classifyPage(f: PageFacts): SourceKind {
  if (f.chars >= MIN_TEXT_CHARS) return 'text'
  if (f.imageCoverage > MIN_SCAN_COVERAGE && f.paths < MIN_OUTLINE_PATHS) return 'scan'
  return f.paths >= MIN_OUTLINE_PATHS ? 'outlined' : 'unknown'
}

export interface PlacedImage {
  readonly coverage: number
  readonly dpi: number
  readonly width: number
}
const MIN_IMAGE_WIDTH = 16,
  MIN_PIECE_SHARE = 0.2

/** 스캐너가 한 쪽을 여러 조각으로 저장해도 하나의 스캔으로 본다. 해상도는 주요 조각 중 가장 낮은 값이다. */
export function summarizeImages(images: readonly PlacedImage[]): { imageCoverage: number; dpi: number | null } {
  const real = images.filter(i => i.width >= MIN_IMAGE_WIDTH),
    largest = Math.max(0, ...real.map(i => i.coverage))
  if (largest === 0) return { imageCoverage: 0, dpi: null }
  return {
    imageCoverage: Math.min(
      1,
      real.reduce((n, i) => n + i.coverage, 0),
    ),
    dpi: Math.min(...real.filter(i => i.coverage >= largest * MIN_PIECE_SHARE).map(i => i.dpi)),
  }
}

/** 글자층이 있어도 바탕이 이미지면 이미지 해상도가 중요하다. */
export const isImageBased = (f: PageFacts): boolean =>
  f.imageCoverage > MIN_SCAN_COVERAGE && f.paths < MIN_OUTLINE_PATHS

export interface TextRun {
  /** 화면 기준 시계 방향 각도 */ readonly angle: number
  readonly chars: number
}

/** 가장 많은 글자가 바로 서도록 돌려야 하는 시계 방향 각도 */
export function dominantRotation(runs: readonly TextRun[]): Rotation | null {
  const total = runs.reduce((n, r) => n + r.chars, 0)
  if (total < MIN_DIRECTION_CHARS) return null
  const quarter = (angle: number) => ((Math.round(angle / 90) % 4) + 4) % 4
  const share = ([0, 1, 2, 3] as const).map(
    q => runs.filter(r => quarter(r.angle) === q).reduce((n, r) => n + r.chars, 0) / total,
  )
  const best = share.indexOf(Math.max(...share))
  return share[best]! >= MIN_DIRECTION_SHARE ? ((((4 - best) % 4) * 90) as Rotation) : null
}

export function paperName(widthMm: number | null, heightMm: number | null): string {
  if (widthMm === null || heightMm === null) return '알 수 없음'
  const long = Math.max(widthMm, heightMm),
    short = Math.min(widthMm, heightMm)
  return (
    PAPERS.find(([, l, s]) => Math.abs(l - long) < 4 && Math.abs(s - short) < 4)?.[0] ??
    `${Math.round(widthMm)}×${Math.round(heightMm)}mm`
  )
}
