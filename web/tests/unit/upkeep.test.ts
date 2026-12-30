import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import type { DrawingRecord, ItemKind, ReadingItem } from '../../src/domain/types'
import { addDays, dayOf, daysBetween } from '../../src/maintenance/days'
import { demoEquipment } from '../../src/maintenance/demo'
import { addPart, newEquipment } from '../../src/maintenance/equipment'
import {
  addGauge,
  addGauging,
  changeSince,
  gaugeOptions,
  gaugesToCheck,
  judgeGauge,
  removeGauge,
  removeGauging,
  setSide,
  setWearLimit,
  basisOf,
  isSpotMissing,
  MAX_GAUGES,
  MAX_RECORDS,
} from '../../src/maintenance/gauge'
import {
  addTask,
  doTask,
  dueOf,
  lastEntry,
  MAX_TASKS,
  MAX_WORKS,
  removeTask,
  removeWork,
  replacePart,
  tasksDue,
} from '../../src/maintenance/schedule'
import { parseEquipment } from '../../src/maintenance/schema'
import type { Equipment } from '../../src/maintenance/types'
import { createBackup, restoreBackup } from '../../src/storage/backup'
import * as repo from '../../src/storage/repository'
import { record } from './fixtures'

const AT = '2026-12-29T03:00:00.000Z',
  TODAY = '2026-12-29'
const drawing = (values: readonly (readonly [ItemKind, string, ReadingItem['status']?])[]): DrawingRecord =>
  record({
    reading: {
      status: 'done',
      engine: 'e',
      readAt: 't',
      pages: [{ page: 1, rotation: 0 }],
      hidden: 0,
      emptyLabels: [],
      items: values.map(([kind, text, status = 'confirmed'], i) => ({
        id: `t${i}`,
        page: 1,
        kind,
        text,
        raw: text,
        source: 'pdf',
        confidence: null,
        bbox: [0, 0, 0.1, 0.1],
        turn: 0,
        corrected: false,
        incomplete: false,
        status,
      })),
    },
  })
const HUB = drawing([
  ['unit', 'mm'],
  ['dimension', 'Ø40 H7'],
  ['dimension', '80'],
  ['hole', '4-Ø10 H7'],
  ['dimension', 'Ø70 h7', 'pending'],
])
const base = addPart(newEquipment('펌프', '', AT), '허브', AT),
  PART = base.parts[0]!.id
const part = (e: Equipment) => e.parts[0]!,
  gauge = (e: Equipment) => part(e).gauges![0]!
const option = (text: string, d = HUB) => gaugeOptions(d).options.find(o => o.basis.text === text)!
const withGauge = addGauge(base, PART, option('Ø40 H7'), '', AT),
  G = gauge(withGauge).id
const measure = (e: Equipment, v: number, day = TODAY, at = AT) =>
  addGauging(e, PART, G, { v, day, note: '' }, TODAY, at)
const state = (e: Equipment) => judgeGauge(gauge(e), part(e)).state

describe('날짜', () => {
  it('달과 해를 넘겨 더하고 뺀다', () => {
    expect(addDays('2026-12-29', 7)).toBe('2027-01-05')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(daysBetween('2026-12-29', '2027-01-05')).toBe(7)
    expect(daysBetween('2026-12-29', '2026-12-28')).toBe(-1)
  })
  it('컴퓨터의 지역 시각으로 오늘을 정한다', () =>
    expect(dayOf(new Date(2026, 11, 29, 0, 5).getTime())).toBe('2026-12-29'))
})

