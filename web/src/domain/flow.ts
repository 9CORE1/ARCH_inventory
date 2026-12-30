import { GRADES } from './labels'
import type { Summary } from './summary'
import type { Grade } from './types'

export type StepId = 'add' | 'check' | 'confirm' | 'catalog' | 'candidates' | 'parts' | 'handoff' | 'maintenance'
/** required: 전달 자료까지 꼭 거치는 단계, optional: 필요할 때만, separate: 도면 순서와 따로 쓰는 기능 */
export type Need = 'required' | 'optional' | 'separate'

export interface Step {
  readonly id: StepId
  readonly label: string
  /** 흐름 줄에 보이는 짧은 설명 */ readonly short: string
  readonly need: Need
  /** 이 단계를 누르면 여는 주소 */ readonly to: string
  readonly why: string
  readonly how: readonly string[]
  /** 다음 단계로 넘어가도 되는 때 */ readonly done: string
}

export const NEEDS: Record<Need, string> = {
  required: '꼭 필요한 단계',
  optional: '선택: 필요할 때만',
  separate: '따로 쓰는 기능',
}

export const FLOW: readonly Step[] = [
  {
    id: 'add',
    label: '도면 등록',
    short: '파일 올리기',
    need: 'required',
    to: '/add',
    why: '점검할 도면 파일을 올립니다. 도면은 이 브라우저 안에만 저장됩니다.',
    how: [
      '도면 등록 화면에 PDF·PNG·JPG 파일을 끌어다 놓습니다. 여러 장을 한 번에 올려도 됩니다.',
      '올리면 파일 점검이 바로 시작되고, 통과한 도면은 AI가 이어서 읽습니다.',
    ],
    done: '최근 등록 목록에 점검 결과가 나오면 다음으로 넘어가세요.',
  },
  {
    id: 'check',
    label: '파일 점검',
    short: '화질·방향 보완',
    need: 'required',
    to: '/?grade=fix,resupply',
    why: '흐림, 회전, 잘림처럼 AI가 잘못 읽을 만한 문제를 먼저 해결합니다.',
    how: [
      '이 단계를 누르면 "보완 필요"와 "원본 재요청" 도면만 골라 보여 줍니다. 목록에서 도면을 엽니다.',
      '점검 결과를 보고 고칩니다. 방향은 "제안대로 회전"으로 바꾸고, 문제가 아니면 "확인 처리"에 이유를 적습니다.',
      '도번·재질 같은 값이 없다고 나오면 "빠진 값 추가"로 넣고, 판독에 실패했으면 "다시 판독"을 누릅니다.',
      '"원본 재요청" 도면은 "재요청 문구"를 복사해 보내고, 새로 받은 파일을 등록합니다.',
    ],
    done: '도면이 "값 확인 필요"나 "판별 의뢰 가능"으로 바뀌면 다음으로 넘어가세요.',
  },
  {
    id: 'confirm',
    label: '값 확인',
    short: 'AI 값 확정',
    need: 'required',
    to: '/?grade=passed',
    why: 'AI가 읽은 도번·재질·치수·구멍을 도면과 비교해 사람이 확정합니다.',
    how: [
      '이 단계를 누르면 "값 확인 필요" 도면만 골라 보여 줍니다. 목록에서 도면을 엽니다.',
      '"확인할 값"을 하나씩 눌러 도면과 비교합니다. 맞으면 "확정", 틀리면 고친 뒤 확정합니다.',
      '도면의 값이 아니면 "도면 값 아님", 빠진 값이 있으면 "빠진 값 추가"를 누릅니다.',
    ],
    done: '도면이 "판별 의뢰 가능"으로 바뀌면 끝입니다. "보완 필요"로 나오면 파일 점검 단계를 보세요. 같은 화면에서 항목 분석과 3D 미리보기도 볼 수 있습니다.',
  },
  {
    id: 'catalog',
    label: '분류 정리',
    short: '종류별 정리',
    need: 'optional',
    to: '/catalog',
    why: '도면을 플랜지·축·브래킷 같은 물품 종류로 정리합니다.',
    how: [
      '시스템이 제안한 분류와 근거를 봅니다.',
      '맞는 것은 체크하고, 다르면 직접 고른 뒤 확정합니다.',
      '정리 목록은 분류별·재질별·크기별로 묶어 보고 CSV로 내려받을 수 있습니다.',
    ],
    done: '분류하지 않아도 다음 단계로 갈 수 있습니다.',
  },
  {
    id: 'candidates',
    label: '유사 후보',
    short: '비슷한 도면 비교',
    need: 'optional',
    to: '/candidates',
    why: '값이 겹치는 도면을 찾아 같은 점과 다른 점을 비교합니다.',
    how: [
      '기준이 될 도면을 고르면 비슷한 도면이 나옵니다.',
      '후보와의 비교 화면을 열어 구멍·나사·재질의 "중요 차이"부터 확인합니다.',
      '전문 솔루션에서 함께 볼 도면이면 "비교 대상으로 고르기"를 누릅니다.',
      '같은 부품인지 정하려면 비교 화면 아래쪽 "동일품 판정"에서 이유를 적고 판정합니다.',
    ],
    done: '고른 비교 대상은 전달 자료에 함께 담깁니다.',
  },
  {
    id: 'parts',
    label: '부품 묶음',
    short: '동일품 판정',
    need: 'optional',
    to: '/parts',
    why: '도번이 달라도 같은 부품인 도면을 하나로 묶습니다. AI가 아닌 사람이 판정합니다.',
    how: [
      '유사 후보에서 두 도면의 비교 화면을 열고, 아래쪽 "동일품 판정"으로 내려갑니다.',
      '판정한 이유를 적고 동일품·비동일품·추가 검토 가운데 하나를 누릅니다. 동일품은 확인 항목도 모두 체크해야 합니다.',
      '동일품으로 판정한 도면은 부품 묶음 화면에 모입니다.',
    ],
    done: '두 도면의 값 확인이 끝나고 중요 차이가 없어야 동일품으로 확정할 수 있습니다.',
  },
  {
    id: 'handoff',
    label: '전달 자료',
    short: 'ZIP 내려받기',
    need: 'required',
    to: '/handoff',
    why: '확인을 마친 도면과 비교 대상을 전문 솔루션에 넘길 파일 하나로 묶습니다.',
    how: [
      '내보낼 도면을 고르고 "전달 자료 내려받기"를 누릅니다.',
      '도면 원본이 들어가므로, 밖으로 보내도 되는 도면인지 먼저 확인합니다.',
    ],
    done: '보고서, 값 목록(CSV), JSON과 도면 원본이 담긴 ZIP 파일을 받으면 끝입니다.',
  },
  {
    id: 'maintenance',
    label: '예지보전',
    short: '설비 이상 확인',
    need: 'separate',
    to: '/maintenance',
    why: '설비의 측정값이 나빠지면 알리고, 살펴볼 부품의 도면으로 이어 줍니다.',
    how: [
      '처음이라면 "가상 설비 불러오기"로 먼저 살펴보세요.',
      '실제로 쓸 때는 설비를 등록하고, 설비 화면에서 부품과 도면을 연결한 뒤 센서를 추가합니다.',
      '센서마다 "기준과 의심 부품 설정"에서 부품을 고르고, "측정값 CSV 넣기"로 값을 넣습니다.',
      '알림이 뜨면 설비를 열어 의심 부품을 점검하고, 확인한 내용을 적은 뒤 "알림 처리"를 누릅니다.',
    ],
    done: '앱을 열어 둔 동안에만 판단하며, 문자나 메일로 알리지 않습니다.',
  },
]

