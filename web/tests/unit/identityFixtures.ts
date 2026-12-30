import { evaluateAll } from '../../src/domain/evaluate'
import { DEFAULT_SETTINGS } from '../../src/domain/settings'
import { NO_RULES, type Rules } from '../../src/domain/rules'
import type { DrawingRecord, ItemKind, ReadingItem } from '../../src/domain/types'
import * as groups from '../../src/identity/groups'
import { judge, type Request } from '../../src/identity/judge'
import type { Result, Verdict } from '../../src/identity/types'
import * as verdict from '../../src/identity/verdict'
import { record } from './fixtures'

const { basisFor, pairKey } = verdict
export type V = readonly [ItemKind, string, ReadingItem['status']?]
export const hash = (id: string) =>
    [...id]
      .map(c => c.charCodeAt(0).toString(16))
      .join('')
      .padEnd(64, '0'),
  at = '2026-12-29T05:00:00.000Z'
export const drawing = (
  id: string,
  thread = 'M20x1.5',
  extra: readonly V[] = [],
  o: Partial<DrawingRecord> = {},
): DrawingRecord =>
  record({
    id,
    name: `${id}.pdf`,
    sha256: hash(id),
    addedAt: `2026-12-2${id.charCodeAt(0) % 9}T00:00:00.000Z`,
    reading: {
      status: 'done',
      engine: 'e',
      readAt: 't',
      pages: [{ page: 1, rotation: 0 }],
      hidden: 0,
      emptyLabels: [],
      items: (
        [
          ['drawingNo', `NO-${id}`],
          ['material', 'S45C'],
          ['unit', 'mm'],
          ['hole', '6-Ø14'],
          ['thread', thread],
          ['dimension', 'Ø120'],
          ...extra,
        ] as V[]
      ).map(([kind, text, status = 'confirmed'], i) => ({
        id: `t${i}`,
        page: 1,
        kind,
        text,
        raw: text,
        source: 'pdf',
        confidence: null,
        bbox: [0.1, 0.1, 0.2, 0.2],
        turn: 0,
        corrected: false,
        incomplete: false,
        status,
      })),
    },
    ...o,
  })
export const context = (all: readonly DrawingRecord[], rules: Rules = NO_RULES) => ({
  evaluations: evaluateAll(all, DEFAULT_SETTINGS),
  rules,
})
export const ask = (a: DrawingRecord, b: DrawingRecord, result: Result, o: Partial<Request> = {}): Request => ({
  a: a.id,
  b: b.id,
  result,
  reason: '도면을 직접 비교함',
  seen: basisFor(a, b),
  seenLog: 0,
  seenRules: [],
  at,
  ...o,
})
/** 판정을 차례로 남긴다 */
export const after = (
  all: readonly DrawingRecord[],
  ...steps: readonly (readonly [DrawingRecord, DrawingRecord, Result])[]
) =>
  steps.reduce<readonly Verdict[]>((vs, [a, b, r]) => {
    const v = judge(
      all,
      vs,
      context(all),
      ask(a, b, r, { seenLog: vs.find(x => x.pair === pairKey(a, b))?.log.length ?? 0 }),
    )
    return [...vs.filter(x => x.pair !== v.pair), v]
  }, [])
export const [a, b, c, d] = [drawing('a'), drawing('b'), drawing('c'), drawing('d')] as const,
  ALL = [a, b, c, d]
export const names = (rs: readonly DrawingRecord[] | undefined) =>
  rs
    ?.map(r => r.id)
    .sort()
    .join('')
export const buildParts = (all: readonly DrawingRecord[], vs: readonly Verdict[]) =>
  groups.buildParts(all, vs, context(all))
export const previewSame = (
  all: readonly DrawingRecord[],
  vs: readonly Verdict[],
  a: DrawingRecord,
  b: DrawingRecord,
) => groups.previewSame(all, vs, a, b, context(all))
export const statusOf = (vs: readonly Verdict[], a: DrawingRecord, b: DrawingRecord) =>
  verdict.statusOf(vs, a, b, context([a, b]))
