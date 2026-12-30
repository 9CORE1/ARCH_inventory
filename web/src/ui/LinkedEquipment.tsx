import { equipmentLevel } from '../maintenance/signal'
import { LevelTag } from './levels'
import { linkTo } from './parts'
import type { DrawingsStore } from './useDrawings'
import { useEquipment, useNow } from './useEquipment'

/** 도면 화면에서 이 도면을 쓰는 설비로 이동한다. */
export function LinkedEquipment({ store, sha256 }: { store: DrawingsStore; sha256: string }) {
  const used = useEquipment(store).items?.filter(e => e.parts.some(p => p.sha256 === sha256)) ?? [],
    now = useNow()
  if (used.length === 0) return null
  return (
    <section>
      <h2>이 도면을 쓰는 설비</h2>
      <ul className="candidates">
        {used.map(e => (
          <li key={e.id}>
            <div>
              <a href={linkTo('equipment', e.id)}>{e.name}</a>
              <p className="muted small">
                {e.parts
                  .filter(p => p.sha256 === sha256)
                  .map(p => p.name)
                  .join(', ')}
              </p>
            </div>
            <LevelTag level={equipmentLevel(e.sensors, now)} />
          </li>
        ))}
      </ul>
    </section>
  )
}
