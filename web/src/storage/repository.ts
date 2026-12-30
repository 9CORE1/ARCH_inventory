import { parseEquipment } from '../maintenance/schema'
import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { DEFAULT_SETTINGS, parseSettings, salvage, type Settings } from '../domain/settings'
import { evaluateAll } from '../domain/evaluate'
import { activeRules } from '../domain/rules'
import { classify, type Category, type Change } from '../domain/categories'
import type { DrawingRecord } from '../domain/types'
import { judge, withdraw, type Request } from '../identity/judge'
import { RESULT_LABELS, type Verdict } from '../identity/types'
import type { Equipment } from '../maintenance/types'

interface Schema extends DBSchema {
  drawings: { key: string; value: DrawingRecord }
  files: { key: string; value: Uint8Array }
  settings: { key: string; value: unknown }
  equipment: { key: string; value: Equipment }
  verdicts: { key: string; value: Verdict }
}

let connection: Promise<IDBPDatabase<Schema>> | null = null
const db = () =>
  (connection ??= openDB<Schema>('drawing-precheck', 5, {
    upgrade(d, from) {
      if (from < 1) {
        d.createObjectStore('drawings', { keyPath: 'id' })
        d.createObjectStore('files')
        d.createObjectStore('settings')
      }
      if (from < 2) d.createObjectStore('equipment', { keyPath: 'id' })
      if (from < 3) d.createObjectStore('verdicts', { keyPath: 'pair' })
      // 4, 5: 구조는 같다. 표기 규칙(4)과 분류 목록(5)을 모르는 이전 화면이 열려 있으면 설정을 저장하며 그 값을 지우므로 연결을 끊는다.
    },
    // 다음 버전을 연 탭이 이 탭 때문에 멈추지 않도록 연결을 놓는다.
    blocking(_current, _blocked, event) {
      ;(event.target as IDBDatabase).close()
      connection = null
    },
  }).catch((e: unknown) => {
    connection = null
    throw e
  }))

/** 요청을 만들다 동기 예외가 나도 앞선 요청이 저장되지 않도록 전체를 취소한다. */
async function atomically<T>(tx: { readonly done: Promise<void>; abort(): void }, work: () => Promise<T>): Promise<T> {
  try {
    const result = await work()
    await tx.done
    return result
  } catch (error) {
    tx.done.catch(() => undefined)
    try {
      tx.abort()
    } catch {
      /* 이미 끝난 트랜잭션 */
    }
    throw error
  }
}

/** 동기 예외도 거부된 Promise로 바꿔, 함께 보낸 요청의 오류까지 한곳에서 처리한다. */
const together = (...requests: readonly (() => Promise<unknown>)[]) =>
  Promise.all(requests.map(async request => request()))

export const findAll = async (): Promise<DrawingRecord[]> => (await db()).getAll('drawings')
export const loadFile = async (id: string): Promise<Uint8Array | null> => (await (await db()).get('files', id)) ?? null

export async function create(record: DrawingRecord, file: Uint8Array): Promise<void> {
  const tx = (await db()).transaction(['drawings', 'files'], 'readwrite')
  await atomically(tx, () =>
    together(
      () => tx.objectStore('drawings').add(record),
      () => tx.objectStore('files').add(file, record.id),
    ),
  )
}

export async function update(id: string, change: (r: DrawingRecord) => DrawingRecord): Promise<DrawingRecord> {
  const tx = (await db()).transaction('drawings', 'readwrite')
  return atomically(tx, async () => {
    const current = await tx.store.get(id)
    if (!current) throw new Error('도면을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.')
    const next = change(current)
    await tx.store.put(next)
    return next
  })
}

export async function remove(id: string): Promise<void> {
  const tx = (await db()).transaction(['drawings', 'files'], 'readwrite')
  await atomically(tx, () => Promise.all([tx.objectStore('drawings').delete(id), tx.objectStore('files').delete(id)]))
}

