export interface StorageStatus {
  readonly persisted: boolean
  readonly usage: number
  readonly quota: number
}

/** 공간이 부족할 때 브라우저가 도면을 임의로 지우지 않도록 요청한다. 거부돼도 등록은 계속한다. */
export async function requestPersistence(): Promise<void> {
  try {
    if (!(await navigator.storage.persisted())) await navigator.storage.persist()
  } catch (error) {
    console.warn('영구 저장 요청 실패:', error)
  }
}

export async function storageStatus(): Promise<StorageStatus | null> {
  try {
    const [persisted, { usage = 0, quota = 0 }] = await Promise.all([
      navigator.storage.persisted(),
      navigator.storage.estimate(),
    ])
    return { persisted, usage, quota }
  } catch {
    return null
  }
}
