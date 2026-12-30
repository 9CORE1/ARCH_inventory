import { rotateBox } from '../domain/geometry'
import type { PartType, Role } from '../domain/partKinds'
import { valuesOf } from '../domain/reading'
import type { DrawingRecord, ReadingItem } from '../domain/types'
import { numbersOf, splitCondition, type Numbers } from '../handoff/numbers'

interface Dim {
  readonly item: ReadingItem
  readonly n: Numbers
  readonly size: number
}
export const isPcd = (text: string): boolean => /P\.?\s?C\.?\s?D/i.test(text)
/** 역할을 정할 수 있는 치수. PCD는 표기로 알 수 있어 뺀다. */
export const dimensionsOf = (r: DrawingRecord): readonly ReadingItem[] =>
  r.reading?.items.filter(i => i.kind === 'dimension' && i.status !== 'ignored' && !isPcd(i.text)) ?? []

const NAMES: readonly (readonly [PartType, RegExp])[] = [
  ['flange', /허브|플랜지|커버|\b(?:HUB|FLANGE|COVER)S?\b/gi],
  ['plate', /브래킷|브라켓|플레이트|베이스|(?<![원기])판|\b(?:BRACKET|PLATE|BASE)S?\b/gi],
  ['stepped', /(?<!압)축(?!소)|샤프트|스핀들|커플링|이음|핀(?!들)|\b(?:SHAFT|SPINDLE|COUPLING|PIN)S?\b/gi],
  ['ring', /(?<![어프플])링|와셔|원판|\b(?:RING|WASHER|SPACER)S?\b/gi],
]
/** 품명은 마지막 낱말이 부품을 가리킨다. BASE SHAFT는 축이고 SHAFT BRACKET은 브래킷이다. */
const typeIn = (name: string): PartType | null =>
  NAMES.map(([type, p]) => ({ type, at: Math.max(-1, ...[...name.matchAll(p)].map(m => m.index)) }))
    .filter(x => x.at >= 0)
    .sort((a, b) => b.at - a.at)[0]?.type ?? null
/** 품명과 치수로 부품 종류를 제안한다. 사람이 정한다. */
export function guessPartType(r: DrawingRecord): PartType | null {
  if (!r.reading) return null
  const names = valuesOf(r.reading, 'name'),
    name = names.join(' '),
    types = new Set(names.map(typeIn)),
    found = types.size === 1 ? [...types][0]! : null,
    diameters = new Set(
      sizes(r)
        .filter(d => d.n.prefix === 'Ø')
        .map(d => d.size),
    ).size
  // 이름은 링이어도 지름이 셋이면 턱이 있는 플랜지 모양이다.
  if (found === 'ring' && diameters >= 3) return 'flange'
  return found === 'flange' && diameters === 2 && /링|RING/i.test(name) ? 'ring' : found
}

/** 'Ø14 THRU'처럼 가공 표기가 붙은 것은 구멍일 수 있어 제안에 쓰지 않는다. */
const sizes = (r: DrawingRecord): readonly Dim[] =>
  dimensionsOf(r).flatMap(item => {
    const n = numbersOf('dimension', item.text)
    return n.nominal === null || splitCondition(n.condition).work !== null ? [] : [{ item, n, size: n.nominal }]
  })
const bySize = (a: Dim, b: Dim) => b.size - a.size
const distinct = (list: readonly Dim[]) => new Set(list.map(d => d.size)).size
/** 이보다 두꺼우면 플랜지가 아니라 허브 높이일 수 있다. */
const MAX_FLANGE = 0.5
type Pick = readonly (readonly [Dim | undefined, Role])[]

function roundRoles(round: readonly Dim[], linear: readonly Dim[], hub: boolean): Pick {
  const d = [...round].sort(bySize),
    l = [...linear].sort(bySize),
    want = hub ? 3 : 2,
    toleranced = d.slice(1).filter(x => x.n.condition !== null)
  const diameters: Pick =
    d.length === want && distinct(d) === want && (toleranced.length === 0 || toleranced[0] === d.at(-1))
      ? hub
        ? [
            [d[0], 'od'],
            [d[1], 'hubOd'],
            [d[2], 'bore'],
          ]
        : [
            [d[0], 'od'],
            [d[1], 'bore'],
          ]
      : [[d[0], 'od']]
  return [
    ...diameters,
    ...(l.length === (hub ? 2 : 1) && distinct(l) === l.length
      ? ([
          [l[0], 'length'],
          ...(l[1] && l[1].size <= l[0]!.size * MAX_FLANGE ? [[l[1], 'flangeT'] as const] : []),
        ] as Pick)
      : []),
  ]
}

/** 단마다 지름과 길이가 하나씩 있고, 길이의 합이 전체 길이와 같을 때만 단을 제안한다. */
function steppedRoles(round: readonly Dim[], linear: readonly Dim[], middle: (d: Dim) => number): Pick {
  const total = [...linear].sort(bySize)[0],
    steps = linear.filter(d => d !== total).sort((a, b) => middle(a) - middle(b)),
    sum = steps.reduce((n, d) => n + d.size, 0)
  if (!total || steps.length < 2 || steps.length !== round.length || Math.abs(sum - total.size) > 1e-6) return []
  const around = [...round].sort((a, b) => middle(a) - middle(b))
  // 지시선으로 빼낸 지름은 어느 단의 것인지 알 수 없으므로, 글자가 그 단의 길이 치수와 가장 가까울 때만 제안한다.
  const near = around.every((d, i) =>
    steps.every((s, k) => k === i || Math.abs(middle(d) - middle(steps[i]!)) < Math.abs(middle(d) - middle(s))),
  )
  return [
    [total, 'length'],
    ...steps.map((d, i) => [d, `segL${i + 1}`] as const),
    ...(near ? around : []).map((d, i) => [d, `segD${i + 1}`] as const),
  ]
}

/** 치수의 역할을 제안한다. 헷갈리면 제안하지 않는다. 사람이 확인하고 정한다. */
export function suggestRoles(r: DrawingRecord, type: PartType): ReadonlyMap<string, Role> {
  const all = sizes(r),
    round = all.filter(d => d.n.prefix === 'Ø'),
    linear = all.filter(d => d.n.prefix === null),
    middle = (d: Dim) => {
      const [x0, , x1] = rotateBox(d.item.bbox, r.rotations[String(d.item.page)] ?? 0)
      return (x0 + x1) / 2
    },
    wide = [...linear].sort(bySize),
    thick = all.filter(d => d.n.prefix === 't')
  const picks: Pick =
    type === 'flange' || type === 'ring'
      ? roundRoles(round, linear, type === 'flange')
      : type === 'stepped'
        ? steppedRoles(round, linear, middle)
        : type === 'plate'
          ? [
              ...(linear.length === 2
                ? ([
                    [wide[0], 'width'],
                    [wide[1], 'height'],
                  ] as Pick)
                : []),
              ...(thick.length === 1 ? ([[thick[0], 'thickness']] as Pick) : []),
            ]
          : []
  return new Map(picks.flatMap(([d, role]) => (d ? [[d.item.id, role] as const] : [])))
}