describe('잴 곳 고르기', () => {
  it('사람이 확정했고 공차를 풀 수 있는 mm 치수만 고를 수 있다', () => {
    expect(gaugeOptions(HUB).options.map(o => [o.label, o.lower, o.upper])).toEqual([
      ['Ø40 H7', 40, 40.025],
      ['4-Ø10 H7', 10, 10.015],
    ])
  })
  it('단위를 모르면 이유를 알린다', () => {
    expect(gaugeOptions(drawing([['dimension', 'Ø40 H7']]))).toEqual({ options: [], problem: '단위(mm)' })
    expect(
      gaugeOptions(
        drawing([
          ['unit', 'inch'],
          ['dimension', 'Ø40 H7'],
        ]),
      ).problem,
    ).toContain('mm')
  })
  it('끼워맞춤 쌍은 구멍과 축을 따로 고른다', () =>
    expect(
      gaugeOptions(
        drawing([
          ['unit', 'mm'],
          ['dimension', 'Ø40 H7/g6'],
        ]),
      ).options.map(o => [o.label, o.lower, o.upper]),
    ).toEqual([
      ['Ø40 H7/g6 (H7)', 40, 40.025],
      ['Ø40 H7/g6 (g6)', 39.975, 39.991],
    ]))
  it('표에 없는 공차는 고를 수 없고, 이미 넣은 것은 빼고 보여 준다', () => {
    expect(
      gaugeOptions(
        drawing([
          ['unit', 'mm'],
          ['dimension', 'Ø40 P7'],
        ]),
      ).options,
    ).toEqual([])
    expect(() => addGauge(withGauge, PART, option('Ø40 H7'), '', AT)).toThrow('이미')
  })
})

describe('실측값 비교', () => {
  it.each([
    [40, 'ok'],
    [40.025, 'ok'],
    [40.031, 'beyond'],
    [39.99, 'beyond'],
  ])('사용 한계를 정하기 전 %d → %s', (v, want) => expect(state(measure(withGauge, v))).toBe(want))
  it('얼마나 벗어났는지 말하고, 한계가 없으면 판단할 수 없다고 한다', () => {
    const j = judgeGauge(gauge(measure(withGauge, 40.031)), part(withGauge))
    expect(j.text).toContain('상한 40.025 mm보다 0.006 mm 큼')
    expect(j.text).toContain('사용 한계를 정하지 않아')
  })
  const limited = setWearLimit(withGauge, PART, G, 40.05, null, AT)
  it.each([
    [40.02, 'ok'],
    [40.031, 'worn'],
    [40.05, 'worn'],
    [40.051, 'limit'],
    [39.99, 'opposite'],
  ])('사용 한계 40.05일 때 %d → %s', (v, want) => expect(state(measure(limited, v))).toBe(want))
  it('확인할 실측값만 모으고, 사용 한계를 넘은 것을 먼저 보여 준다', () => {
    const all = [measure(withGauge, 40.01), measure(withGauge, 40.03), measure(limited, 40.03), measure(limited, 40.06)]
    expect(gaugesToCheck(all, () => HUB).map(a => a.judgement.state)).toEqual(['limit', 'beyond'])
  })
  it('축은 작아지는 쪽으로 닳는다', () => {
    const d = drawing([
        ['unit', 'mm'],
        ['dimension', 'Ø40 h7'],
      ]),
      e = addGauge(base, PART, option('Ø40 h7', d), '', AT),
      id = gauge(e).id,
      l = setWearLimit(e, PART, id, 39.9, null, AT),
      at = (v: number) => state(addGauging(l, PART, id, { v, day: TODAY, note: '' }, TODAY, AT))
    expect([39.98, 39.95, 39.89, 40.01].map(at)).toEqual(['ok', 'worn', 'limit', 'opposite'])
  })
  it('공차 안의 값은 사용 한계로 정할 수 없고, 한계는 지울 수 있다', () => {
    expect(() => setWearLimit(withGauge, PART, G, 40.01, null, AT)).toThrow('공차 안')
    expect(gauge(setWearLimit(limited, PART, G, null, 40.05, AT)).wearLimit).toBeNull()
  })
  it('잰 날 순서로 판단하고, 늦게 적은 옛 값은 마지막 값이 아니다', () => {
    const e = measure(measure(withGauge, 40.01), 40.04, '2026-12-01')
    expect(gauge(e).records.map(r => r.day)).toEqual(['2026-12-01', TODAY])
    expect(state(e)).toBe('ok')
  })
  it.each([
    [NaN, TODAY],
    [0, TODAY],
    [-1, TODAY],
    [Infinity, TODAY],
    [40, '2026-12-30'],
    [40, '2026-02-30'],
    [40, ''],
    [40, '1999-01-01'],
  ])('잘못된 값과 날짜 %d %s는 거절한다', (v, day) => expect(() => measure(withGauge, v, day)).toThrow())
  it('잘못 적은 값은 지울 수 있고, 지운 것도 이력에 남는다', () => {
    const e = measure(withGauge, 400.31),
      r = removeGauging(e, PART, G, gauge(e).records[0]!.id, AT)
    expect(state(r)).toBe('none')
    expect(r.history.at(-1)!.text).toContain('400.31')
    expect(part(removeGauge(e, PART, G, AT)).gauges).toEqual([])
  })
  it('처음보다 얼마나 변했는지만 말한다', () => {
    expect(changeSince(gauge(measure(withGauge, 40.01)), part(withGauge))).toBeNull()
    const e = measure(measure(withGauge, 40.01, '2026-09-30'), 40.022)
    expect(changeSince(gauge(e), part(e))).toBe('90일 동안 +0.012 mm')
  })
})

