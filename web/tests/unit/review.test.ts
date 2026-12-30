import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { acknowledge, rotatePage } from '../../src/domain/changes'
import { evaluate, evaluateAll } from '../../src/domain/evaluate'
import { sha256 } from '../../src/domain/hash'
import { DEFAULT_SETTINGS } from '../../src/domain/settings'
import type { DrawingRecord } from '../../src/domain/types'
import { classifyPage, summarizeImages } from '../../src/inspect/classify'
import { measure } from '../../src/inspect/pixels'
import { createBackup, restoreBackup } from '../../src/storage/backup'
import * as repo from '../../src/storage/repository'
import { page, pixels, record } from './fixtures'

const grade = (r: DrawingRecord, s = DEFAULT_SETTINGS) => evaluate(r, s, null).grade
const data = Uint8Array.of(37, 80, 68, 70, 0, 255)
const stored = async (o: Partial<DrawingRecord> = {}) => record({ size: data.length, sha256: await sha256(data), ...o })
const withoutId = ({ id: _, ...rest }: DrawingRecord) => rest

describe('확인 처리의 유효 범위', () => {
  const low = record({ pages: [page({ kind: 'scan', dpi: 90 })] })
  const issue = evaluate(low, DEFAULT_SETTINGS, null).issues[0]!
  it('기준이 바뀌어 더 심각해지면 확인 처리가 풀린다', () => {
    const r = acknowledge(low, issue, '읽힘', 't')
    expect(grade(r)).toBe('passed')
    expect(grade(r, { ...DEFAULT_SETTINGS, minDpi: 100, warnDpi: 120 })).toBe('resupply')
  })
  it('도면을 돌리면 그 쪽의 회전 확인만 지운다', () => {
    const r = record({ pages: [page({ rotationByText: 90 })] }),
      rot = evaluate(r, DEFAULT_SETTINGS, null).issues[0]!
    expect(grade(acknowledge(r, rot, '맞음', 't'))).toBe('passed')
    expect(grade(rotatePage(acknowledge(r, rot, '맞음', 't'), 1, 180))).toBe('fix')
  })
  it('빈 페이지를 확인 처리하면 나머지 문제를 보여 준다', () => {
    const r = record({ pages: [page({ kind: 'scan', dpi: 30, pixels: pixels({ inkRatio: 0 }) })] })
    expect(
      evaluate(
        acknowledge(r, evaluate(r, DEFAULT_SETTINGS, null).issues[0]!, '연한 도면', 't'),
        DEFAULT_SETTINGS,
        null,
      ).issues.map(i => i.code),
    ).toContain('LOW_RES')
  })
})

describe('점검하지 못한 도면은 통과시키지 않는다', () => {
  it('실패 상태는 보완이며 확인 처리할 수 없다', () => {
    const e = evaluateAll([record({ status: 'failed', pages: [], pageCount: 0 })], DEFAULT_SETTINGS).get('a')!
    expect(e).toMatchObject({ grade: 'fix', issues: [{ code: 'INSPECT_FAILED', canAcknowledge: false }] })
  })
  it('점검한 쪽이 하나도 없으면 통과가 아니다', () => {
    expect(grade(record({ pages: [], pageCount: 0 }))).toBe('fix')
    expect(evaluate(record({ pages: [], pageCount: 3 }), DEFAULT_SETTINGS, null).issues[0]).toMatchObject({
      canAcknowledge: false,
    })
  })
  it('종류를 알 수 없으면 보완', () => expect(grade(record({ pages: [page({ kind: 'unknown' })] }))).toBe('fix'))
})

describe('이미지 구성', () => {
  it('조각난 스캔은 면적을 합치고 가장 낮은 해상도를 쓴다', () => {
    const g = summarizeImages([1, 2, 3, 4].map(i => ({ coverage: 0.25, dpi: i === 2 ? 47 : 150, width: 1100 })))
    expect(g).toEqual({ imageCoverage: 1, dpi: 47 })
    expect(classifyPage({ ...g, chars: 0, paths: 0 })).toBe('scan')
  })
  it('작은 로고와 색칠용 이미지는 해상도에 넣지 않는다', () => {
    expect(
      summarizeImages([
        { coverage: 0.9, dpi: 150, width: 3509 },
        { coverage: 0.01, dpi: 20, width: 40 },
      ]),
    ).toEqual({ imageCoverage: 0.91, dpi: 150 })
    expect(summarizeImages([{ coverage: 1, dpi: 0.04, width: 1 }])).toEqual({ imageCoverage: 0, dpi: null })
  })
  it('배경 이미지가 있어도 선이 많으면 선 도면이다', () =>
    expect(classifyPage({ chars: 0, imageCoverage: 1, paths: 500 })).toBe('outlined'))
  it('큰 이미지를 줄여도 가는 테두리를 유지한다', () => {
    const w = 3600,
      h = 2544,
      g = new Uint8Array(w * h).fill(240)
    for (const y of [60, h - 60]) g.fill(20, y * w + 60, y * w + w - 60)
    for (let y = 60; y < h - 60; y++) {
      g[y * w + 60] = 20
      g[y * w + w - 60] = 20
    }
    expect(measure(g, w, h, false).frame).toEqual({ top: true, right: true, bottom: true, left: true })
  })
})

describe('저장과 복원의 안전성', () => {
  beforeEach(() => repo.clearAll())
  it('저장 중 동기 예외가 나면 아무것도 남기지 않는다', async () => {
    await expect(repo.create(record(), (() => 0) as unknown as Uint8Array)).rejects.toThrow()
    expect(await repo.findAll()).toEqual([])
  })
  it('되돌리면 내용이 같고, 여러 장도 섞이지 않는다', async () => {
    const other = Uint8Array.of(9, 8, 7),
      b = record({ id: 'b', name: 'b', size: 3, sha256: await sha256(other), addedAt: '2026-12-30T00:00:00.000Z' })
    await repo.create(await stored(), data)
    await repo.create(b, other)
    const blob = await createBackup()
    await repo.clearAll()
    expect(await restoreBackup(blob)).toBe(2)
    const all = [...(await repo.findAll())].sort((x, y) => x.addedAt.localeCompare(y.addedAt))
    expect(all.map(withoutId)).toEqual([await stored(), b].map(withoutId))
    expect(await repo.loadFile(all[0]!.id)).toEqual(data)
    expect(await repo.loadFile(all[1]!.id)).toEqual(other)
  })
  it('원본이 바뀌었거나 잘린 백업은 거부하고 기존 자료를 지킨다', async () => {
    await repo.create(await stored(), data)
    const bytes = new Uint8Array(await (await createBackup()).arrayBuffer())
    const changed = bytes.slice()
    changed[changed.length - 1]! ^= 1
    for (const bad of [new Blob([changed]), new Blob([bytes.slice(0, -2)]), new Blob(['{}']), new Blob([])])
      await expect(restoreBackup(bad)).rejects.toThrow()
    const all = await repo.findAll()
    expect(all).toEqual([await stored()])
    expect(await repo.loadFile('a')).toEqual(data)
    expect(await repo.fileCount()).toBe(1)
  })
  it('점검 결과가 앞뒤가 맞지 않는 백업은 거부한다', async () => {
    await repo.create(await stored({ pages: [], pageCount: 0 }), data)
    const blob = await createBackup()
    await expect(restoreBackup(blob)).rejects.toThrow()
  })
})
