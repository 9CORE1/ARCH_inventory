import { valuesOf } from './reading'
import type { Settings } from './settings'
import type { DrawingRecord, IssueCode, ItemKind, Reading } from './types'

export interface ReadingProblem {
  readonly code: IssueCode
  readonly detail: string
  readonly canAcknowledge: boolean
  readonly page?: number
  /** 확인 처리가 적용되는 값. 값이 바뀌면 다시 드러난다 */ readonly about?: string
}
const REQUIRED: readonly (readonly [ItemKind, IssueCode, string])[] = [
  ['drawingNo', 'NO_DRAWING_NO', '도번'],
  ['material', 'NO_MATERIAL', '재질'],
  ['unit', 'NO_UNIT', '단위'],
]
export const READING_CODES: ReadonlySet<string> = new Set<IssueCode>([
  'READ_FAILED',
  'UNREAD_PAGES',
  'READ_ROTATED',
  'UNREAD_MORE',
  'NO_TEXT',
  'NO_DRAWING_NO',
  'NO_MATERIAL',
  'NO_UNIT',
  'NO_DIMENSION',
  'NAME_MISMATCH',
  'DUP_REVISION',
])
/** 도번을 비교할 때 띄어쓰기와 이음표를 무시한다. */
export const plainNumber = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9가-힣]/g, '')
const MIN_CODE = 5

/** 파일명에 도번처럼 보이는 코드가 있을 때만 비교한다. '스캔_001' 같은 이름은 넘어간다. */
function nameDiffers(name: string, drawingNo: string): boolean {
  const base = name.replace(/\.\w+$/, ''),
    no = plainNumber(drawingNo),
    codes = (base.match(/[A-Za-z0-9-]+/g) ?? []).map(plainNumber).filter(c => c.length >= MIN_CODE && /\d{3}/.test(c))
  return codes.length > 0 && no !== '' && !plainNumber(base).includes(no)
}

/** 읽지 않았거나 읽을 때와 달라진 부분. 값만 봐서는 드러나지 않는다. */
function coverageProblems(r: DrawingRecord, reading: Reading): ReadingProblem[] {
  const unread = r.pages.filter(p => !reading.pages.some(x => x.page === p.page)).map(p => p.page)
  return [
    ...(unread.length > 0
      ? [
          {
            code: 'UNREAD_PAGES',
            detail: `${unread.join(', ')}쪽을 아직 읽지 않았습니다. 다시 판독해 주세요.`,
            canAcknowledge: false,
          } as const,
        ]
      : []),
    ...(reading.hidden > 0
      ? [
          {
            code: 'UNREAD_MORE',
            detail: `글자로 보이지만 읽지 못한 곳이 ${reading.hidden}곳 더 있습니다. 도면 전체를 직접 확인하세요.`,
            canAcknowledge: true,
          } as const,
        ]
      : []),
    ...reading.pages.flatMap(({ page, rotation }): ReadingProblem[] => [
      ...((r.rotations[String(page)] ?? 0) !== rotation
        ? [
            {
              code: 'READ_ROTATED',
              page,
              about: String(r.rotations[String(page)] ?? 0),
              detail: '읽은 뒤에 도면 방향이 바뀌었습니다. 다시 판독하는 것이 안전합니다.',
              canAcknowledge: true,
            } as const,
          ]
        : []),
      ...(reading.items.some(i => i.page === page)
        ? []
        : [
            {
              code: 'NO_TEXT',
              page,
              detail: '이 쪽에서 글자를 하나도 찾지 못했습니다. 읽어야 할 값이 있는지 확인하세요.',
              canAcknowledge: true,
            } as const,
          ]),
    ]),
  ]
}

export function readingProblems(
  r: DrawingRecord,
  reading: Reading,
  s: Settings,
  sameRevision: boolean,
): ReadingProblem[] {
  if (reading.status === 'failed')
    return [{ code: 'READ_FAILED', detail: 'AI 판독 중 오류가 났습니다. 다시 판독해 주세요.', canAcknowledge: false }]
  const missing = REQUIRED.filter(
    ([kind]) => (kind !== 'unit' || s.requireUnit) && valuesOf(reading, kind).length === 0,
  ).map(([kind, code, label]): ReadingProblem => ({
    code,
    canAcknowledge: true,
    detail: reading.emptyLabels.includes(kind)
      ? `${label} 칸은 찾았지만 값을 읽지 못했습니다. 도면을 보고 값을 추가하세요.`
      : `${label}을(를) 찾지 못했습니다. 도면에 있으면 값을 추가하고, 없으면 이유를 남기세요.`,
  }))
  const noDimension = valuesOf(reading, 'dimension').length + valuesOf(reading, 'hole').length === 0,
    no = valuesOf(reading, 'drawingNo')[0]
  return [
    ...coverageProblems(r, reading),
    ...missing,
    ...(noDimension
      ? [{ code: 'NO_DIMENSION', detail: '치수를 하나도 찾지 못했습니다.', canAcknowledge: true } as const]
      : []),
    ...(no && nameDiffers(r.name, no)
      ? [
          {
            code: 'NAME_MISMATCH',
            about: plainNumber(no),
            detail: `파일명과 도면의 도번(${no})이 다릅니다. 다른 도면이 섞였는지 확인하세요.`,
            canAcknowledge: true,
          } as const,
        ]
      : []),
    ...(sameRevision
      ? [
          {
            code: 'DUP_REVISION',
            about: revisionKey(r) ?? '',
            detail: '도번과 개정이 같은 다른 도면이 이미 있습니다. 어느 쪽이 맞는지 확인하세요.',
            canAcknowledge: true,
          } as const,
        ]
      : []),
  ]
}

export function revisionKey(r: DrawingRecord): string | null {
  const no = r.reading?.status === 'done' ? valuesOf(r.reading, 'drawingNo')[0] : undefined
  return no ? `${plainNumber(no)}|${plainNumber(valuesOf(r.reading!, 'revision')[0] ?? '')}` : null
}
