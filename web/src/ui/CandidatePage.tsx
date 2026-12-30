import { useMemo } from 'react'
import { findCandidates, isComparable, type Candidate } from '../domain/candidates'
import { decisionOf } from '../domain/decisions'
import { featuresOf } from '../domain/features'
import { valuesOf } from '../domain/reading'
import type { DrawingRecord } from '../domain/types'
import { blockersOf, statusOf } from '../identity/verdict'
import { KeptDetails } from './KeptDetails'
import { PartMatches } from './PartMatches'
import { VerdictTag } from './VerdictTag'
import { DecisionTag, GradeBadge, linkTo } from './parts'
import type { DrawingsStore } from './useDrawings'
import { backLink } from './visits'

const PER_GROUP = 5,
  MAX_MORE = 50

export function CandidatePage({ store, id }: { store: DrawingsStore; id: string | null }) {
  const target = store.records.find(r => r.id === id)
  if (!target) return <TargetList store={store} />
  return (
    <>
      <a href="#/candidates" onClick={backLink}>
        ← 도면 고르기
      </a>
      <div className="title">
        <h1>유사 후보: {target.name}</h1>
        <a className="button" href={linkTo('drawing', target.id)}>
          이 도면 열기
        </a>
      </div>
      <p className="muted">
        읽은 값이 겹치는 도면입니다. 같은 부품인지는 알 수 없으므로, 도면을 열어 비교한 뒤 비교 대상을 고르거나
        동일품인지 판정하세요.
      </p>
      <Results store={store} target={target} />
    </>
  )
}

function Results({ store, target }: { store: DrawingsStore; target: DrawingRecord }) {
  const found = useMemo(() => findCandidates(target, store.records, store.rules), [target, store.records, store.rules])
  if (!isComparable(target))
    return (
      <section className="empty">
        <p>비교할 치수·구멍·나사가 없습니다. 먼저 도면을 판독하고 값을 확인하세요.</p>
        <a className="button" href={linkTo('drawing', target.id)}>
          값 확인하러 가기
        </a>
      </section>
    )
  const excluded = found.filter(c => decisionOf(target, c.record)?.choice === 'excluded'),
    rest = found.filter(c => !excluded.includes(c))
  const lost = target.decisions?.filter(d => !found.some(c => c.record.sha256 === d.sha256)) ?? []
  const waiting = store.records.filter(
    r => r.id !== target.id && !isComparable(r) && store.evaluations.get(r.id)?.grade !== 'duplicate',
  ).length
  return (
    <>
      {!featuresOf(target).reviewed && (
        <p className="notice">
          이 도면에는 아직 확인하지 않은 값이 있습니다. 값을 확정하면 후보가 달라질 수 있습니다.{' '}
          <a href={linkTo('drawing', target.id)}>값 확인하기</a>
        </p>
      )}
      {lost.length > 0 && (
        <section>
          <h2>지금 비교할 수 없는 도면 {lost.length}장</h2>
          <p className="muted">전에 고르거나 제외한 도면이지만, 지워졌거나 판독값이 없습니다.</p>
          <ul>
            {lost.map(d => (
              <li key={d.sha256}>
                {d.name} ({d.choice === 'selected' ? '비교 대상' : '제외함'})
              </li>
            ))}
          </ul>
        </section>
      )}
      <PartMatches store={store} record={target} />
      {rest.length === 0 && (
        <section className="empty">
          <p>겹치는 값이 있는 도면을 찾지 못했습니다.</p>
        </section>
      )}
      <Group
        store={store}
        title="중요 차이를 찾지 못한 도면"
        hint="구멍·나사·재질에서 다른 점을 찾지 못했습니다. 읽지 못한 값이 있을 수 있으니 도면을 직접 비교하세요."
        target={target}
        items={rest.filter(c => c.comparison.critical === 0)}
      />
      <Group
        store={store}
        title="중요 차이가 있는 도면"
        hint="구멍·나사·재질 등이 다릅니다. 다른 값이 많이 겹쳐도 주의하세요."
        target={target}
        items={rest.filter(c => c.comparison.critical > 0)}
      />
      {excluded.length > 0 && (
        <Group
          store={store}
          title="제외한 도면"
          hint="비교할 필요가 없다고 표시한 도면입니다."
          target={target}
          items={excluded}
        />
      )}
      {waiting > 0 && <p className="muted">아직 비교할 값이 없어 찾지 못한 도면이 {waiting}장 있습니다.</p>}
    </>
  )
}

