import { describe, expect, it } from 'vitest'
import { catalogCsv } from '../../src/catalog/csv'
import { materialOf, sizeOf } from '../../src/catalog/facts'
import { buildRows, groupRows, searchRows, waitingRows } from '../../src/catalog/rows'
import { findWord } from '../../src/catalog/suggest'
import {
  classify,
  DEFAULT_CATEGORIES,
  isRenamed,
  nameKey,
  removeCategory,
  saveCategory,
  type Category,
} from '../../src/domain/categories'
import { DEFAULT_SETTINGS, fillMissing, parseSettings, salvage } from '../../src/domain/settings'
import { parseFeature } from '../../src/domain/features'
import { parseRecord } from '../../src/domain/schema'
import type { DrawingRecord } from '../../src/domain/types'
import { after, buildParts, context, drawing, type V } from './identityFixtures'

const at = '2026-12-29T09:00:00.000Z',
  cats = DEFAULT_CATEGORIES
const named = (id: string, name: string | null, o: Partial<DrawingRecord> = {}, extra: readonly V[] = []) =>
  drawing(id, 'M20x1.5', [...(name === null ? [] : [['name', name] as const]), ...extra], o)
const put = (r: DrawingRecord, to: string | null) =>
  classify(r, { id: r.id, seen: r.category?.id ?? null, seenName: nameKey(r), to }, cats, at)
const rowsOf = (all: readonly DrawingRecord[], parts = buildParts(all, []), categories: readonly Category[] = cats) =>
  buildRows(all, { categories, parts, evaluations: context(all).evaluations })
const row = (all: readonly DrawingRecord[], id = all[0]!.id) => rowsOf(all).find(r => r.record.id === id)!

describe('품명으로 분류 제안', () => {
  it.each([
    ['플랜지 허브', 'flange'],
    ['베어링 커버', 'cover'],
    ['구동축', 'shaft'],
    ['배관 커플링', 'coupling'],
    ['고정 브래킷', 'bracket'],
    ['센서 플레이트', 'plate'],
    ['스페이서 링', 'ring'],
    ['모터 베이스', 'plate'],
    ['BASE SHAFT', 'shaft'],
    ['SHAFT BRACKET', 'bracket'],
    ['COVER, BEARING', 'cover'],
    ['BRACKET FOR SHAFT', 'bracket'],
    ['Bushings', 'ring'],
    ['SHAFT-1', 'shaft'],
    ['축(상)', 'shaft'],
    ['압축 스프링', 'spring'],
    ['원판', 'ring'],
    ['상판', 'plate'],
    ['깊은 홈 베어링', 'bearing'],
    ['플 랜 지', 'flange'],
    ['PUMP ASSY', 'assembly'],
    ['육각 볼트', 'fastener'],
    ['헬리컬 기어', 'gear'],
  ])('%s → %s', (name, want) => expect(row([named('a', name)]).suggestion.to).toBe(want))
  it.each(['오일 실', '압축기', 'SPINNER', 'PINION', '축소 모형', 'A-1007'])(
    '낱말이 이름 끝에 없으면 제안하지 않는다: %s',
    name => expect(row([named('a', name)]).suggestion).toMatchObject({ to: null }),
  )
  it('어느 낱말을 보았는지 근거를 남긴다', () => {
    expect(row([named('a', '펌프 커버')]).suggestion.basis).toContain("'커버'")
    expect(row([named('a', null)]).suggestion.basis).toContain('품명')
  })
  it('한 도면의 품명들이 서로 다른 분류를 가리키면 제안하지 않는다', () => {
    expect(row([named('a', '커버', {}, [['name', 'SHAFT']])]).suggestion.to).toBeNull()
    expect(row([named('a', '커버', {}, [['name', 'COVER']])]).suggestion.to).toBe('cover')
  })
  it('제외한 품명은 쓰지 않는다', () =>
    expect(row([named('a', null, {}, [['name', '커버', 'ignored']])]).suggestion.to).toBeNull())
  it('같은 자리에서는 더 긴 낱말이 이긴다', () =>
    expect(findWord('스프링', cats)).toMatchObject({ category: { id: 'spring' }, word: '스프링' }))
})

