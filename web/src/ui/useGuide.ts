import { useEffect, useState } from 'react'
import type { StepId } from '../domain/flow'

export interface Guide {
  readonly shown: boolean
  /** 지금 화면의 단계. 대시보드처럼 단계가 아닌 화면은 null */ readonly current: StepId | null
  /** 안내에 보일 단계 */ readonly step: StepId
  readonly toggle: () => void
  readonly close: () => void
}

const CLOSED = 'drawing-precheck-guide-closed'
/** 저장소를 막아 둔 브라우저에서는 기억하지 못할 뿐, 안내는 그대로 쓸 수 있다. */
const wasClosed = (): boolean => {
  try {
    return localStorage.getItem(CLOSED) !== null
  } catch (e) {
    console.warn('안내 상태를 읽지 못함:', e)
    return false
  }
}
const rememberClosed = () => {
  try {
    localStorage.setItem(CLOSED, '1')
  } catch (e) {
    console.warn('안내 상태를 저장하지 못함:', e)
  }
}

/** 처음 온 사용자(첫 화면에 도면이 없음)에게는 안내를 펴 두고, 한 번 닫으면 이 브라우저에서는 다시 저절로 펴지 않는다. */
export function useGuide(current: StepId | null, firstVisit: boolean): Guide {
  // undefined: 아직 연 적도 닫은 적도 없음
  const [shown, setShown] = useState<boolean | undefined>(undefined),
    [last, setLast] = useState<StepId>('add')
  useEffect(() => {
    if (firstVisit) setShown(now => now ?? !wasClosed())
  }, [firstVisit])
  // 단계가 아닌 화면으로 가면 마지막으로 보던 단계의 안내를 남겨 둔다.
  useEffect(() => {
    if (current) setLast(current)
  }, [current])
  const close = () => {
    rememberClosed()
    setShown(false)
  }
  const toggle = () => {
    if (shown) return close()
    // 머리글은 고정되어 있어 아래에서 눌러도 안내가 보이도록 위로 올린다.
    scrollTo(0, 0)
    setShown(true)
  }
  return { shown: shown ?? false, current, step: current ?? last, toggle, close }
}
