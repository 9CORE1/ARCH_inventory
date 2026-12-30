import { isPending } from './reading'
import { readingProblems, revisionKey } from './readingIssues'
import type { Settings } from './settings'
import type {
  DrawingRecord,
  Evaluation,
  Grade,
  Issue,
  IssueCode,
  OpenError,
  PageInspection,
  Rotation,
  Severity,
} from './types'

const OPEN_ERRORS: Record<OpenError, readonly [IssueCode, string]> = {
  encrypted: ['ENCRYPTED', '암호가 걸려 있어 열 수 없습니다.'],
  corrupt: ['CORRUPT', '파일이 손상되어 열 수 없습니다.'],
  unsupported: ['UNSUPPORTED', 'PDF, PNG, JPG 파일이 아닙니다.'],
}
const SIDE_LABELS = { top: '위', right: '오른쪽', bottom: '아래', left: '왼쪽' } as const
const SKEW_NOTICE_DEG = 0.5
const BLANK_INK_RATIO = 0.0005

const RANK: Record<Severity, number> = { info: 0, fix: 1, reject: 2 }

const issue = (
  code: IssueCode,
  severity: Severity,
  page: number | null,
  detail: string,
  canAcknowledge = true,
): Issue => ({ key: `${code}:${page ?? 0}`, code, severity, page, detail, canAcknowledge })

export const missingSides = (p: PageInspection) =>
  (Object.keys(SIDE_LABELS) as (keyof typeof SIDE_LABELS)[]).filter(side => !p.pixels.frame[side])

const isBlurred = (p: PageInspection, s: Settings) => p.pixels.sharpness !== null && p.pixels.sharpness < s.minSharpness
const isCropped = (p: PageInspection) => {
  const n = missingSides(p).length
  return n > 0 && n < 4
}

/** 표제란이 잘렸거나 흐리면 배치로 추정한 방향은 틀리기 쉬워 쓰지 않는다. */
export const suggestedRotation = (p: PageInspection, s: Settings): Rotation | null =>
  p.rotationByText ?? (isCropped(p) || isBlurred(p, s) ? null : p.pixels.rotationByLayout)

function resolutionIssues(p: PageInspection, s: Settings): Issue[] {
  const [value, min, warn, unit] =
    p.kind === 'image'
      ? ([p.longEdgePx, s.minLongEdgePx, s.warnLongEdgePx, 'px(긴 변)'] as const)
      : ([p.dpi, s.minDpi, s.warnDpi, 'dpi'] as const)
  if (value === null || value >= warn) return []
  const reject = value < min
  return [
    issue(
      'LOW_RES',
      reject ? 'reject' : 'fix',
      p.page,
      `해상도가 ${Math.round(value)}${unit}입니다. ${reject ? '작은 글자를 읽기 어렵습니다.' : '작은 글자가 읽히는지 확인하세요.'}`,
    ),
  ]
}

function frameIssues(p: PageInspection): Issue[] {
  const missing = missingSides(p)
  if (missing.length === 0) return []
  if (missing.length === 4)
    return [issue('NO_FRAME', 'info', p.page, '도면 테두리를 찾지 못해 잘림 여부를 판단하지 못했습니다.')]
  return [
    issue(
      'CROPPED',
      'reject',
      p.page,
      `${missing.map(m => SIDE_LABELS[m]).join('·')} 테두리가 보이지 않습니다. 잘렸는지 확인하세요.`,
    ),
  ]
}

function orientationIssues(p: PageInspection, confirmed: Rotation | undefined, s: Settings): Issue[] {
  const need = suggestedRotation(p, s),
    skew = Math.abs(p.pixels.skewDeg)
  return [
    ...(need !== null && need !== (confirmed ?? 0)
      ? [issue('ROTATED', 'fix', p.page, `도면 방향이 맞지 않는 것 같습니다. 시계 방향 ${need}도 회전을 제안합니다.`)]
      : []),
    ...(skew > SKEW_NOTICE_DEG
      ? [issue('SKEW', skew > s.maxSkewDeg ? 'fix' : 'info', p.page, `${skew.toFixed(1)}도 기울어져 있습니다.`)]
      : []),
  ]
}

