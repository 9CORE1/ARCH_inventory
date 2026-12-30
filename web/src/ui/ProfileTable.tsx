import { CATALOG } from '../analysis/compute'
import { PART_LABELS, toggle } from '../analysis/options'
import { ANALYSIS_KEYS, PART_TYPES } from '../domain/partKinds'
import type { Settings } from '../domain/settings'

export function ProfileTable({
  profiles,
  onChange,
}: {
  profiles: Settings['profiles']
  onChange: (p: Settings['profiles']) => void
}) {
  return (
    <div className="scroll">
      <table className="profiles">
        <thead>
          <tr>
            <th scope="col">분석 항목</th>
            {PART_TYPES.map(t => (
              <th key={t} scope="col">
                {PART_LABELS[t]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ANALYSIS_KEYS.map(k => (
            <tr key={k}>
              <th scope="row">{CATALOG[k].label}</th>
              {PART_TYPES.map(t => (
                <td key={t}>
                  <input
                    type="checkbox"
                    aria-label={`${PART_LABELS[t]}: ${CATALOG[k].label}`}
                    checked={profiles[t].includes(k)}
                    onChange={() => onChange({ ...profiles, [t]: toggle(profiles[t], k) })}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
