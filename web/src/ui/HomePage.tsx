import { GRADES, ISSUES, KINDS } from '../domain/labels'
import { summarize } from '../domain/summary'
import type { Grade, IssueCode } from '../domain/types'
import { paperName } from '../inspect/classify'
import { formatTime, GradeBadge } from './parts'
import { loadSamples } from './samples'
import type { DrawingsStore } from './useDrawings'
import { isText, useKept } from './visits'

const ORDER: readonly Grade[] = ['resupply', 'fix', 'passed', 'ready', 'duplicate']
const isReason = (x: unknown): x is IssueCode | null =>
  x === null || (typeof x === 'string' && Object.hasOwn(ISSUES, x))

export const homeLink = (grades: string): string => (grades ? `#/?grade=${grades}` : '#/')

export function HomePage({ store, grades }: { store: DrawingsStore; grades: readonly Grade[] }) {
  const [chosen, setReason] = useKept<IssueCode | null>('home.reason', null, isReason),
    [query, setQuery] = useKept('home.query', '', isText)
  const { records, evaluations } = store,
    summary = summarize(records, evaluations),
    // 고치고 돌아와 그 이유가 없어졌으면 거르지 않는다.
    reason = summary.reasons.some(r => r.code === chosen) ? chosen : null,
    top = summary.reasons[0]?.count ?? 1
  if (records.length === 0) return <Empty store={store} />
  const rows = records.filter(r => {
    const e = evaluations.get(r.id)
    return (
      (grades.length === 0 || (e !== undefined && grades.includes(e.grade))) &&
      r.name.toLowerCase().includes(query.trim().toLowerCase()) &&
      (!reason || (e?.grade !== 'duplicate' && e?.issues.some(i => i.code === reason && i.severity !== 'info')))
    )
  })
  const pick = (g: Grade) => {
    location.hash = homeLink(grades.length === 1 && grades[0] === g ? '' : g)
    // 고칠 이유가 없는 결과를 고르면 이유 조건 때문에 목록이 비지 않게 한다.
    if (g !== 'fix' && g !== 'resupply') setReason(null)
  }
  const reasons = (
    <section key="reasons">
      <h2>처리가 필요한 이유</h2>
      {summary.reasons.length === 0 ? (
        <p className="muted">보완하거나 다시 요청할 도면이 없습니다.</p>
      ) : (
        <ul className="bars">
          {summary.reasons.map(({ code, count }) => (
            <li key={code}>
              <button aria-pressed={reason === code} onClick={() => setReason(reason === code ? null : code)}>
                <span>{ISSUES[code]}</span>
                <span className="track">
                  <i style={{ width: `${(count / top) * 100}%` }} />
                </span>
                <b>{count}장</b>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">
        도면 수 기준입니다. 한 도면에 이유가 여러 개면 각각 셉니다. 누르면 아래 목록에서 골라 보여 줍니다.
      </p>
    </section>
  )
  const list = (
    <section key="list">
      <div className="row">
        <h2>도면 목록{grades.length > 0 && `: ${grades.map(g => GRADES[g].label).join(', ')}`}</h2>
        <span className="muted">{rows.length}장</span>
        {(grades.length > 0 || reason || query) && (
          <button
            onClick={() => {
              location.hash = homeLink('')
              setQuery('')
              setReason(null)
            }}
          >
            조건 해제
          </button>
        )}
        <input
          type="search"
          aria-label="파일명 검색"
          placeholder="파일명 검색"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>결과</th>
              <th>파일명</th>
              <th>종류</th>
              <th>용지</th>
              <th>이유</th>
              <th>등록</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => {
              const e = evaluations.get(r.id),
                p = r.pages[0]
              return (
                <tr key={r.id}>
                  <td>
                    <GradeBadge record={r} grade={e?.grade} />
                  </td>
                  <td>
                    <a href={`#/drawing?id=${encodeURIComponent(r.id)}`}>{r.name}</a>
                  </td>
                  <td>{p ? KINDS[p.kind] : '-'}</td>
                  <td>{p ? paperName(p.widthMm, p.heightMm) : '-'}</td>
                  <td>
                    {e?.duplicateOf
                      ? '같은 내용의 파일이 이미 있음'
                      : [...new Set(e?.issues.filter(i => i.severity !== 'info').map(i => ISSUES[i.code]))].join(
                          ', ',
                        ) || (e?.grade === 'passed' && r.reading ? `확인할 값 ${e.pending}개` : '-')}
                  </td>
                  <td className="nowrap">{formatTime(r.addedAt)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <p className="muted">조건에 맞는 도면이 없습니다.</p>}
    </section>
  )
  return (
    <>
      <div className="title">
        <h1>도면분석 대시보드</h1>
        <a className="button primary" href="#/add">
          도면 등록
        </a>
      </div>
      {summary.queued > 0 && (
        <p role="status" className="notice">
          도면 {summary.queued}장을 점검하고 있습니다…
        </p>
      )}
      {summary.queued === 0 && store.reading && (
        <p role="status" className="notice">
          AI가 도면을 읽고 있습니다: {records.find(r => r.id === store.reading)?.name}
        </p>
      )}
      <div className="cards">
        {ORDER.map(g => (
          <button key={g} className={`card ${g}`} aria-pressed={grades.includes(g)} onClick={() => pick(g)}>
            <span>{GRADES[g].label}</span>
            <strong>{summary.counts[g]}</strong>
            <small>{GRADES[g].hint}</small>
          </button>
        ))}
      </div>
      {/* 결과를 골랐으면 고른 도면을 먼저 보여 준다. */}
      {grades.length > 0 ? [list, reasons] : [reasons, list]}
    </>
  )
}

const Empty = ({ store }: { store: DrawingsStore }) => (
  <section className="empty">
    <h1>전문 솔루션에 넣기 전에 도면을 점검하고 값을 확인하세요</h1>
    <p>해상도, 흐림, 회전, 잘림, 중복을 먼저 확인해 AI가 읽은 도번·재질·치수·구멍을 도면 위에서 확정합니다.</p>
    <div className="row center">
      <a className="button primary" href="#/add">
        도면 등록
      </a>
      <button onClick={() => void loadSamples(store)}>샘플 도면 불러오기</button>
    </div>
    <p className="muted small">샘플은 시험용으로 만든 가상의 도면 12장입니다.</p>
  </section>
)
