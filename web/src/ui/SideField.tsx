import { gaugeName, type SameDay, type Sides } from '../maintenance/gauge'
import type { Side } from '../maintenance/types'

/** 교체한 날에 잰 값이 어느 부품의 것인지 고른다. 틀리면 다른 부품으로 판단하므로 미리 골라 두지 않는다. */
export function SideField({
  label,
  value,
  onChange,
}: {
  label: string
  value: Side | undefined
  onChange: (s: Side | undefined) => void
}) {
  return (
    <label>
      {label}{' '}
      <select required value={value ?? ''} onChange={e => onChange((e.target.value || undefined) as Side | undefined)}>
        <option value="">고르세요</option>
        <option value="before">교체 전 부품</option>
        <option value="after">교체한 새 부품</option>
      </select>
    </label>
  )
}

/** 교체한 날 이미 잰 값마다 어느 부품을 쟀는지 묻는다. */
export function SameDayFields({
  items,
  sides,
  onChange,
}: {
  items: readonly SameDay[]
  sides: Readonly<Record<string, Side | undefined>>
  onChange: (s: Readonly<Record<string, Side | undefined>>) => void
}) {
  if (items.length === 0) return null
  return (
    <fieldset>
      <legend>이날 이미 잰 값: 어느 부품을 쟀나요?</legend>
      {items.map(({ gauge, record: r }) => (
        <SideField
          key={r.id}
          label={`${gaugeName(gauge)} ${r.v} mm${r.note && ` (${r.note})`}`}
          value={sides[r.id]}
          onChange={s => onChange({ ...sides, [r.id]: s })}
        />
      ))}
    </fieldset>
  )
}
/** 물어본 값 가운데 고른 것만 넘긴다. */
export const pickedSides = (items: readonly SameDay[], sides: Readonly<Record<string, Side | undefined>>): Sides =>
  Object.fromEntries(
    items.flatMap(({ record: { id } }) => {
      const s = sides[id]
      return s ? [[id, s]] : []
    }),
  )
