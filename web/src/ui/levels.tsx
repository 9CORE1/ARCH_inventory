import type { Judgement } from '../maintenance/signal'
import type { Level, Sensor } from '../maintenance/types'

const LEVELS: Record<Level, readonly [string, string]> = {
  alarm: ['경고', 'critical'],
  warn: ['주의', 'different'],
  watch: ['지켜보기', 'check'],
  ok: ['기준 이내', 'selected'],
  unknown: ['판단할 수 없음', ''],
}
export const LevelTag = ({ level }: { level: Level }) => (
  <span className={`tag ${LEVELS[level][1]}`}>{LEVELS[level][0]}</span>
)
export const VirtualTag = () => <span className="tag">가상 데이터</span>
export const LIMITS = { warn: '주의 기준', alarm: '경고 기준' } as const
export const formatT = (t: number) => new Date(t).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' })
const DAY = 86_400_000
/** 어림한 시각이 실제보다 정확해 보이지 않게, 하루 넘게 남았으면 날짜만 적는다. */
const roughly = (t: number, now: number) =>
  t - now > DAY ? `${new Date(t).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })}쯤` : `${formatT(t)}쯤`
const WORDS = { high: '이상', low: '이하' } as const

function alertText(s: Sensor, j: Judgement): string {
  const { kept } = j,
    k = j.level === 'alarm' ? 'alarm' : 'warn',
    limit = `${LIMITS[k]}(${kept?.limit ?? s[k]}${s.unit}) ${WORDS[kept?.direction ?? s.direction]}`
  if (kept?.late) return `이미 처리한 기간에 ${limit}인 값이 뒤늦게 들어왔습니다(${formatT(kept.since)}부터).`
  const began = `${formatT(j.since!)}부터 ${limit}인 값이 이어지거나 자주 나왔습니다.`
  if (kept) return `${began} 그 뒤 값이나 기준이 바뀌어 지금은 해당하지 않지만, 확인할 때까지 알림을 남깁니다.`
  if (j.current) return began
  return `${began} ${j.over === 'warn' ? '지금은 경고 기준 안이지만 주의 기준은 넘고 있습니다.' : '마지막 값은 기준 안이지만, 확인할 때까지 알림을 남깁니다.'}`
}
const reachText = (s: Sensor, { reach }: Judgement, now: number) =>
  reach &&
  (reach.passed
    ? `최근 추세대로라면 ${LIMITS[reach.limit]}(${s[reach.limit]}${s.unit})에 이미 닿았을 수 있습니다. 새 측정값을 확인하세요.`
    : `최근 추세가 그대로 이어지면 ${roughly(reach.at, now)} ${LIMITS[reach.limit]}(${s[reach.limit]}${s.unit})에 닿습니다.`)

/** 왜 이렇게 판단했는지 사람이 확인할 수 있게 적는다. */
export function explain(s: Sensor, j: Judgement, now: number): string {
  if (j.waiting && !j.kept) return '알림을 처리한 뒤 새 측정값이 없습니다.'
  if (!j.last) return '측정값이 없습니다. CSV 파일로 넣으세요.'
  const few = j.level === 'unknown' && !j.stale,
    alert = j.level === 'alarm' || j.level === 'warn'
  return [
    alert && alertText(s, j),
    j.spikes > 0 && `기준을 넘은 값이 ${j.spikes}개 있습니다. 알릴 만큼 자주 나오지는 않았습니다.`,
    j.level === 'ok' && '정한 기준 안에 있습니다. 설비에 문제가 없다는 뜻은 아닙니다.',
    reachText(s, j, now),
    j.stale && `마지막 측정(${formatT(j.last.t)}) 뒤로 새 값이 없습니다.`,
    few && '측정값이 3개보다 적어 판단하지 않습니다.',
    !few && !alert && !j.trendChecked && '값이 10개보다 적어 추세는 보지 않았습니다.',
  ]
    .filter(Boolean)
    .join(' ')
}