describe('부품 교체', () => {
  it('교체한 뒤에는 전에 잰 값으로 판단하지 않는다', () => {
    const worn = measure(withGauge, 40.1, '2026-12-20'),
      replaced = replacePart(worn, PART, { day: '2026-12-25', note: '새 허브' }, null, TODAY, AT)
    expect(state(replaced)).toBe('waiting')
    expect(gauge(replaced).records).toHaveLength(1)
    const fresh = measure(replaced, 40.01)
    expect(state(fresh)).toBe('ok')
    expect(changeSince(gauge(fresh), part(fresh))).toBeNull()
  })
  it('교체한 날에는 적은 순서와 상관없이 어느 부품을 쟀는지로 가린다', () => {
    const r = replacePart(withGauge, PART, { day: TODAY, note: '' }, null, TODAY, AT),
      add = (e: Equipment, v: number, side?: 'before' | 'after') =>
        addGauging(e, PART, G, { v, day: TODAY, note: '', side }, TODAY, '2026-12-29T05:00:00.000Z')
    expect(() => add(r, 40.2)).toThrow('어느 부품')
    expect(state(add(r, 40.2, 'before'))).toBe('waiting')
    expect(state(add(r, 40.2, 'after'))).toBe('beyond')
  })
  it('교체를 나중에 적어도 새 부품을 잰 값은 남고, 잘못 고른 값은 바로잡는다', () => {
    const m = measure(withGauge, 40.2),
      say = (side?: 'before' | 'after') =>
        replacePart(
          m,
          PART,
          { day: TODAY, note: '', sides: side ? { [gauge(m).records[0]!.id]: side } : {} },
          null,
          TODAY,
          '2026-12-29T09:00:00.000Z',
        )
    expect(() => say()).toThrow('어느 부품')
    expect(state(say('after'))).toBe('beyond')
    expect(state(say('before'))).toBe('waiting')
    expect(state(setSide(say('before'), PART, G, gauge(m).records[0]!.id, 'after', AT))).toBe('beyond')
  })
  it('같은 날 값에 구분이 없는 옛 기록은 적은 순서로 본다', () => {
    const r = replacePart(withGauge, PART, { day: TODAY, note: '' }, null, TODAY, AT),
      old = (at: string): Equipment => ({
        ...r,
        parts: [{ ...part(r), gauges: [{ ...gauge(r), records: [{ id: 'x', at, day: TODAY, v: 40.2, note: '' }] }] }],
      })
    expect(state(old('2026-12-29T01:00:00.000Z'))).toBe('waiting')
    expect(state(old('2026-12-29T09:00:00.000Z'))).toBe('beyond')
  })
  it('잘못 적은 교체를 지우면 전에 잰 값으로 다시 판단한다', () => {
    const r = replacePart(measure(withGauge, 40.1, '2026-12-20'), PART, { day: TODAY, note: '' }, null, TODAY, AT)
    expect(state(removeWork(r, PART, part(r).works![0]!.id, AT))).toBe('beyond')
  })
})

