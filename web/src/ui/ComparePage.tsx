import { useMemo, useState } from 'react'
import { compare, rowKey, type Level, type Row } from '../domain/compare'
import { decisionOf } from '../domain/decisions'
import type { Feature } from '../domain/features'
import { ITEMS } from '../domain/labels'
import type { DrawingRecord, Rotation } from '../domain/types'
import { originalOf } from '../identity/groups'
import { DecisionTag, linkTo, Snippet } from './parts'
import type { DrawingsStore } from './useDrawings'
import { backLink } from './visits'
import { RuleOffers } from './RulesSection'
import { VerdictPanel } from './VerdictPanel'
import { Viewer } from './Viewer'

const LABELS: Record<Level, string> = { critical: '중요 차이', different: '다름', check: '확인 필요', same: '같음' }

export function ComparePage({ store, id, other }: { store: DrawingsStore; id: string | null; other: string | null }) {
  // 같은 파일을 두 번 등록했으면 값과 판정이 있는 먼저 등록한 도면으로 비교한다.
  const [a, b] = [id, other].map(x => {
    const r = store.records.find(y => y.id === x)
    return r && originalOf(store.records, r)
  })
  if (!a || !b)
    return (
      <section className="empty">
        <h1>비교할 도면을 찾을 수 없습니다</h1>
        <a className="button" href="#/candidates">
          유사 후보로
        </a>
      </section>
    )
  return <Comparison key={`${a.id}|${b.id}`} store={store} a={a} b={b} />
}

