import { useCallback, useEffect, useState } from 'react'
import { AddPage } from './AddPage'
import { CandidatePage } from './CandidatePage'
import { CatalogPage } from './CatalogPage'
import { ComparePage } from './ComparePage'
import { DetailPage } from './DetailPage'
import { EquipmentPage } from './EquipmentPage'
import { HandoffPage } from './HandoffPage'
import { GuidePanel } from './GuidePanel'
import { Header } from './Header'
import { homeLink, HomePage } from './HomePage'
import { MaintenancePage } from './MaintenancePage'
import { PartsPage } from './PartsPage'
import { SettingsPage } from './SettingsPage'
import { stepOf } from '../domain/flow'
import { GRADES } from '../domain/labels'
import type { Grade } from '../domain/types'
import { useDrawings } from './useDrawings'
import { useGuide } from './useGuide'
import { cameFrom, useVisits } from './visits'

interface Route {
  readonly path: string
  readonly id: string | null
  readonly other: string | null
  /** 대시보드에서 골라 볼 결과. 비어 있으면 모두 */ readonly grades: readonly Grade[]
}
const isGrade = (x: string): x is Grade => Object.hasOwn(GRADES, x)

const parse = (hash: string): Route => {
  const [path = '/', query = ''] = (hash.slice(1) || '/').split('?')
  const params = new URLSearchParams(query)
  return {
    path,
    id: params.get('id'),
    other: params.get('with'),
    grades: (params.get('grade') ?? '').split(',').filter(isGrade),
  }
}
/** 대시보드에서 골라 보는 결과만 바꿀 때는 보던 자리를 지킨다. */
const onlyGrades = (from: string, to: string): boolean => {
  const [a, b] = [parse(from), parse(to)]
  return a.path === b.path && a.id === b.id && a.other === b.other
}

function useRoute(): Route & { readonly visit: number } {
  const [route, setRoute] = useState(() => parse(location.hash)),
    update = useCallback(() => setRoute(parse(location.hash)), []),
    visit = useVisits(update, onlyGrades)
  return { ...route, visit }
}

export function App() {
  const { path, id, other, grades, visit } = useRoute(),
    store = useDrawings(),
    opened = path === '/drawing' && id ? store.evaluations.get(id)?.grade : grades[0],
    guide = useGuide(stepOf(path, opened), path === '/' && store.ready && store.records.length === 0)
  // 도면에서 돌아올 때 골라 보던 목록을 그대로 연다.
  const [home, setHome] = useState('#/'),
    list = grades.join()
  useEffect(() => {
    if (path === '/') setHome(homeLink(list))
  }, [path, list])
  const page = () => {
    if (!store.ready) return <p className="muted">불러오는 중… 오래 걸리면 이 앱을 연 다른 탭을 닫아 주세요.</p>
    if (path === '/add') return <AddPage store={store} />
    if (path === '/settings') return <SettingsPage store={store} />
    if (path === '/drawing') {
      // 새로고침하면 home은 비지만, 바로 앞 화면은 방문 기록에 남아 있다.
      const from = cameFrom()
      return <DetailPage key={id} store={store} id={id} home={from && parse(from).path === '/' ? from : home} />
    }
    if (path === '/candidates') return <CandidatePage key={`${visit}|${id}`} store={store} id={id} />
    if (path === '/catalog') return <CatalogPage key={visit} store={store} />
    if (path === '/compare') return <ComparePage store={store} id={id} other={other} />
    if (path === '/parts') return <PartsPage store={store} />
    if (path === '/handoff') return <HandoffPage store={store} />
    if (path === '/maintenance') return <MaintenancePage store={store} />
    if (path === '/equipment') return <EquipmentPage key={id} store={store} id={id} />
    return <HomePage key={visit} store={store} grades={grades} />
  }
  return (
    <>
      <Header path={path} guide={guide} />
      <main>
        {!isSecureContext && (
          <p role="alert" className="alert">
            이 주소에서는 파일을 등록할 수 없습니다. HTTPS 또는 localhost로 접속하세요.
          </p>
        )}
        {store.errors.length > 0 && (
          <div role="alert" className="alert">
            <ul>
              {store.errors.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
            <button onClick={store.dismissErrors}>닫기</button>
          </div>
        )}
        {store.ready && <GuidePanel store={store} guide={guide} />}
        {page()}
      </main>
      <footer>
        도면은 이 브라우저 안에서만 처리하고 저장합니다. AI는 동일품을 판정하지 않으며, '동일품'은 사람이 확정한
        기록입니다.
      </footer>
    </>
  )
}
