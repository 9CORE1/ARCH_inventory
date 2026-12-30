import { afterEach, describe, expect, it, vi } from 'vitest'
import { newId } from '../../src/domain/id'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('식별자', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('randomUUID가 없는 HTTP 주소에서도 겹치지 않는 UUID를 만든다', () => {
    const real = crypto
    vi.stubGlobal('crypto', { getRandomValues: (a: Uint8Array<ArrayBuffer>) => real.getRandomValues(a) })
    const ids = Array.from({ length: 1000 }, newId)
    for (const id of ids) expect(id).toMatch(UUID)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
