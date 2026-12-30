import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ITEMS } from '../domain/labels'
import { addItem, confirmItem, hasHumanWork, ignoreItem, mustConfirm, reopenItem } from '../domain/reading'
import { parseText } from '../domain/parse'
import { nextOf, reviewGroups } from '../domain/review'
import type { Bbox, DrawingRecord, ItemKind, ReadingItem, Rotation } from '../domain/types'
import { Confirm, Snippet } from './parts'
import type { DrawingsStore } from './useDrawings'

const CHOICES = (Object.keys(ITEMS) as ItemKind[]).filter(k => k !== 'unread')
const SOURCES = { pdf: 'PDF 글자', ocr: 'AI 문자 인식', human: '사람이 추가' } as const
export interface Draft {
  readonly page: number
  readonly bbox: Bbox
}

interface Props {
  store: DrawingsStore
  record: DrawingRecord
  canvas: HTMLCanvasElement | null
  selected: string | null
  onSelect: (id: string | null) => void
  adding: boolean
  draft: Draft | null
  onAdding: (on: boolean) => void
  blocked: boolean
}
export function ValuePanel({ store, record, canvas, selected, onSelect, adding, draft, onAdding, blocked }: Props) {
  const [asking, setAsking] = useState(false),
    reading = record.reading,
    busy = store.reading === record.id
  const start = () => void store.read(record.id)
  if (busy)
    return (
      <section>
        <h2>AI가 읽은 값</h2>
        <p role="status">도면을 읽는 중입니다…</p>
      </section>
    )
  if (store.waiting.has(record.id))
    return (
      <section>
        <h2>AI가 읽은 값</h2>
        <p role="status">판독 순서를 기다리고 있습니다. 기다리는 동안에는 값을 바꿀 수 없습니다.</p>
        <button onClick={() => store.cancelRead(record.id)}>판독 요청 취소</button>
      </section>
    )
  if (!reading || reading.status === 'failed')
    return (
      <section>
        <h2>AI가 읽은 값</h2>
        <p className="muted">
          {reading
            ? '판독 중 오류가 났습니다.'
            : blocked
              ? '점검에서 문제가 발견된 도면은 자동으로 읽지 않습니다. 방향이나 화질을 먼저 확인하세요.'
              : '판독 순서를 기다리고 있습니다.'}
        </p>
        <button disabled={record.pages.length === 0 || record.status === 'queued'} onClick={start}>
          {reading ? '다시 판독' : '그래도 판독하기'}
        </button>
      </section>
    )
  const { pending, optional, confirmed, ignored } = reviewGroups(reading),
    total = pending.length + reading.items.filter(i => mustConfirm(i) && i.status !== 'pending').length
  const next = (id: string) => onSelect(nextOf(pending, id))
  const confirm = async (i: ReadingItem, text: string, kind: ItemKind) => {
    const was = i.raw !== null && text.trim() !== i.raw ? ` (AI가 읽은 값: ${i.raw})` : ''
    if (
      await store.changeReading(
        record.id,
        r => confirmItem(r, i.id, text, kind),
        `${ITEMS[kind]} 확정: ${text.trim()}${was}`,
      )
    )
      next(i.id)
  }
  const ignore = async (i: ReadingItem) => {
    if (
      await store.changeReading(
        record.id,
        r => ignoreItem(r, i.id),
        `${ITEMS[i.kind]} 제외: ${i.text || '읽지 못한 글자'}`,
      )
    )
      next(i.id)
  }
  const list = (items: readonly ReadingItem[]) => (
    <ul className="values">
      {items.map(i =>
        i.id === selected ? (
          <Editor
            key={i.id}
            item={i}
            record={record}
            canvas={canvas}
            onConfirm={(t, k) => void confirm(i, t, k)}
            onIgnore={() => void ignore(i)}
            onReopen={() =>
              void store.changeReading(record.id, r => reopenItem(r, i.id), `${ITEMS[i.kind]} 확정 취소: ${i.text}`)
            }
          />
        ) : (
          <li key={i.id}>
            <button className="value" onClick={() => onSelect(i.id)}>
              <span className="kind">{ITEMS[i.kind]}</span>
              <b>{i.text || '직접 입력 필요'}</b>
              <Flags item={i} />
            </button>
          </li>
        ),
      )}
    </ul>
  )
  const group = (title: string, items: readonly ReadingItem[]) =>
    items.length > 0 && (
      <details open={items.some(i => i.id === selected) || undefined}>
        <summary>
          {title} {items.length}개
        </summary>
        {list(items)}
      </details>
    )
  return (
    <section className="reading">
      <div className="row">
        <h2>AI가 읽은 값</h2>
        <span className="muted" role="status">
          확인 {total - pending.length}/{total}
        </span>
      </div>
      <progress max={Math.max(1, total)} value={total - pending.length} aria-label="값 확인 진행" />
      <p className="muted small">
        신뢰도가 높아도 틀릴 수 있습니다. 도면과 비교한 뒤 확정하세요. Enter를 누르면 확정하고 다음 값으로 넘어갑니다.
      </p>
      {pending.length > 0 ? (
        <>
          <h3>확인할 값 {pending.length}개</h3>
          {list(pending)}
        </>
      ) : (
        <p className="notice">확인할 값을 모두 처리했습니다.</p>
      )}
      {group('참고 값', optional)}
      {group('확정한 값', confirmed)}
      {group('제외한 값', ignored)}
      <div className="row">
        <button aria-pressed={adding} onClick={() => onAdding(!adding)}>
          빠진 값 추가
        </button>
        <button onClick={() => (hasHumanWork(reading) ? setAsking(true) : start())}>다시 판독</button>
      </div>
      {adding &&
        (draft ? (
          <AddForm
            key={draft.bbox.join()}
            onSave={async (text, kind) => {
              if (
                await store.changeReading(
                  record.id,
                  r => addItem(r, { ...draft, text, kind }),
                  `${ITEMS[kind]} 추가: ${text.trim()}`,
                )
              )
                onAdding(false)
            }}
          />
        ) : (
          <p className="notice">도면에서 값이 있는 자리를 끌어서 표시하세요.</p>
        ))}
      {asking && (
        <Confirm title="다시 판독할까요?" action="다시 판독" onClose={() => setAsking(false)} onConfirm={start}>
          지금까지 확정·수정·추가한 값과 치수 역할이 새 판독 결과로 바뀝니다.
        </Confirm>
      )}
    </section>
  )
}

