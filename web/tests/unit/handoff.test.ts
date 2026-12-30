import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decide } from '../../src/domain/decisions'
import { evaluateAll } from '../../src/domain/evaluate'
import { confirmItem } from '../../src/domain/reading'
import { DEFAULT_SETTINGS } from '../../src/domain/settings'
import type { DrawingRecord, ItemKind, ReadingItem } from '../../src/domain/types'
import { buildHandoff, handoffSchema } from '../../src/handoff/handoff'
import { safeName } from '../../src/handoff/names'
import { blockersOf, missingChoices } from '../../src/handoff/readiness'
import { reportHtml, valuesCsv } from '../../src/handoff/render'
import { numbersOf } from '../../src/handoff/numbers'
import { makeZip } from '../../src/handoff/zip'
import { record } from './fixtures'

type Value = readonly [ItemKind, string, ReadingItem['status']?]
const hash = (id: string) =>
  [...id]
    .map(c => c.charCodeAt(0).toString(16))
    .join('')
    .padEnd(64, '0')
const drawing = (id: string, values: readonly Value[], o: Partial<DrawingRecord> = {}): DrawingRecord =>
  record({
    id,
    name: `${id}.pdf`,
    sha256: hash(id),
    reading: {
      status: 'done',
      engine: 'e',
      readAt: 't',
      pages: [{ page: 1, rotation: 0 }],
      hidden: 0,
      emptyLabels: [],
      items: values.map(([kind, text, status = 'confirmed'], i) => ({
        id: `t${i}`,
        page: 1,
        kind,
        text,
        raw: `raw ${text}`,
        source: 'ocr',
        confidence: 0.9,
        bbox: [0.1, 0.2, 0.3, 0.4],
        turn: 0,
        corrected: false,
        incomplete: false,
        status,
      })),
    },
    ...o,
  })
const values = (no: string, hole = '6-Ø14'): readonly Value[] => [
  ['drawingNo', no],
  ['material', 'S45C'],
  ['unit', 'mm'],
  ['hole', hole],
  ['thread', 'M20x1.5'],
  ['dimension', 'Ø40 H7'],
  ['note', '모서리 C0.5'],
  ['other', '버릴 값', 'ignored'],
]
const a = drawing('a', values('X-1')),
  b = drawing('b', values('X-2', '6-Ø12')),
  at = '2026-12-29T05:00:00.000Z'
const blockers = (target: DrawingRecord, all: readonly DrawingRecord[]) =>
  blockersOf(target, all, evaluateAll(all, DEFAULT_SETTINGS)).map(x => x.code)
const make = (targets: readonly DrawingRecord[], all: readonly DrawingRecord[]) =>
  buildHandoff(targets, all, evaluateAll(all, DEFAULT_SETTINGS), at)

describe('내보낼 수 있는 조건', () => {
  it('의뢰 가능 도면은 비교 대상을 고르지 않아도 된다', () => expect(blockers(a, [a, b])).toEqual([]))
  it('값 확인이 덜 된 도면은 막는다', () => {
    const x = drawing('a', [...values('X-1'), ['dimension', '80', 'pending']])
    expect(blockers(x, [x])).toEqual(['NOT_READY'])
    expect(() => make([x], [x])).toThrow()
  })
  it('고른 비교 대상이 준비되지 않았으면 막는다', () => {
    const x = drawing('b', [...values('X-2'), ['dimension', '80', 'pending']]),
      t = decide(a, x, 'selected', at)
    expect(blockers(t, [t, x])).toEqual(['REFERENCE_NOT_READY'])
  })
  it('고른 뒤 값이 바뀌었거나 지워졌으면 막는다', () => {
    const t = decide(a, b, 'selected', at),
      changed = { ...b, reading: confirmItem(b.reading!, 't3', '6-Ø13', 'hole') }
    expect(blockers(t, [t, changed])).toEqual(['CHOICE_STALE'])
    expect(blockers(t, [t])).toEqual(['REFERENCE_MISSING'])
  })
  it('제외한 도면은 상관없다', () => {
    const t = decide(a, b, 'excluded', at)
    expect(blockers(t, [t])).toEqual([])
  })
})

