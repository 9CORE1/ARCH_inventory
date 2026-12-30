import type { Feature } from './features'
import type { Settings } from './settings'
import { COARSE } from './threads'

/** 사람이 "표기만 다르고 뜻은 같다"고 정한 규칙. 모든 도면에 적용된다. */
export type Rule = Settings['rules'][number]
/** 지금 쓰는 규칙의 이름표 */
export type Rules = ReadonlySet<string>
export const NO_RULES: Rules = new Set()
export interface Offer {
  readonly key: string
  readonly label: string
}

/** 뜻이 바뀌지 않고 생략되기도 하는 낱말. 리머·자리파기와 구멍의 탭은 가공이 달라지므로 넣지 않는다. */
const OPTIONAL_WORDS: Readonly<Record<'hole' | 'thread', Readonly<Record<string, string>>>> = {
  hole: { THRU: '관통(THRU)', DRILL: '드릴(DRILL)' },
  thread: { THRU: '관통(THRU)', TAP: '탭(TAP)' },
}
/** 낱말을 빼고 남은 조건이 피치나 공차일 때만 규칙을 쓴다. 깊이나 자리파기가 있으면 관통인지가 뜻을 바꾼다. */
const PLAIN = /^(?:THRU|DRILL|TAP|P[\d.]+|(?!DP$)[A-Za-z]{1,2}|[±+-]?[\d.]+)$/
const nameOf = (f: Feature) => `${f.core} ${f.detail}`.trim()

function wordOffer(kind: 'hole' | 'thread', a: Feature, b: Feature): Offer | null {
  const [short, long] = a.detail.length <= b.detail.length ? [a.detail, b.detail] : [b.detail, a.detail],
    extra = long.split(' ').filter(w => !short.split(' ').includes(w)),
    title = kind === 'hole' ? '구멍' : '나사'
  // 앞뒤 순서가 뜻을 바꾸므로, 짧은 쪽에 낱말만 덧붙은 경우로 한정한다.
  if (
    extra.length !== 1 ||
    long
      .split(' ')
      .filter(w => w !== extra[0])
      .join(' ') !== short
  )
    return null
  const word = OPTIONAL_WORDS[kind][extra[0]!]
  if (
    word &&
    short
      .split(' ')
      .filter(Boolean)
      .every(w => PLAIN.test(w))
  )
    return { key: `word|${kind}|${extra[0]!}`, label: `${title}에 ${word} 표기를 생략해도 같게 봄` }
  return kind === 'thread' && extra[0] === `P${COARSE[String(a.size)]}`
    ? { key: 'coarse', label: '나사 피치를 생략하면 보통나사로 봄(예: M20 = M20x2.5)' }
    : null
}

/** 이 차이를 표기 규칙으로 등록할 수 있는지. 숫자가 다른 치수·구멍·나사는 표기 차이가 아니므로 등록할 수 없다. */
export function offerFor(a: Feature | null, b: Feature | null): Offer | null {
  if (!a || !b || a.kind !== b.kind || nameOf(a) === nameOf(b)) return null
  if (a.kind === 'material') {
    const [x, y] = nameOf(a) < nameOf(b) ? [a, b] : [b, a]
    return { key: `material|${nameOf(x)}|${nameOf(y)}`, label: `재질 ${x.text} = ${y.text}` }
  }
  return (a.kind === 'hole' || a.kind === 'thread') && a.core === b.core ? wordOffer(a.kind, a, b) : null
}
/** 보통나사 규칙을 쓰면 생략한 피치를 채워 비교한다. 그래야 M20과 M20x1.5가 다르다는 것을 안다. */
export const withPitch = (f: Feature, rules: Rules): Feature => {
  const pitch = COARSE[String(f.size)]
  return f.kind !== 'thread' || !rules.has('coarse') || !pitch || /(?:^| )P[\d.]+/.test(f.detail)
    ? f
    : { ...f, detail: `P${pitch} ${f.detail}`.trim() }
}
export const activeRules = (s: Pick<Settings, 'rules'>): Rules =>
  new Set(s.rules.filter(r => r.approved).map(r => r.key))
/** 같은 규칙이 있으면 바꾸고 앞선 결정은 이력으로 남긴다. 쓰지 않기로 한 규칙도 지우지 않아, 다시 제안하지 않는다. */
export function withRule(s: Settings, rule: Omit<Rule, 'log'>): Settings {
  const old = s.rules.find(r => r.key === rule.key),
    log = old ? [...old.log, { reason: old.reason, at: old.at, approved: old.approved }] : []
  return { ...s, rules: [...s.rules.filter(r => r !== old), { ...rule, log }] }
}
