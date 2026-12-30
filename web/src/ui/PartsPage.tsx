import { useState } from 'react'
import type { DrawingRecord } from '../domain/types'
import { conflictOf, partOf, type Indirect, type Link, type Part } from '../identity/groups'
import { conflictText } from '../identity/judge'
import { pairKey } from '../identity/verdict'
import { RESULT_LABELS, type Verdict } from '../identity/types'
import { Confirm, formatTime, linkTo } from './parts'
import { firstOf, partName } from './partName'
import { RulesSection } from './RulesSection'
import type { DrawingsStore } from './useDrawings'
import { VerdictTag } from './VerdictTag'

export function PartsPage({ store }: { store: DrawingsStore }) {
  const { parts, conflicted, recheck, holds, different, orphans } = store.parts,
    none = parts.length + conflicted.length + recheck.length + holds.length + different.length + orphans.length === 0
  return (
    <>
      <div className="title">
        <h1>부품 묶음</h1>
      </div>
      <p className="muted">
        사람이 동일품으로 판정한 도면을 한 부품으로 모읍니다. 도번이나 발주처가 달라도 함께 묶입니다.
      </p>
      {none && (
        <section className="empty">
          <p>아직 판정한 도면이 없습니다. 유사 후보에서 두 도면을 비교한 뒤 판정하세요.</p>
          <a className="button primary" href="#/candidates">
            유사 후보로
          </a>
        </section>
      )}
      {conflicted.map(p => (
        <PartCard key={p.members[0]!.id} part={p} />
      ))}
      <Pairs
        title="다시 확인할 판정"
        hint="판정한 뒤 값이 바뀌었거나, 도면에 보완할 문제가 생겼거나, 판정에 쓴 표기 규칙을 껐습니다. 동일품 판정은 다시 확인할 때까지 묶음에 쓰지 않고, 비동일품 판정은 계속 묶음을 막습니다."
        links={recheck}
      />
      {parts.map(p => (
        <PartCard key={p.members[0]!.id} part={p} />
      ))}
      <Pairs title="추가 검토" hint="사람이 결정을 미룬 도면입니다." links={holds} />
      <Pairs
        title="비동일품"
        hint="서로 다른 부품으로 판정한 도면입니다. 다른 도면을 거쳐서도 묶이지 않습니다."
        links={different}
      />
      {orphans.length > 0 && <Orphans store={store} items={orphans} />}
      <RulesSection store={store} />
    </>
  )
}

