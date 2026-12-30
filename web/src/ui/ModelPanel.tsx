import { useEffect, useMemo, useRef, useState } from 'react'
import type { DrawingRecord } from '../domain/types'
import type { Controller, View } from '../model3d/scene'
import { modelOf, type Model, type Solid } from '../model3d/solid'

const VIEWS: readonly (readonly [View, string])[] = [
  ['oblique', '비스듬히'],
  ['front', '앞에서'],
  ['side', '옆에서'],
]

/** 확정한 치수로 그린 대략적인 모양. 무엇을 가정했고 무엇을 그리지 않았는지 함께 보여 준다. */
export function ModelPanel({ record }: { record: DrawingRecord }) {
  const { model, problems } = useMemo(() => modelOf(record), [record])
  return (
    <section className="model">
      <div className="row">
        <h2>3D 미리보기</h2>
        <span className="tag">대략적인 모양</span>
      </div>
      {model ? (
        <Shown model={model} />
      ) : (
        <>
          <p className="muted">사람이 확정한 치수로만 그립니다. 아래 값이 정해지면 모양이 나옵니다.</p>
          <p>필요한 것: {problems.join(', ')}</p>
          {record.analysis?.partType === 'ring' && problems.includes('내경') && (
            <p className="muted small">구멍이 없는 막힌 원판은 아직 그릴 수 없습니다.</p>
          )}
        </>
      )}
    </section>
  )
}

function Shown({ model }: { model: Model }) {
  // 모양이 같으면 다른 값을 고쳐도 보던 방향을 지킨다.
  const key = JSON.stringify(model.solid),
    solid = useMemo(() => JSON.parse(key) as Solid, [key])
  return (
    <>
      <p className="notice">
        확정한 치수와 단순한 가정으로 그렸습니다. <strong>제작이나 검사에 쓰지 마세요.</strong>
      </p>
      {model.unsettled && (
        <p className="warn">확인하지 않았거나 뜻을 알 수 없는 값이 남아 있어 빠진 모양이 있을 수 있습니다.</p>
      )}
      <Canvas key={key} solid={solid} label={`대략적인 3D 모양: ${model.size}. ${model.assumed.join('. ')}`} />
      <p>
        <b>{model.size}</b>
      </p>
      <h3>가정한 것</h3>
      <ul>
        {model.assumed.map(a => (
          <li key={a}>{a}</li>
        ))}
      </ul>
      <h3>그리지 않은 것</h3>
      <ul>
        {model.omitted.map(o => (
          <li key={o}>{o}</li>
        ))}
      </ul>
    </>
  )
}

function Canvas({ solid, label }: { solid: Solid; label: string }) {
  const box = useRef<HTMLDivElement>(null),
    [controller, setController] = useState<Controller | null>(null),
    [failed, setFailed] = useState<string | null>(null),
    [attempt, setAttempt] = useState(0),
    [through, setThrough] = useState(false)
  useEffect(() => {
    let stopped = false,
      made: Controller | null = null
    const clear = () => {
      made?.dispose()
      made = null
    }
    // 3D 기능은 크므로 필요할 때만 받는다. 파일은 모두 이 앱 안에 있다.
    const fail = (message: string, e?: unknown) => {
      if (e) console.error('3D 표시 실패:', e)
      if (!stopped) setFailed(message)
    }
    void import('../model3d/scene').then(
      ({ mount }) => {
        if (stopped || !box.current) return
        try {
          made = mount(box.current, solid, () => {
            clear()
            fail('3D 표시가 끊겼습니다. 다시 시도를 누르세요.')
          })
          setController(made)
        } catch (e) {
          fail('이 브라우저에서 3D를 표시하지 못했습니다. 그래픽 가속 설정을 확인하세요.', e)
        }
      },
      (e: unknown) => fail('3D 기능을 불러오지 못했습니다. 화면을 새로 고치세요.', e),
    )
    return () => {
      stopped = true
      clear()
    }
  }, [solid, attempt])
  const retry = () => {
    setController(null)
    setThrough(false)
    setFailed(null)
    setAttempt(attempt + 1)
  }
  if (failed)
    return (
      <div key="failed" role="alert" className="alert">
        <p>{failed}</p>
        <button onClick={retry}>다시 시도</button>
      </div>
    )
  const act = (name: string, text: string, run: (c: Controller) => void) => (
    <button
      key={name}
      aria-label={name}
      disabled={!controller}
      onClick={() => {
        if (controller) run(controller)
      }}
    >
      {text}
    </button>
  )
  return (
    <>
      {/* key가 없으면 React가 이 상자를 안내 상자로 다시 써서 그림이 남는다. */}
      <div key="box" className="model-box" ref={box} role="img" aria-label={label} />
      <div className="row model-tools" role="group" aria-label="3D 보기">
        {VIEWS.map(([view, name]) => act(name, name, c => c.look(view)))}
        {act('왼쪽으로 돌리기', '↺', c => c.turn(-15, 0))}
        {act('오른쪽으로 돌리기', '↻', c => c.turn(15, 0))}
        {act('위에서 보기', '⤒', c => c.turn(0, 15))}
        {act('아래에서 보기', '⤓', c => c.turn(0, -15))}
        {act('왼쪽 부분 보기', '←', c => c.slide(-0.2))}
        {act('오른쪽 부분 보기', '→', c => c.slide(0.2))}
        {act('확대', '+', c => c.zoom(1.25))}
        {act('축소', '−', c => c.zoom(0.8))}
        <button
          aria-pressed={through}
          disabled={!controller}
          onClick={() => {
            controller?.seeThrough(!through)
            setThrough(!through)
          }}
        >
          속 비춰 보기
        </button>
      </div>
      <p className="muted small">그림을 좌우로 끌면 돌아갑니다. 확대했을 때는 ← → 단추로 옆 부분을 봅니다.</p>
    </>
  )
}
