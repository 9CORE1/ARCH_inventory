import { hasRole, holeItems, holesOf, itemsOf, pcdOf, type Hole } from '../analysis/inputs'
import { needsPage, scoped } from '../analysis/options'
import { isPcd } from '../analysis/roles'
import { bodyOf, round, type Body } from '../analysis/shape'
import type { PartType, Role } from '../domain/partKinds'
import { featuresOf } from '../domain/features'
import type { DrawingRecord, ReadingItem } from '../domain/types'

export interface Ring {
  readonly count: number
  readonly size: number
  readonly pcd: number
}
/** 축을 따라 왼쪽부터 이어 붙인 원통 한 토막 */
export interface Section {
  readonly outer: number
  readonly length: number
  readonly holes: Ring | null
}
export type Solid =
  | { readonly kind: 'round'; readonly bore: number; readonly sections: readonly Section[] }
  | { readonly kind: 'box'; readonly width: number; readonly height: number; readonly thickness: number }
export interface Model {
  readonly solid: Solid
  readonly size: string
  /** 도면에 없어 가정한 것 */
  readonly assumed: readonly string[]
  /** 도면에는 있지만 그리지 않은 것 */
  readonly omitted: readonly string[]
  /** 확인하지 않았거나 뜻을 알 수 없는 값이 남아 있음 */
  readonly unsettled: boolean
}
export type ModelResult =
  | { readonly model: Model; readonly problems?: undefined }
  | { readonly model?: undefined; readonly problems: readonly string[] }

/** 정점이 너무 많으면 화면이 멈춘다. 이보다 많으면 잘못 읽은 값일 가능성도 크다. */
const MAX_HOLES = 200
const pcdItems = (r: DrawingRecord) => itemsOf(r, 'dimension').filter(i => isPcd(i.text))
interface Bolts {
  readonly ring: Ring | null
  readonly used: readonly ReadingItem[]
  readonly assumed: readonly string[]
  readonly omitted: readonly string[]
}
const skip = (why: string): Bolts => ({ ring: null, used: [], assumed: [], omitted: [why] })

/** 구멍을 그릴 자리를 확실히 알 때만 그린다: 관통 구멍 한 종류가 PCD 하나에 등간격으로 있을 때. */
function boltHoles(r: DrawingRecord, type: PartType): Bolts {
  const { holes, problem } = holesOf(r),
    pcd = pcdOf(r),
    names = holes.map(h => h.text).join(', ')
  if (problem) return skip(`구멍을 그리지 않음. 필요한 것: ${problem}`)
  if (holes.length === 0) return { ring: null, used: [], assumed: [], omitted: [] }
  if (type === 'stepped' || type === 'plate') return skip(`구멍 ${names}: 위치를 읽지 않아 그리지 않음`)
  if (holes.length > 1) return skip(`구멍 ${names}: 어느 구멍이 PCD에 있는지 알 수 없어 그리지 않음`)
  if (pcd.size === undefined) return skip(`구멍 ${names}: 위치를 알 수 없어 그리지 않음. 필요한 것: ${pcd.problem}`)
  if (itemsOf(r, 'thread').length > 0)
    return skip(`구멍 ${names}: PCD가 구멍의 것인지 나사의 것인지 알 수 없어 그리지 않음`)
  return onCircle(r, holes[0]!, pcd.size)
}
function onCircle(r: DrawingRecord, { count, size, depth, bored, text, times }: Hole, pcd: number): Bolts {
  const own = /P\.?C\.?D\.?\s*([\d.]+)/i.exec(text)?.[1]
  if (own !== undefined && Number(own) !== pcd)
    return skip(`구멍 ${text}: 구멍에 적힌 PCD ${own}과 치수 PCD ${pcd}가 서로 달라 그리지 않음`)
  if (depth === 'unknown') return skip(`구멍 ${text}: 깊이나 가공을 확실히 알 수 없어 그리지 않음`)
  if (count < 2) return skip(`구멍 ${text}: 하나뿐이라 PCD 위의 자리를 알 수 없어 그리지 않음`)
  if (count > MAX_HOLES) return skip(`구멍 ${text}: ${MAX_HOLES}개가 넘어 그리지 않음`)
  if (pcd * Math.sin(Math.PI / count) <= size) return skip(`구멍 ${text}: PCD ${pcd}에 놓으면 서로 겹쳐 그리지 않음`)
  return {
    ring: { count, size, pcd },
    used: [...holeItems(r), ...pcdItems(r)],
    omitted: bored ? [`${text}의 자리파기`] : [],
    assumed: [
      `구멍 ${text}: PCD ${pcd}에 등간격으로 놓았고, 시작 각도는 임의로 정함`,
      ...(depth === 'assumed' ? [`${text}은 깊이 표기가 없어 관통으로 봄`] : []),
      ...(times > 1 ? [`여러 번 적힌 ${text}은 하나로 봄`] : []),
    ],
  }
}

