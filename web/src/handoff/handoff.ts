import { z } from 'zod'
import { compare, type Level, type Row } from '../domain/compare'
import { parseFeature } from '../domain/features'
import { ISSUES } from '../domain/labels'
import type { DrawingRecord, Evaluation, Issue, ItemKind, ReadingItem } from '../domain/types'
import { numbersOf } from './numbers'
import { blockersOf, referencesOf } from './readiness'

const text = z.string(),
  count = z.number().int().nonnegative(),
  ratio = z.number().min(0).max(1)
const value = z.object({
  value: text,
  readAs: text.nullable().describe('AI나 PDF에서 읽은 그대로의 글자. 사람이 추가한 값은 null'),
  source: z.enum(['pdf', 'ocr', 'human']),
  confidence: z.number().nullable().describe('문자 인식 신뢰도. 정답률이 아니다'),
  confirmed: z.boolean().describe('사람이 확인했는지'),
  page: z.number().int().positive(),
  bbox: z
    .tuple([ratio, ratio, ratio, ratio])
    .describe(
      '[왼쪽, 위, 오른쪽, 아래]. 왼쪽 위가 원점인 쪽 크기 비율. PDF 자체의 /Rotate는 적용하고, 이 자료의 rotation은 적용하기 전인 화면 기준',
    ),
})
const feature = value.extend({
  kind: z.enum(['hole', 'thread', 'dimension', 'roughness']),
  quantity: count.nullable().describe('도면에 적힌 개수. 적혀 있지 않으면 null이며 1개라는 뜻이 아니다'),
  prefix: text.nullable(),
  nominal: z.number().nullable().describe('표기 전체를 확실히 해석했을 때만 준다. null이면 value의 원문을 쓴다'),
  pitch: z.number().nullable(),
  condition: text.nullable().describe('공차·깊이 등 숫자 뒤에 적힌 조건'),
})
const difference = z.object({
  kind: text,
  target: text.nullable().describe('null은 찾지 못했다는 뜻이며, 도면에 없다는 뜻이 아니다'),
  reference: text.nullable().describe('null은 찾지 못했다는 뜻이며, 도면에 없다는 뜻이 아니다'),
  reason: text,
  unconfirmed: z.boolean().describe('사람이 확인하지 않은 값이 들어 있는지'),
})
const issue = z.object({ code: text, label: text, page: z.number().nullable(), detail: text })
const drawingSchema = z.object({
  id: text,
  unit: text.nullable().describe('사람이 확인한 단위. 없거나 여러 개면 null'),
  file: z.object({
    name: text,
    sha256: text,
    bytes: count,
    pageCount: count,
    pages: z.array(
      z.object({
        page: z.number().int().positive(),
        rotation: z.number().describe('바로 세우려면 시계 방향으로 돌릴 각도'),
        source: text,
        widthMm: z.number().nullable().describe('PDF의 /Rotate를 적용한 너비'),
        heightMm: z.number().nullable(),
        dpi: z.number().nullable(),
      }),
    ),
  }),
  openIssues: z.array(issue).describe('내보내기를 막지는 않지만 해결되지 않은 점'),
  acknowledged: z
    .array(issue.extend({ reason: text, at: text }))
    .describe('문제로 표시됐지만 사람이 이유를 남기고 넘긴 항목'),
  titleBlock: z.object({
    drawingNo: z.array(value),
    name: z.array(value),
    material: z.array(value),
    revision: z.array(value),
    unit: z.array(value),
    scale: z.array(value),
  }),
  features: z.array(feature),
  notes: z.array(value),
  excludedItems: count.describe('사람이 도면 값이 아니라고 제외한 수'),
})
export const handoffSchema = z.object({
  format: z.literal('drawing-precheck-handoff'),
  schemaVersion: z.literal('1.0'),
  exportedAt: text,
  notice: text,
  drawings: z.array(drawingSchema),
  pairs: z.array(
    z.object({
      target: text,
      reference: text,
      sameValues: count,
      comparedValues: count,
      criticalDifferences: z.array(difference),
      otherDifferences: z.array(difference),
      needsCheck: z.array(difference),
      uncompared: z.object({ target: count, reference: count }),
    }),
  ),
})
export type Handoff = z.infer<typeof handoffSchema>
export type HandoffDrawing = Handoff['drawings'][number]

export const NOTICE =
  '전문 솔루션에 넣기 전 사전 분석 자료이며, 부품이 같은지에 대한 판정이 아닙니다. 차이는 도면에서 읽은 값만 비교했고 형상은 비교하지 않았습니다.'

