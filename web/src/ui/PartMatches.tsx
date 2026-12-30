import { useMemo } from 'react'
import type { DrawingRecord } from '../domain/types'
import { matchParts, type PartMatch, type Suspect } from '../identity/match'
import { linkTo } from './parts'
import { partName } from './partName'
import type { DrawingsStore } from './useDrawings'

const MAX_SHOWN = 3
const HINTS = {
  pdf: 'PDF에 들어 있는 글자이므로 잘못 읽었을 가능성은 낮습니다. 다른 부품이거나 개정된 도면일 수 있습니다.',
  ocr: 'AI가 잘못 읽었거나, 실제로 다른 부품일 수 있습니다.',
  human: '사람이 넣은 값입니다. 잘못 넣었거나, 실제로 다른 부품일 수 있습니다.',
} as const

interface Props {
  readonly store: DrawingsStore
  readonly record: DrawingRecord
  /** 도면에서 값의 자리를 연다. 없으면 링크로 보여 준다 */ readonly onSelect?: (id: string) => void
}

/** 사람이 확정한 부품 묶음과 비교한다. 자동으로 묶거나 값을 고치지 않는다. */
export function PartMatches({ store, record, onSelect }: Props) {
  const found = useMemo(() => matchParts(record, store.parts, store.rules), [record, store.parts, store.rules])
  if (found.length === 0) return null
  return (
    <section>
      <h2>확정된 부품과 비교</h2>
      <p className="muted">
        사람이 동일품으로 판정한 묶음 가운데 값이 비슷한 것입니다. 자동으로 묶지 않으니 비교한 뒤 판정하세요.
      </p>
      <ul className="candidates matches">
        {found.slice(0, MAX_SHOWN).map(m => (
          <Match key={m.part.members[0]!.id} match={m} record={record} onSelect={onSelect} />
        ))}
      </ul>
      {found.length > MAX_SHOWN && (
        <p className="muted small">
          비슷한 순으로 {MAX_SHOWN}개만 보여 줍니다. {found.length - MAX_SHOWN}개가 더 있습니다.{' '}
          <a href="#/parts">부품 묶음</a>
        </p>
      )}
    </section>
  )
}

function Match({
  match: { part, nearest, comparison: c, suspect },
  record,
  onSelect,
}: {
  match: PartMatch
  record: DrawingRecord
  onSelect: Props['onSelect']
}) {
  return (
    <li>
      <div className="grow">
        <a href={linkTo('compare', record.id, nearest.id)}>{partName(part.members)}</a>{' '}
        <span className="tag selected">동일품 {part.members.length}장</span>
        <p className="muted small">
          가장 비슷한 {nearest.name}과(와) 같은 값 {c.same}/{c.total}개
          {c.ruled > 0 && ` · 표기 규칙으로 같게 봄 ${c.ruled}개`}
          {c.critical > 0 && ` · 중요 차이 ${c.critical}건`}
        </p>
        {suspect && <SuspectNote suspect={suspect} count={part.members.length} record={record} onSelect={onSelect} />}
      </div>
    </li>
  )
}

function SuspectNote({
  suspect: s,
  count,
  record,
  onSelect,
}: {
  suspect: Suspect
  count: number
  record: DrawingRecord
  onSelect: Props['onSelect']
}) {
  const id = s.ids[0]
  return (
    <div className="suspect">
      <p>
        다른 값은 모두 같은데{' '}
        {s.text === null ? (
          <>
            <b>{s.expected}</b>만 이 도면에서 찾지 못했습니다.
          </>
        ) : s.repeated ? (
          <>
            이 도면에는 <b>{s.expected}</b>이(가) 묶음의 {count}장보다 적게 적혀 있고, 대신 <b>{s.text}</b>이(가)
            있습니다.
          </>
        ) : (
          <>
            하나만 다릅니다: 이 도면은 <b>{s.text}</b>, 묶음의 {count}장은 모두 <b>{s.expected}</b>입니다.
          </>
        )}
        {s.ruled && ' 묶음 안의 다른 표기는 표기 규칙으로 같게 봤습니다.'}
      </p>
      <p className="small">
        {s.source ? HINTS[s.source] : '읽지 못했거나, 실제로 없는 값일 수 있습니다.'} 도면을 보고 확인하세요.
      </p>
      {onSelect && id ? (
        <button onClick={() => onSelect(id)}>도면에서 이 값 보기</button>
      ) : (
        <a href={linkTo('drawing', record.id)}>도면에서 확인하기</a>
      )}
    </div>
  )
}
