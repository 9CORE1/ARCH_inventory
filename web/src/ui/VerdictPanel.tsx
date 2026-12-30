import { useMemo, useRef, useState } from 'react'
import { rulesIn, type Comparison } from '../domain/compare'
import type { FeatureKind } from '../domain/features'
import { FEATURE_KINDS } from '../domain/features'
import { ITEMS } from '../domain/labels'
import type { DrawingRecord } from '../domain/types'
import { conflictOf, partOf, previewSame } from '../identity/groups'
import { blockerText, conflictText } from '../identity/judge'
import { MAX_REASON, RESULT_LABELS, type Result } from '../identity/types'
import { basisFor, blockersOf, pairKey, statusOf } from '../identity/verdict'
import { formatTime, linkTo } from './parts'
import { IndirectNote } from './PartsPage'
import type { DrawingsStore } from './useDrawings'
import { VerdictTag } from './VerdictTag'

interface Props {
  readonly store: DrawingsStore
  readonly a: DrawingRecord
  readonly b: DrawingRecord
  readonly result: Comparison
}

export function VerdictPanel({ store, a, b, result }: Props) {
  const { verdicts, context, records } = store,
    status = statusOf(verdicts, a, b, context),
    log = verdicts.find(v => v.pair === pairKey(a, b))?.log ?? [],
    part = partOf(store.parts, a),
    clash = conflictOf(store.parts, a) ?? conflictOf(store.parts, b)
  const blockers = blockersOf(a, b, context, result.critical),
    { members, conflicts, indirect, via } = useMemo(
      () => previewSame(records, verdicts, a, b, context),
      [records, verdicts, a, b, context],
    ),
    fixed = status?.result === 'same' && !status.stale
  const [reason, setReason] = useState(''),
    [message, setMessage] = useState<{ readonly text: string; readonly bad: boolean } | null>(null),
    note = useRef<HTMLParagraphElement>(null)
  const save = async (choice: Result) => {
    const error = await store.judge({
      a: a.id,
      b: b.id,
      result: choice,
      reason,
      seen: basisFor(a, b),
      seenLog: log.length,
      seenRules: rulesIn(result),
    })
    // 거절됐으면 적은 이유는 남겨 두어 다시 쓰지 않게 한다.
    if (error === null) setReason('')
    setMessage(
      error === null
        ? {
            text:
              choice === 'cleared'
                ? '판정을 취소했습니다. 이력은 남아 있습니다.'
                : `판정을 저장했습니다: ${RESULT_LABELS[choice]}`,
            bad: false,
          }
        : { text: error, bad: true },
    )
    note.current?.focus()
  }
  return (
    <section className="verdict">
      <div className="row">
        <h2>동일품 판정</h2>
        <VerdictTag status={status} />
      </div>
      <p className="muted">판정은 사람이 합니다. 형상은 비교하지 않았으므로 위의 두 도면을 직접 보고 판단하세요.</p>
      <Rates result={result} />
      <p ref={note} role="status" tabIndex={-1} className={message ? (message.bad ? 'alert' : 'notice') : ''}>
        {message?.text}
      </p>
      {clash && (
        <p className="alert">
          이 도면이 든 묶음은 판정이 서로 맞지 않아 쓰지 않습니다. <a href="#/parts">충돌 확인하기</a>
        </p>
      )}
      {status?.stale && (
        <p className="alert">
          {status.stale}. 지금은 이 판정을{' '}
          {status.result === 'same' ? '부품 묶음에 쓰지 않습니다.' : '다시 확인해야 합니다.'} 차이를 다시 보고
          판정하세요.
        </p>
      )}
      {status && (
        <p>
          {formatTime(status.at)} · 이유: {status.reason}
          {fixed && part && (
            <>
              {' '}
              · <a href="#/parts">부품 묶음 {part.members.length}장 보기</a>
            </>
          )}
        </p>
      )}
      {fixed ? null : blockers.length + conflicts.length > 0 ? (
        <div className="alert">
          <strong>지금은 동일품으로 확정할 수 없습니다.</strong>
          <ul>
            {blockers.map((x, i) => (
              <li key={i}>
                {blockerText(x)}
                {x.code === 'NOT_READY' && (
                  <>
                    {' '}
                    <a href={linkTo('drawing', x.record.id)}>확인하러 가기</a>
                  </>
                )}
              </li>
            ))}
            {conflicts.map(c => (
              <li key={pairKey(c.a, c.b)}>
                {conflictText(c)}. <a href={linkTo('compare', c.a.id, c.b.id)}>이 쌍 보기</a>
              </li>
            ))}
          </ul>
          {conflicts.length > 0 && via.length > 0 && (
            <>
              <p>아래의 동일품 판정 때문에 함께 이어집니다. 잘못된 판정이 있으면 그 판정을 먼저 취소하세요.</p>
              <ul>
                {via.map(l => (
                  <li key={pairKey(l.a, l.b)}>
                    <a href={linkTo('compare', l.a.id, l.b.id)}>
                      {l.a.name} ↔ {l.b.name}
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      ) : (
        status === null && (
          <p className="notice">
            동일품 검토 가능: 값 확인이 끝났고 중요 차이를 찾지 못했습니다. 같은 부품이라는 뜻은 아닙니다.
          </p>
        )
      )}
      {!fixed && conflicts.length === 0 && members.length > 2 && (
        <p className="notice">
          동일품으로 확정하면 이미 묶인 도면까지 {members.length}장이 한 부품이 됩니다:{' '}
          {members.map(m => m.name).join(', ')}
        </p>
      )}
      {!fixed && conflicts.length === 0 && <IndirectNote pairs={indirect} />}
      <JudgeForm
        key={[log.length, basisFor(a, b), result.critical, result.different, result.check, ...rulesIn(result)].join(
          '|',
        )}
        result={result}
        reason={reason}
        onReason={setReason}
        canSame={blockers.length + conflicts.length === 0}
        canClear={status !== null}
        onSave={save}
      />
      {log.length > 0 && (
        <details>
          <summary>판정 이력 {log.length}건</summary>
          <ol className="history">
            {log.map((l, i) => (
              <li key={i}>
                <time dateTime={l.at}>{formatTime(l.at)}</time> <b>{RESULT_LABELS[l.result]}</b> {l.reason}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  )
}

/** 항목별로 같은 값의 수. 합쳐서 점수로 만들지 않는다. */
function Rates({ result }: { result: Comparison }) {
  const count = (kind: FeatureKind) => {
    const rows = result.rows.filter(r => r.kind === kind && (r.a || r.b))
    return [rows.filter(r => r.level === 'same').length, rows.length] as const
  }
  const rates = FEATURE_KINDS.map(k => [k, ...count(k)] as const).filter(([, , total]) => total > 0)
  return (
    <p className="rates">
      {rates.map(([k, same, total]) => (
        <span key={k} className="tag">
          {ITEMS[k]} 같음 {same}/{total}
        </span>
      ))}
      {result.ruled > 0 && <span className="tag">표기 규칙으로 같게 봄 {result.ruled}개</span>}
    </p>
  )
}

interface FormProps {
  readonly result: Comparison
  readonly reason: string
  readonly onReason: (text: string) => void
  readonly canSame: boolean
  readonly canClear: boolean
  readonly onSave: (r: Result) => Promise<void>
}
function JudgeForm({ result, reason, onReason, canSame, canClear, onSave }: FormProps) {
  const [shape, setShape] = useState(false),
    [rest, setRest] = useState(false),
    [busy, setBusy] = useState(false)
  const open = result.different + result.check + result.uncompared.a + result.uncompared.b,
    empty = !reason.trim(),
    checked = shape && (open === 0 || rest)
  const send = async (r: Result) => {
    setBusy(true)
    try {
      await onSave(r)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="reason" onSubmit={e => e.preventDefault()}>
      <label>
        판정한 이유
        <textarea
          required
          rows={2}
          maxLength={MAX_REASON}
          value={reason}
          onChange={e => onReason(e.target.value)}
          placeholder="예: 발주처만 다르고 형상과 치수가 같음"
        />
      </label>
      {canSame && (
        <>
          <label className="check">
            <input type="checkbox" checked={shape} onChange={e => setShape(e.target.checked)} />두 도면의 형상을 직접
            비교했습니다
          </label>
          {open > 0 && (
            <label className="check">
              <input type="checkbox" checked={rest} onChange={e => setRest(e.target.checked)} />
              다른 치수 {result.different}개, 확인 필요 {result.check}개, 비교하지 못한 값{' '}
              {result.uncompared.a + result.uncompared.b}개를 확인했습니다
            </label>
          )}
        </>
      )}
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={busy || empty || !canSame || !checked}
          onClick={() => void send('same')}
        >
          동일품
        </button>
        <button type="button" disabled={busy || empty} onClick={() => void send('different')}>
          비동일품
        </button>
        <button type="button" disabled={busy || empty} onClick={() => void send('hold')}>
          추가 검토
        </button>
        {canClear && (
          <button type="button" className="danger" disabled={busy || empty} onClick={() => void send('cleared')}>
            판정 취소
          </button>
        )}
      </div>
      <p className="muted small">
        {empty
          ? '이유를 적으면 판정할 수 있습니다.'
          : canSame && !checked
            ? '동일품으로 확정하려면 위의 확인 항목을 모두 체크하세요.'
            : '\u00a0'}
      </p>
    </form>
  )
}
