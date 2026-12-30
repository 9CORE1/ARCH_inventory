import { isRenamed, nameKey, type Category } from '../domain/categories'
import { valuesOf } from '../domain/reading'
import type { DrawingRecord } from '../domain/types'
import { partOf, type Parts } from '../identity/groups'

/** 제안일 뿐이며 사람이 정한다. to가 null이면 basis는 제안하지 못한 이유다. */
export interface Suggestion {
  readonly to: string | null
  readonly basis: string
}
interface Found {
  readonly category: Category
  readonly word: string
}
interface Pattern {
  readonly category: Category | null
  readonly word: string
  readonly test: RegExp
}

/** 끝 글자만 우연히 같은 말. 컨트롤러는 롤러가 아니고 압축은 축이 아니다. 사용자가 같은 낱말을 등록하면 그쪽을 따른다. */
const LOOKALIKES = [
  '컨트롤러',
  '압축',
  '신축',
  '건축',
  '쿨링',
  '실링',
  '씰링',
  '필링',
  '기판',
  '방열핀',
  '베어링',
  '커플링',
  '스프링',
]
/** 한글 낱말은 말의 끝에 있을 때만 본다. '구동축'은 축이지만 '압축기'는 축이 아니다. 영문은 낱말 전체가 같아야 한다. */
const patternOf = (word: string) =>
  new RegExp(
    `${/^[A-Z]/.test(word) ? '(?<![A-Z])' : ''}${word}${/[A-Z]$/.test(word) ? '(?:E?S)?(?![A-Z])' : /[가-힣]$/.test(word) ? '(?![가-힣])' : ''}`,
    'g',
  )
const cache = new WeakMap<readonly Category[], readonly Pattern[]>()
function patternsOf(all: readonly Category[]): readonly Pattern[] {
  const known = cache.get(all)
  if (known) return known
  const own = all.flatMap(category => category.words.map(word => ({ category, word }))),
    used = new Set(own.map(o => o.word))
  const made = [...own, ...LOOKALIKES.filter(w => !used.has(w)).map(word => ({ category: null, word }))].map(o => ({
    ...o,
    test: patternOf(o.word),
  }))
  cache.set(all, made)
  return made
}

/** 물품 이름 뒤에 붙어도 뜻이 바뀌지 않는 말: 번호, 한 글자 영문, 상·하 */
const isSuffix = (word: string) => /^(?:[A-Z]|NO|REV|LH|RH|[상하좌우호번형])$/.test(word)
/** 가장 뒤에 있는 낱말이 물품을 가리킨다. BASE SHAFT는 축이다. 같은 자리면 긴 낱말을 따른다(스프링 > 링). 뒤에 모르는 말이 남으면 다른 물품일 수 있다(SHAFT SEAL). */
function lastWord(name: string, all: readonly Category[]): Found | null {
  const hits = patternsOf(all).flatMap(p =>
      [...name.matchAll(p.test)].map(m => ({ ...p, end: m.index + m[0].length })),
    ),
    last = hits.sort((a, b) => b.end - a.end || b.word.length - a.word.length)[0]
  return last?.category && (name.slice(last.end).match(/[A-Z]+|[가-힣]+/g) ?? []).every(isSuffix)
    ? { category: last.category, word: last.word }
    : null
}
/** 'COVER, BEARING', 'BRACKET FOR SHAFT', '플랜지(볼트 포함)'은 앞쪽이 물품 이름이다. */
export function findWord(name: string, all: readonly Category[]): Found | null {
  const whole = name
      .normalize('NFKC')
      .toUpperCase()
      .replace(/、/g, ',')
      .replace(/ASS['’`´]Y/g, 'ASSY')
      .replace(/\s+/g, ' ')
      .replace(/^ ?\([^)]*\)/, ''),
    head = whole.split(/[,(]|\bW\/|\b(?:FOR|OF|WITH)\b/)[0]!
  // 표제란에서는 '플 랜 지'처럼 글자를 벌려 적기도 한다.
  const joined = head.replace(/(?<![가-힣])[가-힣](?: [가-힣](?![가-힣]))+/g, s => s.replace(/ /g, ''))
  return lastWord(joined, all) ?? lastWord(head, all)
}

const isUsable = (r: DrawingRecord, ids: ReadonlySet<string>) =>
  r.category !== undefined && ids.has(r.category.id) && !isRenamed(r)
/** 사람이 분류한 도면들을 근거로 삼는다. 서로 다르면 어느 쪽이 맞는지 정하지 않는다. */
function follow(done: readonly DrawingRecord[], what: string): Suggestion | null {
  if (done.length === 0) return null
  const ids = new Set(done.map(r => r.category!.id))
  return ids.size > 1
    ? { to: null, basis: `${what} 도면이 서로 다른 분류에 있음` }
    : { to: [...ids][0]!, basis: `${what} 도면 ${done.length}장이 이 분류에 있음` }
}
function byWord(r: DrawingRecord, all: readonly Category[]): Suggestion {
  if (!r.reading) return { to: null, basis: '아직 판독하지 않음' }
  if (all.length === 0) return { to: null, basis: '분류 목록이 비어 있음. 분류를 먼저 만드세요' }
  const names = [...new Set(valuesOf(r.reading, 'name'))]
  if (names.length === 0) return { to: null, basis: '품명을 찾지 못함' }
  const found = names.map(n => findWord(n, all)),
    first = found.find(f => f !== null)
  if (!first) return { to: null, basis: '품명의 끝말로 분류를 알 수 없음' }
  return found.some(f => f && f.category.id !== first.category.id)
    ? { to: null, basis: '품명들이 서로 다른 분류를 가리킴' }
    : { to: first.category.id, basis: `품명의 '${first.word}'` }
}

/** 동일품 → 같은 품명 → 품명 속 낱말 순서로 근거를 찾는다. */
export function suggestAll(
  records: readonly DrawingRecord[],
  all: readonly Category[],
  parts: Parts,
): ReadonlyMap<string, Suggestion> {
  const ids = new Set(all.map(c => c.id)),
    usable = records.filter(r => isUsable(r, ids)),
    hashes = new Set(usable.map(r => r.sha256)),
    keys = new Map(records.map(r => [r.id, nameKey(r)])),
    byName = usable.reduce<ReadonlyMap<string, readonly DrawingRecord[]>>((m, r) => {
      const key = keys.get(r.id)!
      return m.has(key) ? m : new Map([...m, [key, usable.filter(x => keys.get(x.id) === key)]])
    }, new Map())
  return new Map(
    records.map(r => {
      const others = (list: readonly DrawingRecord[]) => list.filter(x => x.sha256 !== r.sha256),
        key = keys.get(r.id)!,
        members = partOf(parts, r)?.members.filter(m => hashes.has(m.sha256)) ?? []
      return [
        r.id,
        follow(others(members), '동일품으로 판정한') ??
          (key ? follow(others(byName.get(key) ?? []), '같은 품명의') : null) ??
          byWord(r, all),
      ] as const
    }),
  )
}
