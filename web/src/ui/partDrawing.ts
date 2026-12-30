import type { DrawingRecord } from '../domain/types'
import type { Part } from '../maintenance/types'
import type { DrawingsStore } from './useDrawings'

export const originals = (store: DrawingsStore): readonly DrawingRecord[] =>
  store.records.filter(r => store.evaluations.get(r.id)?.grade !== 'duplicate')
/** 부품에 연결한 도면. 지워졌거나 연결하지 않았으면 없다. */
export const drawingOf = (store: DrawingsStore, part: Part): DrawingRecord | undefined =>
  part.sha256 ? originals(store).find(r => r.sha256 === part.sha256) : undefined
