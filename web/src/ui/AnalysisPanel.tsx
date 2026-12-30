import { useRef, useState } from 'react'
import { analyze, CATALOG, type Method, type Result } from '../analysis/compute'
import { roleName } from '../analysis/inputs'
import {
  allows,
  applySuggested,
  changeType,
  needsPage,
  pagesOf,
  PART_LABELS,
  rolesFor,
  scoped,
  toggle,
} from '../analysis/options'
import { dimensionsOf, guessPartType, suggestRoles } from '../analysis/roles'
import {
  ANALYSIS_KEYS,
  isRole,
  PART_TYPES,
  type AnalysisChoice,
  type AnalysisKey,
  type PartType,
} from '../domain/partKinds'
import { setRoles } from '../domain/reading'
import type { DrawingRecord } from '../domain/types'
import type { DrawingsStore } from './useDrawings'

const METHODS: readonly (readonly [Method, string, string])[] = [
  ['extract', '추출', '도면에 적힌 값'],
  ['calculate', '계산', '확정한 값과 규격표로 계산'],
  ['estimate', '추정', '단순한 모양을 가정한 어림값'],
]
const isPartType = (v: string): v is PartType => (PART_TYPES as readonly string[]).includes(v)
interface Props {
  readonly store: DrawingsStore
  readonly record: DrawingRecord
  /** 도면에서 이 값의 자리를 보여 준다 */ readonly onPoint: (id: string) => void
}

export function AnalysisPanel({ store, record, onPoint }: Props) {
  const choice = record.analysis
  return (
    <section className="analysis">
      <h2>항목 분석</h2>
      {choice ? (
        <Chosen store={store} record={record} choice={choice} onPoint={onPoint} />
      ) : (
        <Start store={store} record={record} />
      )}
    </section>
  )
}

const TypeSelect = ({ value, onChange }: { value: PartType | ''; onChange: (t: PartType) => void }) => (
  <label className="field">
    부품 종류
    <select
      value={value}
      onChange={e => {
        if (isPartType(e.target.value)) onChange(e.target.value)
      }}
    >
      {value === '' && <option value="">고르세요</option>}
      {PART_TYPES.map(t => (
        <option key={t} value={t}>
          {PART_LABELS[t]}
        </option>
      ))}
    </select>
  </label>
)

function Start({ store, record }: Pick<Props, 'store' | 'record'>) {
  const guess = guessPartType(record),
    [picked, setPicked] = useState<PartType | null>(null),
    type = picked ?? guess
  return (
    <>
      <p className="muted">부품 종류를 정하면 추출·계산·추정할 항목을 고를 수 있습니다.</p>
      <TypeSelect value={type ?? ''} onChange={setPicked} />
      <p className="muted small">
        {guess
          ? `품명을 보고 '${PART_LABELS[guess]}'로 제안했습니다. 다르면 바꾸세요.`
          : '품명으로 종류를 알 수 없습니다. 도면을 보고 고르세요.'}
      </p>
      <button
        className="primary"
        disabled={!type}
        onClick={() => {
          if (type)
            void store.setAnalysis(
              record.id,
              now => now ?? { partType: type, items: store.settings.profiles[type] },
              `부품 종류 정함: ${PART_LABELS[type]}`,
            )
        }}
      >
        이 종류로 분석
      </button>
    </>
  )
}

function Chosen({ store, record, choice, onPoint }: Props & { choice: AnalysisChoice }) {
  const results = analyze(record, store.settings)
  const change = (type: PartType) =>
    void store.setAnalysis(
      record.id,
      now => changeType(now ?? choice, type, store.settings),
      `부품 종류 바꿈: ${PART_LABELS[type]}`,
    )
  return (
    <>
      <TypeSelect value={choice.partType} onChange={change} />
      <PageSelect store={store} record={record} choice={choice} />
      <Items store={store} record={record} choice={choice} />
      {!needsPage(record, choice) && (
        <Roles
          key={`${choice.partType}-${choice.page ?? ''}`}
          store={store}
          record={record}
          choice={choice}
          onPoint={onPoint}
        />
      )}
      {results.length === 0 ? (
        <p className="notice">분석할 항목을 하나 이상 고르세요.</p>
      ) : (
        METHODS.map(([method, title, hint]) => (
          <ResultGroup
            key={method}
            title={title}
            hint={hint}
            results={results.filter(r => CATALOG[r.key].method === method)}
          />
        ))
      )}
    </>
  )
}

/** 여러 쪽에 치수가 있으면 쪽마다 다른 부품일 수 있으므로 사람이 고른다. */
function PageSelect({ store, record, choice }: Pick<Props, 'store' | 'record'> & { choice: AnalysisChoice }) {
  const pages = pagesOf(record)
  if (pages.length < 2 && choice.page === undefined) return null
  const pick = (value: string) => {
    const page = value === 'all' ? ('all' as const) : value ? Number(value) : undefined
    void store.setAnalysis(
      record.id,
      now => ({ ...(now ?? choice), page }),
      `분석할 쪽: ${page === undefined ? '정하지 않음' : page === 'all' ? '모든 쪽' : `${page}쪽`}`,
    )
  }
  return (
    <label className="field">
      분석할 쪽
      <select value={choice.page ?? ''} onChange={e => pick(e.target.value)}>
        <option value="">고르세요(여러 쪽에 치수가 있음)</option>
        <option value="all">모든 쪽이 한 부품</option>
        {[...new Set([...pages, ...(typeof choice.page === 'number' ? [choice.page] : [])])].map(p => (
          <option key={p} value={p}>
            {p}쪽만
          </option>
        ))}
      </select>
    </label>
  )
}