/** 도면 자료와 동일품 판정을 지운다. 기준값 설정과 설비는 유지한다. */
export async function clearAll(): Promise<void> {
  const tx = (await db()).transaction(['drawings', 'files', 'verdicts'], 'readwrite')
  await atomically(tx, () =>
    Promise.all([
      tx.objectStore('drawings').clear(),
      tx.objectStore('files').clear(),
      tx.objectStore('verdicts').clear(),
    ]),
  )
}

export const fileCount = async (): Promise<number> => (await db()).count('files')
export async function stageFile(id: string, file: Uint8Array): Promise<void> {
  await (await db()).add('files', file, id)
}
export async function discardFiles(ids: readonly string[]): Promise<void> {
  const tx = (await db()).transaction('files', 'readwrite')
  await atomically(tx, () => Promise.all(ids.map(id => tx.store.delete(id))))
}

/** 원본이 미리 저장된 새 목록으로 바꾸고, 이전 도면의 원본을 지운다. 설비나 판정이 없던 때의 백업이면 지금 것을 그대로 둔다. 설정은 이 순간의 값에 맞춰 정한다. */
export async function replaceRecords(
  records: readonly DrawingRecord[],
  settings: (now: Settings) => Settings,
  equipment?: readonly Equipment[],
  verdicts?: readonly Verdict[],
): Promise<void> {
  const tx = (await db()).transaction(['drawings', 'files', 'settings', 'equipment', 'verdicts'], 'readwrite'),
    machines = tx.objectStore('equipment'),
    judged = tx.objectStore('verdicts')
  await atomically(tx, async () => {
    const drawings = tx.objectStore('drawings'),
      files = tx.objectStore('files'),
      old = await drawings.getAllKeys(),
      chosen = settings(readSettings(await tx.objectStore('settings').get('current')))
    await together(
      () => drawings.clear(),
      ...old.map(id => () => files.delete(id)),
      ...records.map(r => () => drawings.add(r)),
      () => tx.objectStore('settings').put(chosen, 'current'),
      ...(equipment ? [() => machines.clear(), ...equipment.map(e => () => machines.add(e))] : []),
      ...(verdicts ? [() => judged.clear(), ...verdicts.map(v => () => judged.add(v))] : []),
    )
  })
}

function readSettings(saved: unknown): Settings {
  return saved === undefined ? DEFAULT_SETTINGS : salvage(saved)
}
export const loadSettings = async (): Promise<Settings> => readSettings(await (await db()).get('settings', 'current'))
export async function saveSettings(s: Settings): Promise<void> {
  await (await db()).put('settings', parseSettings(s), 'current')
}
/** 저장된 최신 설정을 읽어 바꾼다. 다른 탭에서 바꾼 항목을 덮지 않는다. */
export async function updateSettings(f: (now: Settings) => Settings): Promise<Settings> {
  const tx = (await db()).transaction('settings', 'readwrite')
  return atomically(tx, async () => {
    const next = parseSettings(f(readSettings(await tx.store.get('current'))))
    await tx.store.put(next, 'current')
    return next
  })
}

/** 분류 목록을 바꾼다. 쓰고 있는 분류를 지우지 않도록 같은 순간의 도면과 함께 본다. */
export async function updateCategories(
  f: (now: readonly Category[], records: readonly DrawingRecord[]) => readonly Category[],
): Promise<void> {
  const tx = (await db()).transaction(['drawings', 'settings'], 'readwrite'),
    store = tx.objectStore('settings')
  await atomically(tx, async () => {
    const now = readSettings(await store.get('current'))
    await store.put(
      parseSettings({ ...now, categories: f(now.categories, await tx.objectStore('drawings').getAll()) }),
      'current',
    )
  })
}
/** 여러 도면의 분류를 한 번에 정한다. 하나라도 그 사이 바뀌었으면 아무것도 저장하지 않는다. */
export async function classifyAll(changes: readonly Change[], at: string): Promise<void> {
  const tx = (await db()).transaction(['drawings', 'settings'], 'readwrite'),
    drawings = tx.objectStore('drawings')
  await atomically(tx, async () => {
    const { categories } = readSettings(await tx.objectStore('settings').get('current')),
      found = await Promise.all(changes.map(c => drawings.get(c.id)))
    const next = changes.map((c, i) => {
      const r = found[i]
      if (!r) throw new Error('도면을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.')
      return classify(r, c, categories, at)
    })
    await together(...next.map(r => () => drawings.put(r)))
  })
}

