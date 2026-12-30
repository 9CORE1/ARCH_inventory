import { useCallback, useEffect, useState } from 'react'
import type { Equipment } from '../maintenance/types'
import * as repo from '../storage/repository'
import type { DrawingsStore } from './useDrawings'

const CHANNEL = 'drawing-precheck-equipment',
  TICK = 60_000

/** 화면을 열어 둔 채로도 측정이 끊긴 것을 알 수 있게 1분마다, 그리고 화면으로 돌아올 때 시각을 새로 읽는다. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const update = () => setNow(Date.now()),
      timer = setInterval(update, TICK)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  return now
}

/** 설비 화면에서만 쓰는 자료. null이면 아직 불러오는 중이다. */
export function useEquipment({ attempt }: Pick<DrawingsStore, 'attempt'>) {
  const [items, setItems] = useState<readonly Equipment[] | null>(null)
  const reload = useCallback(
    async () => setItems([...(await repo.findEquipment())].sort((a, b) => a.name.localeCompare(b.name, 'ko'))),
    [],
  )
  const run = useCallback(
    (work: () => Promise<unknown>) =>
      attempt(async () => {
        await work()
        await reload()
      }),
    [attempt, reload],
  )
  // 다른 탭에서 바꾼 내용을 바로 반영한다.
  const tell = () => {
    const c = new BroadcastChannel(CHANNEL)
    c.postMessage('changed')
    c.close()
  }
  const save = async (work: () => Promise<unknown>) => {
    const ok = await run(work)
    if (ok) tell()
    return ok
  }
  useEffect(() => {
    void run(async () => undefined)
    const channel = new BroadcastChannel(CHANNEL)
    channel.onmessage = () => {
      reload().catch((e: unknown) => console.error('설비 새로 고침 실패:', e))
    }
    return () => channel.close()
  }, [run, reload])
  return {
    items,
    create: (e: Equipment) => save(() => repo.createEquipment(e)),
    change: (id: string, f: (e: Equipment) => Equipment) => save(() => repo.updateEquipment(id, f)),
    remove: (id: string) => save(() => repo.removeEquipment(id)),
  }
}
export type EquipmentStore = ReturnType<typeof useEquipment>