describe('사람이 정한 분류를 근거로 쓴다', () => {
  it('같은 품명을 사람이 분류했으면 낱말보다 먼저 따른다', () => {
    const done = put(named('b', 'PLATE  cover'), 'plate'),
      r = row([named('a', 'Plate Cover'), done])
    expect(r.suggestion).toMatchObject({ to: 'plate' })
    expect(r.suggestion.basis).toContain('같은 품명')
  })
  it('같은 품명이 여러 분류에 있으면 제안하지 않는다', () =>
    expect(
      row([named('a', '커버'), put(named('b', '커버'), 'plate'), put(named('c', '커버'), 'cover')]).suggestion,
    ).toMatchObject({ to: null, basis: expect.stringContaining('서로 다른') }))
  it('동일품으로 묶인 도면의 분류를 가장 먼저 따르고, 다르게 분류한 동일품은 알린다', () => {
    const a = named('a', '커버'),
      b = put(named('b', '커버'), 'housing'),
      all = [a, b],
      parts = buildParts(all, after(all, [a, b, 'same']))
    expect(rowsOf(all, parts)[0]!.suggestion).toMatchObject({ to: 'housing', basis: expect.stringContaining('동일품') })
    const other = [put(a, 'cover'), b]
    expect(rowsOf(other, buildParts(other, after(other, [a, b, 'same']))).map(r => r.warnings.length)).toEqual([1, 1])
  })
  it('분류한 뒤 품명이 바뀌면 알리고, 그 도면은 다른 도면의 근거로 쓰지 않는다', () => {
    const done = put(named('b', '커버'), 'housing'),
      changed = { ...named('b', '구동축'), category: done.category }
    expect(row([changed]).warnings).toEqual([expect.stringContaining('품명이 바뀜')])
    expect(row([named('a', '구동축'), changed], 'a').suggestion.to).toBe('shaft')
    expect(row([done]).warnings).toEqual([])
    expect(row([{ ...named('b', '커버'), category: put(named('b', null), 'housing').category }]).warnings).toEqual([])
  })
})

describe('분류 저장', () => {
  it('정하고 바꾸고 풀며 이력에 남긴다', () => {
    const one = put(named('a', '커버'), 'cover'),
      two = put(one, 'plate'),
      none = put(two, null)
    expect(one.category).toEqual({ id: 'cover', name: '커버', at })
    expect(two.history.at(-1)!.text).toBe('분류 바꿈: 커버·캡 → 판재·베이스')
    expect(none.category).toBeUndefined()
    expect(none.history).toHaveLength(3)
    expect(parseRecord(JSON.parse(JSON.stringify(two)))).toEqual(two)
  })
  it('보던 사이 바뀌었거나 없는 분류면 거절한다', () => {
    const r = put(named('a', '커버'), 'cover')
    expect(() => classify(r, { id: 'a', seen: null, seenName: '커버', to: 'plate' }, cats, at)).toThrow('다른 곳')
    expect(() => classify(r, { id: 'a', seen: 'cover', seenName: '커버', to: '없음' }, cats, at)).toThrow('분류')
  })
  it('지운 분류가 남아 있는 도면은 분류 필요로 본다', () => {
    const r = put(named('a', '커버'), 'cover')
    expect(
      rowsOf(
        [r],
        undefined,
        cats.filter(c => c.id !== 'cover'),
      )[0]!.category,
    ).toBeNull()
    expect(put({ ...r, category: { ...r.category!, id: '지워짐' } }, 'cover').category!.id).toBe('cover')
  })
})