function Comparison({ store, a, b }: { store: DrawingsStore; a: DrawingRecord; b: DrawingRecord }) {
  const result = useMemo(() => compare(a, b, store.rules), [a, b, store.rules]),
    [picked, setPicked] = useState<{ readonly key: string; readonly side?: 'a' | 'b'; readonly item?: string } | null>(
      null,
    ),
    decision = decisionOf(a, b)
  // 값이 바뀌어 그 줄이 없어지면 선택도 풀린다.
  const row = result.rows.find(r => rowKey(r) === picked?.key),
    choose = (side: 'a' | 'b', item: string) => {
      const r = result.rows.find(x => x[side]?.ids.includes(item))
      if (r) setPicked({ key: rowKey(r), side, item })
    }
  const mark = (choice: 'selected' | 'excluded') =>
    void store.decide(a.id, b, decision?.choice === choice && !decision.stale ? null : choice)
  return (
    <>
      <a href={linkTo('candidates', a.id)} onClick={backLink}>
        ← 후보 목록
      </a>
      <div className="title">
        <h1>두 도면 비교</h1>
        <div className="row">
          <DecisionTag decision={decision} />
          <button className="primary" aria-pressed={decision?.choice === 'selected'} onClick={() => mark('selected')}>
            비교 대상으로 고르기
          </button>
          <button aria-pressed={decision?.choice === 'excluded'} onClick={() => mark('excluded')}>
            후보에서 제외
          </button>
        </div>
      </div>
      {decision?.stale && (
        <p className="alert">고른 뒤에 도면 값이 바뀌었습니다. 차이를 다시 보고 한 번 더 골라 주세요.</p>
      )}
      {result.critical > 0 ? (
        <p className="alert">중요 차이 {result.critical}건: 구멍·나사·재질 등이 다릅니다.</p>
      ) : (
        <p className="notice">
          읽은 값에서는 중요 차이를 찾지 못했습니다. 같은 부품이라는 뜻은 아닙니다.
          {result.ruled > 0 && ` 표기 규칙으로 같게 본 값이 ${result.ruled}개 있습니다.`}
        </p>
      )}
      <div className="pairview">
        {(
          [
            ['a', a],
            ['b', b],
          ] as const
        ).map(([side, r]) => (
          <Side
            key={side}
            side={side}
            record={r}
            rows={result.rows}
            picked={row?.[side] ?? null}
            item={picked?.side === side ? picked.item : undefined}
            missing={row !== undefined && !row[side]}
            onPick={i => choose(side, i)}
          />
        ))}
      </div>
      <section>
        <h2>값 비교</h2>
        <p className="muted">
          줄을 누르면 두 도면에서 해당 자리를 보여 줍니다. 같은 값 {result.same}/{result.total}개
          {result.ruled > 0 && `(그중 표기 규칙으로 같게 봄 ${result.ruled}개)`}
        </p>
        {(result.uncompared.a > 0 || result.uncompared.b > 0) && (
          <p className="notice">
            종류를 알 수 없거나 읽지 못해 비교하지 않은 값이 있습니다: 왼쪽 {result.uncompared.a}개, 오른쪽{' '}
            {result.uncompared.b}개
          </p>
        )}
        <div className="scroll">
          <table className="diff">
            <thead>
              <tr>
                <th>결과</th>
                <th>항목</th>
                <th>{a.name}</th>
                <th>{b.name}</th>
                <th>이유</th>
              </tr>
            </thead>
            <tbody>
              {result.rows.map(r => (
                <DiffRow key={rowKey(r)} row={r} on={r === row} onPick={() => setPicked({ key: rowKey(r) })} />
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <RuleOffers store={store} result={result} />
      <VerdictPanel store={store} a={a} b={b} result={result} />
    </>
  )
}

const Value = ({ feature: f }: { feature: Feature | null }) =>
  f ? (
    <>
      <b>{f.text}</b>
      {f.ids.length > 1 && ` ×${f.ids.length}`}
      {!f.confirmed && <small className="muted"> 미확인</small>}
    </>
  ) : (
    <span className="muted">없음</span>
  )
function DiffRow({ row, on, onPick }: { row: Row; on: boolean; onPick: () => void }) {
  return (
    <tr className={on ? 'on' : ''} onClick={onPick}>
      <td>
        <button className={`tag ${row.level}`} aria-pressed={on} onClick={onPick}>
          {LABELS[row.level]}
        </button>
      </td>
      <td>{ITEMS[row.kind]}</td>
      <td>
        <Value feature={row.a} />
      </td>
      <td>
        <Value feature={row.b} />
      </td>
      <td>{row.reason}</td>
    </tr>
  )
}

interface SideProps {
  side: 'a' | 'b'
  record: DrawingRecord
  rows: readonly Row[]
  picked: Feature | null
  /** 도면에서 직접 누른 자리 */ item: string | undefined
  missing: boolean
  onPick: (item: string) => void
}
function Side({ side, record, rows, picked, item: pressed, missing, onPick }: SideProps) {
  const tones = useMemo(
      () => new Map(rows.flatMap(r => (r[side]?.ids ?? []).map(id => [id, r.level] as const))),
      [rows, side],
    ),
    selected = pressed && picked?.ids.includes(pressed) ? pressed : (picked?.ids[0] ?? null)
  const [pageNo, setPageNo] = useState(1),
    [follow, setFollow] = useState<string | null>(null),
    [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  // 고른 값이 다른 쪽에 있으면 그 쪽으로 넘긴다. 그 뒤에는 사람이 쪽을 바꿀 수 있다.
  if (selected !== follow) {
    setFollow(selected)
    const at = record.reading?.items.find(i => i.id === selected)?.page
    if (at) setPageNo(at)
  }
  const page = record.pages.find(p => p.page === pageNo) ?? record.pages[0],
    rotation = page ? (record.rotations[String(page.page)] ?? 0) : 0
  const item = record.reading?.items.find(i => i.id === selected && i.page === page?.page),
    readAt = record.reading?.pages.find(p => p.page === page?.page)?.rotation ?? rotation
  return (
    <div>
      <h2>
        <a href={linkTo('drawing', record.id)}>{record.name}</a>
      </h2>
      {record.pages.length > 1 && (
        <div className="row pages" role="group" aria-label="쪽 선택">
          {record.pages.map(p => (
            <button key={p.page} aria-pressed={p === page} onClick={() => setPageNo(p.page)}>
              {p.page}쪽
            </button>
          ))}
        </div>
      )}
      {page && (
        <Viewer
          record={record}
          page={page}
          rotation={rotation}
          selected={selected}
          onSelect={onPick}
          tones={tones}
          onCanvas={setCanvas}
          highlighted={picked?.ids}
        />
      )}
      {item && (
        <Snippet
          canvas={canvas}
          bbox={item.bbox}
          rotation={rotation}
          turn={((((item.turn + readAt - rotation) % 360) + 360) % 360) as Rotation}
        />
      )}
      <p className="muted small" role="status">
        {missing ? '이 도면에서는 찾지 못한 값입니다.' : '\u00a0'}
      </p>
    </div>
  )
}