function pageIssues(p: PageInspection, r: DrawingRecord, s: Settings): Issue[] {
  const blank =
    p.pixels.inkRatio < BLANK_INK_RATIO ? [issue('BLANK', 'reject', p.page, '내용이 거의 없는 빈 페이지입니다.')] : []
  // 빈 페이지면 다른 문제는 의미가 없지만, 사람이 빈 페이지가 아니라고 하면 나머지를 보여 준다.
  if (blank.length > 0 && !r.acknowledged.some(a => a.key === blank[0]!.key)) return blank
  return [
    ...blank,
    ...resolutionIssues(p, s),
    ...(isBlurred(p, s) ? [issue('BLUR', 'reject', p.page, '선과 글자가 흐립니다.')] : []),
    ...frameIssues(p),
    ...orientationIssues(p, r.rotations[String(p.page)], s),
    ...(p.kind === 'unknown'
      ? [issue('UNKNOWN_KIND', 'fix', p.page, '글자·이미지·선 구성을 판단하지 못했습니다. 도면이 맞는지 확인하세요.')]
      : []),
    ...(p.kind === 'text' || p.kind === 'unknown'
      ? []
      : [
          issue(
            'NEEDS_OCR',
            'info',
            p.page,
            p.kind === 'outlined'
              ? '글자가 선으로 저장되어 AI 문자 인식이 필요합니다.'
              : '글자 정보가 없어 AI 문자 인식이 필요합니다.',
          ),
        ]),
  ]
}

function allIssues(r: DrawingRecord, s: Settings): Issue[] {
  if (r.openError) return [issue(OPEN_ERRORS[r.openError][0], 'reject', null, OPEN_ERRORS[r.openError][1], false)]
  if (r.status === 'failed' || r.pageCount === 0)
    return [
      issue(
        'INSPECT_FAILED',
        'fix',
        null,
        '점검 중 오류가 났습니다. 다시 점검해도 같으면 원본이 손상됐는지 확인하세요.',
        false,
      ),
    ]
  const unchecked = r.pageCount - r.pages.length
  return [
    ...(unchecked > 0
      ? [
          issue(
            'UNCHECKED_PAGES',
            'fix',
            null,
            `${r.pageCount}쪽 중 ${unchecked}쪽은 점검하지 못했습니다. 다시 점검하거나 파일을 나눠 등록하세요.`,
            r.pages.length > 0,
          ),
        ]
      : []),
    ...r.pages.flatMap(p => pageIssues(p, r, s)),
  ]
}

export function evaluate(r: DrawingRecord, s: Settings, duplicateOf: string | null, sameRevision = false): Evaluation {
  const done = new Map(r.acknowledged.map(a => [a.key, RANK[a.severity]])),
    reading = r.reading
  const all = [
    ...allIssues(r, s),
    ...(reading
      ? readingProblems(r, reading, s, sameRevision).map(p => {
          const i = issue(p.code, 'fix', p.page ?? null, p.detail, p.canAcknowledge)
          return p.about === undefined ? i : { ...i, key: `${i.key}:${p.about}` }
        })
      : []),
  ]
  const isDone = (i: Issue) => i.canAcknowledge && (done.get(i.key) ?? -1) >= RANK[i.severity]
  const issues = all.filter(i => !isDone(i)),
    has = (v: Severity) => issues.some(i => i.severity === v)
  const pending = reading?.items.filter(isPending).length ?? 0
  const grade: Grade = duplicateOf
    ? 'duplicate'
    : has('reject')
      ? 'resupply'
      : has('fix')
        ? 'fix'
        : reading && pending === 0
          ? 'ready'
          : 'passed'
  return { grade, issues, acknowledged: all.filter(isDone), duplicateOf, pending }
}

/** 같은 내용의 파일은 가장 먼저 등록한 것만 원본으로 본다. */
export function evaluateAll(records: readonly DrawingRecord[], s: Settings): ReadonlyMap<string, Evaluation> {
  const ordered = [...records].sort((a, b) => a.addedAt.localeCompare(b.addedAt) || a.id.localeCompare(b.id))
  const originals = new Map([...ordered].reverse().map(r => [r.sha256, r.id]))
  const firstRevision = new Map([...ordered].reverse().map(r => [revisionKey(r), r.sha256]))
  return new Map(
    ordered
      .filter(r => r.status !== 'queued')
      .map(r => {
        const original = originals.get(r.sha256)
        const duplicateOf = original && original !== r.id ? original : null,
          key = revisionKey(r)
        const sameRevision = key !== null && firstRevision.get(key) !== r.sha256
        return [r.id, evaluate(r, s, duplicateOf, sameRevision)]
      }),
  )
}