function Flags({ item: i }: { item: ReadingItem }) {
  if (i.status !== 'pending') return null
  return (
    <span className="flags">
      {i.incomplete && i.kind !== 'unread' && <i>글자 누락 의심</i>}
      {i.corrected && <i>표기 보정</i>}
      {i.confidence !== null && <small>신뢰도 {Math.floor(i.confidence * 100)}%</small>}
    </span>
  )
}

const KindSelect = ({ value, onChange }: { value: ItemKind; onChange: (k: ItemKind) => void }) => (
  <label>
    항목
    <select value={value} onChange={e => onChange(e.target.value as ItemKind)}>
      {CHOICES.map(k => (
        <option key={k} value={k}>
          {ITEMS[k]}
        </option>
      ))}
    </select>
  </label>
)

interface EditorProps {
  item: ReadingItem
  record: DrawingRecord
  canvas: HTMLCanvasElement | null
  onConfirm: (text: string, kind: ItemKind) => void
  onIgnore: () => void
  onReopen: () => void
}
function Editor({ item, record, canvas, onConfirm, onIgnore, onReopen }: EditorProps) {
  const [text, setText] = useState(item.text),
    [kind, setKind] = useState<ItemKind>(item.kind === 'unread' ? 'dimension' : item.kind),
    form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    form.current?.querySelector('input')?.focus({ preventScroll: true })
    form.current?.scrollIntoView({ block: 'nearest' })
  }, [])
  const now = record.rotations[String(item.page)] ?? 0,
    readAt = record.reading?.pages.find(p => p.page === item.page)?.rotation ?? now
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (text.trim()) onConfirm(text, kind)
  }
  return (
    <li className="editing">
      <form ref={form} onSubmit={submit}>
        <Snippet
          canvas={canvas}
          bbox={item.bbox}
          rotation={now}
          turn={((((item.turn + readAt - now) % 360) + 360) % 360) as Rotation}
        />
        <div className="pair">
          <KindSelect value={kind} onChange={setKind} />
          <label>
            값<input value={text} maxLength={300} onChange={e => setText(e.target.value)} />
          </label>
        </div>
        <p className="muted small">
          {SOURCES[item.source]}
          {item.raw !== null && ` · 읽은 그대로: ${item.raw}`} <Flags item={item} />
        </p>
        <div className="row">
          <button className="primary" disabled={!text.trim()}>
            확정
          </button>
          <button type="button" onClick={onIgnore} disabled={item.status === 'ignored'}>
            도면 값 아님
          </button>
          {item.status !== 'pending' && (
            <button type="button" onClick={onReopen}>
              {item.status === 'confirmed' ? '확정 취소' : '되돌리기'}
            </button>
          )}
        </div>
      </form>
    </li>
  )
}

function AddForm({ onSave }: { onSave: (text: string, kind: ItemKind) => Promise<void> }) {
  // 항목을 고르지 않았으면 적은 표기를 보고 제안한다. 나사를 치수로 넣으면 중요 차이를 놓친다.
  const [text, setText] = useState(''),
    [chosen, setKind] = useState<ItemKind | null>(null),
    guess = parseText(text).kind,
    kind = chosen ?? (guess === 'other' || guess === 'note' ? 'dimension' : guess)
  return (
    <form
      className="reason"
      onSubmit={e => {
        e.preventDefault()
        if (text.trim()) void onSave(text, kind)
      }}
    >
      <div className="pair">
        <KindSelect value={kind} onChange={setKind} />
        <label>
          추가할 값<input autoFocus required maxLength={300} value={text} onChange={e => setText(e.target.value)} />
        </label>
      </div>
      <div className="row">
        <button className="primary" disabled={!text.trim()}>
          추가
        </button>
      </div>
    </form>
  )
}
