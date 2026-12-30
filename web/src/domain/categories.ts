import { z } from 'zod'
import { valuesOf } from './reading'
import type { DrawingRecord } from './types'

/** 정리용 분류. 중량 계산에 쓰는 부품 종류(partKinds)와 달리 회사에서 쓰는 이름으로 고칠 수 있다. */
export interface Category {
  readonly id: string
  readonly name: string
  /** 품명 끝에 있으면 이 분류로 제안하는 낱말 */ readonly words: readonly string[]
}
/** 도면에 사람이 정한 분류. name은 정할 때의 품명이다 */
export interface Classified {
  readonly id: string
  readonly name: string
  readonly at: string
}

const MAX_CATEGORIES = 100,
  MAX_WORDS = 30,
  MAX_LENGTH = 30
const text = z.string().trim().min(1).max(MAX_LENGTH)
/** 정규식에 넣으므로 글자·숫자·띄어쓰기·붙임표만 받는다. 백업 파일로 들어온 낱말도 같다. */
const WORD = /^[A-Z가-힣][A-Z0-9가-힣 -]*$/
export const categorySchema = z.object({
  id: z.string().min(1).max(100),
  name: text,
  words: z.array(text.regex(WORD)).max(MAX_WORDS).readonly(),
})
const noRepeat = (list: readonly string[]) => new Set(list).size === list.length
const isUnique = (list: readonly Category[]) =>
  noRepeat(list.map(c => c.id)) && noRepeat(list.map(c => c.name)) && noRepeat(list.flatMap(c => c.words))
export const categoriesSchema = z
  .array(categorySchema)
  .max(MAX_CATEGORIES)
  .refine(isUnique, '분류가 겹칩니다')
  .readonly()

/** 깨진 자료에서 읽을 수 있는 분류를 살린다. 낱말이 잘못됐으면 낱말만 빼, 도면에 정해 둔 분류를 잃지 않게 한다. */
export function salvageCategories(value: unknown): readonly Category[] | null {
  const raw = z.array(z.unknown()).catch([]).parse(value),
    shape = categorySchema.extend({ words: z.array(z.unknown()).catch([]) }),
    word = categorySchema.shape.words.unwrap().element
  const kept = raw
    .reduce<readonly Category[]>((list, one) => {
      const read = shape.safeParse(one)
      if (!read.success || list.some(c => c.id === read.data.id || c.name === read.data.name)) return list
      const words = [
        ...new Set(
          read.data.words.flatMap(w => {
            const r = word.safeParse(w)
            return r.success && !list.some(c => c.words.includes(r.data)) ? [r.data] : []
          }),
        ),
      ]
      return [...list, { ...read.data, words: words.slice(0, MAX_WORDS) }]
    }, [])
    .slice(0, MAX_CATEGORIES)
  return kept.length > 0 ? kept : null
}

const make = (id: string, name: string, words: string): Category => ({ id, name, words: words.split(' ') })
export const DEFAULT_CATEGORIES: readonly Category[] = [
  make('flange', '플랜지·허브', '플랜지 허브 FLANGE HUB'),
  make('cover', '커버·캡', '커버 덮개 뚜껑 캡 COVER CAP LID'),
  make('shaft', '축·핀', '축 샤프트 스핀들 핀 롤러 로드 SHAFT SPINDLE PIN ROLLER ROD'),
  make('coupling', '관 이음·커플링', '커플링 이음 이음쇠 니플 엘보 소켓 COUPLING FITTING NIPPLE ELBOW SOCKET'),
  make('ring', '링·와셔', '링 와셔 원판 스페이서 부시 부싱 RING WASHER SPACER BUSH BUSHING'),
  make('plate', '판재·베이스', '판 플레이트 베이스 PLATE BASE'),
  make('bracket', '브래킷·지지대', '브래킷 브라켓 지지대 받침대 서포트 스탠드 BRACKET SUPPORT STAND'),
  make('housing', '하우징·몸체', '하우징 케이스 몸체 몸통 바디 HOUSING CASE CASING BODY'),
  make('gear', '기어·풀리', '기어 치차 풀리 스프로킷 GEAR PULLEY SPROCKET'),
  make('fastener', '볼트·너트', '볼트 너트 나사 스크류 BOLT NUT SCREW STUD'),
  make('bearing', '베어링', '베어링 BEARING'),
  make('spring', '스프링', '스프링 용수철 SPRING'),
  make('assembly', '조립도', '조립도 조립체 조립 어셈블리 ASSEMBLY ASSY'),
]