function Group({
  store,
  title,
  hint,
  target,
  items,
}: {
  store: DrawingsStore
  title: string
  hint: string
  target: DrawingRecord
  items: readonly Candidate[]
}) {
  if (items.length === 0) return null
  const list = (some: readonly Candidate[]) => (
    <ul className="candidates">
      {some.map(c => (
        <Item key={c.record.id} store={store} target={target} candidate={c} />
      ))}
    </ul>
  )
  return (
    <section>
      <h2>
        {title} {items.length}장
      </h2>
      <p className="muted">{hint}</p>
      {list(items.slice(0, PER_GROUP))}
      {items.length > PER_GROUP && (
        <KeptDetails name={`candidates.${title}`}>
          <summary>나머지 {items.length - PER_GROUP}장 보기</summary>
          {list(items.slice(PER_GROUP, PER_GROUP + MAX_MORE))}
          {items.length > PER_GROUP + MAX_MORE && (
            <p className="notice">
              겹치는 값이 많은 순으로 {PER_GROUP + MAX_MORE}장까지만 표시합니다. {items.length - PER_GROUP - MAX_MORE}
              장이 더 있습니다.
            </p>
          )}
        </KeptDetails>
      )}
    </section>
  )
}

function Item({
  store,
  target,
  candidate: { record, comparison: c, sameNumber },
}: {
  store: DrawingsStore
  target: DrawingRecord
  candidate: Candidate
}) {
  const no = record.reading ? valuesOf(record.reading, 'drawingNo')[0] : undefined
  const status = statusOf(store.verdicts, target, record, store.context),
    open = !status && blockersOf(target, record, store.context, c.critical).length === 0
  const worst = c.rows.filter(r => r.level === 'critical')
  return (
    <li>
      <div>
        <a href={linkTo('compare', target.id, record.id)}>{record.name}</a>
        <p className="muted small">
          {no ? `도번 ${no}` : '도번 없음'} · 같은 값 {c.same}/{c.total}개
          {c.sameUnconfirmed > 0 && `(미확인 ${c.sameUnconfirmed}개)`}
          {c.ruled > 0 && ` · 표기 규칙으로 같게 봄 ${c.ruled}개`}
          {c.different > 0 && ` · 다른 치수 ${c.different}개`}
          {c.check > 0 && ` · 확인 필요 ${c.check}개`}
          {c.uncompared.a + c.uncompared.b > 0 && ` · 비교하지 못한 값 ${c.uncompared.a + c.uncompared.b}개`}
        </p>
        {worst.length > 0 && (
          <p className="warn">
            {worst.map(r => `${r.a?.text ?? '없음'} ↔ ${r.b?.text ?? '없음'}`).join(', ')}
            {worst.some(r => r.unconfirmed) && ' (확인하지 않은 값 포함)'}
          </p>
        )}
      </div>
      <div className="row">
        {sameNumber && <span className="tag">같은 도번</span>}
        {open && <span className="tag">동일품 검토 가능</span>}
        <VerdictTag status={status} />
        <DecisionTag decision={decisionOf(target, record)} />
      </div>
    </li>
  )
}

function TargetList({ store }: { store: DrawingsStore }) {
  const rows = store.records.filter(r => isComparable(r) && store.evaluations.get(r.id)?.grade !== 'duplicate')
  return (
    <>
      <div className="title">
        <h1>유사 후보</h1>
      </div>
      <p className="muted">비교 대상을 찾을 도면을 고르세요. 판독을 마친 도면만 나옵니다.</p>
      {rows.length === 0 ? (
        <section className="empty">
          <p>아직 판독한 도면이 없습니다.</p>
          <a className="button primary" href="#/add">
            도면 등록
          </a>
        </section>
      ) : (
        <section className="scroll">
          <table>
            <thead>
              <tr>
                <th>상태</th>
                <th>파일명</th>
                <th>도번</th>
                <th>고른 비교 대상</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td>
                    <GradeBadge record={r} grade={store.evaluations.get(r.id)?.grade} />
                  </td>
                  <td>
                    <a href={linkTo('candidates', r.id)}>{r.name}</a>
                  </td>
                  <td>{(r.reading && valuesOf(r.reading, 'drawingNo')[0]) ?? '-'}</td>
                  <td>{r.decisions?.filter(d => d.choice === 'selected').length ?? 0}장</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  )
}