function PartCard({ part: { members, links, conflicts, indirect } }: { part: Part }) {
  const names = partName(members),
    bad = conflicts.length > 0
  return (
    <section className="part">
      <div className="row">
        <h2>{names}</h2>
        <span className={`tag ${bad ? 'critical' : 'selected'}`}>
          {bad ? '판정 충돌' : `동일품 ${members.length}장`}
        </span>
      </div>
      {bad && (
        <div className="alert">
          <strong>판정이 서로 맞지 않아 한 부품으로 쓰지 않습니다.</strong>
          <ul>
            {conflicts.map(c => (
              <li key={pairKey(c.a, c.b)}>
                {conflictText(c)}. <a href={linkTo('compare', c.a.id, c.b.id)}>이 쌍 보기</a>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>도번</th>
              <th>개정</th>
              <th>품명</th>
              <th>재질</th>
              <th>파일명</th>
            </tr>
          </thead>
          <tbody>
            {members.map(r => (
              <tr key={r.id}>
                <td>{firstOf(r, 'drawingNo')}</td>
                <td>{firstOf(r, 'revision')}</td>
                <td>{firstOf(r, 'name')}</td>
                <td>{firstOf(r, 'material')}</td>
                <td>
                  <a href={linkTo('drawing', r.id)}>{r.name}</a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <IndirectNote pairs={indirect} />
      <details open={bad || undefined}>
        <summary>근거로 쓴 판정 {links.length}건</summary>
        <LinkList links={links} />
      </details>
    </section>
  )
}

/** 사람이 직접 비교하지 않은 쌍이 있다는 것을 숨기지 않는다. */
export function IndirectNote({ pairs }: { pairs: readonly Indirect[] }) {
  if (pairs.length === 0) return null
  const different = pairs.filter(p => p.different > 0).length,
    hold = pairs.filter(p => p.hold).length
  return (
    <details open={hold > 0 || undefined}>
      <summary>
        직접 동일품으로 판정하지 않은 쌍 {pairs.length}개{different > 0 && `, 그중 치수가 다른 쌍 ${different}개`}
        {hold > 0 && `, 추가 검토 중인 쌍 ${hold}개`}
      </summary>
      <ul>
        {pairs.map(p => (
          <li key={pairKey(p.a, p.b)}>
            <a href={linkTo('compare', p.a.id, p.b.id)}>
              {p.a.name} ↔ {p.b.name}
            </a>
            {p.different > 0 && ` · 다른 치수 ${p.different}개`}
            {p.hold && ' · 추가 검토 중'}
          </li>
        ))}
      </ul>
    </details>
  )
}

function Orphans({ store, items }: { store: DrawingsStore; items: readonly Verdict[] }) {
  const [asking, setAsking] = useState<Verdict | null>(null)
  return (
    <section>
      <h2>도면이 지워진 판정 {items.length}건</h2>
      <p className="muted">지금은 쓰지 않습니다. 같은 파일을 다시 등록하고 값을 전과 같게 확인하면 다시 쓰입니다.</p>
      <ul className="candidates">
        {items.map(v => {
          const last = v.log.at(-1)!
          return (
            <li key={v.pair}>
              <div>
                {v.names.join(' ↔ ')}
                <p className="muted small">
                  {formatTime(last.at)} · {RESULT_LABELS[last.result]} · 이유: {last.reason}
                </p>
              </div>
              <button onClick={() => setAsking(v)}>판정 취소</button>
            </li>
          )
        })}
      </ul>
      {asking && (
        <Confirm
          title="판정을 취소할까요?"
          action="판정 취소"
          onClose={() => setAsking(null)}
          onConfirm={() => void store.withdraw(asking)}
        >
          {asking.names.join('과(와) ')}의 판정을 더는 쓰지 않습니다.
        </Confirm>
      )}
    </section>
  )
}

const LinkList = ({ links }: { links: readonly Link[] }) => (
  <ul className="candidates">
    {links.map(({ a, b, status }) => (
      <li key={pairKey(a, b)}>
        <div>
          <a href={linkTo('compare', a.id, b.id)}>
            {a.name} ↔ {b.name}
          </a>
          <p className="muted small">
            {formatTime(status.at)} · 이유: {status.reason}
            {status.stale && ` · ${status.stale}`}
          </p>
        </div>
        <VerdictTag status={status} />
      </li>
    ))}
  </ul>
)
const Pairs = ({ title, hint, links }: { title: string; hint: string; links: readonly Link[] }) =>
  links.length > 0 && (
    <section>
      <h2>
        {title} {links.length}건
      </h2>
      <p className="muted">{hint}</p>
      <LinkList links={links} />
    </section>
  )

/** 도면 화면에서 같은 부품으로 확정한 다른 도면을 보여 준다. */
export function SamePart({ store, record }: { store: DrawingsStore; record: DrawingRecord }) {
  const part = partOf(store.parts, record),
    others = part?.members.filter(m => m.sha256 !== record.sha256) ?? []
  if (conflictOf(store.parts, record))
    return (
      <section>
        <h2>동일품으로 판정한 도면</h2>
        <p className="alert">
          판정이 서로 맞지 않아 묶지 않았습니다. <a href="#/parts">충돌 확인하기</a>
        </p>
      </section>
    )
  if (others.length === 0) return null
  return (
    <section>
      <h2>동일품으로 판정한 도면</h2>
      <ul className="candidates">
        {others.map(r => (
          <li key={r.id}>
            <div>
              <a href={linkTo('drawing', r.id)}>{r.name}</a>
              <p className="muted small">도번 {firstOf(r, 'drawingNo')}</p>
            </div>
            <a href={linkTo('compare', record.id, r.id)}>비교</a>
          </li>
        ))}
      </ul>
    </section>
  )
}
