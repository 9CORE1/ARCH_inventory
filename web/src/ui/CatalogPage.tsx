import { useMemo } from 'react'
import { catalogCsv } from '../catalog/csv'
import { buildRows, groupRows, searchRows, type Group, type GroupBy, type Row } from '../catalog/rows'
import { CategoryList } from './CategoryList'
import { KeptDetails } from './KeptDetails'
import { PendingCategories } from './PendingCategories'
import { download, GradeBadge, linkTo } from './parts'
import type { DrawingsStore } from './useDrawings'
import { isText, useKept } from './visits'

const GROUPS: readonly (readonly [GroupBy, string])[] = [
  ['category', '분류별'],
  ['material', '재질별'],
  ['size', '크기별'],
]
/** 분류는 이름을 바꿔도 같은 묶음이다. */
const keyOf = (by: GroupBy, g: Group) => `${by}-${(by === 'category' && g.rows[0]?.category?.id) || g.title}`
const isGroupBy = (x: unknown): x is GroupBy => GROUPS.some(([key]) => key === x)

export function CatalogPage({ store }: { store: DrawingsStore }) {
  const [by, setBy] = useKept<GroupBy>('catalog.by', 'category', isGroupBy),
    [query, setQuery] = useKept('catalog.query', '', isText),
    { categories } = store.settings
  const rows = useMemo(
    () => buildRows(store.records, { categories, parts: store.parts, evaluations: store.evaluations }),
    [store.records, categories, store.parts, store.evaluations],
  )
  const found = useMemo(() => searchRows(rows, query), [rows, query]),
    groups = useMemo(() => groupRows(found, by, categories), [found, by, categories])
  const save = () =>
    download(
      catalogCsv(groups.flatMap(g => g.rows)),
      `도면분류_${new Date().toLocaleDateString('sv-SE')}.csv`,
      'text/csv',
    )
  return (
    <>
      <div className="title">
        <h1>분류 정리</h1>
      </div>
      <p className="muted">
        도면을 물품 종류별로 정리합니다. 시스템은 근거와 함께 제안만 하고, 분류는 사람이 정합니다.
      </p>
      {rows.length === 0 ? (
        <section className="empty">
          <h2>정리할 도면이 없습니다</h2>
          <a className="button primary" href="#/add">
            도면 등록
          </a>
        </section>
      ) : (
        <>
          <PendingCategories store={store} rows={rows} />
          <section className="catalog">
            <div className="row">
              <h2>정리 목록</h2>
              <span className="muted" role="status">
                {found.length}장
              </span>
              <div className="row" role="group" aria-label="묶는 기준">
                {GROUPS.map(([key, label]) => (
                  <button key={key} aria-pressed={by === key} onClick={() => setBy(key)}>
                    {label}
                  </button>
                ))}
              </div>
              <input
                type="search"
                aria-label="도면 찾기"
                placeholder="파일명·도번·품명·재질"
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
              <button disabled={found.length === 0} onClick={save}>
                CSV 내려받기
              </button>
            </div>
            {by === 'material' && (
              <p className="muted small">
                확정한 재질만 나눕니다. 재질 이름의 앞글자로 나눈 것이며 규격을 판정한 것이 아닙니다.
              </p>
            )}
            {by === 'size' && (
              <p className="muted small">
                읽은 길이와 지름 가운데 가장 큰 값으로 나눕니다. 치수를 모두 확정했고 숫자로 풀 수 있는 mm 도면만
                나누며, 실제 겉 크기와 다를 수 있습니다.
              </p>
            )}
            {groups.map(g => (
              <KeptDetails key={keyOf(by, g)} name={`catalog.${keyOf(by, g)}`} startOpen>
                <summary>
                  {g.title} <span className="muted">{g.rows.length}장</span>
                </summary>
                <Rows store={store} rows={g.rows} />
              </KeptDetails>
            ))}
            {found.length === 0 && <p className="muted">찾는 도면이 없습니다.</p>}
          </section>
        </>
      )}
      <CategoryList store={store} />
    </>
  )
}

const Rows = ({ store, rows }: { store: DrawingsStore; rows: readonly Row[] }) => (
  <div className="scroll">
    <table>
      <thead>
        <tr>
          <th>분류</th>
          <th>파일명</th>
          <th>도번</th>
          <th>품명</th>
          <th>재질</th>
          <th>가장 큰 치수</th>
          <th>구멍·나사</th>
          <th>결과</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(r => (
          <tr key={r.record.id}>
            <td className="nowrap">
              {r.category?.name ?? (
                <span className="muted">{r.suggested ? `제안: ${r.suggested.name}` : '분류 필요'}</span>
              )}
            </td>
            <td>
              <a href={linkTo('drawing', r.record.id)}>{r.record.name}</a>
              {r.same > 0 && (
                <>
                  {' '}
                  <span className="tag selected">동일품 {r.same}장</span>
                </>
              )}
              {r.warnings.map(w => (
                <div key={w} className="warn small">
                  {w}
                </div>
              ))}
            </td>
            <td>{r.drawingNo || '-'}</td>
            <td>{r.name || '-'}</td>
            <td>{r.material.text || '-'}</td>
            <td className="nowrap">
              {r.size.mm === null ? <span className="muted">{r.size.group}</span> : `${r.size.mm} mm`}
            </td>
            <td>{[r.hole, r.thread].filter(Boolean).join(', ') || '-'}</td>
            <td>
              <GradeBadge record={r.record} grade={store.evaluations.get(r.record.id)?.grade} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
)
