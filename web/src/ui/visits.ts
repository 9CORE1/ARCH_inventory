import { useEffect, useState, type MouseEvent } from 'react'
import { z } from 'zod'
import { newId } from '../domain/id'

/** 브라우저 방문 기록 한 칸에서 보던 상태. 뒤로 가면 이 상태로 되돌린다. */
const visitSchema = z.object({
  hash: z.string(),
  /** 이 화면을 열기 직전의 주소. 모르면 null */ from: z.string().nullable(),
  y: z.number().nonnegative(),
  /** 그때 본문 위에 펴져 있던 안내의 높이 */ guide: z.number().nonnegative(),
  kept: z.record(z.string(), z.unknown()),
})
type Visit = Readonly<z.infer<typeof visitSchema>>
type Visits = Readonly<Record<string, Visit>>
type Place = Pick<Visit, 'y' | 'guide'>

const STORE = 'drawing-precheck-visits',
  RESTORE_LIMIT_MS = 3000,
  MAX_VISITS = 100
const hashNow = () => location.hash || '#/'

const load = (): Visits => {
  try {
    return z.record(z.string(), visitSchema).parse(JSON.parse(sessionStorage.getItem(STORE) ?? '{}'))
  } catch (e) {
    console.warn('보던 위치를 읽지 못함:', e)
    return {}
  }
}
const keyNow = (): string | null => {
  const state = history.state as { visit?: unknown } | null
  return typeof state?.visit === 'string' ? state.visit : null
}

let visits = load(),
  key = '',
  topNext = false

const put = (id: string, change: Partial<Visit>) => {
  const old = visits[id] ?? { hash: hashNow(), from: null, y: 0, guide: 0, kept: {} }
  visits = { ...visits, [id]: { ...old, ...change } }
}
/** 가장 오래 안 본 칸부터 지우도록, 지금 칸을 맨 뒤로 옮긴다. */
const touch = (id: string) => {
  const rest = Object.entries(visits).filter(([k]) => k !== id)
  visits = Object.fromEntries([...rest, [id, visits[id]!] as const].slice(-MAX_VISITS))
}
/** 지금 방문 칸을 정한다. 전에 본 칸으로 돌아왔으면 true */
const enter = (from: string | null): boolean => {
  const known = keyNow()
  if (known && visits[known]) {
    key = known
    touch(key)
    return true
  }
  key = newId()
  history.replaceState({ visit: key }, '')
  // 기억이 지워진 칸으로 돌아온 것이면 어디서 왔는지 알 수 없다.
  put(key, { hash: hashNow(), from: known ? null : from })
  touch(key)
  return false
}
/** 지금 화면을 열기 직전의 주소 */
export const cameFrom = (): string | null => visits[key]?.from ?? null

const guideHeight = (): number => {
  const guide = document.querySelector<HTMLElement>('.guide')
  return guide ? guide.offsetHeight + parseFloat(getComputedStyle(guide).marginBottom) : 0
}
let pending: Place | null = null
/** 되살리는 중이면 아직 닿지 못한 목표 위치를 돌려준다. */
const placeNow = (): Place => pending ?? { y: Math.max(0, scrollY), guide: guideHeight() }

