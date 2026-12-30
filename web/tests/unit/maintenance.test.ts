import { describe, expect, it } from 'vitest'
import { parseReadings, decodeCsv } from '../../src/maintenance/csv'
import { demoEquipment } from '../../src/maintenance/demo'
import {
  changeSensor,
  closeAlert,
  seenOf,
  importReadings,
  linkDrawing,
  newEquipment,
  newSensor,
  removePart,
  addPart,
  addCheck,
} from '../../src/maintenance/equipment'
import { suggestChecks, isBasisGone } from '../../src/maintenance/checks'
import { parseEquipment } from '../../src/maintenance/schema'
import { judge, worstLevel } from '../../src/maintenance/signal'
import type { Sensor } from '../../src/maintenance/types'
import type { ItemKind, ReadingItem } from '../../src/domain/types'
import { record } from './fixtures'

const HOUR = 3_600_000,
  T0 = Date.UTC(2026, 11, 1),
  at = (i: number) => T0 + i * HOUR
const sensor = (values: readonly number[], o: Partial<Sensor> = {}): Sensor => ({
  ...newSensor({ name: '진동', unit: 'mm/s', direction: 'high', warn: 3, alarm: 5 }),
  source: 'csv',
  readings: values.map((v, i) => ({ t: at(i), v })),
  ...o,
})
const run = (values: readonly number[], o: Partial<Sensor> = {}) => {
  const s = sensor(values, o)
  return judge(s, (s.readings.at(-1)?.t ?? T0) + HOUR)
}
/** 되풀이해도 같은 잡음 */
const noise = (seed: number) => {
  let x = seed
  return () => {
    x = (x * 16807) % 2147483647
    return x / 2147483647 - 0.5
  }
}

describe('이상 신호 판단', () => {
  it('기준을 3번 연속 넘어야 알린다', () => {
    expect(run([1, 1, 4, 4]).level).toBe('watch')
    expect(run([1, 1, 4, 4, 4])).toMatchObject({ level: 'warn', since: at(2), current: true })
    expect(run([1, 6, 6, 6]).level).toBe('alarm')
    expect(run([1, 4, 6, 6, 4])).toMatchObject({ level: 'warn' })
  })
  it('기준과 같은 값도 넘은 것으로 본다', () => expect(run([3, 3, 3]).level).toBe('warn'))
  it('연속되지 않은 초과도 숨기지 않는다', () =>
    expect(run([1, 9, 1, 4, 1])).toMatchObject({ level: 'watch', spikes: 2 }))
  it('한 번 뜬 알림은 값이 내려가도 사람이 처리할 때까지 남는다', () =>
    expect(run([1, 6, 6, 6, 1, 1, 1, 1])).toMatchObject({ level: 'alarm', current: false }))
  it('낮을수록 위험한 값도 판단한다', () => {
    const low = { direction: 'low' as const, warn: 0.35, alarm: 0.3 }
    expect(run([0.4, 0.34, 0.33, 0.34], low).level).toBe('warn')
    expect(run([0.4, 0.41, 0.42], low).level).toBe('ok')
  })
  it('값이 없거나 적거나 끊겼으면 문제없다고 하지 않는다', () => {
    expect(run([]).level).toBe('unknown')
    expect(run([1, 1]).level).toBe('unknown')
    expect(judge(sensor([1, 1, 1, 1]), at(200))).toMatchObject({ level: 'unknown', stale: true })
    expect(judge(sensor([6, 6, 6, 6]), at(200))).toMatchObject({ level: 'alarm', stale: true })
  })
  it('기준 아래라도 꾸준히 오르면 지켜보게 하고, 도달 시점을 어림한다', () => {
    const r = run(Array.from({ length: 40 }, (_, i) => 1 + i * 0.03))
    expect(r.level).toBe('watch')
    expect(r.reach).toMatchObject({ limit: 'warn' })
    expect(r.reach!.at).toBeGreaterThan(at(60))
    expect(r.reach!.at).toBeLessThan(at(72))
  })
  it('본 기간보다 먼 미래는 어림하지 않는다', () =>
    expect(run(Array.from({ length: 40 }, (_, i) => 1 + i * 0.005))).toMatchObject({ level: 'ok', reach: null }))
  it('잡음만 있으면 추세로 보지 않는다', () => {
    const alarms = Array.from({ length: 200 }, (_, k) => {
      const n = noise(k * 7919 + 1)
      return run(Array.from({ length: 60 }, () => 2 + n())).level
    }).filter(l => l !== 'ok').length
    expect(alarms).toBe(0)
  })
  it('처리한 뒤에는 그 뒤의 값만 본다', () => {
    const closed = {
      closures: [{ at: 't', until: at(3), level: 'alarm' as const, result: 'fixed' as const, note: '교체' }],
    }
    expect(run([6, 6, 6, 6], closed)).toMatchObject({ level: 'unknown', waiting: true })
    expect(run([6, 6, 6, 6, 1, 1, 1], closed).level).toBe('ok')
    expect(run([6, 6, 6, 6, 6, 6, 6], closed).level).toBe('alarm')
  })
  it('설비는 가장 나쁜 상태를 따르고, 판단 못 한 센서를 가리지 않는다', () => {
    expect(worstLevel(['ok', 'warn', 'unknown'])).toBe('warn')
    expect(worstLevel(['ok', 'unknown'])).toBe('unknown')
    expect(worstLevel([])).toBe('unknown')
  })
})