const MAX_NAMES = 6
const listed = (items: readonly ReadingItem[]) => {
  const all = [...new Set(items.map(i => i.text))]
  return all.slice(0, MAX_NAMES).join(', ') + (all.length > MAX_NAMES ? ` 외 ${all.length - MAX_NAMES}개` : '')
}
/** 모양에 쓰지 않은 값. 그림에 없다고 도면에도 없는 것으로 오해하지 않게 한다. */
function unusedOf(r: DrawingRecord, roles: readonly Role[], used: readonly ReadingItem[]): readonly string[] {
  const threads = itemsOf(r, 'thread'),
    left = itemsOf(r, 'dimension').filter(i => !used.includes(i) && !(i.role && roles.includes(i.role)))
  const flats = left.filter(i => i.role === 'acrossFlats'),
    rest = left.filter(i => i.role !== 'acrossFlats')
  return [
    ...(threads.length > 0 ? [`나사 ${listed(threads)}`] : []),
    ...(flats.length > 0 ? [`육각 부분(맞변 ${listed(flats)})`] : []),
    ...(rest.length > 0 ? [`모양에 쓰지 않은 치수 ${listed(rest)}`] : []),
    '모따기·홈·키 홈처럼 역할을 정하지 않은 모양',
  ]
}

/** 몸통에 대해 가정한 것 */
function bodyNotes(type: PartType, steps: number, bore: number): readonly string[] {
  const shape = {
    flange: '플랜지가 한쪽 끝에 있고 허브는 원통이라고 봄',
    ring: '속 빈 원통 하나로 봄',
    stepped: `원통 ${steps}단을 정한 순서대로 이음`,
    plate: '네모난 판으로 봄. 꺾이거나 파인 모양은 알 수 없음',
    other: '',
  }[type]
  const inside =
    type === 'plate' ? [] : [bore > 0 ? '내경은 끝까지 뚫렸다고 봄' : '내경을 정하지 않아 속이 찬 것으로 봄']
  return [shape, ...inside, '공차는 넣지 않고 기준 치수로 그림']
}

function solidOf(type: PartType, { at, steps }: Body, bore: number, ring: Ring | null): Solid {
  if (type === 'plate') return { kind: 'box', width: at('width'), height: at('height'), thickness: at('thickness') }
  if (type === 'ring')
    return { kind: 'round', bore, sections: [{ outer: at('od'), length: at('length'), holes: ring }] }
  if (type === 'flange')
    return {
      kind: 'round',
      bore,
      sections: [
        { outer: at('od'), length: at('flangeT'), holes: ring },
        { outer: at('hubOd'), length: at('length') - at('flangeT'), holes: null },
      ],
    }
  return {
    kind: 'round',
    bore,
    sections: steps.map(n => ({ outer: at(`segD${n}`), length: at(`segL${n}`), holes: null })),
  }
}
const sizeText = (solid: Solid) =>
  solid.kind === 'box'
    ? `${solid.width} × ${solid.height} × ${solid.thickness} mm`
    : `Ø${round(Math.max(...solid.sections.map(s => s.outer)))} × ${round(solid.sections.reduce((n, s) => n + s.length, 0))} mm`

/** 사람이 확정한 치수로 대략적인 모양을 만든다. 하나라도 모자라거나 앞뒤가 맞지 않으면 만들지 않는다. */
export function modelOf(record: DrawingRecord): ModelResult {
  const choice = record.analysis
  if (!choice) return { problems: ['부품 종류'] }
  if (needsPage(record, choice)) return { problems: ['분석할 쪽(여러 쪽에 치수가 있음)'] }
  const r = scoped(record, choice),
    type = choice.partType,
    body = bodyOf(r, type)
  if (body.problems.length > 0) return { problems: body.problems }
  const bore = type !== 'plate' && hasRole(r, 'bore') ? body.at('bore') : 0,
    { ring, used, assumed, omitted } = boltHoles(r, type),
    solid = solidOf(type, body, bore, ring)
  return {
    model: {
      solid,
      size: sizeText(solid),
      assumed: [...bodyNotes(type, body.steps.length, bore), ...assumed],
      omitted: [...omitted, ...unusedOf(r, body.roles, used)],
      unsettled: !featuresOf(r).settled,
    },
  }
}
