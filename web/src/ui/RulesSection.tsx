import { useMemo, useState } from 'react'
import type { Comparison } from '../domain/compare'
import type { Offer, Rule } from '../domain/rules'
import type { Link } from '../identity/groups'
import { againstOf, offersIn, proposalsFrom } from '../identity/match'
import { pairKey } from '../identity/verdict'
import { Confirm, formatTime, linkTo } from './parts'
import type { DrawingsStore } from './useDrawings'

/** 이유를 적고 한 번 더 확인한 뒤 등록한다. 모든 도면에 적용되기 때문이다. */
function RuleForm({ store, offer, material }: { store: DrawingsStore; offer: Offer; material: boolean }) {
  const [reason, setReason] = useState(''),
    [asking, setAsking] = useState(false),
    empty = !reason.trim()
  return (
    <form
      className="row"
      onSubmit={e => {
        e.preventDefault()
        if (!empty) setAsking(true)
      }}
    >
      <label className="grow">
        같게 보는 이유
        <input
          required
          maxLength={300}
          value={reason}
          onChange={e => setReason(e.target.value)}
          placeholder="예: 규격 이름만 바뀐 같은 재질"
        />
      </label>
      <button disabled={empty}>규칙으로 등록</button>
      {asking && (
        <Confirm
          title="표기 규칙으로 등록할까요?"
          action="등록"
          onClose={() => setAsking(false)}
          onConfirm={() => void store.setRule(offer, reason.trim(), true)}
        >
          {offer.label}. 모든 도면에 적용됩니다.{' '}
          {material
            ? '이 재질 차이를 더는 중요 차이로 알리지 않습니다.'
            : '이 차이를 더는 확인 필요로 알리지 않습니다.'}
        </Confirm>
      )}
    </form>
  )
}
const isMaterial = (o: Offer) => o.key.startsWith('material|')

/** 비교 화면: 뜻은 같고 표기만 다른 차이를 그 자리에서 등록한다. */
export function RuleOffers({ store, result }: { store: DrawingsStore; result: Comparison }) {
  const offers = useMemo(
    () =>
      offersIn(result)
        .filter(o => !store.rules.has(o.key))
        .map(o => ({
          ...o,
          against: againstOf(o.key, store.parts.different),
          refused: store.settings.rules.some(r => r.key === o.key),
        })),
    [result, store.rules, store.parts, store.settings],
  )
  if (offers.length === 0) return null
  return (
    <section>
      <h2>표기만 다른 값인가요?</h2>
      <p className="muted">
        뜻이 같은데 다르게 적은 것이면 규칙으로 등록하세요. 다음 도면부터 같은 값으로 봅니다. 잘못 읽은 값이면 도면에서
        고치세요.
      </p>
      <ul className="candidates rules">
        {offers.map(o => (
          <li key={o.key}>
            <div className="grow">
              <b>{o.label}</b>
              {o.refused && <p className="muted small">전에 쓰지 않기로 한 규칙입니다. 필요할 때만 다시 등록하세요.</p>}
              <Against links={o.against} />
              <RuleForm store={store} offer={o} material={isMaterial(o)} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

const Pairs = ({ links }: { links: readonly Link[] }) => (
  <>
    {links.slice(0, 3).map((l, i) => (
      <span key={pairKey(l.a, l.b)}>
        {i > 0 && ', '}
        <a href={linkTo('compare', l.a.id, l.b.id)}>
          {l.a.name} ↔ {l.b.name}
        </a>
      </span>
    ))}
    {links.length > 3 && ` 외 ${links.length - 3}쌍`}
  </>
)

const Against = ({ links }: { links: readonly Link[] }) =>
  links.length > 0 && (
    <p className="warn">
      비동일품으로 판정한 {links.length}쌍에서도 나왔으니 주의하세요: <Pairs links={links} />
    </p>
  )

/** 다시 쓸 때도 모든 도면에 적용되므로 처음 등록할 때처럼 이유와 확인을 받는다. */
function SavedRule({ store, rule: r }: { store: DrawingsStore; rule: Rule }) {
  return (
    <li>
      <div className="grow">
        <b>{r.label}</b>
        <p className="muted small">
          {formatTime(r.at)} · 이유: {r.reason}
        </p>
        {r.log.length > 0 && (
          <details>
            <summary>앞선 결정 {r.log.length}건</summary>
            <ul>
              {r.log.map((l, i) => (
                <li key={i}>
                  {formatTime(l.at)} · {l.approved ? '등록' : '쓰지 않음'} · {l.reason}
                </li>
              ))}
            </ul>
          </details>
        )}
        {!r.approved && <RuleForm store={store} offer={r} material={isMaterial(r)} />}
      </div>
      {r.approved && <button onClick={() => void store.setRule(r, '쓰지 않기로 함', false)}>쓰지 않기</button>}
    </li>
  )
}

export function RulesSection({ store }: { store: DrawingsStore }) {
  const saved = store.settings.rules,
    proposals = useMemo(() => proposalsFrom(store.parts, new Set(saved.map(r => r.key))), [store.parts, saved]),
    on = saved.filter(r => r.approved),
    off = saved.filter(r => !r.approved)
  const list = (rules: typeof saved) => (
    <ul className="candidates rules">
      {rules.map(r => (
        <SavedRule key={r.key} store={store} rule={r} />
      ))}
    </ul>
  )
  return (
    <section>
      <h2>표기 규칙</h2>
      <p className="muted">
        뜻은 같고 적는 방법만 다른 값을 같게 보는 규칙입니다. 사람이 등록한 것만 쓰며, 규칙으로 같게 본 값은 비교 화면에
        표시합니다.
      </p>
      {proposals.length > 0 && (
        <>
          <h3>등록을 검토할 규칙 {proposals.length}개</h3>
          <ul className="candidates rules">
            {proposals.map(p => (
              <li key={p.key}>
                <div className="grow">
                  <b>{p.label}</b>
                  <p className="muted small">
                    동일품으로 판정한 {p.support.length}쌍에서 나온 차이입니다: <Pairs links={p.support} />
                  </p>
                  <Against links={p.against} />
                  <RuleForm store={store} offer={p} material={isMaterial(p)} />
                </div>
                <button onClick={() => void store.setRule(p, '제안을 쓰지 않기로 함', false)}>제안 안 함</button>
              </li>
            ))}
          </ul>
        </>
      )}
      {on.length > 0 ? (
        <>
          <h3>쓰고 있는 규칙 {on.length}개</h3>
          {list(on)}
        </>
      ) : (
        <p className="muted">등록한 규칙이 없습니다.</p>
      )}
      {off.length > 0 && (
        <details>
          <summary>쓰지 않는 규칙 {off.length}개</summary>
          {list(off)}
        </details>
      )}
    </section>
  )
}