describe('측정값 CSV', () => {
  const now = Date.UTC(2027, 0, 1),
    local = (...a: [number, number, number, number, number]) => new Date(...a).getTime()
  it('머리글, 구분 기호, 날짜 표기를 가리지 않는다', () => {
    const want = [
      { t: local(2026, 11, 1, 9, 0), v: 1.5 },
      { t: local(2026, 11, 1, 10, 30), v: -2 },
    ]
    expect(parseReadings('시각,값\r\n2026-12-01 09:00,1.5\r\n2026-12-01 10:30:00,-2\r\n', now)).toEqual({
      readings: want,
      duplicates: 0,
    })
    expect(parseReadings('\uFEFF2026.12.1 10:30\t-2\n"2026/12/01 09:00"\t"1.5"', now)).toEqual({
      readings: want,
      duplicates: 0,
    })
    expect(parseReadings('2026-12-01T00:00:00Z,3', now).readings).toEqual([{ t: Date.UTC(2026, 11, 1), v: 3 }])
  })
  it.each([
    '시각,값\n2026-12-01 09:00,',
    '2026-12-01 09:00,1\n2026-02-30 09:00,2',
    '2026-12-01 09:00,1\n2026-12-01 25:00,2',
    '2026-12-01 09:00,1\n2026-12-01 10:00,1.2.3',
    '2026-12-01 09:00,1\n2026-12-01 10:00,1,234',
    '2028-12-01 09:00,1',
    '2026-12-01 09:00,1\n2026-12-01 09:00,2',
    '',
    '시각,값',
  ])('잘못된 줄은 건너뛰지 않고 전체를 거부한다: %j', s => expect(() => parseReadings(s, now)).toThrow())
  it('몇 번째 줄이 문제인지 알린다', () =>
    expect(() => parseReadings('시각,값\n2026-12-01 09:00,1\n어제,2', now)).toThrow('3번째 줄'))
  it('엑셀이 저장한 EUC-KR도 읽는다', () =>
    expect(decodeCsv(Uint8Array.of(0xbd, 0xc3, 0xb0, 0xa2, 0x2c, 0xb0, 0xaa))).toBe('시각,값'))
})

