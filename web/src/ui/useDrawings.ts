import { newId } from '../domain/id'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { acknowledge, rotatePage, saveReading } from '../domain/changes'
import { decide } from '../domain/decisions'
import type { Category, Change } from '../domain/categories'
import { evaluateAll } from '../domain/evaluate'
import { sha256 } from '../domain/hash'
import type { AnalysisChoice } from '../domain/partKinds'
import { hasHumanWork } from '../domain/reading'
import { activeRules, withRule, type Offer } from '../domain/rules'
import { DEFAULT_SETTINGS, type Settings } from '../domain/settings'
import type { Choice, DrawingRecord, Evaluation, Issue, Reading, Rotation } from '../domain/types'
import { buildParts } from '../identity/groups'
import type { Request } from '../identity/judge'
import type { Verdict } from '../identity/types'
import { missingChoices } from '../handoff/readiness'
import { checkFile } from '../inspect/fileCheck'
import { inspectFile } from '../inspect/inspectFile'
import { ENGINE, readDrawing } from '../inspect/readDrawing'
import { startOcr, type OcrReader } from '../ocr/client'
import { requestPersistence } from '../storage/persistence'
import * as repo from '../storage/repository'

const byNewest = (a: DrawingRecord, b: DrawingRecord) => b.addedAt.localeCompare(a.addedAt) || b.id.localeCompare(a.id)
const now = () => new Date().toISOString()
const log = (r: DrawingRecord, text: string): DrawingRecord => ({ ...r, history: [...r.history, { at: now(), text }] })
const CHANNEL = 'drawing-precheck-drawings',
  tell = () => {
    const c = new BroadcastChannel(CHANNEL)
    c.postMessage('changed')
    c.close()
  }
const messageOf = (e: unknown) => (e instanceof Error ? e.message : '알 수 없는 오류가 발생했습니다.')

const newRecord = (file: File, hash: string, order: number): DrawingRecord => ({
  id: newId(),
  name: file.name,
  size: file.size,
  mime: file.type,
  sha256: hash,
  addedAt: new Date(Date.now() + order).toISOString(),
  status: 'queued',
  openError: null,
  pageCount: 0,
  pages: [],
  rotations: {},
  acknowledged: [],
  history: [{ at: now(), text: '도면 등록' }],
})

/** 점검을 통과했고 아직 읽지 않은 도면만 자동으로 읽는다. */
const isReadable = (r: DrawingRecord, e: Evaluation | undefined) => !r.reading && e?.grade === 'passed'

