import { useState } from 'react'
import { GRADES, KINDS } from '../domain/labels'
import { resupplyMessage } from '../domain/messages'
import type { DrawingRecord, Evaluation, PageInspection } from '../domain/types'
import { isComparable } from '../domain/candidates'
import { paperName } from '../inspect/classify'
import { loadFile } from '../storage/repository'
import { AnalysisPanel } from './AnalysisPanel'
import { CategoryPanel } from './CategoryPanel'
import { IssueList } from './IssueList'
import { Confirm, download, formatSize, formatTime, GradeBadge, linkTo } from './parts'
import type { DrawingsStore } from './useDrawings'
import { backLink, goBack } from './visits'
import { ValuePanel, type Draft } from './ValuePanel'
import { LinkedEquipment } from './LinkedEquipment'
import { SamePart } from './PartsPage'
import { ModelPanel } from './ModelPanel'
import { PartMatches } from './PartMatches'
import { Viewer } from './Viewer'

export function DetailPage({ store, id, home }: { store: DrawingsStore; id: string | null; home: string }) {
  const [pageNo, setPageNo] = useState(1),
    [deleting, setDeleting] = useState(false)
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null),
    [selected, setSelected] = useState<string | null>(null)
  const [adding, setAdding] = useState(false),
    [draft, setDraft] = useState<Draft | null>(null)
  const [pointed, setPointed] = useState<string | null>(null)
  const record = store.records.find(r => r.id === id),
    evaluation = id ? store.evaluations.get(id) : undefined
  if (!record)
    return (
      <section className="empty">
        <h1>도면을 찾을 수 없습니다</h1>
        <a className="button" href="#/">
          도면분석 대시보드로
        </a>
      </section>
    )
  const page = record.pages.find(p => p.page === pageNo) ?? record.pages[0]
  const select = (item: string | null) => {
    setSelected(item)
    setPointed(null)
    const at = record.reading?.items.find(i => i.id === item)?.page
    if (at) setPageNo(at)
  }
  const point = (item: string) => {
    setPointed(item)
    const at = record.reading?.items.find(i => i.id === item)?.page
    if (at) setPageNo(at)
  }
  const startAdding = (on: boolean) => {
    setAdding(on)
    setDraft(null)
  }
  const original = store.records.find(r => r.id === evaluation?.duplicateOf)
  const remove = async () => {
    if (await store.remove(record.id)) goBack(home)
  }
  const saveOriginal = () =>
    store.attempt(async () => {
      const bytes = await loadFile(record.id)
      if (!bytes) throw new Error('원본 파일이 없습니다.')
      download(bytes.slice(), record.name, 'application/octet-stream')
    })
  // 고칠 문제가 있으면 문제를, 없으면 확인할 값을 먼저 보여 준다.
  const hasProblem = evaluation?.issues.some(i => i.severity !== 'info') ?? false
  const issues = evaluation && <IssueList store={store} record={record} evaluation={evaluation} onPage={setPageNo} />
  const values = evaluation && !evaluation.duplicateOf && (
    <ValuePanel
      store={store}
      record={record}
      canvas={canvas}
      selected={selected}
      onSelect={select}
      adding={adding}
      draft={draft}
      onAdding={startAdding}
      blocked={evaluation.grade !== 'passed'}
    />
  )
  return (
    <>
      <a href={home} onClick={backLink}>
        ← 도면분석 대시보드
      </a>
      <div className="title">
        <h1>{record.name}</h1>
        <GradeBadge record={record} grade={evaluation?.grade} />
      </div>
      {evaluation && <p className="muted">{GRADES[evaluation.grade].hint}</p>}
      {original && (
        <p className="notice">
          같은 내용의 파일이 먼저 등록되어 있습니다:{' '}
          <a href={`#/drawing?id=${encodeURIComponent(original.id)}`}>{original.name}</a>
        </p>
      )}
      <div className="workbench">
        <div>
          {record.pages.length > 1 && (
            <div className="row pages" role="group" aria-label="쪽 선택">
              {record.pages.map(p => (
                <button key={p.page} aria-pressed={p === page} onClick={() => setPageNo(p.page)}>
                  {p.page}쪽
                </button>
              ))}
            </div>
          )}
          {page ? (
            <Viewer
              record={record}
              page={page}
              rotation={record.rotations[String(page.page)] ?? 0}
              onRotate={to => void store.rotate(record.id, page.page, to)}
              showCrop={evaluation?.issues.some(i => i.code === 'CROPPED' && i.page === page.page) ?? false}
              selected={selected}
              onSelect={select}
              highlighted={pointed ? [pointed] : undefined}
              onCanvas={setCanvas}
              drawing={adding}
              draft={draft?.page === page.page ? draft.bbox : null}
              onDraw={bbox => setDraft({ page: page.page, bbox })}
            />
          ) : (
            <section className="empty">
              <p>
                {record.status === 'queued'
                  ? '점검이 끝나면 도면을 표시합니다.'
                  : '점검 결과가 없어 도면을 표시하지 못합니다.'}
              </p>
            </section>
          )}
        </div>
        <aside>
          {hasProblem ? (
            <>
              {issues}
              {values}
            </>
          ) : (
            <>
              {values}
              {issues}
            </>
          )}
          {record.reading?.status === 'done' &&
            !evaluation?.duplicateOf &&
            store.reading !== record.id &&
            !store.waiting.has(record.id) && (
              <>
                <AnalysisPanel store={store} record={record} onPoint={point} />
                <ModelPanel record={record} />
              </>
            )}
          {evaluation && !evaluation.duplicateOf && <CategoryPanel store={store} record={record} />}
          {isComparable(record) && !evaluation?.duplicateOf && (
            <section>
              <h2>유사 후보</h2>
              <p className="muted">읽은 값이 겹치는 다른 도면을 찾아 차이를 비교합니다.</p>
              <a className="button" href={linkTo('candidates', record.id)}>
                유사 후보 보기
              </a>
            </section>
          )}
          {!evaluation?.duplicateOf && <PartMatches store={store} record={record} onSelect={select} />}
          <SamePart store={store} record={record} />
          <LinkedEquipment store={store} sha256={record.sha256} />
          {evaluation?.grade === 'resupply' && <Resupply record={record} evaluation={evaluation} />}
          {page && <Facts record={record} page={page} />}
          <section>
            <details>
              <summary>처리 이력 {record.history.length}건</summary>
              <ol className="history">
                {record.history.map((h, i) => (
                  <li key={i}>
                    <time dateTime={h.at}>{formatTime(h.at)}</time> {h.text}
                  </li>
                ))}
              </ol>
            </details>
          </section>
          <div className="row">
            <button disabled={record.status === 'queued'} onClick={() => void store.reinspect(record.id)}>
              다시 점검
            </button>
            <button onClick={() => void saveOriginal()}>원본 내려받기</button>
            <button className="danger" onClick={() => setDeleting(true)}>
              도면 삭제
            </button>
          </div>
        </aside>
      </div>
      {deleting && (
        <Confirm
          title="도면을 삭제할까요?"
          action="삭제"
          onClose={() => setDeleting(false)}
          onConfirm={() => void remove()}
        >
          {record.name}의 원본과 처리 이력, 정한 분류가 이 브라우저에서 지워집니다. 동일품 판정 기록은 남아 있어, 같은
          파일을 다시 등록하고 값을 전과 같게 확인하면 다시 쓰입니다.
        </Confirm>
      )}
    </>
  )
}