describe('정기 점검과 교체 일정', () => {
  const plan = (from: string, every = 30, replaces = false) =>
      addTask(base, PART, { name: '볼트 조임', every, from, replaces }, TODAY, AT),
    due = (e: Equipment) => dueOf(part(e).tasks![0]!, part(e), TODAY)
  it.each([
    ['2026-11-28', 'late', -1],
    ['2026-11-29', 'soon', 0],
    ['2026-12-06', 'soon', 7],
    ['2026-12-07', 'later', 8],
  ])('마지막으로 %s에 했으면 %s', (from, state, left) => expect(due(plan(from))).toMatchObject({ state, left }))
  it('했다고 적으면 그날부터 다시 센다', () => {
    const e = plan('2026-11-01'),
      t = part(e).tasks![0]!,
      done = doTask(e, PART, t.id, { day: '2026-12-28', note: '이상 없음' }, null, TODAY, AT)
    expect(due(done)).toMatchObject({ day: '2027-01-27', state: 'later' })
    expect(done.history.at(-1)!.text).toContain('이상 없음')
  })
  it('늦게 적은 옛 기록 때문에 다음 날짜가 앞당겨지지 않는다', () => {
    const e = plan('2026-12-20'),
      t = part(e).tasks![0]!
    expect(due(doTask(e, PART, t.id, { day: '2026-12-01', note: '' }, null, TODAY, AT)).day).toBe('2027-01-19')
  })
  it('다른 화면에서 먼저 했다고 적었으면 두 번 적지 않는다', () => {
    const e = plan('2026-11-01'),
      t = part(e).tasks![0]!,
      once = doTask(e, PART, t.id, { day: TODAY, note: '' }, null, TODAY, AT)
    expect(() => doTask(once, PART, t.id, { day: TODAY, note: '' }, null, TODAY, AT)).toThrow('그사이')
  })
  it('교체 일정은 따로 적은 교체에도 맞춰 다시 세고, 했다고 적으면 교체로 남는다', () => {
    const e = plan('2026-01-01', 365, true),
      r = replacePart(e, PART, { day: '2026-12-01', note: '' }, lastEntry(part(e)), TODAY, AT)
    expect(due(r).day).toBe('2027-12-01')
    const d = doTask(e, PART, part(e).tasks![0]!.id, { day: TODAY, note: '' }, lastEntry(part(e)), TODAY, AT)
    expect(part(d).works![1]!.replaced).toBe(true)
  })
  it.each([
    [0, TODAY],
    [1.5, TODAY],
    [4000, TODAY],
    [30, '2026-12-30'],
    [30, 'x'],
  ])('주기 %d일, 날짜 %s는 거절한다', (every, from) => expect(() => plan(from, every)).toThrow())
  it('기한이 지난 것부터 모으고, 먼 일정은 뺀다', () => {
    const e = [
      ['가', '2026-12-05'],
      ['나', '2026-11-01'],
      ['다', TODAY],
    ].reduce(
      (x, [name, from]) => addTask(x, PART, { name: name!, every: 30, from: from!, replaces: false }, TODAY, AT),
      base,
    )
    expect(tasksDue([e], TODAY).map(d => d.task.name)).toEqual(['나', '가'])
    expect(part(removeTask(e, PART, part(e).tasks![0]!.id, AT)).tasks).toHaveLength(2)
  })
})

