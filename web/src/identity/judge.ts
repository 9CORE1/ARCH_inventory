import type { DrawingRecord } from '../domain/types'
import { originalOf, previewSame, type Conflict } from './groups'
import { summaryOf } from './summary'
import { MAX_REASON, type Result, type Verdict } from './types'
import { basisFor, blockersOf, ordered, pairKey, statusFrom, type Blocker, type Context } from './verdict'

export interface Request {
  /** 도면 ID */ readonly a: string
  readonly b: string
  readonly result: Result
  readonly reason: string
  /** 화면에서 보고 있던 비교값 */ readonly seen: string
  /** 화면에서 보고 있던 판정 이력의 수 */ readonly seenLog: number
  /** 화면의 비교에 쓰인 표기 규칙 */ readonly seenRules: readonly string[]
  readonly at: string
}

const CHANGED = '다른 곳에서 이 도면의 판정이 바뀌었습니다. 새 판정을 확인한 뒤 다시 판정하세요.'

export const blockerText = (b: Blocker): string =>
  b.code === 'SAME_FILE'
    ? '내용이 같은 파일입니다. 도면을 비교할 필요가 없습니다.'
    : b.code === 'NOT_READY'
      ? `${b.record.name}의 값 확인이나 보완이 끝나지 않았습니다.`
      : `중요 차이가 ${b.count}건 있습니다. 잘못 읽은 값이면 도면에서 먼저 고치고, 표기만 다른 값이면 표기 규칙으로 등록하세요.`
export const conflictText = ({ a, b, kind }: Conflict): string =>
  `${a.name}과(와) ${b.name}: ${kind === 'judged' ? '비동일품으로 판정한 기록이 있습니다' : '직접 비교하면 중요 차이가 있습니다'}`

/** 새 판정을 이력에 더한다. 막아야 할 이유가 있으면 이유를 담은 오류를 낸다. */
export function judge(
  records: readonly DrawingRecord[],
  verdicts: readonly Verdict[],
  ctx: Context,
  q: Request,
): Verdict {
  const a = records.find(r => r.id === q.a),
    b = records.find(r => r.id === q.b),
    reason = q.reason.trim()
  if (!a || !b) throw new Error('판정할 도면을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.')
  if (a.sha256 === b.sha256) throw new Error(blockerText({ code: 'SAME_FILE' }))
  if ([a, b].some(r => originalOf(records, r).id !== r.id))
    throw new Error('같은 파일이 이미 있습니다. 먼저 등록한 도면에서 판정하세요.')
  if (!reason || reason.length > MAX_REASON) throw new Error(`판정한 이유를 ${MAX_REASON}자 안으로 적으세요.`)
  if (q.seen !== basisFor(a, b)) throw new Error('판정하는 사이 도면 값이 바뀌었습니다. 차이를 다시 보고 판정하세요.')
  const { rules } = summaryOf(a, b, ctx.rules)
  if (q.seenRules.join() !== rules.join())
    throw new Error('판정하는 사이 표기 규칙이 바뀌었습니다. 차이를 다시 보고 판정하세요.')
  const pair = pairKey(a, b),
    known = verdicts.find(v => v.pair === pair)
  if (q.seenLog !== (known?.log.length ?? 0)) throw new Error(CHANGED)
  if (q.result === 'cleared' && !statusFrom(known, a, b, ctx)) throw new Error('취소할 판정이 없습니다.')
  if (q.result === 'same') {
    const why = [
      ...blockersOf(a, b, ctx).map(blockerText),
      ...previewSame(records, verdicts, a, b, ctx).conflicts.map(conflictText),
    ]
    if (why.length > 0) throw new Error(`동일품으로 확정하지 않았습니다. ${why.join(' ')}`)
  }
  const [x, y] = ordered(a, b)
  return {
    pair,
    names: [x.name, y.name],
    log: [...(known?.log ?? []), { result: q.result, reason, at: q.at, basis: q.seen, rules }],
  }
}

/** 도면이 지워져 비교 화면을 열 수 없는 판정을 취소한다. */
export function withdraw(v: Verdict, seenLog: number, reason: string, at: string): Verdict {
  const last = v.log.at(-1)
  if (v.log.length !== seenLog || !last) throw new Error(CHANGED)
  return { ...v, log: [...v.log, { result: 'cleared', reason, at, basis: last.basis }] }
}