describe('전달 자료 JSON', () => {
  const t = decide(a, b, 'selected', at),
    h = make([t], [t, b])
  it('형식 검사를 통과하고, 판정이 아님을 밝힌다', () => {
    expect(handoffSchema.parse(JSON.parse(JSON.stringify(h)))).toEqual(h)
    expect(h.notice).toContain('판정')
  })
  it('대상과 고른 비교 대상을 모두 담고 쌍으로 잇는다', () => {
    expect(h.drawings.map(d => [d.id, d.file.name])).toEqual([
      ['D001', 'a.pdf'],
      ['D002', 'b.pdf'],
    ])
    expect(h.pairs).toMatchObject([
      {
        target: 'D001',
        reference: 'D002',
        sameValues: 3,
        comparedValues: 4,
        criticalDifferences: [{ kind: 'hole', target: '6-Ø14', reference: '6-Ø12' }],
      },
    ])
  })
  it('값마다 원문·위치·확인 여부와 풀어 쓴 숫자를 담는다', () => {
    expect(h.drawings[0]!.features[0]).toEqual({
      kind: 'hole',
      value: '6-Ø14',
      readAs: 'raw 6-Ø14',
      source: 'ocr',
      confidence: 0.9,
      confirmed: true,
      page: 1,
      bbox: [0.1, 0.2, 0.3, 0.4],
      quantity: 6,
      prefix: 'Ø',
      nominal: 14,
      pitch: null,
      condition: null,
    })
    expect(h.drawings[0]!.features.slice(1)).toMatchObject([
      { kind: 'thread', quantity: null, prefix: 'M', nominal: 20, pitch: 1.5 },
      { kind: 'dimension', quantity: null, prefix: 'Ø', nominal: 40, condition: 'H7' },
    ])
  })
  it('단위와 도번은 표제란에, 제외한 값은 개수만', () =>
    expect(h.drawings[0]).toMatchObject({
      unit: 'mm',
      titleBlock: { drawingNo: [{ value: 'X-1' }], material: [{ value: 'S45C' }] },
      notes: [{ value: '모서리 C0.5' }],
      excludedItems: 1,
    }))
  it('풀어 쓸 수 없는 표기는 숫자를 지어내지 않는다', () =>
    expect(
      make(
        [drawing('a', [...values('X-1'), ['hole', '구멍 많음']])],
        [drawing('a', [...values('X-1'), ['hole', '구멍 많음']])],
      ).drawings[0]!.features.find(f => f.value === '구멍 많음'),
    ).toMatchObject({ quantity: null, nominal: null }))
  it('확인 처리한 이유를 함께 넘긴다', () => {
    const x = drawing(
      'a',
      values('X-1').filter(v => v[0] !== 'unit'),
      { acknowledged: [{ key: 'NO_UNIT:0', severity: 'fix', reason: '사내 표준 mm', at }] },
    )
    expect(make([x], [x]).drawings[0]).toMatchObject({
      unit: null,
      acknowledged: [{ code: 'NO_UNIT', reason: '사내 표준 mm' }],
    })
  })
  it('같은 비교 대상을 여러 도면이 골라도 한 번만 담는다', () => {
    const c = decide(drawing('c', values('X-3')), b, 'selected', at),
      out = make([t, c], [t, b, c])
    expect(out.drawings).toHaveLength(3)
    expect(out.pairs).toHaveLength(2)
  })
  it('내보낼 도면이 없으면 오류', () => expect(() => make([], [a])).toThrow())
})

