import { csvText } from '../handoff/csvText'
import type { Row } from './rows'

const HEAD = [
  '파일명',
  '분류',
  '분류 상태',
  '확인할 점',
  '도번',
  '품명',
  '재질',
  '재질 구분',
  '가장 큰 치수(mm)',
  '크기 구분',
  '구멍',
  '나사',
  '동일품 도면 수',
]
/** 사람이 정한 분류와 제안을 섞지 않는다. */
export const catalogCsv = (rows: readonly Row[]): string =>
  csvText([
    HEAD,
    ...rows.map(r => [
      r.record.name,
      (r.category ?? r.suggested)?.name,
      r.category ? '확정' : r.suggested ? '제안(확정 안 함)' : '분류 필요',
      r.warnings.join(', '),
      r.drawingNo,
      r.name,
      r.material.text,
      r.material.group,
      r.size.mm,
      r.size.group,
      r.hole,
      r.thread,
      r.same || '',
    ]),
  ])