function Items({ store, record, choice }: Pick<Props, 'store' | 'record'> & { choice: AnalysisChoice }) {
  const [message, setMessage] = useState(''),
    base = store.settings.profiles[choice.partType],
    same = base.length === choice.items.length && base.every(k => choice.items.includes(k))
  const flip = (key: AnalysisKey) => {
    setMessage('')
    void store.setAnalysis(record.id, now => ({ ...(now ?? choice), items: toggle((now ?? choice).items, key) }))
  }
  const saveBase = async () => {
    if (await store.changeSettings(now => ({ ...now, profiles: { ...now.profiles, [choice.partType]: choice.items } })))
      setMessage(`다음부터 ${PART_LABELS[choice.partType]} 도면은 이 항목으로 시작합니다.`)
  }
  return (
    <details>
      <summary>분석할 항목 {choice.items.length}개</summary>
      {METHODS.map(([method, title]) => (
        <fieldset key={method}>
          <legend>{title}</legend>
          {ANALYSIS_KEYS.filter(k => CATALOG[k].method === method).map(k => (
            <label key={k} className="check">
              <input type="checkbox" checked={choice.items.includes(k)} onChange={() => flip(k)} />
              {CATALOG[k].label}
            </label>
          ))}
        </fieldset>
      ))}
      <div className="row">
        <button disabled={same} onClick={() => void saveBase()}>
          이 종류의 기본 항목으로 저장
        </button>
        <span role="status" className="muted small">
          {message}
        </span>
      </div>
    </details>
  )
}

function Roles({ store, record, choice, onPoint }: Props & { choice: AnalysisChoice }) {
  const type = choice.partType,
    part = scoped(record, choice),
    dims = dimensionsOf(part),
    suggested = suggestRoles(part, type),
    options = rolesFor(part, type, suggested.values()),
    status = useRef<HTMLParagraphElement>(null),
    [message, setMessage] = useState('')
  // 이미 사람이 쓴 역할은 다시 제안하지 않는다.
  const taken = new Set(dims.flatMap(i => i.role ?? [])),
    hints = new Map([...suggested].filter(([id, role]) => !taken.has(role) && !dims.find(i => i.id === id)?.role))
  const [opened, setOpened] = useState(hints.size > 0)
  if (options.length === 0 || dims.length === 0) return null
  const original = (id: string) => record.reading?.items.find(i => i.id === id)?.role,
    moved = [...hints.keys()].filter(id => {
      const role = original(id)
      return role && !allows(type, role)
    }).length,
    done = dims.filter(i => i.role).length
  const names = [...hints]
    .map(([id, role]) => `${dims.find(i => i.id === id)?.text ?? ''}=${roleName(role)}`)
    .join(', ')
  const apply = async () => {
    if (await store.changeReading(record.id, r => applySuggested(r, type, hints), `제안한 치수 역할 적용: ${names}`)) {
      setMessage(`역할 ${hints.size}개를 적용했습니다. 아래에서 고칠 수 있습니다.`)
      status.current?.focus()
    }
  }
  const pick = (id: string, text: string, value: string) =>
    void store.changeReading(
      record.id,
      r => setRoles(r, new Map([[id, isRole(value) ? value : null]])),
      isRole(value) ? `치수 역할: ${text}=${roleName(value)}` : `치수 역할 지움: ${text}`,
    )
  return (
    <details open={opened} onToggle={e => setOpened(e.currentTarget.open)}>
      <summary>
        치수 역할 {done}/{dims.length}
      </summary>
      <p className="muted small">계산과 추정에는 역할을 정하고 확정한 치수만 씁니다.</p>
      {hints.size > 0 && (
        <div className="notice">
          <p>
            제안이 맞는지 도면과 비교한 뒤 적용하세요.
            {moved > 0 && ` 다른 부품 종류에서 정한 역할 ${moved}개가 바뀝니다.`}
          </p>
          <button className="primary" onClick={() => void apply()}>
            제안 {hints.size}개 적용
          </button>
        </div>
      )}
      <p ref={status} role="status" tabIndex={-1} className="muted small">
        {message}
      </p>
      <ul className="values roles">
        {dims.map(i => {
          const hint = hints.get(i.id)
          return (
            <li key={i.id}>
              <button className="link" onClick={() => onPoint(i.id)} title="도면에서 위치 보기">
                {i.text}
              </button>
              {i.status === 'pending' && <span className="tag fix">확정 전</span>}
              <select
                aria-label={`${i.text}의 역할`}
                value={i.role ?? ''}
                onFocus={() => onPoint(i.id)}
                onChange={e => pick(i.id, i.text, e.target.value)}
              >
                <option value="">{hint ? `제안: ${roleName(hint)}` : '정하지 않음'}</option>
                {options.map(o => (
                  <option key={o} value={o}>
                    {roleName(o)}
                  </option>
                ))}
              </select>
            </li>
          )
        })}
      </ul>
    </details>
  )
}

function ResultGroup({ title, hint, results }: { title: string; hint: string; results: readonly Result[] }) {
  if (results.length === 0) return null
  return (
    <div className="results">
      <h3>
        {title} <span className="muted small">{hint}</span>
      </h3>
      <dl>
        {results.map(r => (
          <div key={r.key}>
            <dt>{CATALOG[r.key].label}</dt>
            <dd>
              {r.lines.map((l, i) => (
                <div key={i} className={l.warn ? 'line warn' : 'line'}>
                  {l.label && <span>{l.label}: </span>}
                  <b>{l.value}</b>
                  {l.warn && <span className="tag fix">확인 필요</span>}
                  {l.basis && <small className="muted">{l.basis}</small>}
                </div>
              ))}
              {r.missing.length > 0 && (
                <span className="muted">
                  {CATALOG[r.key].method === 'extract' ? r.missing.join(', ') : `필요한 것: ${r.missing.join(', ')}`}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