describe('설비 자료 바꾸기', () => {
  const base = newEquipment('펌프', '1공장', '2026-12-01T00:00:00Z'),
    part = addPart(base, '허브', 't'),
    partId = part.parts[0]!.id
  it('가상 측정값에 실제 값을 넣으면 섞지 않고 바꾼다', () => {
    const s = sensor([6, 6, 6], {
        source: 'virtual',
        closures: [{ at: 't', until: at(500), level: 'alarm', result: 'normal', note: 'x' }],
      }),
      r = importReadings({ ...base, sensors: [s] }, s.id, [{ t: at(1), v: 2 }], 't', at(9))
    expect(r.equipment.sensors[0]).toMatchObject({ source: 'csv', readings: [{ t: at(1), v: 2 }], closures: [] })
    expect(r.replacedVirtual).toBe(true)
  })
  it('실제 값은 시각 순으로 합치고, 같은 시각은 새 값으로 바꾸며 개수를 알린다', () => {
    const s = sensor([1, 2, 3]),
      r = importReadings(
        { ...base, sensors: [s] },
        s.id,
        [
          { t: at(5), v: 9 },
          { t: at(1), v: 7 },
          { t: at(2), v: 3 },
        ],
        't',
        at(9),
      )
    expect(r.equipment.sensors[0]!.readings.map(x => x.v)).toEqual([1, 7, 3, 9])
    expect(r).toMatchObject({ added: 1, changed: 1, replacedVirtual: false })
  })
  it('알림을 처리하면 결과와 이유가 남고, 처리 시점까지의 값만 닫는다', () => {
    const s = sensor([6, 6, 6]),
      e = closeAlert({ ...base, sensors: [s] }, s.id, 'fixed', '허브 교체', seenOf(s, at(3)), at(3), 't')
    expect(e.sensors[0]!.closures).toEqual([
      { at: 't', until: at(2), level: 'alarm', result: 'fixed', note: '허브 교체' },
    ])
    expect(e.history.at(-1)!.text).toContain('허브 교체')
    expect(() => closeAlert({ ...base, sensors: [s] }, s.id, 'normal', '  ', seenOf(s, at(3)), at(3), 't')).toThrow()
    expect(() => closeAlert(e, s.id, 'fixed', 'x', seenOf(e.sensors[0]!, at(3)), at(3), 't')).toThrow()
  })
  it('부품을 지우면 센서의 의심 부품에서도 빠진다', () => {
    const s = sensor([1], { partIds: [partId] })
    expect(removePart({ ...part, sensors: [s] }, partId, 't').sensors[0]!.partIds).toEqual([])
  })
  it('도면을 바꿔 연결하면 점검 항목을 지우지 않고, 새 도면에 없는 값은 다시 확인하게 한다', () => {
    const d = record({ name: 'x.pdf' }),
      one = addCheck(
        addCheck(linkDrawing(part, partId, d, 't'), partId, {
          text: '나사 확인',
          basis: { kind: 'thread', text: 'M8' },
        }),
        partId,
        { text: '소음 듣기', basis: null },
      )
    const next = linkDrawing(one, partId, record({ name: 'y.pdf', sha256: 'b'.repeat(64) }), 't')
    expect(next.parts[0]).toMatchObject({ fileName: 'y.pdf', checks: [{ text: '나사 확인' }, { text: '소음 듣기' }] })
    expect(isBasisGone(next.parts[0]!.checks[0]!, record())).toBe(true)
    expect(linkDrawing(one, partId, d, 't').parts[0]!.checks).toHaveLength(2)
  })
  it.each([
    ['', 3, 5],
    ['x', 5, 3],
    ['x', 3, 3],
    ['x', NaN, 3],
  ])('잘못된 센서 기준은 거부한다: %j %d %d', (name, warn, alarm) =>
    expect(() => newSensor({ name, unit: '', direction: 'high', warn, alarm })).toThrow(),
  )
  it('낮을수록 위험하면 경고 기준이 더 낮아야 한다', () => {
    expect(() => newSensor({ name: 'x', unit: '', direction: 'low', warn: 1, alarm: 2 })).toThrow()
    expect(newSensor({ name: 'x', unit: '', direction: 'low', warn: 2, alarm: 1 }).alarm).toBe(1)
  })
})

describe('도면에서 점검 항목 제안', () => {
  const item = (kind: ItemKind, text: string, status: ReadingItem['status'] = 'confirmed', i = 0): ReadingItem => ({
    id: `${kind}${text}${i}`,
    page: 1,
    kind,
    text,
    raw: text,
    source: 'ocr',
    confidence: 1,
    bbox: [0, 0, 1, 1],
    turn: 0,
    corrected: false,
    incomplete: false,
    status,
  })
  const d = record({
    reading: {
      status: 'done',
      engine: 'e',
      readAt: 't',
      pages: [],
      hidden: 0,
      emptyLabels: [],
      items: [
        item('hole', '6-Ø14'),
        item('hole', '6-Ø14', 'confirmed', 1),
        item('thread', 'M20x1.5', 'pending'),
        item('dimension', 'Ø40 H7'),
        item('dimension', '80'),
        item('material', 'S45C'),
        item('thread', 'M8', 'ignored'),
      ],
    },
  })
  it('사람이 확정한 값에서만, 같은 값은 한 번만 제안한다', () =>
    expect(suggestChecks(d, []).map(c => c.basis!.text)).toEqual(['6-Ø14', 'Ø40 H7', 'S45C']))
  it('이미 넣은 항목은 다시 제안하지 않는다', () =>
    expect(
      suggestChecks(d, [{ id: '1', text: 'x', basis: { kind: 'hole', text: '6-Ø14' } }]).map(c => c.basis!.text),
    ).toEqual(['Ø40 H7', 'S45C']))
  it('근거가 된 값이 도면에서 바뀌면 알린다', () => {
    expect(isBasisGone({ id: '1', text: 'x', basis: { kind: 'hole', text: '6-Ø14' } }, d)).toBe(false)
    expect(isBasisGone({ id: '1', text: 'x', basis: { kind: 'hole', text: '6-Ø12' } }, d)).toBe(true)
    expect(isBasisGone({ id: '1', text: 'x', basis: null }, d)).toBe(false)
  })
})