export const findEquipment = async (): Promise<Equipment[]> => (await db()).getAll('equipment')
const canRestore = (e: Equipment) => {
  try {
    parseEquipment(e)
    return true
  } catch {
    return false
  }
}
/** 복원할 수 없는 값이 저장되면 백업 전체를 못 쓰게 되므로 저장할 때 막는다. */
function assertRestorable(e: Equipment): Equipment {
  if (!canRestore(e)) throw new Error('저장할 수 없는 값이 있어 저장하지 않았습니다. 입력한 값을 확인하세요.')
  return e
}
export async function createEquipment(e: Equipment): Promise<void> {
  assertRestorable(e)
  await (await db()).add('equipment', e)
}
export async function removeEquipment(id: string): Promise<void> {
  await (await db()).delete('equipment', id)
}
export async function updateEquipment(id: string, change: (e: Equipment) => Equipment): Promise<void> {
  const tx = (await db()).transaction('equipment', 'readwrite')
  await atomically(tx, async () => {
    const current = await tx.store.get(id)
    if (!current) throw new Error('설비를 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.')
    const next = change(current)
    // 이미 저장된 값에 문제가 있으면 막지 않는다. 막으면 문제를 고치거나 지울 수도 없다.
    await tx.store.put(canRestore(current) ? assertRestorable(next) : next)
  })
}

export const findVerdicts = async (): Promise<Verdict[]> => (await db()).getAll('verdicts')
/** 백업용. 서로 맞물린 자료를 같은 시점으로 읽는다. */
export async function snapshot() {
  const tx = (await db()).transaction(['drawings', 'settings', 'equipment', 'verdicts'])
  const [records, settings, equipment, verdicts] = await Promise.all([
    tx.objectStore('drawings').getAll(),
    tx.objectStore('settings').get('current'),
    tx.objectStore('equipment').getAll(),
    tx.objectStore('verdicts').getAll(),
  ])
  return { records, settings: readSettings(settings), equipment, verdicts }
}
/** 저장된 최신 값과 설정으로 다시 검사한 뒤, 판정과 두 도면의 이력을 한 번에 남긴다. */
export async function saveVerdict(q: Request): Promise<Verdict> {
  const tx = (await db()).transaction(['drawings', 'verdicts', 'settings'], 'readwrite'),
    drawings = tx.objectStore('drawings'),
    verdicts = tx.objectStore('verdicts')
  return atomically(tx, async () => {
    const settings = readSettings(await tx.objectStore('settings').get('current')),
      records = await drawings.getAll(),
      verdict = judge(
        records,
        await verdicts.getAll(),
        { evaluations: evaluateAll(records, settings), rules: activeRules(settings) },
        q,
      ),
      sides = [q.a, q.b].map(id => records.find(r => r.id === id)!)
    const text = (other: DrawingRecord) =>
      `${q.result === 'cleared' ? RESULT_LABELS.cleared : `${RESULT_LABELS[q.result]} 판정`}: ${other.name} (이유: ${q.reason.trim()})`
    await together(
      () => verdicts.put(verdict),
      ...sides.map(
        (r, i) => () => drawings.put({ ...r, history: [...r.history, { at: q.at, text: text(sides[1 - i]!) }] }),
      ),
    )
    return verdict
  })
}
export async function withdrawVerdict(pair: string, seenLog: number, at: string): Promise<void> {
  const tx = (await db()).transaction('verdicts', 'readwrite')
  await atomically(tx, async () => {
    const found = await tx.store.get(pair)
    if (!found) throw new Error('취소할 판정이 없습니다.')
    await tx.store.put(withdraw(found, seenLog, '도면이 지워진 뒤 취소함', at))
  })
}