const valueOf = (i: ReadingItem) => ({
  value: i.text,
  readAs: i.raw,
  source: i.source,
  confidence: i.confidence,
  confirmed: i.status === 'confirmed',
  page: i.page,
  bbox: [...i.bbox] as [number, number, number, number],
})

const issueOf = (i: Issue) => ({ code: i.code, label: ISSUES[i.code], page: i.page, detail: i.detail })
const FEATURE_ORDER = ['hole', 'thread', 'dimension', 'roughness'] as const
function drawingOf(id: string, r: DrawingRecord, e: Evaluation): HandoffDrawing {
  const all = r.reading?.items ?? [],
    used = all.filter(i => i.status !== 'ignored'),
    of = (k: ItemKind) => used.filter(i => i.kind === k),
    units = [
      ...new Set(
        of('unit')
          .filter(i => i.status === 'confirmed')
          .map(i => parseFeature('unit', i.text).core),
      ),
    ]
  return {
    id,
    unit: units.length === 1 ? units[0]! : null,
    file: {
      name: r.name,
      sha256: r.sha256,
      bytes: r.size,
      pageCount: r.pageCount,
      pages: r.pages.map(p => ({
        page: p.page,
        rotation: r.rotations[String(p.page)] ?? 0,
        source: p.kind,
        widthMm: p.widthMm,
        heightMm: p.heightMm,
        dpi: p.dpi,
      })),
    },
    openIssues: e.issues.map(issueOf),
    acknowledged: e.acknowledged.map(i => {
      const a = r.acknowledged.find(x => x.key === i.key)
      return { ...issueOf(i), reason: a?.reason ?? '', at: a?.at ?? '' }
    }),
    titleBlock: {
      drawingNo: of('drawingNo').map(valueOf),
      name: of('name').map(valueOf),
      material: of('material').map(valueOf),
      revision: of('revision').map(valueOf),
      unit: of('unit').map(valueOf),
      scale: of('scale').map(valueOf),
    },
    features: FEATURE_ORDER.flatMap(kind => of(kind).map(i => ({ kind, ...valueOf(i), ...numbersOf(kind, i.text) }))),
    notes: [...of('note'), ...of('other')].map(valueOf),
    excludedItems: all.length - used.length,
  }
}

function pairOf(target: string, reference: string, a: DrawingRecord, b: DrawingRecord): Handoff['pairs'][number] {
  const c = compare(a, b),
    of = (level: Level) =>
      c.rows
        .filter(r => r.level === level)
        .map((r: Row) => ({
          kind: r.kind,
          target: r.a?.text ?? null,
          reference: r.b?.text ?? null,
          reason: r.reason,
          unconfirmed: r.unconfirmed,
        }))
  return {
    target,
    reference,
    sameValues: c.same,
    comparedValues: c.total,
    criticalDifferences: of('critical'),
    otherDifferences: of('different'),
    needsCheck: of('check'),
    uncompared: { target: c.uncompared.a, reference: c.uncompared.b },
  }
}

/** 전문 솔루션과 무관한 공통 자료. 솔루션 규격이 정해지면 이 자료를 받아 바꾸는 변환기를 따로 만든다. */
export function buildHandoff(
  targets: readonly DrawingRecord[],
  all: readonly DrawingRecord[],
  evaluations: ReadonlyMap<string, Evaluation>,
  at: string,
): Handoff {
  if (targets.length === 0) throw new Error('내보낼 도면을 고르세요.')
  const blocked = targets.find(t => blockersOf(t, all, evaluations).length > 0)
  if (blocked) throw new Error(`${blocked.name}: 아직 내보낼 수 없습니다. 전달 자료 화면에서 이유를 확인하세요.`)
  const links = targets.flatMap(t =>
    referencesOf(t, all, evaluations).flatMap(({ record }) => (record ? [[t, record] as const] : [])),
  )
  const included = [...new Map([...targets, ...links.map(([, b]) => b)].map(r => [r.sha256, r])).values()],
    ids = new Map(included.map((r, i) => [r.sha256, `D${String(i + 1).padStart(3, '0')}`]))
  return handoffSchema.parse({
    format: 'drawing-precheck-handoff',
    schemaVersion: '1.0',
    exportedAt: at,
    notice: NOTICE,
    drawings: included.map(r => drawingOf(ids.get(r.sha256)!, r, evaluations.get(r.id)!)),
    pairs: links.map(([a, b]) => pairOf(ids.get(a.sha256)!, ids.get(b.sha256)!, a, b)),
  } satisfies Handoff)
}