function Facts({ record, page }: { record: DrawingRecord; page: PageInspection }) {
  const m = page.pixels,
    rows = [
      ['종류', KINDS[page.kind]],
      ['용지', paperName(page.widthMm, page.heightMm)],
      ['쪽수', `${record.pageCount}쪽`],
      ['파일 크기', formatSize(record.size)],
      [
        '해상도',
        page.dpi ? `${Math.round(page.dpi)}dpi` : page.longEdgePx ? `긴 변 ${page.longEdgePx}px` : '해당 없음(선 도면)',
      ],
      ['선명도', m.sharpness === null ? '측정 안 함' : m.sharpness.toFixed(2)],
      ['기울기', `${m.skewDeg.toFixed(1)}도`],
    ] as const
  return (
    <section>
      <h2>파일 정보</h2>
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function Resupply({ record, evaluation }: { record: DrawingRecord; evaluation: Evaluation }) {
  const text = resupplyMessage(record, evaluation),
    [status, setStatus] = useState('')
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setStatus('복사했습니다.'),
      () => setStatus('복사하지 못했습니다. 직접 선택해 복사하세요.'),
    )
  return (
    <section>
      <h2>재요청 문구</h2>
      <textarea readOnly rows={9} value={text} aria-label="재요청 문구" />
      <div className="row">
        <button onClick={() => void copy()}>문구 복사</button>
        <span role="status" className="muted">
          {status}
        </span>
      </div>
    </section>
  )
}
