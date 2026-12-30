import { describe, expect, it } from 'vitest'
import { FLOW, neighborsOf, progressOf, stepOf } from '../../src/domain/flow'
import type { Summary } from '../../src/domain/summary'
import type { Grade } from '../../src/domain/types'

const summary = (counts: Partial<Summary['counts']> = {}, queued = 0): Summary => ({
  counts: { ready: 0, passed: 0, fix: 0, resupply: 0, duplicate: 0, ...counts },
  queued,
  reasons: [],
})

describe('사용 흐름', () => {
  it('등록에서 전달까지 순서대로 있고, 예지보전은 순서와 따로 둔다', () => {
    expect(FLOW.map(s => s.label)).toEqual([
      '도면 등록',
      '파일 점검',
      '값 확인',
      '분류 정리',
      '유사 후보',
      '부품 묶음',
      '전달 자료',
      '예지보전',
    ])
    expect(FLOW.filter(s => s.need === 'separate').map(s => s.id)).toEqual(['maintenance'])
  })

  it('모든 단계에 처음 쓰는 사람이 따라 할 설명이 있다', () => {
    for (const s of FLOW) {
      expect(s.short, s.id).not.toBe('')
      expect(s.how.length, s.id).toBeGreaterThanOrEqual(2)
      expect(s.done, s.id).not.toBe('')
    }
  })

  it.each([
    ['/add', 'add'],
    ['/catalog', 'catalog'],
    ['/candidates', 'candidates'],
    ['/compare', 'candidates'],
    ['/parts', 'parts'],
    ['/handoff', 'handoff'],
    ['/maintenance', 'maintenance'],
    ['/equipment', 'maintenance'],
  ])('%s 화면은 %s 단계다', (path, id) => expect(stepOf(path)).toBe(id))

  it.each([
    ['/', 'fix', 'check'],
    ['/', 'resupply', 'check'],
    ['/', 'passed', 'confirm'],
    ['/', 'ready', null],
    ['/', null, null],
    ['/drawing', 'fix', 'check'],
    ['/drawing', undefined, null],
    ['/drawing', 'passed', 'confirm'],
    ['/drawing', 'ready', 'confirm'],
    ['/settings', null, null],
    ['/없는주소', null, null],
  ] as const)('%s 화면에서 결과가 %s이면 단계는 %s', (path, grade, id) => expect(stepOf(path, grade)).toBe(id))

  it('단계마다 여는 화면이 그 단계로 표시된다', () => {
    for (const s of FLOW) {
      const [path = '', query] = s.to.split('?')
      expect(stepOf(path, new URLSearchParams(query).get('grade')?.split(',')[0] as Grade | undefined)).toBe(s.id)
    }
  })

  it('앞뒤 단계를 알려 주고 양 끝에서는 비운다', () => {
    expect(neighborsOf('add')).toEqual({ previous: null, next: 'check' })
    expect(neighborsOf('confirm')).toEqual({ previous: 'check', next: 'catalog' })
    expect(neighborsOf('maintenance')).toEqual({ previous: 'handoff', next: null })
  })
})

describe('단계별 지금 상태', () => {
  it('도면이 없으면 등록부터 하라고 알린다', () => {
    expect(progressOf('add', summary(), 0)).toBe('아직 등록한 도면이 없습니다.')
    expect(progressOf('confirm', summary(), 0)).toBe('먼저 도면을 등록하세요.')
  })
  it('남은 일을 도면 수로 알린다', () => {
    const s = summary({ passed: 5, fix: 3, resupply: 2, ready: 1 }, 1)
    expect(progressOf('add', s, 12)).toBe('등록한 도면 12장')
    expect(progressOf('check', s, 12)).toBe('점검 중 1장 · 보완 필요 3장 · 원본 재요청 2장')
    expect(progressOf('confirm', s, 12)).toBe('값 확인 필요 5장')
    expect(progressOf('handoff', s, 12)).toBe('판별 의뢰 가능 1장')
  })
  it('남은 일이 없으면 없다고 알린다', () => {
    expect(progressOf('check', summary({ ready: 1 }), 1)).toBe('보완할 도면이 없습니다.')
    expect(progressOf('confirm', summary({ ready: 1 }), 1)).toBe('지금 확인할 도면이 없습니다.')
    expect(progressOf('handoff', summary({ passed: 1 }), 1)).toBe('아직 값 확인을 마친 도면이 없습니다.')
  })
  it('도면 수로 셀 수 없는 단계는 비운다', () => {
    expect(progressOf('candidates', summary({ ready: 1 }), 1)).toBeNull()
    expect(progressOf('maintenance', summary(), 0)).toBeNull()
  })
})