let stopRestoring: () => void = () => undefined
/** 늦게 그려지는 도면이 자리를 밀어낼 수 있어, 닿은 뒤에도 잠시 지켜본다. 사람이 먼저 움직이면 그만둔다. */
const restore = ({ y, guide }: Place) => {
  stopRestoring()
  pending = { y, guide }
  const until = performance.now() + RESTORE_LIMIT_MS,
    stop = new AbortController()
  let height = -1
  stopRestoring = () => {
    if (stop.signal.aborted) return
    stop.abort()
    pending = null
  }
  for (const type of ['wheel', 'touchstart', 'pointerdown'])
    addEventListener(type, stopRestoring, { signal: stop.signal, passive: true })
  // 새로고침·뒤로 가기 단축키는 화면을 움직이려는 것이 아니므로 목표 위치를 버리지 않는다.
  const onKey = (e: KeyboardEvent) => {
    if (!(e.altKey || e.metaKey || e.ctrlKey || e.key === 'Shift' || e.key === 'F5')) stopRestoring()
  }
  addEventListener('keydown', onKey, { signal: stop.signal })
  const step = () => {
    if (stop.signal.aborted) return
    // 안내를 그사이 여닫았으면 그 높이만큼 옮긴다. 맨 위에서 떠났으면 그대로 맨 위다.
    const to = y === 0 ? 0 : Math.max(0, y - guide + guideHeight()),
      now = document.documentElement.scrollHeight
    // 높이가 그대로면 다시 옮기지 않아, 스크롤 막대로 움직인 자리를 되돌리지 않는다.
    if (now !== height) scrollTo(0, to)
    height = now
    if (performance.now() > until) stopRestoring()
    else requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

const plain = (e: MouseEvent) => e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)

let refresh: () => void = () => undefined
/** 메뉴 링크용. 조건 없이 화면 맨 위에서 시작한다. */
export function startFresh(e: MouseEvent<HTMLAnchorElement>): void {
  if (!plain(e)) return
  if (e.currentTarget.hash !== location.hash) {
    topNext = true
    return
  }
  // 같은 주소면 화면이 바뀌지 않으므로 여기서 비운다.
  stopRestoring()
  put(key, { kept: {} })
  refresh()
  scrollTo(0, 0)
}

/** 바로 앞 화면으로 가는 것이면 뒤로 가기와 똑같이 보던 자리로 돌아간다. */
export function goBack(href: string): void {
  if (visits[key]?.from === href) history.back()
  else location.hash = href
}
export function backLink(e: MouseEvent<HTMLAnchorElement>): void {
  if (!plain(e)) return
  e.preventDefault()
  goBack(e.currentTarget.hash)
}

/**
 * 화면 이동을 지켜보며 보던 위치를 기억하고 되살린다.
 * 돌려주는 수는 화면의 조건을 새로 읽어야 할 때 바뀐다. staysPut이 참인 이동은 자리를 옮기지 않는다.
 */
export function useVisits(onMove: () => void, staysPut: (from: string, to: string) => boolean): number {
  const [count, setCount] = useState(0)
  useEffect(() => {
    const again = () => setCount(n => n + 1)
    refresh = again
    history.scrollRestoration = 'manual'
    if (enter(null)) restore(visits[key]!)
    let before = hashNow()
    const move = () => {
      // 아직 옛 화면이 그려져 있을 때의 위치다.
      put(key, placeNow())
      stopRestoring()
      const back = enter(before),
        top = topNext
      topNext = false
      onMove()
      if (back || top) again()
      if (back) restore(visits[key]!)
      else if (top || !staysPut(before, hashNow())) scrollTo(0, 0)
      before = hashNow()
    }
    const save = () => {
      put(key, placeNow())
      try {
        sessionStorage.setItem(STORE, JSON.stringify(visits))
      } catch (e) {
        console.warn('보던 위치를 저장하지 못함:', e)
      }
    }
    addEventListener('hashchange', move)
    addEventListener('pagehide', save)
    return () => {
      removeEventListener('hashchange', move)
      removeEventListener('pagehide', save)
    }
  }, [onMove, staysPut])
  return count
}

/**
 * 뒤로 가기로 돌아왔을 때 되살릴 화면 조건. name은 화면마다 달라야 하고, 저장된 값이 valid가 아니면 버린다.
 * 새로고침 때는 App이 방문 칸을 정한 뒤에 화면을 그리므로(store.ready) 처음부터 저장된 값을 읽는다.
 */
export function useKept<T>(name: string, initial: T, valid: (x: unknown) => x is T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    const kept = visits[key]?.kept[name]
    return valid(kept) ? kept : initial
  })
  // 카드로 골라 방문 칸만 바뀐 때도 새 칸에 적도록 그릴 때마다 저장한다. 이동하는 중이면 옛 칸을 건드리지 않는다.
  useEffect(() => {
    const now = visits[key]
    if (now && now.hash === hashNow() && now.kept[name] !== value) put(key, { kept: { ...now.kept, [name]: value } })
  })
  return [value, setValue]
}
export const isText = (x: unknown): x is string => typeof x === 'string'
export const isCount = (x: unknown): x is number => Number.isInteger(x) && (x as number) > 0
export const isFlag = (x: unknown): x is boolean => typeof x === 'boolean'
