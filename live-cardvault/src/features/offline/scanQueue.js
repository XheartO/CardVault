// Offline scan queue: photos taken without a signal wait in IndexedDB and are
// scanned when the connection returns. Storage is injectable so the logic is
// unit-tested without a browser. Nothing is saved to the collection here —
// finished scans become "ready to review" and the member confirms each card.
export const MAX_QUEUE = 12
export const MAX_ATTEMPTS = 4

export function isNetworkError(err) {
  const m = String(err?.message || err || '')
  return err?.name === 'TypeError' || /failed to fetch|networkerror|load failed|network request failed|offline/i.test(m)
}
export const backoffMs = (attempt) => Math.min(60000, 2000 * 2 ** Math.max(0, attempt - 1))

export function createQueue(store) {
  return {
    async add({ blob, setId = null, now = Date.now() }) {
      const all = await store.getAll()
      if (all.length >= MAX_QUEUE) throw new Error(`Offline queue is full (${MAX_QUEUE} photos) — reconnect to scan them first.`)
      const id = `q${now}-${Math.random().toString(36).slice(2, 8)}`
      await store.put({ id, blob, setId, createdAt: now, attempts: 0, status: 'waiting' })
      return id
    },
    async list() { return (await store.getAll()).sort((a, b) => a.createdAt - b.createdAt) },
    async count() { return (await store.getAll()).filter((i) => i.status !== 'done').length },
    remove: (id) => store.delete(id),
  }
}

/**
 * Process waiting items oldest-first with `scanFn(item) -> result`.
 * - success: item removed, onResult(item, result)
 * - network error: item stays waiting, processing stops (still offline)
 * - other error: attempts++; after MAX_ATTEMPTS the item is dropped and reported
 */
export async function processQueue({ store, scanFn, onResult = () => {}, onDropped = () => {}, isOnline = () => true }) {
  const items = (await store.getAll()).filter((i) => i.status === 'waiting').sort((a, b) => a.createdAt - b.createdAt)
  const summary = { done: 0, dropped: 0, stoppedOffline: false }
  for (const item of items) {
    if (!isOnline()) { summary.stoppedOffline = true; break }
    try {
      const result = await scanFn(item)
      await store.delete(item.id)
      onResult(item, result)
      summary.done += 1
    } catch (err) {
      if (isNetworkError(err)) { summary.stoppedOffline = true; break }
      const attempts = (item.attempts || 0) + 1
      if (attempts >= MAX_ATTEMPTS) { await store.delete(item.id); onDropped(item, err); summary.dropped += 1 }
      else await store.put({ ...item, attempts })
    }
  }
  return summary
}

export function memoryStore() {
  const m = new Map()
  return {
    async getAll() { return [...m.values()] },
    async put(v) { m.set(v.id, v) },
    async delete(id) { m.delete(id) },
  }
}

export function idbStore(name = 'iridesmint-scan-queue') {
  const open = () => new Promise((res, rej) => {
    const req = indexedDB.open(name, 1)
    req.onupgradeneeded = () => req.result.createObjectStore('items', { keyPath: 'id' })
    req.onsuccess = () => res(req.result)
    req.onerror = () => rej(req.error)
  })
  const tx = async (mode, fn) => {
    const db = await open()
    return new Promise((res, rej) => {
      const t = db.transaction('items', mode)
      const r = fn(t.objectStore('items'))
      t.oncomplete = () => { db.close(); res(r.result) }
      t.onerror = () => { db.close(); rej(t.error) }
    })
  }
  return {
    getAll: () => tx('readonly', (s) => s.getAll()),
    put: (v) => tx('readwrite', (s) => s.put(v)),
    delete: (id) => tx('readwrite', (s) => s.delete(id)),
  }
}