describe('저장 형식', () => {
  it('새 항목이 백업을 거쳐도 그대로이고, 새 항목이 없던 백업도 읽는다', () => {
    const e = addTask(
      replacePart(
        measure(setWearLimit(withGauge, PART, G, 40.05, null, AT), 40.02, '2026-12-28'),
        PART,
        { day: TODAY, note: 'x' },
        null,
        TODAY,
        AT,
      ),
      PART,
      { name: '조임', every: 30, from: TODAY, replaces: false },
      TODAY,
      AT,
    )
    expect(parseEquipment(JSON.parse(JSON.stringify(e)))).toEqual(e)
    expect(parseEquipment(JSON.parse(JSON.stringify(base)))).toEqual(base)
  })
  it('깨진 날짜와 거꾸로 된 공차는 거절한다', () => {
    const e = measure(withGauge, 40.02),
      broken = (g: object) => ({ ...e, parts: [{ ...part(e), gauges: [{ ...gauge(e), ...g }] }] })
    expect(() => parseEquipment(broken({ lower: 41 }))).toThrow()
    expect(() => parseEquipment(broken({ records: [{ ...gauge(e).records[0], day: '2026-13-01' }] }))).toThrow()
    expect(() => parseEquipment(broken({ wearLimit: 40.01 }))).toThrow()
  })
  it('가상 설비에는 지난 일정과 다가온 일정이 하나씩 있다', () => {
    const now = new Date(2026, 11, 29, 12).getTime()
    expect(tasksDue([demoEquipment([], now)], dayOf(now)).map(d => d.due.state)).toEqual(['late', 'soon'])
  })
})