describe('파일로 만들기', () => {
  it('파일명: 경로·금지 문자를 없애고 내용에 맞는 확장자를 붙인다', () => {
    expect([
      safeName('../a/b:c?.pdf', 'pdf'),
      safeName('도면 1.PDF', 'pdf'),
      safeName('x.exe', 'pdf'),
      safeName('사진.jpeg', 'jpg'),
      safeName('...', 'pdf'),
    ]).toEqual(['_a_b_c_.pdf', '도면 1.pdf', 'x.exe.pdf', '사진.jpg', '도면.pdf'])
    expect(safeName(`${'가'.repeat(300)}.pdf`, 'pdf').length).toBeLessThanOrEqual(84)
  })
  const evil = drawing(
      'a',
      [...values('=HYPERLINK("http://x")'), ['dimension', '"80"\n<img src=x onerror=alert(1)>']],
      { name: '<script>alert(1)</script>.pdf' },
    ),
    h = make([evil], [evil])
  it('보고서에 도면 글자가 코드로 실행되지 않고, 외부 연결을 막는다', () => {
    const html = reportHtml(h)
    expect(html).not.toMatch(/<script|<img/)
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain("default-src 'none'")
    expect(html).not.toMatch(/동일품|합격/)
  })
  it('CSV는 엑셀 수식으로 실행되지 않고, 따옴표와 줄바꿈을 지킨다', () => {
    const csv = valuesCsv(h)
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`)
    expect(csv).toContain('"""80""\n<img')
  })
  it('음수·공차로 시작하는 값도 CSV에서 글자로 남는다', () => {
    const x = drawing('a', [...values('X-1'), ['dimension', '-0.5']])
    expect(valuesCsv(make([x], [x]))).toContain(`"'-0.5"`)
  })
  it('다른 프로그램이 여는 ZIP을 만든다', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zip-')),
      file = join(dir, 'a.zip')
    try {
      const zip = await makeZip(
        [
          { path: '보고서.html', data: new TextEncoder().encode('안녕') },
          { path: 'drawings/빈.pdf', data: new Uint8Array() },
        ],
        new Date(2026, 11, 29, 14, 30, 10),
      )
      writeFileSync(file, new Uint8Array(await zip.arrayBuffer()))
      expect(execFileSync('unzip', ['-t', file]).toString()).toContain('No errors detected')
      expect(
        execFileSync(
          'python3',
          [
            '-I',
            '-c',
            'import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);print(z.namelist(),z.read("보고서.html").decode(),z.infolist()[0].date_time)',
            file,
          ],
          { env: { ...process.env, PYTHONIOENCODING: 'utf8' } },
        )
          .toString()
          .trim(),
      ).toBe("['보고서.html', 'drawings/빈.pdf'] 안녕 (2026, 12, 29, 14, 30, 10)")
    } finally {
      rmSync(dir, { recursive: true })
    }
  })
  it('같은 경로가 겹치면 조용히 덮어쓰지 않는다', async () => {
    const f = { path: 'a', data: new Uint8Array() }
    await expect(makeZip([f, f], new Date())).rejects.toThrow()
  })
})

describe('숫자로 풀어 쓰기', () => {
  it.each([
    ['dimension', '1/2'],
    ['dimension', 'Ø1/2'],
    ['dimension', '3/4"'],
    ['dimension', '1,250'],
    ['dimension', '12,5'],
    ['dimension', '3-R5'],
    ['dimension', '4-10'],
    ['dimension', '10-20'],
    ['dimension', '10 -20'],
    ['dimension', '10~20'],
    ['dimension', '1:10'],
    ['dimension', '4개소 10'],
    ['dimension', '10x20'],
    ['dimension', 'C2x45°'],
    ['dimension', "10°30'"],
    ['dimension', '45°'],
    ['dimension', '20 C1'],
    ['hole', 'Ø14 4개소'],
    ['hole', 'Ø14 x4'],
    ['hole', '4-Ø14/Ø20'],
    ['hole', 'Ø14~16'],
    ['hole', 'Ø14,5'],
    ['hole', 'Ø5"'],
    ['thread', 'M8x25'],
    ['thread', '4-M8x16'],
    ['thread', 'M10x20L'],
    ['thread', 'M8 x 1,25'],
    ['thread', 'M8-1.25'],
    ['roughness', 'Ra1.6'],
  ] as const)('뜻이 확실하지 않으면 비운다: %s %s', (k, t) =>
    expect(numbersOf(k, t)).toEqual({ quantity: null, prefix: null, nominal: null, pitch: null, condition: null }),
  )
  it.each([
    ['dimension', '80', null, null, 80, null, null],
    ['dimension', '50 +0.02/-0.01', null, null, 50, null, '+0.02/-0.01'],
    ['dimension', '50 0/-0.05', null, null, 50, null, '0/-0.05'],
    ['dimension', '110 ±0.05', null, null, 110, null, '±0.05'],
    ['dimension', 'PCD 95', null, 'PCD', 95, null, null],
    ['dimension', 'R5', null, 'R', 5, null, null],
    ['dimension', 'Ø14 THRU', null, 'Ø', 14, null, 'THRU'],
    ['hole', 'Ø14', null, 'Ø', 14, null, null],
    ['hole', '4-Ø9 ⌴Ø14 DP 8', 4, 'Ø', 9, null, '⌴Ø14 DP 8'],
    ['hole', '6×φ14 관통', 6, 'Ø', 14, null, '관통'],
    ['thread', 'M20x1.5-6H', null, 'M', 20, 1.5, '6H'],
    ['thread', '4-M8 P1.25 깊이 20', 4, 'M', 8, 1.25, '깊이 20'],
    ['thread', 'M8', null, 'M', 8, null, null],
  ] as const)('%s %s', (k, t, quantity, prefix, nominal, pitch, condition) =>
    expect(numbersOf(k, t)).toEqual({ quantity, prefix, nominal, pitch, condition }),
  )
})

describe('확인하지 않은 점을 숨기지 않는다', () => {
  const swap = (kind: ItemKind, text: string, status: ReadingItem['status']) =>
    values('X-1').map((v): Value => (v[0] === kind ? [kind, text, status] : v))
  it('단위를 확인하지 않은 도면은 내보내지 않는다', () => {
    const x = drawing('a', swap('unit', 'inch', 'pending'))
    expect(blockers(x, [x])).toEqual(['NOT_READY'])
  })
  it('확인하지 않은 표제란 값을 보고서에 표시한다', () => {
    const x = drawing('a', [...values('X-1'), ['revision', '8', 'pending']])
    expect(reportHtml(make([x], [x]))).toContain('8 (확인 안 함)')
  })
  it('찾지 못한 값을 없다고 하지 않고, 차이마다 미확인 여부를 넘긴다', () => {
    const other = drawing(
        'b',
        values('X-2').filter(v => v[0] !== 'hole'),
      ),
      t = decide(a, other, 'selected', at),
      h = make([t], [t, other])
    expect(h.pairs[0]!.criticalDifferences).toMatchObject([{ reference: null, unconfirmed: false }])
    const html = reportHtml(h)
    expect(html).toContain('찾지 못함')
    expect(html).not.toContain('<td>없음</td>')
  })
  it('남아 있는 참고 문제와 전체 쪽 수를 넘긴다', () => {
    const base = evaluateAll([a], DEFAULT_SETTINGS).get('a')!,
      e = new Map([
        [
          'a',
          {
            ...base,
            grade: 'ready' as const,
            issues: [
              {
                key: 'NO_FRAME:1',
                code: 'NO_FRAME' as const,
                severity: 'info' as const,
                page: 1,
                detail: '잘림 여부를 판단하지 못했습니다',
              },
            ],
          },
        ],
      ])
    const h = buildHandoff([a], [a], e as unknown as ReturnType<typeof evaluateAll>, at)
    expect(h.drawings[0]).toMatchObject({ openIssues: [{ code: 'NO_FRAME', page: 1 }], file: { pageCount: 1 } })
    expect(reportHtml(h)).toContain('잘림 여부를 판단하지 못했습니다')
  })
  it('엑셀이 날짜나 다른 숫자로 바꿀 값은 글자로 남긴다', () => {
    const x = drawing('a', [
        ...values('00123'),
        ['dimension', '3/4'],
        ['revision', '1-2'],
        ['dimension', '80'],
        ['dimension', ' =1+1'],
      ]),
      csv = valuesCsv(make([x], [x]))
    for (const s of [`"'00123"`, `"'3/4"`, `"'1-2"`, `"80"`, `"' =1+1"`]) expect(csv).toContain(s)
  })
  it('긴 파일명은 파일 시스템 제한(255바이트)보다 짧다', () =>
    expect(new TextEncoder().encode(safeName(`${'😀'.repeat(100)}.pdf`, 'pdf')).length).toBeLessThan(245))
})
it('지워진 도면의 선택만 고르고, 제외한 기록은 남긴다', () => {
  const t = decide(decide(a, b, 'selected', at), drawing('c', values('X-3')), 'excluded', at)
  expect(missingChoices(t, [t]).map(d => d.name)).toEqual(['b.pdf'])
  expect(missingChoices(t, [t, b])).toEqual([])
})
