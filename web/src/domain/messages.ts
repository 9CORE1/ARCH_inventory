import { ISSUES } from './labels'
import type { DrawingRecord, Evaluation } from './types'

export function resupplyMessage(r: DrawingRecord, e: Evaluation): string {
  const reasons = e.issues
    .filter(i => i.severity === 'reject')
    .map(i => `- ${i.page ? `${i.page}쪽 ` : ''}${ISSUES[i.code]}: ${i.detail}`)
  return [
    '안녕하세요. 보내주신 도면을 다시 요청드립니다.',
    '',
    `파일명: ${r.name}`,
    '사유:',
    ...reasons,
    '',
    'CAD에서 바로 내보낸 PDF로 보내주시면 가장 좋습니다. 스캔본은 300dpi 이상으로 도면 전체가 보이게 부탁드립니다.',
  ].join('\n')
}
