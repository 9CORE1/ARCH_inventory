import { useMemo, useState } from 'react'
import { valuesOf } from '../domain/reading'
import type { DrawingRecord } from '../domain/types'
import { createPackage } from '../handoff/package'
import { blockersOf, missingChoices, referencesOf, type Blocker, type BlockerCode } from '../handoff/readiness'
import { Confirm, download, formatSize, GradeBadge, linkTo } from './parts'
import type { DrawingsStore } from './useDrawings'

interface Entry {
  readonly record: DrawingRecord
  readonly blockers: readonly Blocker[]
  readonly references: readonly string[]
}
const REASONS: Record<Exclude<BlockerCode, 'NOT_READY'>, (name: string) => string> = {
  REFERENCE_MISSING: name => `비교 대상 ${name}이(가) 지워졌습니다. 다시 등록하거나 이 도면의 선택을 지우세요.`,
  REFERENCE_NOT_READY: name => `비교 대상 ${name}의 확인이 끝나지 않았습니다.`,
  CHOICE_STALE: name => `${name}을(를) 고른 뒤 값이 바뀌었습니다. 비교 화면에서 다시 고르세요.`,
}

export function HandoffPage({ store }: { store: DrawingsStore }) {
  const { records, evaluations } = store
  const entries = useMemo(
    () =>
      records.map((record): Entry => ({
        record,
        blockers: blockersOf(record, records, evaluations),
        references: referencesOf(record, records, evaluations).map(r => r.name),
      })),
    [records, evaluations],
  )
  const open = entries.filter(e => e.blockers.length === 0),
    blocked = entries.filter(e => e.blockers.length > 0 && e.blockers.every(b => b.code !== 'NOT_READY'))
  const notReady = records.filter(r => !['ready', 'duplicate'].includes(evaluations.get(r.id)?.grade ?? '')).length
  return (
    <>
      <div className="title">
        <h1>전달 자료</h1>
      </div>
      <p className="muted">
        확인을 마친 도면과 고른 비교 대상을 전문 솔루션에 넘길 파일 하나로 묶습니다. 솔루션 규격이 정해지지 않아 공통
        형식으로 만듭니다.
      </p>
      {open.length > 0 ? (
        <Exporter store={store} entries={open} />
      ) : (
        <section className="empty">
          <p>아직 내보낼 수 있는 도면이 없습니다. 도면에서 값을 모두 확인하면 여기에 나옵니다.</p>
          <a className="button primary" href="#/?grade=passed">
            확인할 도면 보기
          </a>
        </section>
      )}
      {blocked.length > 0 && (
        <section>
          <h2>비교 대상을 먼저 확인할 도면 {blocked.length}장</h2>
          <ul className="candidates">
            {blocked.map(e => (
              <BlockedItem key={e.record.id} entry={e} store={store} />
            ))}
          </ul>
        </section>
      )}
      {notReady > 0 && (
        <p className="muted">
          값 확인이나 보완이 끝나지 않은 도면이 {notReady}장 있습니다. <a href="#/">도면분석 대시보드에서 보기</a>
        </p>
      )}
    </>
  )
}

function BlockedItem({ entry: { record, blockers }, store }: { entry: Entry; store: DrawingsStore }) {
  const missing = missingChoices(record, store.records)
  return (
    <li>
      <div>
        <strong>{record.name}</strong>
        {blockers.map(
          (b, i) =>
            b.code !== 'NOT_READY' && (
              <p key={i}>
                {REASONS[b.code](b.name)}{' '}
                {b.other && (
                  <a
                    href={
                      b.code === 'CHOICE_STALE'
                        ? linkTo('compare', record.id, b.other.id)
                        : linkTo('drawing', b.other.id)
                    }
                  >
                    {b.code === 'CHOICE_STALE' ? '비교 화면 열기' : '확인하러 가기'}
                  </a>
                )}
              </p>
            ),
        )}
      </div>
      {missing.length > 0 && (
        <button onClick={() => void store.forgetMissing(record.id)}>지워진 도면 선택 지우기</button>
      )}
    </li>
  )
}

function Exporter({ store, entries }: { store: DrawingsStore; entries: readonly Entry[] }) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set()),
    [asking, setAsking] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('')
  // 고른 뒤 조건이 바뀌어 목록에서 빠진 도면은 함께 빠진다.
  const picked = entries.filter(e => chosen.has(e.record.id)),
    all = picked.length === entries.length
  const toggle = (id: string) => {
    setMessage('')
    setChosen(new Set(chosen.has(id) ? [...chosen].filter(x => x !== id) : [...chosen, id]))
  }
  const run = async () => {
    setBusy(true)
    setMessage('')
    const ids = picked.map(e => e.record.id)
    await store.attempt(async () => {
      const now = new Date(),
        { blob, handoff } = await createPackage(ids, now)
      download(blob, `도면전달자료_${now.toLocaleDateString('sv-SE')}.zip`, 'application/zip')
      setMessage(
        `도면 ${handoff.drawings.length}장, 비교 쌍 ${handoff.pairs.length}개를 담았습니다(${formatSize(blob.size)}).`,
      )
      await store.logExport(ids)
    })
    setBusy(false)
  }
  return (
    <section>
      <div className="row">
        <h2>내보낼 수 있는 도면 {entries.length}장</h2>
        <button
          onClick={() => {
            setMessage('')
            setChosen(new Set(all ? [] : entries.map(e => e.record.id)))
          }}
        >
          {all ? '모두 해제' : '모두 고르기'}
        </button>
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>고르기</th>
              <th>파일명</th>
              <th>상태</th>
              <th>도번</th>
              <th>비교 대상</th>
            </tr>
          </thead>
          <tbody>
            {entries.map(({ record: r, references }) => (
              <tr key={r.id}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`${r.name} 고르기`}
                    checked={chosen.has(r.id)}
                    onChange={() => toggle(r.id)}
                  />
                </td>
                <td>
                  <a href={linkTo('drawing', r.id)}>{r.name}</a>
                </td>
                <td>
                  <GradeBadge record={r} grade={store.evaluations.get(r.id)?.grade} />
                </td>
                <td>{(r.reading && valuesOf(r.reading, 'drawingNo')[0]) ?? '-'}</td>
                <td>
                  {references.length > 0 ? references.join(', ') : <a href={linkTo('candidates', r.id)}>고르지 않음</a>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">
        보고서, 값 목록(CSV), JSON과 도면 원본이 들어갑니다. 비교 대상 도면은 고르지 않아도 함께 담깁니다.
      </p>
      <div className="row">
        <button className="primary" disabled={picked.length === 0 || busy} onClick={() => setAsking(true)}>
          {busy ? '만드는 중…' : `전달 자료 내려받기${picked.length > 0 ? ` (${picked.length}장)` : ''}`}
        </button>
        <span role="status">{message}</span>
      </div>
      {asking && (
        <Confirm
          title="도면 원본이 들어갑니다"
          action="내려받기"
          onClose={() => setAsking(false)}
          onConfirm={() => void run()}
        >
          내려받은 파일에는 도면 원본이 그대로 들어 있습니다. 외부에 보내기 전에 반출해도 되는 도면인지 확인하세요.
        </Confirm>
      )}
    </section>
  )
}
