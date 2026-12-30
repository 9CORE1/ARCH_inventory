import { z } from 'zod'
import { MAX_REASON, RESULTS, type Verdict } from './types'

const verdictSchema = z.object({
  pair: z
    .string()
    .regex(/^[0-9a-f]{64}\|[0-9a-f]{64}$/)
    .refine(s => s.slice(0, 64) < s.slice(65), '도면 순서가 맞지 않습니다'),
  names: z.tuple([z.string().max(500), z.string().max(500)]),
  log: z
    .array(
      z.object({
        result: z.enum(RESULTS),
        reason: z.string().max(MAX_REASON),
        at: z.string(),
        basis: z.string(),
        rules: z.array(z.string().max(500)).readonly().optional(),
      }),
    )
    .min(1),
})
export const parseVerdict = (value: unknown): Verdict => verdictSchema.parse(value)
