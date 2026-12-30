import { useState } from 'react'
import { suggestedRotation } from '../domain/evaluate'
import { ISSUES, SEVERITIES } from '../domain/labels'
import type { DrawingRecord, Evaluation, Issue } from '../domain/types'
import type { DrawingsStore } from './useDrawings'

interface Props {
  store: DrawingsStore
  record: DrawingRecord
  evaluation: Evaluation
  onPage: (page: number) => void
}

export function IssueList({ store, record, evaluation, onPage }: Props) {
  const [editing, setEditing] = useState<string | null>(null)
  return (
    <section>
      <h2>점검 결과</h2>
      {evaluation.issues.length === 0 && !evaluation.duplicateOf && <p className="muted">발견한 문제가 없습니다.</p>}
      <ul className="issues">
        {evaluation.issues.map(i => (
          <li key={i.key} className={i.severity}>
            <div className="row">
              <span className={`tag ${i.severity}`}>{SEVERITIES[i.severity]}</span>
              <strong>{ISSUES[i.code]}</strong>
              {i.page !== null && record.pageCount > 1 && (
                <button className="link" onClick={() => onPage(i.page!)}>
                  {i.page}쪽 보기
                </button>
              )}
            </div>
            <p>{i.detail}</p>
            <div className="row">
              <FixButton store={store} record={record} issue={i} />
              {i.canAcknowledge && i.severity !== 'info' && editing !== i.key && (
                <button onClick={() => setEditing(i.key)}>확인 처리</button>
              )}
            </div>
            {editing === i.key && (
              <ReasonForm
                onCancel={() => setEditing(null)}
                onSave={reason => {
                  setEditing(null)
                  void store.acknowledge(record.id, i, ISSUES[i.code], reason)
                }}
              />
            )}
          </li>
        ))}
      </ul>
      {evaluation.acknowledged.length > 0 && (
        <>
          <h3>확인 처리한 항목</h3>
          <ul className="issues">
            {evaluation.acknowledged.map(i => (
              <li key={i.key}>
                <div className="row">
                  <strong>{ISSUES[i.code]}</strong>
                  <button className="link" onClick={() => void store.undoAcknowledge(record.id, i.key, ISSUES[i.code])}>
                    취소
                  </button>
                </div>
                <p className="muted">{record.acknowledged.find(a => a.key === i.key)?.reason}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

function FixButton({ store, record, issue }: { store: DrawingsStore; record: DrawingRecord; issue: Issue }) {
  const page = record.pages.find(p => p.page === issue.page),
    to = page ? suggestedRotation(page, store.settings) : null
  if (issue.code !== 'ROTATED' || !page || to === null) return null
  return (
    <button className="primary" onClick={() => void store.rotate(record.id, page.page, to)}>
      제안대로 회전
    </button>
  )
}

function ReasonForm({ onSave, onCancel }: { onSave: (reason: string) => void; onCancel: () => void }) {
  const [reason, setReason] = useState('')
  return (
    <form
      className="reason"
      onSubmit={e => {
        e.preventDefault()
        if (reason.trim()) onSave(reason.trim())
      }}
    >
      <label>
        문제가 없다고 본 이유
        <input
          autoFocus
          required
          maxLength={200}
          value={reason}
          onChange={e => setReason(e.target.value)}
          placeholder="예: 작은 글자까지 읽히는 것을 확인함"
        />
      </label>
      <div className="row">
        <button className="primary" disabled={!reason.trim()}>
          저장
        </button>
        <button type="button" onClick={onCancel}>
          취소
        </button>
      </div>
    </form>
  )
}
