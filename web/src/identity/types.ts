export const RESULTS = ['same', 'different', 'hold', 'cleared'] as const
/** 사람이 내린 판정. cleared는 앞선 판정을 취소했다는 기록이다. */
export type Result = (typeof RESULTS)[number]
export const RESULT_LABELS: Readonly<Record<Result, string>> = {
  same: '동일품',
  different: '비동일품',
  hold: '추가 검토',
  cleared: '판정 취소',
}
export const MAX_REASON = 500

export interface Judgement {
  readonly result: Result
  readonly reason: string
  readonly at: string
  /** 판정할 때의 비교값 */ readonly basis: string
  /** 판정할 때 쓰인 표기 규칙 */ readonly rules?: readonly string[] | undefined
}
/** 도면 두 장에 대한 판정 이력. 복원하면 ID가 바뀌므로 파일 내용(sha256)으로 기억한다. */
export interface Verdict {
  readonly pair: string
  readonly names: readonly [string, string]
  readonly log: readonly Judgement[]
}