const PATHS: Readonly<Record<string, StepId>> = {
  '/add': 'add',
  '/catalog': 'catalog',
  '/candidates': 'candidates',
  '/compare': 'candidates',
  '/parts': 'parts',
  '/handoff': 'handoff',
  '/maintenance': 'maintenance',
  '/equipment': 'maintenance',
}
/** 지금 화면이 속한 단계. grade는 대시보드에서 고른 결과이거나 열어 둔 도면의 결과다. */
export function stepOf(path: string, grade?: Grade | null): StepId | null {
  if (path === '/drawing' && !grade) return null
  if (path === '/drawing') return grade === 'passed' || grade === 'ready' ? 'confirm' : 'check'
  if (path !== '/') return PATHS[path] ?? null
  if (grade === 'passed') return 'confirm'
  return grade === 'fix' || grade === 'resupply' ? 'check' : null
}

export function neighborsOf(id: StepId): { readonly previous: StepId | null; readonly next: StepId | null } {
  const at = FLOW.findIndex(s => s.id === id)
  return { previous: FLOW[at - 1]?.id ?? null, next: FLOW[at + 1]?.id ?? null }
}

/** 지금 상태를 도면 수로 알린다. 도면 수로 셀 수 없는 단계는 null */
export function progressOf(id: StepId, { counts, queued }: Summary, total: number): string | null {
  if (id === 'add') return total > 0 ? `등록한 도면 ${total}장` : '아직 등록한 도면이 없습니다.'
  if (id !== 'check' && id !== 'confirm' && id !== 'handoff') return null
  if (total === 0) return '먼저 도면을 등록하세요.'
  if (id === 'confirm')
    return counts.passed > 0 ? `${GRADES.passed.label} ${counts.passed}장` : '지금 확인할 도면이 없습니다.'
  if (id === 'handoff')
    return counts.ready > 0 ? `${GRADES.ready.label} ${counts.ready}장` : '아직 값 확인을 마친 도면이 없습니다.'
  const left = (
    [
      ['점검 중', queued],
      [GRADES.fix.label, counts.fix],
      [GRADES.resupply.label, counts.resupply],
    ] as const
  ).filter(([, count]) => count > 0)
  return left.length > 0 ? left.map(([label, count]) => `${label} ${count}장`).join(' · ') : '보완할 도면이 없습니다.'
}
