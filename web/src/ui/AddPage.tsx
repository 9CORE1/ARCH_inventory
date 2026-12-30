import { useState } from 'react'
import { MAX_FILE_BYTES } from '../inspect/fileCheck'
import { GradeBadge } from './parts'
import type { DrawingsStore } from './useDrawings'

const RECENT = 20

export function AddPage({ store }: { store: DrawingsStore }) {
  const [over, setOver] = useState(false),
    [adding, setAdding] = useState(false)
  const add = async (list: FileList | null) => {
    const files = [...(list ?? [])]
    if (files.length === 0) return
    setAdding(true)
    try {
      await store.add(files)
    } finally {
      setAdding(false)
    }
  }
  return (
    <>
      <div className="title">
        <h1>도면 등록</h1>
      </div>
      <label
        className={`drop${over ? ' over' : ''}`}
        onDragOver={e => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={e => {
          e.preventDefault()
          setOver(false)
          void add(e.dataTransfer.files)
        }}
      >
        <strong>여기에 도면을 끌어다 놓거나 눌러서 고르세요</strong>
        <span>PDF, PNG, JPG · 여러 장 가능 · 한 장당 {MAX_FILE_BYTES / 1024 / 1024}MB까지</span>
        <input
          type="file"
          multiple
          accept=".pdf,.png,.jpg,.jpeg"
          disabled={adding}
          onChange={e => {
            const t = e.currentTarget
            void add(t.files).finally(() => {
              t.value = ''
            })
          }}
        />
      </label>
      <section aria-live="polite">
        <h2>최근 등록</h2>
        {store.records.length === 0 ? (
          <p className="muted">아직 등록한 도면이 없습니다.</p>
        ) : (
          <ul className="recent">
            {store.records.slice(0, RECENT).map(r => (
              <li key={r.id}>
                <a href={`#/drawing?id=${encodeURIComponent(r.id)}`}>{r.name}</a>
                {r.status === 'queued' ? (
                  <span className="badge queued">{store.current === r.id ? '점검 중' : '대기'}</span>
                ) : (
                  <GradeBadge record={r} grade={store.evaluations.get(r.id)?.grade} />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}
