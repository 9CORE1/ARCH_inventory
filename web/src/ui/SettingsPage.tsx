import { useEffect, useState, type FormEvent } from 'react'
import { DEFAULT_SETTINGS, parseSettings, type Settings } from '../domain/settings'
import { createBackup, restoreBackup } from '../storage/backup'
import { storageStatus, type StorageStatus } from '../storage/persistence'
import { clearAll } from '../storage/repository'
import { Confirm, download, formatSize } from './parts'
import { ProfileTable } from './ProfileTable'
import { loadSamples } from './samples'
import type { DrawingsStore } from './useDrawings'

const FIELDS: readonly (readonly [
  (
    | 'minDpi'
    | 'warnDpi'
    | 'minLongEdgePx'
    | 'warnLongEdgePx'
    | 'minSharpness'
    | 'maxSkewDeg'
    | 'allowanceDiameter'
    | 'allowanceLength'
  ),
  string,
  string,
  number,
])[] = [
  ['minDpi', '스캔 해상도: 재요청 기준', 'dpi 미만', 1],
  ['warnDpi', '스캔 해상도: 보완 기준', 'dpi 미만', 1],
  ['minLongEdgePx', '이미지 긴 변: 재요청 기준', 'px 미만', 1],
  ['warnLongEdgePx', '이미지 긴 변: 보완 기준', 'px 미만', 1],
  ['minSharpness', '선명도: 재요청 기준', '미만 (0~1)', 0.01],
  ['maxSkewDeg', '기울기: 보완 기준', '도 초과', 0.1],
]

const ALLOWANCES: typeof FIELDS = [
  ['allowanceDiameter', '소재 지름 여유', 'mm', 0.5],
  ['allowanceLength', '소재 길이 여유', 'mm', 0.5],
]