export function useDrawings() {
  const [records, setRecords] = useState<readonly DrawingRecord[]>([])
  const [verdicts, setVerdicts] = useState<readonly Verdict[]>([])
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [ready, setReady] = useState(false)
  const [errors, setErrors] = useState<readonly string[]>([])
  const [current, setCurrent] = useState<string | null>(null)
  const [reading, setReading] = useState<string | null>(null)
  const busy = useRef(false),
    again = useRef(false),
    requested = useRef<ReadonlySet<string>>(new Set())
  const [waiting, setWaiting] = useState<ReadonlySet<string>>(new Set())
  const request = useCallback((next: ReadonlySet<string>) => {
    requested.current = next
    setWaiting(next)
  }, [])

  const latest = useRef(0)
  /** 먼저 시작한 읽기가 늦게 끝나면 버린다. 방금 바꾼 값이 옛 값으로 돌아가 보이지 않게 한다. */
  const reload = useCallback(async () => {
    const turn = ++latest.current,
      [all, judged, saved] = await Promise.all([repo.findAll(), repo.findVerdicts(), repo.loadSettings()])
    if (turn !== latest.current) return
    setSettings(saved)
    setRecords([...all].sort(byNewest))
    setVerdicts(judged)
  }, [])
  const fail = useCallback((text: string) => setErrors(e => [...e, text]), [])
  /** 저장이 거절됐을 때 옛 화면으로 같은 일을 되풀이하지 않도록 새로 읽는다. */
  const refresh = useCallback(() => reload().catch((e: unknown) => console.error('새로 고침 실패:', e)), [reload])
  const attempt = useCallback(
    async (work: () => Promise<unknown>): Promise<boolean> => {
      try {
        await work()
        await reload()
        tell()
        return true
      } catch (e) {
        console.error('작업 실패:', e)
        fail(messageOf(e))
        await refresh()
        return false
      }
    },
    [reload, refresh, fail],
  )
  // 다른 탭에서 바꾼 값과 판정을 바로 반영한다.
  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL)
    channel.onmessage = () => {
      void refresh()
    }
    return () => channel.close()
  }, [refresh])

  const inspectOne = useCallback(
    async (record: DrawingRecord) => {
      const finish = async (change: Partial<DrawingRecord>, text: string) => {
        // 점검하는 사이 사용자가 지우거나 복원으로 바뀐 도면은 건너뛴다.
        if ((await repo.findAll()).some(r => r.id === record.id))
          await repo.update(record.id, r => log({ ...r, ...change }, text))
      }
      try {
        const bytes = await repo.loadFile(record.id)
        if (!bytes) throw new Error('원본 파일이 없습니다.')
        await finish({ ...(await inspectFile(bytes)), status: 'done' }, '파일 점검 완료')
      } catch (e) {
        console.error('점검 실패:', e)
        fail(`${record.name}: 점검하지 못했습니다. 도면 화면에서 다시 점검할 수 있습니다.`)
        await finish({ status: 'failed' }, '파일 점검 실패')
      }
    },
    [fail],
  )

  const readOne = useCallback(
    async (record: DrawingRecord, ocr: () => Promise<OcrReader>): Promise<boolean> => {
      const save = async (result: Reading, text: string) => {
        if (!(await repo.findAll()).some(r => r.id === record.id)) return
        await repo.update(record.id, r => {
          const next = saveReading(r, record, result)
          return next ? log(next, text) : log(r, '판독하는 사이 도면이 바뀌어 판독 결과를 버림')
        })
      }
      try {
        const bytes = await repo.loadFile(record.id)
        if (!bytes) throw new Error('원본 파일이 없습니다.')
        const result = await readDrawing(record, bytes, ocr, now())
        await save(result, `AI 판독 완료: ${result.items.length}개`)
        return true
      } catch (e) {
        console.error('판독 실패:', e)
        fail(`${record.name}: 판독하지 못했습니다. 도면 화면에서 다시 시도할 수 있습니다.`)
        // 이미 확인하던 값이 있으면 지우지 않는다.
        if (!record.reading)
          await save(
            { status: 'failed', engine: ENGINE, readAt: now(), items: [], emptyLabels: [], pages: [], hidden: 0 },
            'AI 판독 실패',
          )
        return false
      }
    },
    [fail],
  )

  const nextToRead = useCallback(async (): Promise<DrawingRecord | null> => {
    const all = [...(await repo.findAll())].sort((a, b) => byNewest(b, a)),
      asked = all.find(r => requested.current.has(r.id) && r.pages.length > 0)
    if (asked) {
      request(new Set([...requested.current].filter(id => id !== asked.id)))
      return asked
    }
    const evaluations = evaluateAll(all, await repo.loadSettings())
    return all.find(r => isReadable(r, evaluations.get(r.id))) ?? null
  }, [request])

  const runQueue = useCallback(async () => {
    if (busy.current) {
      again.current = true
      return
    }
    busy.current = true
    let reader: Promise<OcrReader> | null = null
    const ocr = () =>
      (reader ??= startOcr().catch((e: unknown) => {
        reader = null
        throw e
      }))
    const stopReader = () => {
      void reader?.then(
        r => r.stop(),
        () => undefined,
      )
      reader = null
    }
    const drain = async () => {
      await reload()
      for (;;) {
        again.current = false
        const next = [...(await repo.findAll())].filter(r => r.status === 'queued').sort((a, b) => byNewest(b, a))[0]
        if (next) {
          setCurrent(next.id)
          await inspectOne(next)
          await reload()
          continue
        }
        setCurrent(null)
        const toRead = await nextToRead()
        if (!toRead) {
          if (again.current) continue
          break
        }
        setReading(toRead.id)
        // 고장 난 워커를 다음 도면에 다시 쓰지 않는다.
        if (!(await readOne(toRead, ocr))) stopReader()
        await reload()
        setReading(null)
      }
    }
    try {
      // 탭을 여러 개 열어도 한 탭씩 처리해 같은 도면을 겹쳐 읽지 않는다.
      await (navigator.locks ? navigator.locks.request('drawing-precheck-queue', drain) : drain())
    } catch (e) {
      console.error('대기열 중단:', e)
      fail(messageOf(e))
    } finally {
      busy.current = false
      setCurrent(null)
      setReading(null)
      stopReader()
      if (again.current) {
        again.current = false
        void runQueueRef.current()
      }
    }
  }, [inspectOne, readOne, nextToRead, reload, fail])

  const runQueueRef = useRef(runQueue)
  runQueueRef.current = runQueue

  useEffect(() => {
    void (async () => {
      await attempt(async () => setSettings(await repo.loadSettings()))
      setReady(true)
      void runQueue()
    })()
  }, [attempt, runQueue])

  const add = useCallback(
    async (files: readonly File[]) => {
      await requestPersistence()
      for (const [order, file] of files.entries()) {
        const check = checkFile(new Uint8Array(await file.slice(0, 1024).arrayBuffer()), file.size)
        if (!check.ok) {
          fail(`${file.name}: ${check.reason}`)
          continue
        }
        await attempt(async () => {
          const bytes = new Uint8Array(await file.arrayBuffer())
          await repo.create(newRecord(file, await sha256(bytes), order), bytes)
        })
      }
      void runQueue()
    },
    [attempt, fail, runQueue],
  )

  const change = useCallback(
    (id: string, f: (r: DrawingRecord) => DrawingRecord) => attempt(() => repo.update(id, f)),
    [attempt],
  )
  const changeAndRun = async (id: string, f: (r: DrawingRecord) => DrawingRecord) => {
    if (await change(id, f)) void runQueue()
  }
  const read = (id: string) => {
    request(new Set([...requested.current, id]))
    return runQueue()
  }
  const cancelRead = (id: string) => request(new Set([...requested.current].filter(x => x !== id)))
  // 방향이 바뀌면 읽은 값도 달라질 수 있다. 사람이 확인한 값이 없을 때만 지우고 자동으로 다시 읽는다.
  const rotate = (id: string, page: number, to: Rotation) =>
    changeAndRun(id, r => {
      const reviewed = r.reading ? hasHumanWork(r.reading) : false
      return log(
        { ...rotatePage(r, page, to), reading: reviewed ? r.reading : undefined },
        `${page}쪽 방향을 ${to}도로 확정`,
      )
    })
  /** 거절된 이유를 돌려준다. 누른 자리에서 바로 알려 주기 위해서다. */
  const judged = async (work: () => Promise<unknown>): Promise<string | null> => {
    try {
      await work()
      tell()
      return null
    } catch (e) {
      console.error('저장 실패:', e)
      return messageOf(e)
    } finally {
      await refresh()
    }
  }
  const evaluations = useMemo(() => evaluateAll(records, settings), [records, settings]),
    rules = useMemo(() => activeRules(settings), [settings]),
    context = useMemo(() => ({ evaluations, rules }), [evaluations, rules])
  return {
    records,
    settings,
    ready,
    errors,
    current,
    reading,
    waiting,
    read,
    cancelRead,
    rotate,
    add,
    attempt,
    runQueue,
    evaluations,
    rules,
    /** 판정이 지금도 맞는지 볼 때 쓴다 */ context,
    verdicts,
    parts: useMemo(() => buildParts(records, verdicts, context), [records, verdicts, context]),
    judge: (q: Omit<Request, 'at'>) => judged(() => repo.saveVerdict({ ...q, at: now() })),
    setRule: (o: Offer, reason: string, approved: boolean) =>
      attempt(() => repo.updateSettings(s => withRule(s, { key: o.key, label: o.label, reason, at: now(), approved }))),
    /** 거절된 이유를 돌려준다 */
    classify: (changes: readonly Change[]) => judged(() => repo.classifyAll(changes, now())),
    changeCategories: (f: (now: readonly Category[], records: readonly DrawingRecord[]) => readonly Category[]) =>
      judged(() => repo.updateCategories(f)),
    withdraw: (v: Verdict) => attempt(() => repo.withdrawVerdict(v.pair, v.log.length, now())),
    dismissErrors: () => setErrors([]),
    remove: async (id: string) => {
      const ok = await attempt(() => repo.remove(id))
      if (ok) void runQueue()
      return ok
    },
    changeSettings: (f: (now: Settings) => Settings) =>
      attempt(async () => {
        setSettings(await repo.updateSettings(f))
        void runQueue()
      }),
    changeReading: (id: string, f: (r: Reading) => Reading, text: string) =>
      change(id, r => (r.reading ? log({ ...r, reading: f(r.reading) }, text) : r)),
    /** 항목을 켜고 끄는 것은 되돌리기 쉬워 이력에 남기지 않는다. */
    setAnalysis: (id: string, f: (now: AnalysisChoice | undefined) => AnalysisChoice, text?: string) =>
      change(id, r => {
        const next = { ...r, analysis: f(r.analysis) }
        return text ? log(next, text) : next
      }),
    refreshSettings: async () => {
      const next = await repo.loadSettings()
      setSettings(next)
      return next
    },
    reinspect: async (id: string) => {
      if (
        await change(id, r =>
          log({ ...r, status: 'queued', openError: null, pageCount: 0, pages: [] }, '다시 점검 요청'),
        )
      )
        void runQueue()
    },
    acknowledge: (id: string, issue: Issue, title: string, reason: string) =>
      changeAndRun(id, r => log(acknowledge(r, issue, reason, now()), `${title} 확인 처리: ${reason}`)),
    decide: (id: string, other: DrawingRecord, choice: Choice | null) =>
      change(id, r =>
        log(
          decide(r, other, choice, now()),
          `유사 후보 ${choice === 'selected' ? '비교 대상으로 고름' : choice === 'excluded' ? '제외' : '선택 취소'}: ${other.name}`,
        ),
      ),
    /** 지워진 도면은 비교 화면을 열 수 없으므로, 그 도면에 남긴 선택만 지운다. */
    forgetMissing: (id: string) =>
      attempt(async () => {
        const all = await repo.findAll()
        await repo.update(id, r => {
          const gone = missingChoices(r, all)
          return log(
            { ...r, decisions: r.decisions?.filter(d => !gone.includes(d)) },
            `지워진 비교 대상의 선택을 지움: ${gone.map(d => d.name).join(', ')}`,
          )
        })
      }),
    logExport: async (ids: readonly string[]) => {
      for (const id of ids) await repo.update(id, r => log(r, '전달 자료로 내보냄'))
    },
    undoAcknowledge: (id: string, key: string, title: string) =>
      change(id, r =>
        log({ ...r, acknowledged: r.acknowledged.filter(a => a.key !== key) }, `${title} 확인 처리 취소`),
      ),
  }
}
export type DrawingsStore = ReturnType<typeof useDrawings>
