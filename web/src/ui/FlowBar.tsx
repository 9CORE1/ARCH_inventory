import { useEffect, useRef } from 'react'
import { FLOW } from '../domain/flow'
import type { Guide } from './useGuide'
import { startFresh } from './visits'

/** 전체 사용 흐름이자 주 메뉴. 단계를 누르면 그 일을 하는 화면을 연다. */
export function FlowBar({ path, guide: { current } }: { path: string; guide: Guide }) {
  const bar = useRef<HTMLElement>(null),
    home = path === '/' && current === null
  // 좁은 화면에서는 줄이 옆으로 밀리므로 지금 단계가 보이게 맞춘다.
  useEffect(() => {
    // scrollIntoView는 페이지까지 세로로 움직이므로 줄만 옆으로 옮긴다.
    const line = bar.current?.getBoundingClientRect(),
      now = bar.current?.querySelector('[aria-current]')?.getBoundingClientRect()
    if (line && now) bar.current?.scrollBy(now.left + now.width / 2 - line.left - line.width / 2, 0)
  }, [current, home])
  return (
    <nav ref={bar} className="flow" aria-label="사용 흐름">
      <ol>
        <li className="home">
          <a href="#/" aria-current={home ? 'page' : undefined} onClick={startFresh}>
            <span>
              <b>대시보드</b> <small>전체 현황</small>
            </span>
          </a>
        </li>
        {FLOW.map((s, i) => (
          <li key={s.id} className={s.need}>
            <a href={`#${s.to}`} aria-current={current === s.id ? 'page' : undefined} onClick={startFresh}>
              <i aria-hidden="true">{s.need === 'separate' ? '+' : i + 1}</i>
              <span>
                <b>{s.label}</b> {s.need === 'optional' && <em>선택</em>} <small>{s.short}</small>
              </span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  )
}
