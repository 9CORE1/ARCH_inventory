import type { Classified } from './categories'
import type { AnalysisChoice, Role } from './partKinds'

export type SourceKind = 'text' | 'outlined' | 'scan' | 'image' | 'unknown'
export type Severity = 'reject' | 'fix' | 'info'
export type Grade = 'ready' | 'passed' | 'fix' | 'resupply' | 'duplicate'
export type Rotation = 0 | 90 | 180 | 270
export type OpenError = 'encrypted' | 'corrupt' | 'unsupported'
export type IssueCode =
  | 'INSPECT_FAILED'
  | 'UNKNOWN_KIND'
  | 'ENCRYPTED'
  | 'CORRUPT'
  | 'UNSUPPORTED'
  | 'UNCHECKED_PAGES'
  | 'BLANK'
  | 'LOW_RES'
  | 'BLUR'
  | 'CROPPED'
  | 'NO_FRAME'
  | 'ROTATED'
  | 'SKEW'
  | 'NEEDS_OCR'
  | 'READ_FAILED'
  | 'UNREAD_PAGES'
  | 'READ_ROTATED'
  | 'UNREAD_MORE'
  | 'NO_TEXT'
  | 'NO_DRAWING_NO'
  | 'NO_MATERIAL'
  | 'NO_UNIT'
  | 'NO_DIMENSION'
  | 'NAME_MISMATCH'
  | 'DUP_REVISION'
export type ItemKind =
  | 'drawingNo'
  | 'name'
  | 'material'
  | 'revision'
  | 'unit'
  | 'scale'
  | 'dimension'
  | 'hole'
  | 'thread'
  | 'roughness'
  | 'note'
  | 'other'
  | 'unread'
/** 쪽 크기에 대한 비율 [왼쪽, 위, 오른쪽, 아래] */
export type Bbox = readonly [number, number, number, number]

export interface ReadingItem {
  readonly id: string
  readonly page: number
  readonly kind: ItemKind
  readonly text: string
  /** AI나 PDF에서 읽은 그대로의 값. 사람이 추가했거나 읽지 못했으면 null */
  readonly raw: string | null
  readonly source: 'pdf' | 'ocr' | 'human'
  readonly confidence: number | null
  /** 회전하기 전 쪽에서의 위치 */
  readonly bbox: Bbox
  /** 판독한 화면에서 이 글자를 읽으려면 시계 방향으로 돌려야 하는 각도 */
  readonly turn: Rotation
  readonly corrected: boolean
  readonly incomplete: boolean
  readonly status: 'pending' | 'confirmed' | 'ignored'
  /** 사람이 정한 치수의 역할(외경, 전체 길이 등) */
  readonly role?: Role | undefined
}
export interface Reading {
  readonly status: 'done' | 'failed'
  readonly engine: string
  readonly readAt: string
  /** 읽은 쪽과 그때의 방향 */
  readonly pages: readonly { readonly page: number; readonly rotation: Rotation }[]
  /** 너무 많아 표시하지 못한 글자 후보 수 */
  readonly hidden: number
  readonly items: readonly ReadingItem[]
  /** 이름 칸은 있지만 값을 찾지 못한 항목 */
  readonly emptyLabels: readonly ItemKind[]
}

export interface PixelMetrics {
  readonly inkRatio: number
  /** 획 경계의 선명도(0~1). 스캔·이미지만 측정 */
  readonly sharpness: number | null
  /** 시계 방향이 양수 */
  readonly skewDeg: number
  readonly frame: { readonly top: boolean; readonly right: boolean; readonly bottom: boolean; readonly left: boolean }
  /** 바로 세우기 위해 시계 방향으로 돌려야 하는 각도. 판단할 수 없으면 null */
  readonly rotationByLayout: Rotation | null
}

export interface PageInspection {
  readonly page: number
  readonly kind: SourceKind
  readonly widthMm: number | null
  readonly heightMm: number | null
  readonly dpi: number | null
  readonly longEdgePx: number | null
  readonly rotationByText: Rotation | null
  readonly pixels: PixelMetrics
}

export interface Acknowledgement {
  readonly key: string
  readonly severity: Severity
  readonly reason: string
  readonly at: string
}
export interface HistoryEntry {
  readonly at: string
  readonly text: string
}

/** selected: 전문 솔루션에서 비교할 도면, excluded: 비교할 필요가 없다고 본 도면 */
export type Choice = 'selected' | 'excluded'
export interface Decision {
  readonly sha256: string
  readonly name: string
  readonly choice: Choice
  /** 선택할 때의 비교값 */ readonly basis: string
  readonly at: string
}

export interface DrawingRecord {
  readonly id: string
  readonly name: string
  readonly size: number
  readonly mime: string
  readonly sha256: string
  readonly addedAt: string
  readonly status: 'queued' | 'done' | 'failed'
  readonly openError: OpenError | null
  readonly pageCount: number
  readonly pages: readonly PageInspection[]
  /** 사람이 확정한 회전. 키는 페이지 번호 */
  readonly rotations: Readonly<Record<string, Rotation>>
  readonly acknowledged: readonly Acknowledgement[]
  readonly history: readonly HistoryEntry[]
  /** 아직 판독하지 않았으면 없음 */
  readonly reading?: Reading | undefined
  /** 유사 후보에 대한 사람의 선택 */
  readonly decisions?: readonly Decision[] | undefined
  /** 부품 종류와 분석할 항목. 사람이 정하기 전에는 없음 */
  readonly analysis?: AnalysisChoice | undefined
  /** 사람이 정한 정리용 분류 */
  readonly category?: Classified | undefined
}

export interface Issue {
  readonly key: string
  readonly code: IssueCode
  readonly severity: Severity
  readonly page: number | null
  readonly detail: string
  /** 파일을 열 수 없는 문제는 확인 처리로 넘길 수 없다 */
  readonly canAcknowledge: boolean
}

export interface Evaluation {
  readonly grade: Grade
  readonly issues: readonly Issue[]
  readonly acknowledged: readonly Issue[]
  readonly duplicateOf: string | null
  /** 사람이 확정해야 할 값의 수 */
  readonly pending: number
}
