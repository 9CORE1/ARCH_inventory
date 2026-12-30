import { z } from 'zod'
import { MAX_READINGS, MAX_TIME, MIN_TIME } from './csv'
import { isDay } from './days'
import { inOrder } from './gauge'
import type { Equipment, Sensor } from './types'

const id = z.string().min(1).max(100),
  name = z.string().trim().min(1).max(100),
  KINDS = [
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
const finite = z.number().refine(Number.isFinite),
  time = z.number().min(MIN_TIME).max(MAX_TIME)
const settingsShape = {
  name,
  unit: z.string().trim().max(20),
  direction: z.enum(['high', 'low']),
  warn: finite,
  alarm: finite,
}
const limitsMatch = (s: { direction: 'high' | 'low'; warn: number; alarm: number }) =>
  s.direction === 'high' ? s.alarm > s.warn : s.alarm < s.warn
export const sensorSettingsSchema = z.object(settingsShape).refine(limitsMatch)
export type SensorSettings = Pick<Sensor, 'name' | 'unit' | 'direction' | 'warn' | 'alarm'>

const sensorSchema = z
  .object({
    id,
    ...settingsShape,
    partIds: z.array(id),
    source: z.enum(['virtual', 'csv']).nullable(),
    readings: z
      .array(z.object({ t: time, v: finite }))
      .max(MAX_READINGS)
      .refine(rs => rs.every((r, i) => i === 0 || r.t > rs[i - 1]!.t)),
    closures: z.array(
      z.object({
        at: z.string(),
        until: time,
        level: z.enum(['ok', 'unknown', 'watch', 'warn', 'alarm']),
        result: z.enum(['fixed', 'normal']),
        note: z.string(),
      }),
    ),
    alert: z
      .object({
        level: z.enum(['warn', 'alarm']),
        since: time,
        limit: finite,
        direction: z.enum(['high', 'low']),
        late: z.boolean(),
      })
      .optional(),
    revision: z.number().int().nonnegative().optional(),
  })
  .refine(limitsMatch)
const day = z.string().refine(isDay),
  basis = z.object({ kind: z.enum(KINDS), text: z.string() }),
  size = finite.positive()
const gaugeSchema = z
  .object({
    id,
    label: z.string().min(1),
    basis,
    spot: z.string().min(1).max(50).optional(),
    lower: finite,
    upper: size,
    wearLimit: size.nullable(),
    records: z
      .array(
        z.object({ id, at: z.string(), day, v: size, note: z.string(), side: z.enum(['before', 'after']).optional() }),
      )
      .refine(rs => rs.every((r, i) => i === 0 || inOrder(rs[i - 1]!, r) <= 0)),
  })
  .refine(g => g.lower < g.upper && (g.wearLimit === null || g.wearLimit <= g.lower || g.wearLimit >= g.upper))
const taskSchema = z.object({ id, name, every: z.number().int().min(1).max(3650), from: day, replaces: z.boolean() }),
  workSchema = z.object({
    id,
    taskId: id.nullable(),
    name,
    day,
    at: z.string(),
    note: z.string(),
    replaced: z.boolean(),
  })
const equipmentSchema = z.object({
  id,
  name,
  place: z.string().max(100),
  addedAt: z.string(),
  sensors: z.array(sensorSchema),
  history: z.array(z.object({ at: z.string(), text: z.string() })),
  parts: z.array(
    z.object({
      id,
      name,
      sha256: z
        .string()
        .regex(/^[0-9a-f]{64}$/)
        .nullable(),
      fileName: z.string().nullable(),
      checks: z.array(z.object({ id, text: z.string(), basis: basis.nullable() })),
      gauges: z.array(gaugeSchema).optional(),
      tasks: z.array(taskSchema).optional(),
      works: z.array(workSchema).optional(),
    }),
  ),
})
export const parseEquipment = (value: unknown): Equipment => equipmentSchema.parse(value)
