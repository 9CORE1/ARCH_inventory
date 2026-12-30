import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { missingSides } from '../domain/evaluate'
import { rotateBox, unrotateBox } from '../domain/geometry'
import { ITEMS } from '../domain/labels'
import type { Bbox, DrawingRecord, PageInspection, Rotation } from '../domain/types'
import { drawImage } from '../inspect/inspectFile'
import { openPdf, renderPage } from '../inspect/pdf'
import { loadFile } from '../storage/repository'

const SIDES = ['top', 'right', 'bottom', 'left'] as const,
  ZOOMS = [1, 1.5, 2, 3] as const,
  RENDER_EDGE = 2000,
  MAX_RENDER_EDGE = 5000

async function draw(
  record: DrawingRecord,
  page: PageInspection,
  rotation: Rotation,
  edge: number,
): Promise<HTMLCanvasElement> {
  const bytes = await loadFile(record.id),
    canvas = document.createElement('canvas')
  if (!bytes) throw new Error('원본 파일이 없습니다.')
  if (page.kind === 'image') {
    await drawImage(bytes, edge, canvas, rotation)
    return canvas
  }
  const doc = await openPdf(bytes)
  try {
    await renderPage(await doc.getPage(page.page), edge, canvas, rotation)
    return canvas
  } finally {
    await doc.loadingTask.destroy()
  }
}

interface Props {
  record: DrawingRecord
  page: PageInspection
  rotation: Rotation
  showCrop?: boolean
  /** 없으면 회전 단추를 숨긴다 */ onRotate?: (to: Rotation) => void
  selected: string | null
  onSelect: (id: string) => void
  drawing?: boolean
  draft?: Bbox | null
  onDraw?: (b: Bbox) => void
  onCanvas?: (c: HTMLCanvasElement | null) => void
  /** 비교 결과에 따른 표시. 있으면 여기에 든 값만 보여 준다 */ tones?: ReadonlyMap<string, string>
  /** 고른 값과 함께 강조할 자리 */ highlighted?: readonly string[] | undefined
}
export function Viewer({
  record,
  page,
  rotation,
  showCrop,
  onRotate,
  selected,
  onSelect,
  drawing,
  draft,
  onDraw,
  onCanvas,
  tones,
  highlighted,
}: Props) {
  const host = useRef<HTMLDivElement>(null),
    [zoom, setZoom] = useState(1),
    [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const edge = Math.min(MAX_RENDER_EDGE, RENDER_EDGE * zoom)
  useEffect(() => {
    let active = true
    setState('loading')
    onCanvas?.(null)
    draw(record, page, rotation, edge)
      .then(canvas => {
        if (!active) return
        canvas.setAttribute('role', 'img')
        canvas.setAttribute('aria-label', `${record.name} ${page.page}쪽`)
        host.current?.replaceChildren(canvas)
        setState('ready')
        onCanvas?.(canvas)
      })
      .catch((e: unknown) => {
        console.error('도면 표시 실패:', e)
        if (active) setState('error')
      })
    return () => {
      active = false
    }
    // 확인 처리 등 다른 정보가 바뀔 때는 다시 그리지 않는다.
  }, [record.id, page.page, rotation, edge])
  const paper = useRef<HTMLDivElement>(null),
    stage = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = stage.current,
      target = selected ? paper.current?.querySelector<HTMLElement>('.mark.main') : null
    if (box && target)
      box.scrollTo({
        left: target.offsetLeft + target.offsetWidth / 2 - box.clientWidth / 2,
        top: target.offsetTop + target.offsetHeight / 2 - box.clientHeight / 2,
      })
  }, [selected, zoom, state])
  const items =
    record.reading?.items.filter(i => i.page === page.page && i.status !== 'ignored' && (!tones || tones.has(i.id))) ??
    []
  const turn = (by: 90 | 270) => onRotate?.(((rotation + by) % 360) as Rotation)
  const cropped = showCrop ? missingSides(page).map(s => SIDES[(SIDES.indexOf(s) + rotation / 90) % 4]!) : []
  return (
    <div className="viewer">
      <div className="row toolbar">
        {onRotate && (
          <>
            <button onClick={() => turn(270)}>↺ 왼쪽으로</button>
            <button onClick={() => turn(90)}>↻ 오른쪽으로</button>
          </>
        )}
        <label>
          확대{' '}
          <select value={zoom} onChange={e => setZoom(Number(e.target.value))}>
            {ZOOMS.map(z => (
              <option key={z} value={z}>
                {z * 100}%
              </option>
            ))}
          </select>
        </label>
        <span role="status" className="muted">
          {state === 'loading' ? '도면을 그리는 중…' : state === 'error' ? '도면을 표시하지 못했습니다.' : ''}
        </span>
      </div>
      <div className="stage" ref={stage}>
        <div className="paper" ref={paper} style={{ width: `${zoom * 100}%` }}>
          <div ref={host} />
          {state === 'ready' &&
            cropped.map(s => (
              <span key={s} className={`crop ${s}`}>
                잘림 의심
              </span>
            ))}
          {state === 'ready' &&
            items.map(i => (
              <button
                key={i.id}
                tabIndex={-1}
                className={`mark ${tones?.get(i.id) ?? (i.kind === 'unread' ? 'unread' : i.status)}${i.id === selected ? ' on main' : highlighted?.includes(i.id) ? ' on' : ''}`}
                style={place(rotateBox(i.bbox, rotation))}
                title={`${ITEMS[i.kind]} ${i.text}`}
                aria-label={`${ITEMS[i.kind]} ${i.text} 위치`}
                onClick={() => onSelect(i.id)}
              />
            ))}
          {draft && <span className="mark on" style={place(rotateBox(draft, rotation))} />}
          {drawing && state === 'ready' && <BoxTool onDraw={b => onDraw?.(unrotateBox(b, rotation))} />}
        </div>
      </div>
    </div>
  )
}

const place = ([x0, y0, x1, y1]: Bbox) => ({
  left: `${x0 * 100}%`,
  top: `${y0 * 100}%`,
  width: `${(x1 - x0) * 100}%`,
  height: `${(y1 - y0) * 100}%`,
})
const MIN_DRAG = 0.003

/** 끌어서 값이 있는 자리를 표시한다. */
function BoxTool({ onDraw }: { onDraw: (b: Bbox) => void }) {
  const [from, setFrom] = useState<readonly [number, number] | null>(null),
    [to, setTo] = useState<readonly [number, number] | null>(null)
  const at = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect(),
      clamp = (v: number) => Math.min(1, Math.max(0, v))
    return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)] as const
  }
  const box: Bbox | null =
    from && to
      ? [Math.min(from[0], to[0]), Math.min(from[1], to[1]), Math.max(from[0], to[0]), Math.max(from[1], to[1])]
      : null
  const end = () => {
    if (box && box[2] - box[0] > MIN_DRAG && box[3] - box[1] > MIN_DRAG) onDraw(box)
    setFrom(null)
    setTo(null)
  }
  return (
    <div
      className="boxtool"
      aria-label="값 위치 표시"
      onPointerDown={e => {
        e.currentTarget.setPointerCapture(e.pointerId)
        setFrom(at(e))
        setTo(null)
      }}
      onPointerMove={e => {
        if (from) setTo(at(e))
      }}
      onPointerUp={end}
      onPointerCancel={() => {
        setFrom(null)
        setTo(null)
      }}
    >
      {box && <span className="mark on" style={place(box)} />}
    </div>
  )
}
