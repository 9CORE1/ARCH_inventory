import type { DrawingRecord } from '../domain/types'
import { summaryOf } from './summary'
import type { Verdict } from './types'
import { pairKey, statusFrom, type Context, type Status } from './verdict'

export interface Link {
  readonly a: DrawingRecord
  readonly b: DrawingRecord
  readonly status: Status
}
/** judged: 비동일품으로 판정한 쌍, critical: 직접 비교하면 중요 차이가 있는 쌍 */
export interface Conflict {
  readonly a: DrawingRecord
  readonly b: DrawingRecord
  readonly kind: 'judged' | 'critical'
}
/** 직접 동일품으로 판정하지 않았지만 다른 도면을 거쳐 함께 묶이는 쌍 */
export interface Indirect {
  readonly a: DrawingRecord
  readonly b: DrawingRecord
  /** 값이 다른 치수의 수 */ readonly different: number
  /** 추가 검토로 미룬 쌍인지 */ readonly hold: boolean
}
export interface Part {
  /** 먼저 등록한 순서 */ readonly members: readonly DrawingRecord[]
  readonly links: readonly Link[]
  readonly conflicts: readonly Conflict[]
  readonly indirect: readonly Indirect[]
}
export interface Parts {
  readonly parts: readonly Part[]
  /** 판정끼리 맞지 않아 한 부품으로 쓰지 않는 묶음 */
  readonly conflicted: readonly Part[]
  readonly recheck: readonly Link[]
  readonly holds: readonly Link[]
  readonly different: readonly Link[]
  /** 도면이 지워져 지금은 쓰지 않는 판정 */
  readonly orphans: readonly Verdict[]
}

const byAdded = (a: DrawingRecord, b: DrawingRecord) => a.addedAt.localeCompare(b.addedAt) || a.id.localeCompare(b.id)
/** 같은 파일은 먼저 등록한 한 장만 쓴다. */
const firstByFile = (records: readonly DrawingRecord[]): ReadonlyMap<string, DrawingRecord> =>
  new Map(
    [...records]
      .sort(byAdded)
      .reverse()
      .map(r => [r.sha256, r]),
  )
export const originalOf = (records: readonly DrawingRecord[], r: DrawingRecord): DrawingRecord =>
  firstByFile(records).get(r.sha256) ?? r

/** 두 도면이 모두 있는 판정만 쓴다. 지워진 도면을 다시 등록하면 판정도 되살아난다. */
function linksOf(records: readonly DrawingRecord[], verdicts: readonly Verdict[], ctx: Context): readonly Link[] {
  const files = firstByFile(records)
  return verdicts.flatMap(v => {
    const [a, b] = v.pair.split('|').map(s => files.get(s))
    if (!a || !b) return []
    const status = statusFrom(v, a, b, ctx)
    return status ? [{ a, b, status }] : []
  })
}

type Edge = readonly [DrawingRecord, DrawingRecord]
/** 이어진 도면끼리 모은다. */
function connect(edges: readonly Edge[]): readonly (readonly DrawingRecord[])[] {
  return edges.reduce<readonly (readonly DrawingRecord[])[]>((groups, edge) => {
    const touching = groups.filter(g => g.some(r => edge.some(e => e.id === r.id))),
      merged = new Map([...touching.flat(), ...edge].map(r => [r.id, r]))
    return [...groups.filter(g => !touching.includes(g)), [...merged.values()]]
  }, [])
}

const valid = (l: Link) => l.status.result === 'same' && l.status.stale === null
const pairsWith = (links: readonly Link[], test: (l: Link) => boolean): ReadonlySet<string> =>
  new Set(links.filter(test).map(l => pairKey(l.a, l.b)))
/** 직접 판정하지 않은 쌍까지 모두 본다. 이웃끼리는 확인 필요여도 양 끝은 중요 차이일 수 있다. */
function describe(found: readonly DrawingRecord[], links: readonly Link[], ctx: Context, except?: string): Part {
  // 값이 바뀌었어도 사람이 비동일품이라고 한 기록은 다시 판정할 때까지 지킨다.
  const members = [...found].sort(byAdded),
    inside = new Set(members.map(m => m.id)),
    direct = links.filter(l => valid(l) && inside.has(l.a.id)),
    same = pairsWith(direct, () => true),
    different = pairsWith(links, l => l.status.result === 'different'),
    hold = pairsWith(links, l => l.status.result === 'hold')
  const pairs = members
    .flatMap((a, i) => members.slice(i + 1).map(b => ({ a, b, key: pairKey(a, b), ...summaryOf(a, b, ctx.rules) })))
    .filter(p => p.key !== except)
  return {
    members,
    links: direct,
    indirect: pairs
      .filter(p => !same.has(p.key))
      .map(p => ({ a: p.a, b: p.b, different: p.different, hold: hold.has(p.key) })),
    conflicts: pairs.flatMap((p): Conflict[] =>
      different.has(p.key)
        ? [{ a: p.a, b: p.b, kind: 'judged' }]
        : p.critical > 0
          ? [{ a: p.a, b: p.b, kind: 'critical' }]
          : [],
    ),
  }
}

export function buildParts(records: readonly DrawingRecord[], verdicts: readonly Verdict[], ctx: Context): Parts {
  const links = linksOf(records, verdicts, ctx),
    all = connect(links.filter(valid).map(l => [l.a, l.b] as const)).map(members => describe(members, links, ctx)),
    files = new Set(records.map(r => r.sha256)),
    fresh = links.filter(l => l.status.stale === null)
  return {
    parts: all.filter(p => p.conflicts.length === 0),
    conflicted: all.filter(p => p.conflicts.length > 0),
    recheck: links.filter(l => l.status.stale !== null),
    holds: fresh.filter(l => l.status.result === 'hold'),
    different: fresh.filter(l => l.status.result === 'different'),
    orphans: verdicts.filter(v => v.log.at(-1)?.result !== 'cleared' && v.pair.split('|').some(s => !files.has(s))),
  }
}

export interface Preview {
  readonly members: readonly DrawingRecord[]
  readonly conflicts: readonly Conflict[]
  readonly indirect: readonly Indirect[]
  /** 다른 도면과 이어 주는 기존 판정 */ readonly via: readonly Link[]
}
/** 두 도면을 동일품으로 확정하면 함께 묶이는 도면과 모순. 이 쌍에 남아 있던 판정은 새 판정으로 바뀌므로 보지 않는다. */
export function previewSame(
  records: readonly DrawingRecord[],
  verdicts: readonly Verdict[],
  a: DrawingRecord,
  b: DrawingRecord,
  ctx: Context,
): Preview {
  const key = pairKey(a, b),
    links = linksOf(
      records,
      verdicts.filter(v => v.pair !== key),
      ctx,
    ),
    edge: Edge = [originalOf(records, a), originalOf(records, b)]
  const found =
      connect([...links.filter(valid).map(l => [l.a, l.b] as const), edge]).find(g =>
        g.some(r => r.sha256 === a.sha256),
      ) ?? edge,
    { members, conflicts, indirect, links: via } = describe(found, links, ctx, key)
  return { members, conflicts, indirect, via }
}

const has = (r: DrawingRecord) => (p: Part) => p.members.some(m => m.sha256 === r.sha256)
export const partOf = (p: Parts, r: DrawingRecord): Part | undefined => p.parts.find(has(r))
export const conflictOf = (p: Parts, r: DrawingRecord): Part | undefined => p.conflicted.find(has(r))
