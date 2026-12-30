import type { ItemKind, Grade, IssueCode, Severity, SourceKind } from './types'

export const GRADES: Record<Grade, { label: string; hint: string }> = {
  ready: { label: '판별 의뢰 가능', hint: '파일 점검과 값 확인을 모두 마친 도면' },
  passed: { label: '값 확인 필요', hint: 'AI가 읽은 값을 사람이 확인할 도면' },
  fix: { label: '보완 필요', hint: '회전·해상도·빠진 값을 고칠 도면' },
  resupply: { label: '원본 재요청', hint: '원본을 다시 받아야 하는 도면' },
  duplicate: { label: '중복 확인', hint: '내용이 똑같은 파일이 이미 있음' },
}
export const ISSUES: Record<IssueCode, string> = {
  INSPECT_FAILED: '점검하지 못함',
  UNKNOWN_KIND: '종류 판단 불가',
  ENCRYPTED: '암호 설정',
  CORRUPT: '파일 손상',
  UNSUPPORTED: '지원하지 않는 형식',
  UNCHECKED_PAGES: '점검하지 않은 쪽',
  BLANK: '빈 페이지',
  LOW_RES: '해상도 부족',
  BLUR: '흐림',
  CROPPED: '잘림 의심',
  NO_FRAME: '테두리 없음',
  ROTATED: '회전 의심',
  SKEW: '기울어짐',
  NEEDS_OCR: '문자 인식 필요',
  READ_FAILED: 'AI 판독 실패',
  UNREAD_PAGES: '판독하지 않은 쪽 있음',
  READ_ROTATED: '판독 뒤 방향 변경',
  UNREAD_MORE: '읽지 못한 글자 많음',
  NO_TEXT: '글자를 찾지 못한 쪽',
  NO_DRAWING_NO: '도번 없음',
  NO_MATERIAL: '재질 없음',
  NO_UNIT: '단위 없음',
  NO_DIMENSION: '치수 없음',
  NAME_MISMATCH: '파일명·도번 불일치',
  DUP_REVISION: '같은 도번·개정',
}
export const ITEMS: Record<ItemKind, string> = {
  drawingNo: '도번',
  name: '품명',
  material: '재질',
  revision: '개정',
  unit: '단위',
  scale: '척도',
  dimension: '치수',
  hole: '구멍',
  thread: '나사',
  roughness: '표면거칠기',
  note: '주석',
  other: '기타',
  unread: '읽지 못한 글자',
}
export const SEVERITIES: Record<Severity, string> = { reject: '재요청', fix: '보완', info: '참고' }
export const KINDS: Record<SourceKind, string> = {
  text: '글자 포함 PDF',
  outlined: '글자가 선으로 바뀐 PDF',
  scan: '스캔 PDF',
  image: '이미지 파일',
  unknown: '판단 불가',
}