describe('가상 설비', () => {
  const now = Date.UTC(2026, 11, 29, 5),
    hub = record({
      name: 'hub.pdf',
      reading: {
        status: 'done',
        engine: 'e',
        readAt: 't',
        pages: [],
        hidden: 0,
        emptyLabels: [],
        items: [
          {
            id: 't',
            page: 1,
            kind: 'drawingNo',
            text: 'A-1014',
            raw: null,
            source: 'human',
            confidence: null,
            bbox: [0, 0, 1, 1],
            turn: 0,
            corrected: false,
            incomplete: false,
            status: 'confirmed',
          },
        ],
      },
    })
  const e = demoEquipment([hub], now)
  it('진동만 주의이고 나머지는 기준 이내이며, 의심 부품이 도면과 이어진다', () => {
    expect(e.sensors.map(s => judge(s, now).level)).toEqual(['warn', 'ok', 'ok'])
    expect(e.sensors.every(s => s.source === 'virtual')).toBe(true)
    expect(e.name).toContain('가상')
    expect(e.parts.find(p => e.sensors[0]!.partIds.includes(p.id))).toMatchObject({ fileName: 'hub.pdf' })
    expect(judge(e.sensors[0]!, now).reach?.limit).toBe('alarm')
  })
  it('맞는 도면이 없으면 억지로 잇지 않는다', () =>
    expect(demoEquipment([], now).parts.every(p => p.sha256 === null)).toBe(true))
  it('저장 형식 검사를 통과한다', () => {
    expect(parseEquipment(JSON.parse(JSON.stringify(e)))).toEqual(e)
    expect(() => parseEquipment({ ...e, sensors: [{ ...e.sensors[0], warn: 9 }] })).toThrow()
    expect(() =>
      parseEquipment({
        ...e,
        sensors: [
          {
            ...e.sensors[0],
            readings: [
              { t: 2, v: 1 },
              { t: 1, v: 1 },
            ],
          },
        ],
      }),
    ).toThrow()
  })
})

