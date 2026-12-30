import { useRef, useState, type MouseEvent } from 'react'
import { FLOW, neighborsOf, NEEDS, progressOf } from '../domain/flow'
import { summarize } from '../domain/summary'
import { loadSamples } from './samples'
import type { DrawingsStore } from './useDrawings'
import type { Guide } from './useGuide'
import { startFresh } from './visits'

export function GuidePanel({ store, guide }: { store: DrawingsStore; guide: Guide }) {
  const [loading, setLoading] = useState(false),
    title = useRef<HTMLParagraphElement>(null),
    at = FLOW.findIndex(s => s.id === guide.step),
    step = FLOW[at]
  if (!guide.shown || !step) return null
  const { previous, next } = neighborsOf(step.id),
    total = store.records.length,
    progress = progressOf(step.id, summarize(store.records, store.evaluations), total)
  // 누른 버튼이 사라지거나 비활성이 되어도 키보드 초점을 잃지 않게 한다.
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    startFresh(e)
    title.current?.focus({ preventScroll: true })
  }
  const link = (id: typeof next) => `#${FLOW.find(s => s.id === id)?.to ?? '/'}`
  const close = () => {
    document.getElementById('guide-toggle')?.focus({ preventScroll: true })
    guide.close()
  }
  const samples = async () => {
    setLoading(true)
    try {
      await loadSamples(store)
    } finally {
      setLoading(false)
    }
  }
  return (
    <section className="guide" aria-label="사용 흐름 안내">
      <div className="row">
        {step.need !== 'separate' && <span className="muted">{at + 1}단계</span>}
        {/* 페이지 제목(h1)보다 먼저 나오므로 제목 태그를 쓰지 않는다. */}
        <p ref={title} className="guide-title" tabIndex={-1}>
          {step.label}
        </p>
        <span className={`tag ${step.need}`}>{NEEDS[step.need]}</span>
        {progress && <span className="muted">{progress}</span>}
        <button className="guide-close" onClick={close}>
          안내 닫기
        </button>
      </div>
      <p>{step.why}</p>
      <ol>
        {step.how.map(h => (
          <li key={h}>{h}</li>
        ))}
      </ol>
      <p className="muted">{step.done}</p>
      <div className="row">
        {guide.current !== step.id && (
          <a className="button primary" href={`#${step.to}`} onClick={go}>
            {step.label} 화면 열기
          </a>
        )}
        {step.id === 'add' && (total === 0 || loading) && (
          <button disabled={loading} onClick={() => void samples()}>
            {loading ? '샘플을 넣는 중…' : '샘플 12장으로 따라 하기'}
          </button>
        )}
        <span className="steps">
          {previous && (
            <a className="button" href={link(previous)} onClick={go}>
              이전 단계
            </a>
          )}
          {next && (
            <a className="button" href={link(next)} onClick={go}>
              다음 단계
            </a>
          )}
        </span>
      </div>
    </section>
  )
}