describe('분류 목록 고치기', () => {
  it('더하고 고친다. 낱말은 정리해 저장한다', () => {
    const next = saveCategory(cats, { id: 'x', name: ' 실·패킹 ', words: ['오일 실', ' seal ', 'SEAL', ''] })
    expect(next.at(-1)).toEqual({ id: 'x', name: '실·패킹', words: ['오일 실', 'SEAL'] })
    expect(findWord('OIL SEAL', next)?.category.id).toBe('x')
    expect(saveCategory(next, { id: 'x', name: '씰', words: [] })).toHaveLength(next.length)
    expect(cats).toBe(DEFAULT_CATEGORIES)
  })
  it.each([
    [{ id: 'x', name: ' ', words: [] }, '이름'],
    [{ id: 'x', name: '커버·캡', words: [] }, '이미'],
    [{ id: 'x', name: '새것', words: ['cover'] }, '커버·캡'],
    [{ id: 'x', name: '새것', words: ['123'] }, '낱말'],
  ])('잘못된 값은 거절한다 %#', (c, why) => expect(() => saveCategory(cats, c)).toThrow(why))
  it('쓰고 있는 분류는 지울 수 없다', () => {
    const used = [put(named('a', '커버'), 'cover')]
    expect(() => removeCategory(cats, 'cover', used)).toThrow('1장')
    expect(removeCategory(cats, 'gear', used)).toHaveLength(cats.length - 1)
  })
  it('이전 설정·백업에는 기본 분류나 지금 분류를 쓰고, 일부가 깨져도 나머지를 살린다', () => {
    const { categories: _c, ...old } = DEFAULT_SETTINGS,
      mine = [{ id: 'x', name: '내 분류', words: [] }]
    expect(parseSettings(old).categories).toEqual(cats)
    expect(fillMissing(old, { ...DEFAULT_SETTINGS, categories: mine }).categories).toEqual(mine)
    expect(salvage({ ...DEFAULT_SETTINGS, minDpi: -1, categories: [...mine, { id: 3 }, ...mine] }).categories).toEqual(
      mine,
    )
    expect(parseSettings({ ...DEFAULT_SETTINGS, categories: [] }).categories).toEqual([])
    expect(() => parseSettings({ ...DEFAULT_SETTINGS, categories: [...mine, ...mine] })).toThrow()
    expect(() => parseSettings({ ...DEFAULT_SETTINGS, categories: [{ id: 'x', name: '가', words: ['(A'] }] })).toThrow()
  })
})

const only = (...vs: readonly V[]) => {
  const r = named('a', null)
  return {
    ...r,
    reading: {
      ...r.reading!,
      items: vs.map(([kind, text, status = 'confirmed'], i) => ({
        ...r.reading!.items[0]!,
        id: `t${i}`,
        kind,
        text,
        status,
      })),
    },
  }
}
describe('재질과 크기는 확정한 값으로만 나눈다', () => {
  it.each([
    ['S45C', '탄소강'],
    ['SM45C', '탄소강'],
    ['SS400', '탄소강'],
    ['SCM440', '합금강'],
    ['STS304', '스테인리스강'],
    ['SUS316L', '스테인리스강'],
    ['GC250', '주철'],
    ['FCD450', '주철'],
    ['A6061-T6', '알루미늄'],
    ['AL6061', '알루미늄'],
    ['C3604', '구리 합금'],
    ['MC NYLON', '그 밖의 재질'],
  ])('%s → %s', (text, want) => expect(materialOf(only(['material', text])).group).toBe(want))
  it('확정하지 않았거나 서로 다르거나 없으면 재질을 단정하지 않는다', () => {
    expect(materialOf(only(['material', 'S45C', 'pending']))).toEqual({
      group: '재질 확인 필요',
      text: 'S45C (확인 안 함)',
    })
    expect(materialOf(only(['material', 'S45C'], ['material', 'SUS304'])).group).toBe('재질 여러 개')
    expect(materialOf(only(['material', 'S45C 또는 SUS304'])).group).toBe('재질 여러 개')
    expect(materialOf(only()).group).toBe('재질 없음')
  })
  it('가장 큰 치수로 크기를 나눈다. 반지름·각도·PCD는 뺀다', () => {
    const mm: V = ['unit', 'mm']
    expect(
      sizeOf(
        only(
          mm,
          ['dimension', 'Ø120'],
          ['dimension', '80'],
          ['dimension', 'R500'],
          ['dimension', '300°'],
          ['dimension', 'PCD 900'],
        ),
      ),
    ).toMatchObject({ mm: 120, group: '100~300 mm' })
    expect(sizeOf(only(mm, ['dimension', '50x400'])).mm).toBe(400)
    expect(sizeOf(only(mm, ['dimension', '100'])).group).toBe('50~100 mm')
    expect(sizeOf(only(mm, ['dimension', '1000.5'])).group).toBe('1000 mm 초과')
  })
  it('확정하지 않은 치수가 있거나 단위가 mm가 아니면 크기를 말하지 않는다', () => {
    expect(sizeOf(only(['unit', 'mm'], ['dimension', '80'], ['dimension', '0120', 'pending']))).toEqual({
      mm: null,
      group: '치수 확인 필요',
    })
    expect(sizeOf(only(['dimension', '80'])).mm).toBeNull()
    expect(sizeOf(only(['unit', 'inch'], ['dimension', '80'])).group).toBe('단위 확인 필요')
    expect(sizeOf(only(['unit', 'mm'])).group).toBe('치수 없음')
  })
})

