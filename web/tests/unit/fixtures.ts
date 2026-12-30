import type { DrawingRecord, PageInspection, PixelMetrics } from '../../src/domain/types'

export const pixels = (o: Partial<PixelMetrics> = {}): PixelMetrics => ({
  inkRatio: 0.02,
  sharpness: null,
  skewDeg: 0,
  rotationByLayout: 0,
  frame: { top: true, right: true, bottom: true, left: true },
  ...o,
})
export const page = (o: Partial<PageInspection> = {}): PageInspection => ({
  page: 1,
  kind: 'text',
  widthMm: 594,
  heightMm: 420,
  dpi: null,
  longEdgePx: null,
  rotationByText: 0,
  pixels: pixels(),
  ...o,
})
export const record = (o: Partial<DrawingRecord> = {}): DrawingRecord => ({
  id: 'a',
  name: 'a.pdf',
  size: 10,
  mime: 'application/pdf',
  sha256: 'a'.repeat(64),
  addedAt: '2026-12-29T00:00:00.000Z',
  status: 'done',
  openError: null,
  pageCount: 1,
  pages: [page()],
  rotations: {},
  acknowledged: [],
  history: [],
  ...o,
})
