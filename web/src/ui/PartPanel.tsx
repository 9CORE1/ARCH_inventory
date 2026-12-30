import { useState } from 'react'
import { valuesOf } from '../domain/reading'
import type { DrawingRecord } from '../domain/types'
import { isBasisGone, suggestChecks } from '../maintenance/checks'
import { addCheck, linkDrawing, removeCheck, removePart } from '../maintenance/equipment'
import type { Part } from '../maintenance/types'
import type { Change } from './EquipmentPage'
import { GaugePanel } from './GaugePanel'
import { drawingOf, originals } from './partDrawing'
import { Confirm, GradeBadge, linkTo } from './parts'
import { TaskPanel } from './TaskPanel'
import type { DrawingsStore } from './useDrawings'

const numberOf = (r: DrawingRecord) => (r.reading && valuesOf(r.reading, 'drawingNo')[0]) ?? '도번 없음'

/** 알림에서 살펴볼 부품의 도면과, 그 도면에서 고른 비교 대상으로 이동한다. */
export function SuspectParts({ store, parts }: { store: DrawingsStore; parts: readonly Part[] }) {
  if (parts.length === 0)
    return <p className="notice">살펴볼 부품을 정하지 않았습니다. 아래 "기준과 의심 부품 설정"에서 고르세요.</p>
  return (
    <div className="suspects">
      <h3>의심 부품</h3>
      <p className="muted small">사람이 미리 정한 연결이며, 고장 원인으로 확인된 것은 아닙니다.</p>
      <ul className="candidates">
        {parts.map(p => {
          const d = drawingOf(store, p),
            others =
              d?.decisions
                ?.filter(x => x.choice === 'selected')
                .map(x => ({ ...x, record: originals(store).find(r => r.sha256 === x.sha256) })) ?? []
          return (
            <li key={p.id}>
              <div>
                <strong>{p.name}</strong>
                <p>
                  {d ? (
                    <>
                      도면 <a href={linkTo('drawing', d.id)}>{d.name}</a> ({numberOf(d)})
                    </>
                  ) : p.fileName ? (
                    `연결한 도면 ${p.fileName}이(가) 지워졌습니다.`
                  ) : (
                    '연결한 도면이 없습니다. 아래에서 연결하세요.'
                  )}
                </p>
                {d && others.length > 0 && (
                  <p>
                    비교 대상으로 고른 도면:{' '}
                    {others.map((o, i) => (
                      <span key={o.sha256}>
                        {i > 0 && ', '}
                        {o.record ? <a href={linkTo('compare', d.id, o.record.id)}>{o.name}</a> : `${o.name}(지워짐)`}
                      </span>
                    ))}
                    . 같은 부품인지는 확인이 필요합니다.
                  </p>
                )}
                {p.checks.length > 0 && (
                  <ul className="checks">
                    {p.checks.map(c => (
                      <li key={c.id}>
                        {c.text}
                        {d && isBasisGone(c, d) && ' (연결한 도면에 없는 값: 다시 확인)'}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function PartPanel({
  store,
  part,
  today,
  change,
}: {
  store: DrawingsStore
  part: Part
  today: string
  change: Change
}) {
  const [deleting, setDeleting] = useState(false),
    [text, setText] = useState(''),
    d = drawingOf(store, part),
    suggestions = d ? suggestChecks(d, part.checks) : []
  const link = (id: string) =>
    void change((e, at) => linkDrawing(e, part.id, store.records.find(r => r.id === id) ?? null, at))
  return (
    <section aria-label={part.name}>
      <div className="row">
        <h3>{part.name}</h3>
        {d && (
          <>
            <a href={linkTo('drawing', d.id)}>{d.name}</a>
            <GradeBadge record={d} grade={store.evaluations.get(d.id)?.grade} />
          </>
        )}
      </div>
      {part.sha256 && !d && (
        <p className="notice">연결한 도면 {part.fileName}이(가) 지워졌습니다. 같은 파일을 다시 등록하면 이어집니다.</p>
      )}
      <label>
        도면 연결{' '}
        <select value={d?.id ?? ''} onChange={e => link(e.target.value)}>
          <option value="">{part.sha256 && !d ? '지워진 도면' : '연결 안 함'}</option>
          {originals(store).map(r => (
            <option key={r.id} value={r.id}>
              {r.name} ({numberOf(r)})
            </option>
          ))}
        </select>
      </label>
      <h4>점검 항목</h4>
      {part.checks.length === 0 && <p className="muted">아직 없습니다.</p>}
      <ul className="checks">
        {part.checks.map(c => (
          <li key={c.id}>
            {c.text} {d && isBasisGone(c, d) && <span className="tag fix">연결한 도면에 없는 값: 다시 확인</span>}{' '}
            <button
              className="link"
              aria-label={`${c.text} 빼기`}
              onClick={() => void change(e => removeCheck(e, part.id, c.id))}
            >
              빼기
            </button>
          </li>
        ))}
      </ul>
      <form
        className="row"
        onSubmit={e => {
          e.preventDefault()
          void change(x => addCheck(x, part.id, { text, basis: null })).then(ok => {
            if (ok) setText('')
          })
        }}
      >
        <label>
          직접 추가 <input required maxLength={100} value={text} onChange={e => setText(e.target.value)} />
        </label>
        <button>추가</button>
      </form>
      {d && (
        <details open={suggestions.length > 0 && part.checks.length === 0}>
          <summary>도면에서 찾은 점검 제안 {suggestions.length}개</summary>
          {suggestions.length === 0 ? (
            <p className="muted">
              사람이 확정한 구멍·나사·공차·재질 값에서만 제안합니다.{' '}
              <a href={linkTo('drawing', d.id)}>도면 값 확인하기</a>
            </p>
          ) : (
            <ul className="checks">
              {suggestions.map(c => (
                <li key={c.text}>
                  {c.text}{' '}
                  <button
                    className="link"
                    aria-label={`${c.text} 넣기`}
                    onClick={() => void change(e => addCheck(e, part.id, c))}
                  >
                    넣기
                  </button>
                </li>
              ))}
            </ul>
          )}
        </details>
      )}
      <GaugePanel part={part} drawing={d} today={today} change={change} />
      <TaskPanel part={part} today={today} change={change} />
      <button className="danger" onClick={() => setDeleting(true)}>
        부품 삭제
      </button>
      {deleting && (
        <Confirm
          title="부품을 삭제할까요?"
          action="삭제"
          onClose={() => setDeleting(false)}
          onConfirm={() => void change((e, at) => removePart(e, part.id, at))}
        >
          {part.name}의 도면 연결과 점검 항목 {part.checks.length}개, 실측값{' '}
          {(part.gauges ?? []).reduce((n, g) => n + g.records.length, 0)}개, 일정 {part.tasks?.length ?? 0}개, 점검·교체
          기록 {part.works?.length ?? 0}건이 지워집니다. 도면은 남습니다.
        </Confirm>
      )}
    </section>
  )
}