describe('정리 목록', () => {
  it('도면 1000장도 바로 정리한다', () => {
    const many = Array.from({ length: 1000 }, (_, i) => {
        const r = named(`n${i}`, `${['펌프 커버', '구동축', '고정 브래킷'][i % 3]} ${i % 200}`)
        return i % 2 ? put(r, 'cover') : r
      }),
      input = { categories: cats, parts: buildParts([], []), evaluations: context(many).evaluations }
    const times = [1, 2, 3].map(() => {
      const t = performance.now()
      expect(buildRows(many, input)).toHaveLength(1000)
      return performance.now() - t
    })
    expect(Math.min(...times)).toBeLessThan(1000)
  })
  const all = [put(named('a', '펌프 커버'), 'cover'), named('b', '구동축'), named('c', null)],
    rows = rowsOf(all)
  it('분류·재질·크기로 묶고 분류하지 않은 도면은 마지막에 둔다', () => {
    expect(groupRows(rows, 'category', cats).map(g => [g.title, g.rows.length])).toEqual([
      ['커버·캡', 1],
      ['분류 필요', 2],
    ])
    expect(groupRows(rows, 'material', cats).map(g => g.title)).toEqual(['탄소강'])
    expect(groupRows(rows, 'size', cats).map(g => g.title)).toEqual(['100~300 mm'])
  })
  it('파일명·도번·품명·재질·분류를 한꺼번에 찾는다', () => {
    expect(searchRows(rows, 'no-a 커버').map(r => r.record.id)).toEqual(['a'])
    expect(searchRows(rows, 's45c')).toHaveLength(3)
    expect(searchRows(rows, ' ')).toHaveLength(3)
    expect(searchRows(rows, '없는 값')).toEqual([])
  })
  it('같은 파일을 두 번 등록한 것은 한 번만 센다', () =>
    expect(
      rowsOf([all[0]!, { ...all[0]!, id: 'z', addedAt: '2026-12-30T00:00:00.000Z', category: undefined }]).map(
        r => r.record.id,
      ),
    ).toEqual(['a']))
  it('판독 전 도면도 목록에 나온다', () =>
    expect(row([{ ...named('a', null), reading: undefined }]).suggestion).toEqual({
      to: null,
      basis: '아직 판독하지 않음',
    }))
  it('CSV는 제안과 확정을 구분하고 수식을 막는다', () => {
    const csv = catalogCsv(rowsOf([all[0]!, { ...all[1]!, name: '=cmd.pdf' }])),
      lines = csv.split('\r\n')
    expect(lines).toHaveLength(3)
    expect(lines[1]).toContain('"커버·캡","확정"')
    expect(lines[2]).toContain('"\'=cmd.pdf"')
    expect(lines[2]).toContain('"축·핀","제안(확정 안 함)"')
    expect(csv.startsWith('\uFEFF')).toBe(true)
  })
})

