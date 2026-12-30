import { z } from 'zod'
import type { DrawingsStore } from './useDrawings'

const manifest = z.array(z.object({ file: z.string().regex(/^[\w.-]+$/), name: z.string() }))

let running: Promise<boolean> | null = null
/** 앱에 포함된 샘플만 불러온다. 이미 있는 이름은 건너뛰고, 넣는 중에 또 눌러도 한 번만 넣는다. */
export const loadSamples = (store: DrawingsStore): Promise<boolean> =>
  (running ??= load(store).finally(() => {
    running = null
  }))

const load = (store: DrawingsStore) =>
  store.attempt(async () => {
    const get = async (file: string) => {
      const r = await fetch(`./samples/${file}`)
      if (!r.ok) throw new Error('샘플 도면을 불러오지 못했습니다.')
      return r
    }
    const existing = new Set(store.records.map(r => r.name)),
      rows = manifest.parse(await (await get('manifest.json')).json())
    const files = await Promise.all(
      rows.filter(r => !existing.has(r.name)).map(async r => new File([await (await get(r.file)).blob()], r.name)),
    )
    await store.add(files)
  })
