import { newId } from '../domain/id'
import { useRef, useState, type FormEvent } from 'react'
import { removeCategory, saveCategory, type Category } from '../domain/categories'
import { Confirm } from './parts'
import type { DrawingsStore } from './useDrawings'

function CategoryForm({
  store,
  category,
  onDone,
}: {
  store: DrawingsStore
  category: Category | null
  onDone: () => void
}) {
  const [name, setName] = useState(category?.name ?? ''),
    [words, setWords] = useState(category?.words.join(', ') ?? ''),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [opened] = useState(category)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    const next = { id: opened?.id ?? newId(), name, words: words.split(',') }
    const problem = await store.changeCategories(all => saveCategory(all, next, opened ?? undefined))
    setBusy(false)
    setError(problem)
    if (!problem) onDone()
  }
  return (
    <form className="row" onSubmit={e => void submit(e)}>
      <label>
        분류 이름
        <input required maxLength={30} value={name} onChange={e => setName(e.target.value)} />
      </label>
      <label className="grow">
        품명에서 찾을 낱말(쉼표로 구분)
        <input
          maxLength={1000}
          value={words}
          onChange={e => setWords(e.target.value)}
          placeholder="예: 오일 실, SEAL"
        />
      </label>
      <button className="primary" disabled={busy}>
        {category ? '저장' : '분류 추가'}
      </button>
      <button type="button" onClick={onDone}>
        취소
      </button>
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
    </form>
  )
}

/** 회사에서 쓰는 분류로 고친다. 이름을 바꿔도 이미 정한 도면의 분류는 이어진다. */
export function CategoryList({ store }: { store: DrawingsStore }) {
  const { categories } = store.settings,
    [editing, setEditing] = useState<string | null>(null),
    [deleting, setDeleting] = useState<Category | null>(null),
    [error, setError] = useState<string | null>(null)
  const count = (c: Category) => store.records.filter(r => r.category?.id === c.id).length,
    heading = useRef<HTMLHeadingElement>(null),
    close = () => {
      setEditing(null)
      heading.current?.focus()
    }
  const remove = async (c: Category) =>
    setError(await store.changeCategories((all, records) => removeCategory(all, c.id, records)))
  return (
    <section className="categories">
      <div className="row">
        <h2 ref={heading} tabIndex={-1}>
          분류 목록
        </h2>
        <span className="muted">{categories.length}개</span>
        <button onClick={() => setEditing('new')}>새 분류</button>
      </div>
      <p className="muted small">
        품명의 끝에 낱말이 있으면 그 분류로 제안합니다. 이름을 바꿔도 이미 정한 도면은 그대로 이어집니다.
      </p>
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      {editing === 'new' && <CategoryForm store={store} category={null} onDone={close} />}
      <ul className="candidates">
        {categories.map(c => (
          <li key={c.id}>
            {editing === c.id ? (
              <CategoryForm store={store} category={c} onDone={close} />
            ) : (
              <>
                <div className="grow">
                  <b>{c.name}</b>{' '}
                  <span className="muted">
                    {count(c)}장{count(c) > 0 && ' · 쓰는 도면이 있어 지울 수 없음'}
                  </span>
                  <p className="muted small">{c.words.join(', ') || '낱말 없음(직접 고를 때만 사용)'}</p>
                </div>
                <button aria-label={`${c.name} 고치기`} onClick={() => setEditing(c.id)}>
                  고치기
                </button>
                <button aria-label={`${c.name} 지우기`} disabled={count(c) > 0} onClick={() => setDeleting(c)}>
                  지우기
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      {deleting && (
        <Confirm
          title="분류를 지울까요?"
          action="지우기"
          onClose={() => setDeleting(null)}
          onConfirm={() => void remove(deleting)}
        >
          '{deleting.name}' 분류와 낱말이 목록에서 지워집니다. 도면은 지워지지 않습니다.
        </Confirm>
      )}
    </section>
  )
}