describe('리뷰에서 찾은 문제', () => {
  it('화면에서 본 품명과 달라졌으면 저장하지 않는다', () =>
    expect(() =>
      classify(named('a', '구동축'), { id: 'a', seen: null, seenName: '커버', to: 'cover' }, cats, at),
    ).toThrow('품명'))
  it.each([
    ['STS3', '합금강'],
    ['STS11', '합금강'],
    ['STS304', '스테인리스강'],
    ['SS304', '그 밖의 재질'],
    ['SS400', '탄소강'],
    ['ALLOY STEEL', '그 밖의 재질'],
    ['ALLOY 625', '그 밖의 재질'],
    ['ALUMINA', '그 밖의 재질'],
    ['ALUMINUM', '알루미늄'],
    ['AL', '알루미늄'],
    ['BS EN 10025', '그 밖의 재질'],
    ['S45C+SUS304', '재질 여러 개'],
    ['S45C & SUS304', '재질 여러 개'],
    ['S45C 및 SUS304', '재질 여러 개'],
    ['SKH51', '합금강'],
    ['SK3', '탄소강'],
    ['ADC12', '알루미늄'],
  ])('재질 %s → %s', (text, want) => expect(materialOf(only(['material', text])).group).toBe(want))
  it('공구강 STS3은 스테인리스 SUS3과 같은 재질이 아니다', () => {
    expect(parseFeature('material', 'STS3').core).toBe('STS3')
    expect(parseFeature('material', 'STS316L').core).toBe(parseFeature('material', 'SUS316L').core)
  })
  const mm: V = ['unit', 'mm'],
    size = (...texts: string[]) => sizeOf(only(mm, ...texts.map(t => ['dimension', t] as V)))
  it.each(['1,200', 'Ø1,200', '2,400 mm', '1.2m', 'L=1500', 'L1500', 'W1500'])(
    '풀지 못한 치수 %s가 있으면 가장 큰 치수를 말하지 않는다',
    t => expect(size('Ø120', t)).toEqual({ mm: null, group: '치수 확인 필요' }),
  )
  it.each([
    ['20x500x1200', 1200],
    ['SØ200', 200],
    ['Ø900(PCD)', 120],
    ['Ø900 PCD ±0.1', 120],
    ['360도', 120],
    ['360°', 120],
    ['4-R500', 120],
    ['R500', 120],
    ['C500', 120],
    ['200 ±0.1', 200],
    ['Ø130 H7', 130],
    ['M200x2', 120],
    ['(150)', 150],
    ['□140', 140],
  ] as const)('Ø120과 %s → %d', (t, want) => expect(size('Ø120', t).mm).toBe(want))
  it('치수가 아닌 값으로 읽힌 숫자가 확인 전이어도 크기를 말하지 않는다', () => {
    expect(sizeOf(only(mm, ['dimension', 'Ø120'], ['other', '1,200', 'pending'])).group).toBe('치수 확인 필요')
    expect(sizeOf(only(mm, ['dimension', 'Ø120'], ['other', '1,200'])).group).toBe('치수 확인 필요')
  })
  it.each([
    ["SHAFT ASS'Y", 'assembly'],
    ['SHAFT ASS’Y', 'assembly'],
    ['COVER (BEARING)', 'cover'],
    ['플랜지(볼트 포함)', 'flange'],
    ['COVER W/ BOLT', 'cover'],
    ['COVER，BEARING', 'cover'],
    ['(상) 커버', 'cover'],
    ['커버 A', 'cover'],
    ['커버 상', 'cover'],
    ['BASE PLATE #2', 'plate'],
    ['SHAFT NO.2', 'shaft'],
    ['구동축 1호', 'shaft'],
  ])('%s → %s', (name, want) => expect(row([named('a', name)]).suggestion.to).toBe(want))
  it.each([
    'SHAFT SEAL',
    'SHAFT KEY',
    '로드 셀',
    '축 압축기',
    '커버 가스켓',
    'BEARING PULLER',
    '기어 펌프',
    '모터 컨트롤러',
    '공기압축',
    '에어 신축',
    '쿨링',
    '오일 실링',
    '회로기판',
  ])('끝 낱말을 모르거나 우연히 겹치면 제안하지 않는다: %s', name =>
    expect(row([named('a', name)]).suggestion.to).toBeNull(),
  )
  it('베어링 분류를 지워도 베어링을 링으로 보지 않는다', () =>
    expect(
      findWord(
        '베어링',
        cats.filter(c => c.id !== 'bearing'),
      ),
    ).toBeNull())
  it('띄어 쓴 낱말과 벌려 쓴 품명을 모두 찾는다', () => {
    const mine = saveCategory(cats, { id: 'x', name: '키', words: ['축 키', '오일 실'] })
    expect(findWord('축 키', mine)?.category.id).toBe('x')
    expect(findWord('오일  실', mine)?.category.id).toBe('x')
    expect(findWord('구 동 축', mine)?.category.id).toBe('shaft')
  })
  it('품명 비교는 띄어쓰기를 보지 않고, 다시 판독하는 동안은 바뀐 것으로 보지 않는다', () => {
    expect(nameKey(named('a', '구동 축'))).toBe(nameKey(named('b', '구동축')))
    expect(isRenamed({ ...put(named('a', '커버'), 'cover'), reading: undefined })).toBe(false)
  })
  it('깨진 낱말만 빼고 분류는 살린다. 겹친 낱말은 먼저 나온 분류에만 남긴다', () => {
    expect(
      salvage({
        ...DEFAULT_SETTINGS,
        categories: [
          { id: 'm', name: '내 것', words: ['OK', 'bad.', 3] },
          { id: 'n', name: '둘째', words: ['OK', 'SEAL'] },
        ],
      }).categories,
    ).toEqual([
      { id: 'm', name: '내 것', words: ['OK'] },
      { id: 'n', name: '둘째', words: ['SEAL'] },
    ])
    expect(() =>
      parseSettings({
        ...DEFAULT_SETTINGS,
        categories: [
          { id: 'm', name: '가', words: ['SEAL'] },
          { id: 'n', name: '나', words: ['SEAL'] },
        ],
      }),
    ).toThrow()
  })
  it('고치는 사이 다른 곳에서 바뀐 분류는 덮지 않는다', () => {
    const opened = cats[0]!,
      now = saveCategory(cats, { ...opened, words: [...opened.words, 'SEAL'] })
    expect(() => saveCategory(now, { ...opened, name: '새 이름' }, opened)).toThrow('다른 곳')
    expect(() => saveCategory(now.slice(1), { ...opened, name: '새 이름' }, opened)).toThrow('다른 곳')
    expect(saveCategory(cats, { ...opened, name: '새 이름' }, opened)[0]!.name).toBe('새 이름')
  })
  it('제안할 수 있는 도면을 먼저 보여 준다', () =>
    expect(
      waitingRows(rowsOf([named('a', null), named('b', '커버'), put(named('c', '커버'), 'cover')])).map(
        r => r.record.id,
      ),
    ).toEqual(['b', 'a']))
  it('분류가 하나도 없으면 먼저 만들라고 한다', () =>
    expect(rowsOf([named('a', '커버')], undefined, [])[0]!.suggestion).toEqual({
      to: null,
      basis: '분류 목록이 비어 있음. 분류를 먼저 만드세요',
    }))
})
