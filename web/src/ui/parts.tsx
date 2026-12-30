import { useEffect, useRef, type ReactNode } from 'react'
import { GRADES } from '../domain/labels'
import { rotateBox } from '../domain/geometry'
import type { Bbox, Choice, DrawingRecord, Grade, Rotation } from '../domain/types'

/** 점검은 통과했지만 아직 읽지 않은 도면은 결과로 세지 않고 대기로 보여 준다. */
export function GradeBadge({ record, grade }: { record: DrawingRecord; grade: Grade | undefined }) {
  if (!grade) return <span className="badge queued">점검 중</span>
  if (grade === 'passed' && !record.reading) return <span className="badge queued">판독 대기</span>
  return <span className={`badge ${grade}`}>{GRADES[grade].label}</span>
}

/** 값이 있는 자리를 도면에서 잘라 크게 보여 준다. 글자는 읽는 방향으로 돌린다. */
export function Snippet({
  canvas,
  bbox,
  rotation,
  turn,
}: {
  canvas: HTMLCanvasElement | null
  bbox: Bbox
  rotation: Rotation
  turn: Rotation
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const out = ref.current,
      c = out?.getContext('2d')
    if (!canvas || !out || !c) return
    const [x0, y0, x1, y1] = rotateBox(bbox, rotation),
      pad = Math.max(canvas.width, canvas.height) * 0.008
    const x = x0 * canvas.width - pad,
      y = y0 * canvas.height - pad,
      w = (x1 - x0) * canvas.width + pad * 2,
      h = (y1 - y0) * canvas.height + pad * 2
    const vertical = turn % 180 !== 0
    out.width = Math.ceil((vertical ? h : w) * 2)
    out.height = Math.ceil((vertical ? w : h) * 2)
    c.fillStyle = '#ffffff'
    c.fillRect(0, 0, out.width, out.height)
    c.translate(out.width / 2, out.height / 2)
    c.rotate((turn * Math.PI) / 180)
    c.drawImage(canvas, x, y, w, h, -w, -h, w * 2, h * 2)
  }, [canvas, bbox, rotation, turn])
  return <canvas ref={ref} className="snippet" role="img" aria-label="도면에서 잘라낸 부분" />
}

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' })
export const formatSize = (n: number) =>
  n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))}KB` : `${(n / 1024 / 1024).toFixed(1)}MB`

export function download(data: BlobPart, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type })),
    a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

interface ConfirmProps {
  title: string
  children: ReactNode
  action: string
  onConfirm: () => void
  onClose: () => void
}
export function Confirm({ title, children, action, onConfirm, onClose }: ConfirmProps) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    d?.showModal()
    return () => d?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={e => {
        e.preventDefault()
        onClose()
      }}
      aria-labelledby="confirm-title"
    >
      <h2 id="confirm-title">{title}</h2>
      <p>{children}</p>
      <div className="row end">
        <button onClick={onClose}>취소</button>
        <button
          className="danger"
          onClick={() => {
            onClose()
            onConfirm()
          }}
        >
          {action}
        </button>
      </div>
    </dialog>
  )
}

export const linkTo = (page: 'drawing' | 'candidates' | 'compare' | 'equipment', id: string, other?: string): string =>
  `#/${page}?${new URLSearchParams(other ? { id, with: other } : { id })}`

export function DecisionTag({ decision }: { decision: { readonly choice: Choice; readonly stale: boolean } | null }) {
  if (!decision) return null
  if (decision.stale) return <span className="tag fix">값이 바뀜: 다시 확인</span>
  return <span className={`tag ${decision.choice}`}>{decision.choice === 'selected' ? '비교 대상' : '제외함'}</span>
}
