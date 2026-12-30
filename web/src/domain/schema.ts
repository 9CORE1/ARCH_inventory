import { z } from 'zod'
import { ANALYSIS_KEYS, isRole, PART_TYPES, type Role } from './partKinds'
import type { DrawingRecord } from './types'

const rotation = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)])
const size = z.number().nonnegative().nullable()
const pageSchema = z.object({
  page: z.number().int().positive(),
  kind: z.enum(['text', 'outlined', 'scan', 'image', 'unknown']),
  widthMm: size,
  heightMm: size,
  dpi: size,
  longEdgePx: size,
  rotationByText: rotation.nullable(),
  pixels: z.object({
    inkRatio: z.number(),
    sharpness: z.number().nullable(),
    skewDeg: z.number(),
    rotationByLayout: rotation.nullable(),
    frame: z.object({ top: z.boolean(), right: z.boolean(), bottom: z.boolean(), left: z.boolean() }),
  }),
})
const KINDS = [
  'drawingNo',
  'name',
  'material',
  'revision',
  'unit',
  'scale',
  'dimension',
  'hole',
  'thread',
  'roughness',
  'note',
  'other',
  'unread',
] as const
const rotationSchema = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)])
const ratio = z.number().min(0).max(1)
const readingSchema = z.object({
  status: z.enum(['done', 'failed']),
  engine: z.string(),
  readAt: z.string(),
  hidden: z.number().int().nonnegative(),
  pages: z.array(z.object({ page: z.number().int().positive(), rotation: rotationSchema })),
  emptyLabels: z.array(z.enum(KINDS)),
  items: z.array(
    z.object({
      id: z.string(),
      page: z.number().int().positive(),
      kind: z.enum(KINDS),
      text: z.string(),
      raw: z.string().nullable(),
      source: z.enum(['pdf', 'ocr', 'human']),
      confidence: z.number().nullable(),
      bbox: z.tuple([ratio, ratio, ratio, ratio]),
      turn: rotationSchema,
      corrected: z.boolean(),
      incomplete: z.boolean(),
      status: z.enum(['pending', 'confirmed', 'ignored']),
      role: z.custom<Role>(v => typeof v === 'string' && isRole(v)).optional(),
    }),
  ),
})
const recordSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(500),
    size: z.number().nonnegative(),
    mime: z.string().max(100),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    addedAt: z.string(),
    status: z.enum(['queued', 'done', 'failed']),
    openError: z.enum(['encrypted', 'corrupt', 'unsupported']).nullable(),
    pageCount: z.number().int().nonnegative(),
    pages: z.array(pageSchema),
    rotations: z.record(z.string(), rotation),
    acknowledged: z.array(
      z.object({ key: z.string(), severity: z.enum(['reject', 'fix', 'info']), reason: z.string(), at: z.string() }),
    ),
    history: z.array(z.object({ at: z.string(), text: z.string() })),
    reading: readingSchema.optional(),
    decisions: z
      .array(
        z.object({
          sha256: z.string().regex(/^[0-9a-f]{64}$/),
          name: z.string(),
          choice: z.enum(['selected', 'excluded']),
          basis: z.string(),
          at: z.string(),
        }),
      )
      .optional(),
    analysis: z
      .object({
        partType: z.enum(PART_TYPES),
        items: z.array(z.enum(ANALYSIS_KEYS)),
        page: z.union([z.literal('all'), z.number().int().positive()]).optional(),
        kept: z.partialRecord(z.enum(PART_TYPES), z.array(z.enum(ANALYSIS_KEYS))).optional(),
      })
      .optional(),
    category: z.object({ id: z.string().min(1).max(100), name: z.string(), at: z.string() }).optional(),
  })
  .refine(
    r => r.pages.length <= r.pageCount && (r.status !== 'done' || r.openError !== null || r.pageCount > 0),
    '점검 결과의 앞뒤가 맞지 않습니다',
  )
export const parseRecord = (value: unknown): DrawingRecord => recordSchema.parse(value)
