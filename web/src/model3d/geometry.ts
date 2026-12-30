import { BoxGeometry, ExtrudeGeometry, Path, Shape, type BufferGeometry } from 'three'
import type { Section, Solid } from './solid'

const CURVE = 48
const circle = <T extends Path>(path: T, x: number, y: number, radius: number): T => {
  path.absarc(x, y, radius, 0, Math.PI * 2, false)
  return path
}

/** 원통 한 토막. 축은 z 방향이고 z=start에서 시작한다. */
function sectionGeometry({ outer, length, holes }: Section, bore: number, start: number): BufferGeometry {
  const face = circle(new Shape(), 0, 0, outer / 2),
    at = (i: number) => (Math.PI * 2 * i) / (holes?.count ?? 1) + Math.PI / 2
  const bolts = holes
    ? Array.from({ length: holes.count }, (_, i) =>
        circle(new Path(), (Math.cos(at(i)) * holes.pcd) / 2, (Math.sin(at(i)) * holes.pcd) / 2, holes.size / 2),
      )
    : []
  // three의 holes는 바꿔 끼울 수 없어, 방금 만든 모양에 넣기만 한다.
  face.holes.push(...(bore > 0 ? [circle(new Path(), 0, 0, bore / 2)] : []), ...bolts)
  return new ExtrudeGeometry(face, { depth: length, bevelEnabled: false, curveSegments: CURVE }).translate(0, 0, start)
}

/** 모양의 가운데가 원점이고, 둥근 부품의 축은 왼쪽에서 오른쪽(x)이다. */
export function geometriesOf(solid: Solid): readonly BufferGeometry[] {
  if (solid.kind === 'box') return [new BoxGeometry(solid.width, solid.height, solid.thickness)]
  const total = solid.sections.reduce((n, s) => n + s.length, 0)
  return solid.sections.map((s, i) =>
    sectionGeometry(s, solid.bore, solid.sections.slice(0, i).reduce((n, x) => n + x.length, 0) - total / 2).rotateY(
      Math.PI / 2,
    ),
  )
}
