import { useMemo, useState } from 'react'
import { buildRows } from '../catalog/rows'
import { nameKey, type Category } from '../domain/categories'
import type { DrawingRecord } from '../domain/types'
import type { DrawingsStore } from './useDrawings'

export const CategorySelect = ({
  value,
  all,
  label,
  onChange,
}: {
  value: string
  all: readonly Category[]
  label: string
  onChange: (id: string) => void
}) => (
  <select aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
    <option value="">고르세요</option>
    {all.map(c => (
      <option key={c.id} value={c.id}>
        {c.name}
      </option>
    ))}
  </select>
)

/** 도면 화면에서 분류를 정하거나 바꾼다. */
export function CategoryPanel({ store, record }: { store: DrawingsStore; record: DrawingRecord }) {
  const { categories } = store.settings,
    rows = useMemo(
      () => buildRows(store.records, { categories, parts: store.parts, evaluations: store.evaluations }),
      [store.records, categories, store.parts, store.evaluations],
    )
  const row = rows.find(r => r.record.id === record.id),
    [picked, setPicked] = useState<string | null>(null),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false)
  if (!row) return null
  const { category, suggested, suggestion, warnings } = row,
    value = picked ?? category?.id ?? suggested?.id ?? '',
    same = value === category?.id
  const save = async (to: string | null) => {
    setBusy(true)
    const problem = await store.classify([
      { id: record.id, seen: record.category?.id ?? null, seenName: nameKey(record), to },
    ])
    setBusy(false)
    setError(problem)
    if (!problem) setPicked(null)
  }
  return (
    <section className="category">
      <div className="row">
        <h2>분류</h2>
        {category ? <span className="tag selected">{category.name}</span> : <span className="tag fix">분류 필요</span>}
      </div>
      <p className="muted small">도면을 정리하기 위한 분류입니다. 항목 분석의 부품 종류와는 따로 정합니다.</p>
      {warnings.map(w => (
        <p key={w} className="warn">
          {w}: 분류가 맞는지 확인하세요.
        </p>
      ))}
      {!category && (
        <p>
          {suggested ? (
            <>
              제안: <b>{suggested.name}</b> <span className="muted">({suggestion.basis})</span>
            </>
          ) : (
            <span className="muted">제안 없음: {suggestion.basis}</span>
          )}
        </p>
      )}
      <div className="row">
        <CategorySelect label="분류 고르기" value={value} all={categories} onChange={setPicked} />
        <button
          className="primary"
          disabled={busy || !value || (same && warnings.length === 0)}
          onClick={() => void save(value)}
        >
          {same && warnings.length > 0 ? '그대로 유지' : '분류 확정'}
        </button>
        {category && (
          <button disabled={busy} onClick={() => void save(null)}>
            분류 해제
          </button>
        )}
        <a href="#/catalog">전체 보기</a>
      </div>
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
    </section>
  )
}
