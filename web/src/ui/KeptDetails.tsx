import type { ReactNode } from 'react'
import { isFlag, useKept } from './visits'

interface Props {
  /** 화면 안에서 겹치지 않는 이름 */ readonly name: string
  readonly startOpen?: boolean
  readonly children: ReactNode
}
/** 뒤로 가기로 돌아왔을 때 펴고 접은 상태가 남는 묶음 */
export function KeptDetails({ name, startOpen = false, children }: Props) {
  const [open, setOpen] = useKept(name, startOpen, isFlag)
  return (
    <details open={open} onToggle={e => setOpen(e.currentTarget.open)}>
      {children}
    </details>
  )
}
