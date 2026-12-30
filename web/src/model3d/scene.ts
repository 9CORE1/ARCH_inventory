import {
  AmbientLight,
  Color,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  FrontSide,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Scene,
  Sphere,
  Spherical,
  Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { geometriesOf } from './geometry'
import type { Solid } from './solid'

export type View = 'oblique' | 'front' | 'side'
export interface Controller {
  readonly look: (view: View) => void
  readonly turn: (right: number, up: number) => void
  /** 보이는 폭의 몇 배만큼 옆을 볼지 */ readonly slide: (share: number) => void
  readonly zoom: (times: number) => void
  readonly seeThrough: (on: boolean) => void
  readonly dispose: () => void
}

const EDGE_ANGLE = 30,
  MARGIN = 1.08,
  MIN_ZOOM = 0.5,
  MAX_ZOOM = 8,
  POLE = 0.02
const VIEWS: Readonly<Record<Solid['kind'], Readonly<Record<View, readonly [number, number, number]>>>> = {
  round: { oblique: [-1, 0.6, 1.2], front: [-1, 0, 0], side: [0, 0, 1] },
  box: { oblique: [-0.8, 0.7, 1.2], front: [0, 0, 1], side: [1, 0, 0] },
}

/** 상자 안에 3D 모양을 그린다. 바뀔 때만 다시 그려 전력을 아낀다. WebGL을 쓸 수 없으면 예외를 던진다. */
export function mount(box: HTMLElement, solid: Solid, onLost: () => void): Controller {
  // 모양을 먼저 만든다. 여기서 실패하면 WebGL 자원을 잡지 않는다.
  const solids = geometriesOf(solid),
    edges = solids.map(g => new EdgesGeometry(g, EDGE_ANGLE)),
    renderer = new WebGLRenderer({ antialias: true }),
    canvas = renderer.domElement,
    scene = new Scene(),
    camera = new OrthographicCamera(),
    light = new DirectionalLight(0xffffff, 2.2)
  const skin = new MeshStandardMaterial({
      color: 0x9fb3cc,
      roughness: 0.65,
      metalness: 0.1,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    }),
    ink = new LineBasicMaterial({ color: 0x14202e })
  const meshes = solids.map(g => new Mesh(g, skin))
  // 토막마다 가운데가 다르므로 원점에서 가장 먼 점까지의 거리로 화면에 맞춘다.
  const radius = Math.max(
    ...solids.map(g => {
      g.computeBoundingSphere()
      const s = g.boundingSphere ?? new Sphere()
      return s.center.length() + s.radius
    }),
  )
  scene.background = new Color(0xf7f9fc)
  scene.add(new AmbientLight(0xffffff, 1.6), camera, ...meshes, ...edges.map(e => new LineSegments(e, ink)))
  camera.add(light)
  light.position.set(0.4, 0.8, 1).multiplyScalar(radius)
  const controls = new OrbitControls(camera, canvas),
    draw = () => renderer.render(scene, camera)
  controls.enableZoom = false
  controls.enablePan = false
  // 좌우로 끌면 모양을 돌리고, 위아래로 밀면 쪽을 넘길 수 있게 한다.
  canvas.style.touchAction = 'pan-y'
  const fit = () => {
    const width = Math.max(1, box.clientWidth),
      height = Math.max(1, box.clientHeight),
      half = (radius * MARGIN) / Math.min(1, width / height)
    renderer.setPixelRatio(Math.min(2, devicePixelRatio))
    renderer.setSize(width, height)
    camera.top = half
    camera.bottom = -half
    camera.right = (half * width) / height
    camera.left = -camera.right
    camera.near = 0
    camera.far = radius * 8
    camera.updateProjectionMatrix()
    draw()
  }
  // 방향이 바뀌면 controls가 change를 알려 다시 그린다. 그대로면 직접 그린다.
  const place = (direction: Vector3) => {
    camera.position.copy(controls.target).add(direction.setLength(radius * 4))
    if (!controls.update()) draw()
  }
  const look = (view: View) => {
    camera.zoom = 1
    camera.updateProjectionMatrix()
    controls.target.set(0, 0, 0)
    place(new Vector3(...VIEWS[solid.kind][view]))
  }
  const turn = (right: number, up: number) => {
    const at = new Spherical().setFromVector3(camera.position.clone().sub(controls.target)),
      rad = Math.PI / 180
    place(
      new Vector3().setFromSphericalCoords(
        at.radius,
        Math.min(Math.PI - POLE, Math.max(POLE, at.phi - up * rad)),
        at.theta + right * rad,
      ),
    )
  }
  const slide = (share: number) => {
    const direction = camera.position.clone().sub(controls.target),
      side = new Vector3().setFromMatrixColumn(camera.matrix, 0)
    controls.target.addScaledVector(side, (share * (camera.right - camera.left)) / camera.zoom).clampLength(0, radius)
    place(direction)
  }
  const lost = (e: Event) => {
      e.preventDefault()
      onLost()
    },
    watcher = new ResizeObserver(fit)
  controls.addEventListener('change', draw)
  canvas.addEventListener('webglcontextlost', lost)
  box.replaceChildren(canvas)
  fit()
  look('oblique')
  watcher.observe(box)
  return {
    look,
    turn,
    slide,
    zoom: times => {
      camera.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, camera.zoom * times))
      camera.updateProjectionMatrix()
      draw()
    },
    seeThrough: on => {
      skin.transparent = on
      skin.opacity = on ? 0.28 : 1
      skin.depthWrite = !on
      skin.side = on ? DoubleSide : FrontSide
      skin.needsUpdate = true
      draw()
    },
    dispose: () => {
      watcher.disconnect()
      canvas.removeEventListener('webglcontextlost', lost)
      controls.dispose()
      ;[...solids, ...edges].forEach(g => g.dispose())
      skin.dispose()
      ink.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