const tidy = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ')
/** opened: 고치기 시작할 때의 분류. 그 사이 다른 곳에서 바뀌었으면 덮지 않는다. */
export function saveCategory(all: readonly Category[], input: Category, opened?: Category): readonly Category[] {
  if (opened && JSON.stringify(all.find(c => c.id === opened.id)) !== JSON.stringify(opened))
    throw new Error('고치는 사이 다른 곳에서 이 분류가 바뀌었습니다. 취소하고 새 내용을 확인한 뒤 다시 고치세요.')
  const name = tidy(input.name),
    words = [...new Set(input.words.map(w => tidy(w).toUpperCase()).filter(Boolean))],
    others = all.filter(c => c.id !== input.id)
  if (!name || name.length > MAX_LENGTH) throw new Error(`분류 이름을 ${MAX_LENGTH}자 이내로 적으세요.`)
  if (others.some(c => c.name === name)) throw new Error(`'${name}' 분류가 이미 있습니다.`)
  const odd = words.find(w => w.length > MAX_LENGTH || !WORD.test(w))
  if (odd) throw new Error(`낱말 '${odd}'은 쓸 수 없습니다. 한글이나 영문으로 시작해 ${MAX_LENGTH}자 이내로 적으세요.`)
  if (words.length > MAX_WORDS) throw new Error(`낱말은 ${MAX_WORDS}개까지 적을 수 있습니다.`)
  for (const w of words) {
    const owner = others.find(c => c.words.includes(w))
    if (owner) throw new Error(`낱말 '${w}'은 이미 '${owner.name}'에서 쓰고 있습니다.`)
  }
  if (others.length === all.length && all.length >= MAX_CATEGORIES)
    throw new Error(`분류는 ${MAX_CATEGORIES}개까지 만들 수 있습니다.`)
  const next = { id: input.id, name, words }
  return others.length === all.length ? [...all, next] : all.map(c => (c.id === input.id ? next : c))
}
export function removeCategory(
  all: readonly Category[],
  id: string,
  records: readonly DrawingRecord[],
): readonly Category[] {
  const used = records.filter(r => r.category?.id === id).length
  if (used > 0) throw new Error(`이 분류를 쓰는 도면이 ${used}장 있어 지울 수 없습니다. 다른 분류로 바꾼 뒤 지우세요.`)
  return all.filter(c => c.id !== id)
}

const squeeze = (s: string) => s.replace(/\s+/g, '')
/** 비교할 때 쓰는 품명. 띄어쓰기와 대소문자, 적힌 순서의 차이는 보지 않는다. */
export const nameKey = (r: DrawingRecord): string =>
  r.reading
    ? [
        ...new Set(
          valuesOf(r.reading, 'name')
            .map(n => squeeze(n.normalize('NFC').toUpperCase()))
            .filter(Boolean),
        ),
      ]
        .sort()
        .join(' / ')
    : ''
/** 분류한 뒤 품명이 바뀌었는지. 품명을 읽기 전에 정했거나 다시 읽는 동안에는 묻지 않는다. */
export const isRenamed = (r: DrawingRecord): boolean =>
  !!r.category?.name && r.reading?.status === 'done' && squeeze(r.category.name) !== nameKey(r)

/** seen, seenName: 화면에서 본 분류와 품명(nameKey), to: 정할 분류(null이면 푼다) */
export interface Change {
  readonly id: string
  readonly seen: string | null
  readonly seenName: string
  readonly to: string | null
}
export function classify(
  r: DrawingRecord,
  { seen, seenName, to }: Change,
  all: readonly Category[],
  at: string,
): DrawingRecord {
  if ((r.category?.id ?? null) !== seen)
    throw new Error(`${r.name}: 다른 곳에서 분류가 바뀌었습니다. 새 분류를 확인한 뒤 다시 정하세요.`)
  if (nameKey(r) !== seenName)
    throw new Error(`${r.name}: 보는 사이 품명이 바뀌었습니다. 품명을 확인한 뒤 다시 정하세요.`)
  const name = (id: string | null) => all.find(c => c.id === id)?.name,
    next = name(to),
    before = seen === null ? undefined : (name(seen) ?? '지워진 분류')
  if (to !== null && !next) throw new Error('고른 분류가 지워졌습니다. 분류 목록을 확인하세요.')
  const said =
    to === null
      ? `분류 해제: ${before ?? '없음'}`
      : before === undefined
        ? `분류 정함: ${next}`
        : seen === to
          ? `분류 그대로 유지: ${next}`
          : `분류 바꿈: ${before} → ${next}`
  return {
    ...r,
    category: to === null ? undefined : { id: to, name: nameKey(r), at },
    history: [...r.history, { at, text: said }],
  }
}