export function SettingsPage({ store }: { store: DrawingsStore }) {
  const [form, setForm] = useState(() => store.settings),
    [message, setMessage] = useState(''),
    [analysisMessage, setAnalysisMessage] = useState('')
  const [pending, setPending] = useState<'clear' | File | null>(null)
  const [storage, setStorage] = useState<StorageStatus | null>(null)
  useEffect(() => {
    void storageStatus().then(setStorage)
  }, [store.records.length])
  const fields = (list: typeof FIELDS) => (
    <div className="fields">
      {list.map(([key, label, unit, step]) => (
        <label key={key}>
          {label}
          <span className="row">
            <input
              type="number"
              step={step}
              required
              value={Number.isNaN(form[key]) ? '' : form[key]}
              onChange={e => setForm({ ...form, [key]: e.target.valueAsNumber })}
            />
            {unit}
          </span>
        </label>
      ))}
    </div>
  )
  /** 누른 단추가 맡은 항목만 저장한다. 다른 칸에 적다 만 값은 함께 저장하지 않는다. */
  const save = async (e: FormEvent, part: Partial<Settings>, say: (text: string) => void, saved: string) => {
    e.preventDefault()
    try {
      parseSettings({ ...store.settings, ...part })
    } catch {
      say('저장하지 않았습니다. 값의 범위를 확인하세요. 재요청 기준은 보완 기준보다 클 수 없습니다.')
      return
    }
    if (await store.changeSettings(now => ({ ...now, ...part }))) say(saved)
  }
  const { profiles, allowanceDiameter, allowanceLength, rules: _rules, categories: _categories, ...rest } = form,
    analysisPart = { profiles, allowanceDiameter, allowanceLength }
  const backup = () =>
    store.attempt(async () =>
      download(
        await createBackup(),
        `도면사전분석_백업_${new Date().toLocaleDateString('sv-SE')}.dpbackup`,
        'application/octet-stream',
      ),
    )
  const restore = (file: File) =>
    store.attempt(async () => {
      const count = await restoreBackup(file)
      setForm(await store.refreshSettings())
      setMessage(`도면 ${count}장을 되돌렸습니다.`)
      void store.runQueue()
    })
  return (
    <>
      <div className="title">
        <h1>설정</h1>
      </div>
      <p role="status" className={message ? 'notice' : ''}>
        {message}
      </p>
      <section>
        <h2>점검 기준</h2>
        <p className="muted">초기값은 시험용 샘플로 정했습니다. 실제 도면으로 확인하면서 맞추세요.</p>
        <form onSubmit={e => void save(e, rest, setMessage, '저장했습니다. 모든 도면의 결과에 바로 반영됩니다.')}>
          {fields(FIELDS)}
          <label className="check">
            <input
              type="checkbox"
              checked={form.requireUnit}
              onChange={e => setForm({ ...form, requireUnit: e.target.checked })}
            />
            단위 표기가 없으면 보완 대상으로 봅니다
          </label>
          <div className="row">
            <button className="primary">기준 저장</button>
            <button type="button" onClick={() => setForm({ ...DEFAULT_SETTINGS, ...analysisPart })}>
              초기값으로 채우기
            </button>
          </div>
        </form>
      </section>
      <section>
        <h2>항목 분석 기본값</h2>
        <p className="muted">부품 종류를 정할 때 처음 켜지는 항목입니다. 도면에서 이미 고른 항목은 바뀌지 않습니다.</p>
        <form
          onSubmit={e =>
            void save(
              e,
              analysisPart,
              setAnalysisMessage,
              '저장했습니다. 항목은 다음에 종류를 정하는 도면부터, 여유는 모든 도면에 적용됩니다.',
            )
          }
        >
          <ProfileTable profiles={form.profiles} onChange={profiles => setForm({ ...form, profiles })} />
          <h3>소재 크기를 추정할 때 더하는 여유</h3>
          {fields(ALLOWANCES)}
          <div className="row">
            <button className="primary">분석 기본값 저장</button>
            <span role="status" className="muted">
              {analysisMessage}
            </span>
          </div>
        </form>
      </section>
      <section>
        <h2>샘플 도면</h2>
        <p>
          정상 도면과 저해상도, 흐림, 회전, 잘림, 암호, 손상, 중복 사례를 모은 가상 도면 12장입니다. 지금 있는 도면은
          그대로 둡니다.
        </p>
        <button onClick={() => void loadSamples(store)}>샘플 도면 불러오기</button>
      </section>
      <section>
        <h2>백업과 복원</h2>
        <p>
          도면은 이 브라우저에만 저장됩니다. 브라우저 데이터를 지우면 함께 사라지므로 중요한 자료는 백업하세요.{' '}
          <strong>백업 파일에는 도면 원본, 동일품 판정과 이유, 표기 규칙, 분류, 설비 자료가 들어 있습니다.</strong>
        </p>
        {storage && (
          <p className="muted">
            사용 중 {formatSize(storage.usage)} / 사용 가능 {formatSize(storage.quota)}.{' '}
            {storage.persisted
              ? '브라우저가 임의로 지우지 않도록 설정되었습니다.'
              : '저장 공간이 부족하면 브라우저가 자료를 지울 수 있으니 자주 백업하세요.'}
          </p>
        )}
        <div className="row">
          <button onClick={() => void backup()}>백업 파일 내려받기</button>
          <label className="button">
            백업 파일로 복원
            <input
              className="hidden"
              type="file"
              accept=".dpbackup"
              onChange={e => {
                setPending(e.target.files?.[0] ?? null)
                e.target.value = ''
              }}
            />
          </label>
        </div>
      </section>
      <section>
        <h2>초기화</h2>
        <p>
          도면 원본, 처리 이력, 동일품 판정을 모두 지웁니다. 점검 기준, 표기 규칙, 분류 목록, 예지보전 설비는 남습니다.
        </p>
        <button className="danger" onClick={() => setPending('clear')}>
          모든 도면 지우기
        </button>
      </section>
      {pending === 'clear' && (
        <Confirm
          title="모든 도면을 지울까요?"
          action="모두 지우기"
          onClose={() => setPending(null)}
          onConfirm={() => void store.attempt(clearAll)}
        >
          도면 {store.records.length}장과 동일품 판정이 지워지며 되돌릴 수 없습니다.
        </Confirm>
      )}
      {pending instanceof File && (
        <Confirm
          title="백업으로 되돌릴까요?"
          action="복원"
          onClose={() => setPending(null)}
          onConfirm={() => void restore(pending)}
        >
          지금 있는 도면 {store.records.length}장, 동일품 판정, 예지보전 설비, 설정은 백업 내용으로 바뀝니다. 판정,
          설비, 분석 기본값, 표기 규칙, 분류 목록이 없던 때의 백업이면 지금 것을 그대로 둡니다.
        </Confirm>
      )}
    </>
  )
}
