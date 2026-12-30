/** 바로 세운 화면의 글자 조각. (x, y)는 글자 밑줄의 시작점, angle은 시계 방향 */
export interface Run {
  readonly text: string
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly angle: number
}

const MAX_GAP = 0.4,
  SPACE_GAP = 0.15,
  MAX_OVERLAP = 0.3,
  LINE_TOLERANCE = 0.2

/** PDF는 한 값을 여러 조각으로 저장하기도 한다. 같은 줄에서 바로 이어지는 조각만 합친다. */
export function mergeRuns(runs: readonly Run[]): Run[] {
  const placed = runs
    .filter(r => r.text.trim() && r.height > 0)
    .map(r => {
      const angle = Math.round(r.angle),
        a = (angle * Math.PI) / 180
      return {
        ...r,
        angle,
        along: r.x * Math.cos(a) + r.y * Math.sin(a),
        across: -r.x * Math.sin(a) + r.y * Math.cos(a),
      }
    })
    .sort(
      (a, b) =>
        a.angle - b.angle ||
        (Math.abs(a.across - b.across) > LINE_TOLERANCE * Math.min(a.height, b.height)
          ? a.across - b.across
          : a.along - b.along),
    )
  return placed
    .reduce<readonly (typeof placed)[number][]>((out, r) => {
      const last = out.at(-1),
        gap = last ? (r.along - last.along - last.width) / r.height : Infinity
      const joins =
        last &&
        last.angle === r.angle &&
        Math.abs(last.across - r.across) <= LINE_TOLERANCE * r.height &&
        gap > -MAX_OVERLAP &&
        gap < MAX_GAP
      if (!joins) return [...out, r]
      return [
        ...out.slice(0, -1),
        {
          ...last,
          text: `${last.text}${gap > SPACE_GAP && !last.text.endsWith(' ') ? ' ' : ''}${r.text}`,
          width: r.along + r.width - last.along,
          height: Math.max(last.height, r.height),
        },
      ]
    }, [])
    .map(({ along: _a, across: _c, ...r }) => ({ ...r, text: r.text.trim() }))
}
