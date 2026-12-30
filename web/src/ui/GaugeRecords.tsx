import { useState } from 'react'
import { gaugeName, lastReplaced, removeGauging, setSide } from '../maintenance/gauge'
import type { Gauge, Gauging, Part } from '../maintenance/types'
import type { Change } from './EquipmentPage'
import { Confirm } from './parts'

interface Props {
  part: Part
  gauge: Gauge
  current: readonly Gauging[]
  change: Change
}
export function GaugeRecords({ part, gauge, current, change }: Props) {
  return (
    <details>
      <summary>잰 값 {gauge.records.length}개</summary>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>잰 날</th>
              <th>값(mm)</th>
              <th>메모</th>
              <th>고치기</th>
            </tr>
          </thead>
          <tbody>
            {[...gauge.records].reverse().map(r => (
              <Row key={r.id} part={part} gauge={gauge} record={r} isCurrent={current.includes(r)} change={change} />
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

function Row({
  part,
  gauge,
  record: r,
  isCurrent,
  change,
}: Omit<Props, 'current'> & { record: Gauging; isCurrent: boolean }) {
  const [deleting, setDeleting] = useState(false),
    onReplacedDay = lastReplaced(part)?.day === r.day,
    other = isCurrent ? 'before' : 'after',
    toOther = isCurrent ? '교체 전 값으로' : '새 부품 값으로'
  return (
    <tr>
      <td>{r.day}</td>
      <td>{r.v}</td>
      <td>
        {!isCurrent && <span className="tag">교체 전</span>} {r.note}
      </td>
      <td>
        {onReplacedDay && (
          <button
            className="link"
            aria-label={`${r.day} ${r.v} ${toOther}`}
            onClick={() => void change((e, at) => setSide(e, part.id, gauge.id, r.id, other, at))}
          >
            {toOther}
          </button>
        )}
        <button className="link" aria-label={`${r.day} ${r.v} 지우기`} onClick={() => setDeleting(true)}>
          지우기
        </button>
        {deleting && (
          <Confirm
            title="잰 값을 지울까요?"
            action="지우기"
            onClose={() => setDeleting(false)}
            onConfirm={() => void change((e, at) => removeGauging(e, part.id, gauge.id, r.id, at))}
          >
            {gaugeName(gauge)} {r.v} mm({r.day})를 지웁니다. 지웠다는 사실은 설비 이력에 남습니다.
          </Confirm>
        )}
      </td>
    </tr>
  )
}
