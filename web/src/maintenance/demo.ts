import { valuesOf } from '../domain/reading'
import type { DrawingRecord } from '../domain/types'
import { addDays, dayOf } from './days'
import { addPart, linkDrawing, newEquipment, newSensor } from './equipment'
import { addTask } from './schedule'
import type { SensorSettings } from './schema'
import type { Equipment, Sensor } from './types'

export const DEMO_NAME = '냉각수 펌프 P-101 (가상)'
const STEP = 6 * 3_600_000,
  COUNT = 240,
  RISE_FROM = 150

/** 불러올 때마다 같은 모양이 나오는 잡음(-0.5~0.5) */
const noise = (i: number, seed: number) => {
  const x = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453
  return x - Math.floor(x) - 0.5
}
const virtual = (
  settings: SensorSettings,
  partIds: readonly string[],
  now: number,
  value: (i: number) => number,
): Sensor => ({
  ...newSensor(settings),
  partIds,
  source: 'virtual',
  readings: Array.from({ length: COUNT }, (_, i) => ({
    t: now - (COUNT - 1 - i) * STEP,
    v: Math.round(value(i) * 1000) / 1000,
  })),
})

/** 설비·기준값·측정값이 모두 가상이다. 도면은 샘플 도번과 맞을 때만 연결한다. */
export function demoEquipment(records: readonly DrawingRecord[], now: number): Equipment {
  const at = new Date(now).toISOString(),
    find = (no: string) => records.find(r => r.reading && valuesOf(r.reading, 'drawingNo')[0] === no) ?? null
  const named = addPart(addPart(newEquipment(DEMO_NAME, '가상 설비', at), '커플링 허브', at), '베어링 커버', at),
    [hub, cover] = named.parts.map(p => p.id) as [string, string]
  const linked = [
    [hub, find('A-1014')],
    [cover, find('BH303581039')],
  ].reduce((e, [id, d]) => (d ? linkDrawing(e, id as string, d as DrawingRecord, at) : e), named)
  const today = dayOf(now),
    planned = addTask(
      addTask(
        linked,
        hub,
        { name: '커플링 볼트 조임 확인', every: 30, from: addDays(today, -35), replaces: false },
        today,
        at,
      ),
      cover,
      { name: '베어링 윤활', every: 90, from: addDays(today, -86), replaces: false },
      today,
      at,
    )
  return {
    ...planned,
    sensors: [
      virtual(
        { name: '진동(2X 성분)', unit: 'mm/s', direction: 'high', warn: 2.8, alarm: 4.5 },
        [hub],
        now,
        i => 1.2 + Math.max(0, i - RISE_FROM) * 0.024 + noise(i, 1) * 0.3,
      ),
      virtual(
        { name: '베어링 온도', unit: '℃', direction: 'high', warn: 70, alarm: 80 },
        [cover],
        now,
        i => 52 + 4 * Math.sin((i * Math.PI) / 2) + noise(i, 2) * 3,
      ),
      virtual(
        { name: '토출 압력', unit: 'MPa', direction: 'low', warn: 0.35, alarm: 0.3 },
        [],
        now,
        i => 0.42 + noise(i, 3) * 0.02,
      ),
    ],
  }
}
