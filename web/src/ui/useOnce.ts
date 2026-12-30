import { useRef, useState } from 'react'

/** 저장이 끝나기 전에 다시 눌러 같은 기록이 둘 생기지 않게 한다. */
export function useOnce(): { readonly busy: boolean; readonly once: (work: () => Promise<unknown>) => void } {
  const running = useRef(false),
    [busy, setBusy] = useState(false)
  const once = (work: () => Promise<unknown>) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    work()
      .catch((e: unknown) => console.error('저장 실패:', e))
      .finally(() => {
        running.current = false
        setBusy(false)
      })
  }
  return { busy, once }
}