describe('이상을 놓치거나 숨기지 않는다', () => {
  const MIN = 60_000,
    eq = (s: Sensor) => ({ ...newEquipment('펌프', '', 't'), sensors: [s] }),
    after = (r: { equipment: { sensors: readonly Sensor[] } } | { sensors: readonly Sensor[] }) =>
      ('equipment' in r ? r.equipment : r).sensors[0]!
  const put = (s: Sensor, rows: readonly (readonly [number, number])[], now = at(12)) =>
    after(
      importReadings(
        eq(s),
        s.id,
        rows.map(([i, v]) => ({ t: at(i), v })),
        't',
        now,
      ),
    )
  it('연속되지 않아도 자주 넘으면 알린다', () => {
    expect(run(Array.from({ length: 60 }, (_, i) => (i % 3 === 2 ? 1 : 9))).level).toBe('alarm')
    expect(run([1, 1, 1, 9, 9]).level).toBe('watch')
  })
  it('기준을 올려도 이미 뜬 알림은 처리할 때까지 남는다', () => {
    const s = sensor([4, 4, 4]),
      e = changeSensor(eq(s), s.id, { name: '진동', unit: '', direction: 'high', warn: 10, alarm: 12 }, 't', at(3)),
      j = judge(after(e), at(3))
    expect(j).toMatchObject({ level: 'warn', kept: { limit: 3 } })
    const closed = closeAlert(e, s.id, 'normal', '기준 조정', seenOf(after(e), at(3)), at(3), 't')
    expect(
      judge(
        put(after(closed), [
          [4, 4],
          [5, 4],
          [6, 4],
        ]),
        at(7),
      ).level,
    ).toBe('ok')
  })
  it('같은 시각의 값을 고치거나 사이에 값을 넣어도 알림이 사라지지 않는다', () => {
    const s = sensor([6, 6, 6])
    expect(
      judge(
        put(s, [
          [0, 1],
          [1, 1],
          [2, 1],
        ]),
        at(3),
      ).level,
    ).toBe('alarm')
    expect(
      judge(
        put(s, [
          [0.5, 1],
          [1.5, 1],
        ]),
        at(3),
      ).level,
    ).toBe('alarm')
  })
  it('본 뒤에 값이나 기준이 바뀌었으면 처리하지 않는다', () => {
    const s = sensor([4, 4, 4]),
      seen = seenOf(s, at(3)),
      worse = put(s, [
        [3, 9],
        [4, 9],
        [5, 9],
      ])
    expect(() => closeAlert(eq(worse), s.id, 'normal', 'x', seen, at(6), 't')).toThrow('바뀌')
    const other = after(
      changeSensor(eq(s), s.id, { name: 'x', unit: '', direction: 'high', warn: 2, alarm: 5 }, 't', at(3)),
    )
    expect(() => closeAlert(eq(other), s.id, 'normal', 'x', seen, at(3), 't')).toThrow('바뀌')
  })
  it('처리한 시점보다 앞선 이상 값이 뒤늦게 들어오면 다시 알린다', () => {
    const s = sensor([1, 1, 1, 4, 4, 4]),
      closed = after(closeAlert(eq(s), s.id, 'fixed', 'x', seenOf(s, at(6)), at(6), 't')),
      r = importReadings(
        eq(closed),
        s.id,
        [
          { t: at(0), v: 1 },
          { t: at(0.5), v: 9 },
        ],
        't',
        at(6),
      )
    expect(r.closed).toBe(1)
    expect(judge(after(r), at(6)).level).toBe('alarm')
    expect(
      judge(
        put(closed, [
          [3, 4],
          [4, 4],
          [6, 1],
          [7, 1],
          [8, 1],
        ]),
        at(9),
      ).level,
    ).toBe('ok')
  })
  it('앞선 시각의 값이 섞여 있어도 처리 시점은 지금을 넘지 않는다', () => {
    const s = sensor([6, 6, 6, 6]),
      e = closeAlert(eq(s), s.id, 'fixed', 'x', seenOf(s, at(2)), at(2), 't')
    expect(after(e).closures[0]!.until).toBe(at(2))
    expect(() => parseReadings(`${new Date(at(1)).toISOString().slice(0, 19)}Z,1`, at(0))).toThrow()
  })
  it('측정 간격이 짧아도 느린 악화를 찾고, 하루 주기는 추세로 보지 않는다', () => {
    const n = noise(7),
      fast = (f: (i: number) => number, count = 20_000) => {
        const readings = Array.from({ length: count }, (_, i) => ({ t: T0 + i * MIN, v: f(i) }))
        return judge(sensor([], { readings }), T0 + count * MIN)
      }
    expect(fast(i => 1 + (1.7 * i) / 20_000 + n() * 0.4)).toMatchObject({ level: 'watch', reach: { limit: 'warn' } })
    expect(fast(i => 2 + 0.8 * Math.sin((i / 1440) * 2 * Math.PI) + n() * 0.05, 1440 * 6 + 300).level).toBe('ok')
  })
  it('마지막 값이 어디에 있는지와 시작 시각을 사실대로 준다', () => {
    expect(run([6, 6, 6, 4])).toMatchObject({ level: 'alarm', current: false, over: 'warn' })
    expect(run([4, 4, 4, 1, 1, 1, 6, 6, 6])).toMatchObject({ level: 'alarm', since: at(6), over: 'alarm' })
  })
  it('오래 끊긴 앞뒤를 잇거나 한 번 뛴 값을 추세로 보지 않는다', () => {
    const n = noise(3),
      two = (gap: number) =>
        Array.from({ length: 60 }, (_, i) => ({ t: at(i + (i < 30 ? 0 : gap)), v: (i < 30 ? 1 : 2) + n() * 0.1 }))
    for (const g of [7200, 0]) {
      const readings = two(g)
      expect(judge(sensor([], { readings }), readings.at(-1)!.t + HOUR)).toMatchObject({ level: 'ok', reach: null })
    }
  })
  it('이미 지난 도달 시각과, 추세를 보지 못한 사실을 알린다', () => {
    const s = sensor(Array.from({ length: 40 }, (_, i) => 1 + i * 0.05))
    expect(judge(s, at(39) + 4 * HOUR).reach).toMatchObject({ passed: true })
    expect(run(Array.from({ length: 9 }, (_, i) => 1 + i * 0.24))).toMatchObject({ trendChecked: false })
  })
  it('1분 간격 센서가 1시간 넘게 멈추면 끊긴 것으로 본다', () => {
    const readings = Array.from({ length: 30 }, (_, i) => ({ t: T0 + i * MIN, v: 1 }))
    expect(judge(sensor([], { readings }), T0 + 120 * MIN).stale).toBe(true)
  })
  it('가득 차면 오래된 값부터 정리하고, 그 속의 알림은 남긴다', () => {
    const readings = Array.from({ length: 50_000 }, (_, i) => ({ t: T0 + i * MIN, v: i < 3 ? 9 : 1 })),
      s = sensor([], { readings }),
      r = importReadings(
        eq(s),
        s.id,
        [1, 2, 3].map(i => ({ t: T0 + (50_000 + i) * MIN, v: 1 })),
        't',
        T0 + 50_010 * MIN,
      )
    expect(r.dropped).toBe(3)
    expect(after(r).readings).toHaveLength(50_000)
    expect(judge(after(r), T0 + 50_010 * MIN).level).toBe('alarm')
  })
  it.each([
    '2026-02-30T00:00:00Z,1',
    '0026-12-01,1',
    "'2026-12-01 08:00,측정 9\n2026-12-01 09:00,1",
    `2026-12-01 09:00,${'1'.repeat(80_000)}x`,
  ])('CSV: 잘못된 시각·첫 줄·긴 값을 거부한다', s => {
    const from = performance.now()
    expect(() => parseReadings(s, Date.UTC(2027, 0, 1))).toThrow()
    expect(performance.now() - from).toBeLessThan(200)
  })
  it('CSV: 1초보다 짧은 간격을 지키고, 합친 중복을 센다', () => {
    const r = parseReadings(
      '2026-12-01 09:00:00.1,6\n2026-12-01 09:00:00.2,6\n2026-12-01 09:00:00.2,6',
      Date.UTC(2027, 0, 1),
    )
    expect(r.readings).toHaveLength(2)
    expect(r.duplicates).toBe(1)
  })
  it('화면이 표시할 수 없는 시각은 백업에서 받지 않는다', () =>
    expect(() =>
      parseEquipment(JSON.parse(JSON.stringify(eq(sensor([], { readings: [{ t: 9e15, v: 1 }] }))))),
    ).toThrow())
  it('열린 알림이 저장 형식을 통과한다', () => {
    const e = eq(put(sensor([6, 6, 6]), [[3, 1]]))
    expect(parseEquipment(JSON.parse(JSON.stringify(e)))).toEqual(e)
  })
  it('기준 변경 이력에 방향이 남는다', () => {
    const s = sensor([1])
    expect(
      changeSensor(eq(s), s.id, { name: 'x', unit: '', direction: 'low', warn: 3, alarm: 2 }, 't', at(1)).history.at(
        -1,
      )!.text,
    ).toContain('낮을수록')
  })
  it.each([
    ['Ø40 m6', 1],
    ['Ø40 j6', 1],
    ['Ø80 M7', 1],
    ['50 +1.2', 1],
    ['r5', 0],
    ['20 C1', 0],
    ['80', 0],
  ] as const)('공차 제안: %s', (text, count) => {
    const d = record({
      reading: {
        status: 'done',
        engine: 'e',
        readAt: 't',
        pages: [],
        hidden: 0,
        emptyLabels: [],
        items: [
          {
            id: 'a',
            page: 1,
            kind: 'dimension',
            text,
            raw: text,
            source: 'ocr',
            confidence: 1,
            bbox: [0, 0, 1, 1],
            turn: 0,
            corrected: false,
            incomplete: false,
            status: 'confirmed',
          },
        ],
      },
    })
    expect(suggestChecks(d, [])).toHaveLength(count)
  })
})
