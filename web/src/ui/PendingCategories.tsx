import { useState } from 'react'
import { isCount, useKept } from './visits'
import { waitingRows, type Row } from '../catalog/rows'
import { nameKey } from '../domain/categories'
import { CategorySelect } from './CategoryPanel'
import { linkTo } from './parts'
import type { DrawingsStore } from './useDrawings'

const STEP = 50
/** 체크할 때 화면에서 본 것. 그 뒤 달라졌으면 저장하지 않는다. */
interface Seen {
  readonly to: string
  readonly category: string | null
  readonly name: string
}
const without = <T,>(map: ReadonlyMap<string, T>, ids: ReadonlySet<string>): ReadonlyMap<string, T> =>
  new Map([...map].filter(([id]) => !ids.has(id)))

/** 분류하지 않았거나 다시 볼 도면. 고른 것만 저장하며, 처음부터 골라 두지 않는다. */
export function PendingCategories({ store, rows }: { store: DrawingsStore; rows: readonly Row[] }) {
  const [picks, setPicks] = useState<ReadonlyMap<string, string>>(new Map()),
    [checked, setChecked] = useState<ReadonlyMap<string, Seen>>(new Map())
  const [message, setMessage] = useState(''),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [limit, setLimit] = useKept('catalog.limit', STEP, isCount)
  const waiting = waitingRows(rows),
    shown = waiting.slice(0, limit),
    { categories } = store.settings
  const base = (r: Row) => r.category?.id ?? r.suggested?.id ?? '',
    valueOf = (r: Row) => {
      const picked = picks.get(r.record.id)
      return picked !== undefined && (picked === '' || categories.some(c => c.id === picked)) ? picked : base(r)
    }
  const seenNow = (r: Row, to = valueOf(r)): Seen => ({
    to,
    category: r.record.category?.id ?? null,
    name: nameKey(r.record),
  })
  const isSame = (r: Row) => {
    const then = checked.get(r.record.id),
      now = seenNow(r)
    return !!then && then.to === now.to && then.category === now.category && then.name === now.name
  }
  const chosen = shown.filter(isSame),
    changed = shown.filter(r => checked.has(r.record.id) && !isSame(r)),
    isBulk = (r: Row) => valueOf(r) !== '' && r.warnings.length === 0,
    bulk = shown.filter(isBulk)
  const check = (r: Row, on: boolean, to?: string) =>
    setChecked(now => (on ? new Map([...now, [r.record.id, seenNow(r, to)]]) : without(now, new Set([r.record.id]))))
  const save = async () => {
    const changes = chosen.map(r => {
        const s = checked.get(r.record.id)!
        return { id: r.record.id, seen: s.category, seenName: s.name, to: s.to }
      }),
      ids = new Set(changes.map(c => c.id))
    setBusy(true)
    const problem = await store.classify(changes)
    setBusy(false)
    setError(problem)
    setMessage(problem ? '' : `${changes.length}장의 분류를 확정했습니다.`)
    // 저장하지 않은 줄에서 고른 것은 그대로 둔다.
    if (!problem) {
      setPicks(now => without(now, ids))
      setChecked(now => without(now, ids))
    }
  }
  return (
    <section className="pending">
      <div className="row">
        <h2>확인할 분류 {waiting.length}장</h2>
        <span role="status" className="muted">
          {message}
        </span>
      </div>
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      {changed.length > 0 && (
        <p role="alert" className="notice">
          체크한 뒤 제안이나 품명이 바뀐 도면이 있어 체크를 풀었습니다. 다시 확인하세요:{' '}
          {changed.map(r => r.record.name).join(', ')}
        </p>
      )}
      {waiting.length === 0 ? (
        <p className="muted">모든 도면의 분류를 정했습니다.</p>
      ) : (
        <>
          <p className="muted small">제안이 맞는지 보고 체크한 뒤 확정하세요. 분류를 직접 고르면 바로 체크됩니다.</p>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="보이는 제안 모두 고르기"
                      checked={bulk.length > 0 && bulk.every(isSame)}
                      disabled={bulk.length === 0}
                      onChange={e =>
                        setChecked(
                          e.target.checked
                            ? new Map([...checked, ...bulk.map(r => [r.record.id, seenNow(r)] as const)])
                            : new Map(),
                        )
                      }
                    />
                  </th>
                  <th>파일명</th>
                  <th>품명</th>
                  <th>분류</th>
                  <th>근거</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(r => {
                  const id = r.record.id,
                    value = valueOf(r)
                  return (
                    <tr key={id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`${r.record.name} 고르기`}
                          checked={isSame(r)}
                          disabled={value === ''}
                          onChange={e => check(r, e.target.checked)}
                        />
                      </td>
                      <td>
                        <a href={linkTo('drawing', id)}>{r.record.name}</a>
                      </td>
                      <td>{r.name || '-'}</td>
                      <td>
                        <CategorySelect
                          label={`${r.record.name} 분류`}
                          value={value}
                          all={categories}
                          onChange={to => {
                            setPicks(now => new Map([...now, [id, to]]))
                            check(r, to !== '', to)
                          }}
                        />
                      </td>
                      <td>
                        {value !== base(r) ? (
                          '직접 고름'
                        ) : r.warnings.length > 0 ? (
                          <span className="warn">{r.warnings.join(', ')}</span>
                        ) : (
                          r.suggestion.basis
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="row after">
            <button className="primary" disabled={busy || chosen.length === 0} onClick={() => void save()}>
              고른 {chosen.length}장 분류 확정
            </button>
            {waiting.length > limit && (
              <button onClick={() => setLimit(limit + STEP)}>{Math.min(STEP, waiting.length - limit)}장 더 보기</button>
            )}
          </div>
        </>
      )}
    </section>
  )
}