describe('리뷰에서 찾은 문제', () => {
  it('하한이 0 이하인 치수는 고를 수 없고, 이미 저장된 것은 백업에서 열린다', () => {
    const zero = drawing([
      ['unit', 'mm'],
      ['dimension', '0 ±0.1'],
      ['dimension', '0.5 ±0.5'],
    ])
    expect(gaugeOptions(zero).options).toEqual([])
    expect(() =>
      addGauge(
        base,
        PART,
        { label: '0 ±0.1', basis: { kind: 'dimension', text: '0 ±0.1' }, lower: -0.1, upper: 0.1 },
        '',
        AT,
      ),
    ).toThrow('0보다')
    const saved = { ...withGauge, parts: [{ ...part(withGauge), gauges: [{ ...gauge(withGauge), lower: -0.1 }] }] }
    expect(parseEquipment(saved)).toEqual(saved)
  })
  it('여러 구멍은 자리마다 따로 재고, 다른 자리의 정상 값이 알림을 지우지 않는다', () => {
    const o = option('4-Ø10 H7')
    expect(() => addGauge(base, PART, o, ' ', AT)).toThrow('자리')
    const two = addGauge(addGauge(base, PART, o, '1번 구멍', AT), PART, o, '2번 구멍', AT),
      [a, b] = part(two).gauges!
    expect(() => addGauge(two, PART, o, '1번 구멍', AT)).toThrow('이미')
    const e = [
      [a!.id, 10.2],
      [b!.id, 10.01],
    ].reduce(
      (x, [id, v]) => addGauging(x, PART, id as string, { v: v as number, day: TODAY, note: '' }, TODAY, AT),
      two,
    )
    expect(gaugesToCheck([e], () => HUB).map(x => x.gauge.spot)).toEqual(['1번 구멍'])
    expect(isSpotMissing(a!)).toBe(false)
    expect(isSpotMissing({ ...a!, spot: undefined })).toBe(true)
    expect(isSpotMissing(gauge(withGauge))).toBe(false)
  })
  it('도면이나 단위가 바뀌면 공차 안이어도 다시 확인하게 한다', () => {
    const e = measure(withGauge, 40.01),
      inch = drawing([
        ['unit', 'inch'],
        ['dimension', 'Ø40 H7'],
      ]),
      other = drawing([
        ['unit', 'mm'],
        ['dimension', 'Ø42 H7'],
      ])
    expect([HUB, inch, other, undefined].map(d => basisOf(gauge(e), d))).toEqual(['same', 'changed', 'changed', 'none'])
    expect([HUB, inch, other, undefined].map(d => gaugesToCheck([e], () => d).length)).toEqual([0, 1, 1, 0])
    expect(gaugesToCheck([withGauge], () => other)).toEqual([])
  })
  it('교체 일정을 만들 때 적은 날은 실측 판단에도 쓰인다', () => {
    const e = addTask(
      measure(withGauge, 40.1, '2026-12-01'),
      PART,
      { name: '허브 교체', every: 365, from: '2026-12-20', replaces: true },
      TODAY,
      AT,
    )
    expect(state(e)).toBe('waiting')
    expect(part(e).works).toHaveLength(1)
    const known = replacePart(base, PART, { day: '2026-12-20', note: '' }, null, TODAY, AT)
    expect(
      part(addTask(known, PART, { name: '교체', every: 9, from: '2026-12-20', replaces: true }, TODAY, AT)).works,
    ).toHaveLength(1)
  })
  it('부품 전체 교체 일정은 하나만 두고, 일부 교체는 서로 영향을 주지 않는다', () => {
    const add = (e: Equipment, name: string, replaces: boolean) =>
        addTask(e, PART, { name, every: 30, from: '2026-11-01', replaces }, TODAY, AT),
      one = add(base, '커버 교체', true)
    expect(() => add(one, '또 교체', true)).toThrow('하나만')
    const two = add(one, '씰 교체', false),
      [cover, seal] = part(two).tasks!,
      done = doTask(two, PART, seal!.id, { day: TODAY, note: '' }, lastEntry(part(two)), TODAY, AT)
    expect(dueOf(cover!, part(done), TODAY).state).toBe('late')
    expect(dueOf(seal!, part(done), TODAY).state).toBe('later')
    const legacy: Equipment = {
      ...done,
      parts: [
        {
          ...part(done),
          tasks: [cover!, { ...seal!, replaces: true }],
          works: part(done).works!.map(w => ({ ...w, replaced: true })),
        },
      ],
    }
    expect(dueOf(cover!, part(legacy), TODAY).state).toBe('late')
  })
  it('다른 화면에서 바꾼 한계나 교체를 덮어쓰거나 두 번 적지 않는다', () => {
    expect(() => setWearLimit(setWearLimit(withGauge, PART, G, 40.05, null, AT), PART, G, 40.09, null, AT)).toThrow(
      '그사이',
    )
    const once = replacePart(base, PART, { day: TODAY, note: '' }, null, TODAY, AT)
    expect(() => replacePart(once, PART, { day: TODAY, note: '' }, null, TODAY, AT)).toThrow('그사이')
    expect(() =>
      replacePart(
        removeWork(once, PART, lastEntry(part(once))!, AT),
        PART,
        { day: TODAY, note: '' },
        lastEntry(part(once)),
        TODAY,
        AT,
      ),
    ).toThrow('바뀌었습니다')
  })
  it('정한 개수를 넘으면 이유를 알린다', () => {
    const withPart = (x: object): Equipment => ({ ...withGauge, parts: [{ ...part(withGauge), ...x }] }),
      many = <T>(n: number, v: T) => Array.from({ length: n }, () => v),
      g = gauge(withGauge),
      r = gauge(measure(withGauge, 40)).records[0]!,
      t = { id: 't', name: 'x', every: 1, from: TODAY, replaces: false },
      w = { id: 'w', taskId: null, name: 'x', day: TODAY, at: AT, note: '', replaced: false }
    expect(() => addGauge(withPart({ gauges: many(MAX_GAUGES, g) }), PART, option('4-Ø10 H7'), '1', AT)).toThrow('까지')
    expect(() => measure(withPart({ gauges: [{ ...g, records: many(MAX_RECORDS, r) }] }), 40)).toThrow('까지')
    expect(() => addTask(withPart({ tasks: many(MAX_TASKS, t) }), PART, { ...t }, TODAY, AT)).toThrow('까지')
    expect(() =>
      replacePart(withPart({ works: many(MAX_WORKS, w) }), PART, { day: TODAY, note: '' }, 'w', TODAY, AT),
    ).toThrow('까지')
  })
  it('날짜 순서가 섞인 백업은 거절하고, 지운 기록의 메모는 이력에 남긴다', () => {
    const e = measure(measure(withGauge, 40.01, '2026-12-01'), 40.02)
    expect(() =>
      parseEquipment({
        ...e,
        parts: [{ ...part(e), gauges: [{ ...gauge(e), records: [...gauge(e).records].reverse() }] }],
      }),
    ).toThrow()
    const r = replacePart(base, PART, { day: TODAY, note: '균열' }, null, TODAY, AT)
    expect(removeWork(r, PART, lastEntry(part(r))!, AT).history.at(-1)!.text).toContain('균열')
  })
  it('같은 날 헌 부품과 새 부품을 모두 쟀으면 값마다 정하고, 앞서 정한 값은 다음 교체에도 남는다', () => {
    const m = measure(measure(withGauge, 40.2), 40.01, TODAY, '2026-12-29T04:00:00.000Z'),
      [old, fresh] = gauge(m).records,
      day = { day: TODAY, note: '' }
    expect(() => replacePart(m, PART, { ...day, sides: { [old!.id]: 'before' } }, null, TODAY, AT)).toThrow('값마다')
    const r = replacePart(m, PART, { ...day, sides: { [old!.id]: 'before', [fresh!.id]: 'after' } }, null, TODAY, AT)
    expect(state(r)).toBe('ok')
    expect(changeSince(gauge(r), part(r))).toBeNull()
    expect(r.history.at(-1)!.text).toContain('40.2 mm 교체 전 부품')
    const again = replacePart(r, PART, { ...day, sides: { [fresh!.id]: 'before' } }, lastEntry(part(r)), TODAY, AT)
    expect(state(again)).toBe('waiting')
    expect(parseEquipment(again)).toEqual(again)
  })
  it('일정이 세기 시작한 교체 기록은 일정을 지운 뒤에 지운다', () => {
    const e = addTask(base, PART, { name: '허브 교체', every: 365, from: '2026-12-20', replaces: true }, TODAY, AT),
      id = lastEntry(part(e))!
    expect(() => removeWork(e, PART, id, AT)).toThrow('일정을 먼저')
    expect(part(removeWork(removeTask(e, PART, part(e).tasks![0]!.id, AT), PART, id, AT)).works).toEqual([])
  })
  it('마지막이 아닌 교체일에 잰 값도 어느 부품인지 묻는다', () => {
    const e = ['2026-12-10', '2026-12-20'].reduce(
      (x, day) => replacePart(x, PART, { day, note: '' }, lastEntry(part(x)), TODAY, AT),
      withGauge,
    )
    expect(() => measure(e, 40.2, '2026-12-10')).toThrow('어느 부품')
    const m = addGauging(e, PART, G, { v: 40.2, day: '2026-12-10', note: '', side: 'before' }, TODAY, AT)
    expect(state(removeWork(m, PART, lastEntry(part(m))!, AT))).toBe('waiting')
  })
  it('복원할 수 없는 값은 저장하지 않고, 저장한 설비는 백업을 거쳐 그대로 돌아온다', async () => {
    await repo.clearAll()
    await expect(repo.createEquipment({ ...withGauge, name: '' })).rejects.toThrow('저장하지 않았습니다')
    const e = measure(withGauge, 40.02)
    await repo.createEquipment(e)
    await expect(repo.updateEquipment(e.id, x => ({ ...x, name: '' }))).rejects.toThrow('저장하지 않았습니다')
    expect(await repo.findEquipment()).toEqual([e])
    const backup = await createBackup()
    await repo.clearAll()
    await restoreBackup(backup)
    expect(await repo.findEquipment()).toEqual([e])
  })
})
