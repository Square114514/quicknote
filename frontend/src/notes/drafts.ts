import type { Note } from './queue'

let connection: Promise<IDBDatabase> | undefined
function open() {
  return connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('quicknote-drafts', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('notes')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function draft(key: string, value?: Note | null): Promise<Note | undefined> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('notes', value === undefined ? 'readonly' : 'readwrite')
    const store = tx.objectStore('notes')
    const req = value === undefined ? store.get(key) : value ? store.put(value, key) : store.delete(key)
    tx.oncomplete = () => resolve(value === undefined ? req.result : undefined)
    tx.onabort = () => reject(tx.error)
  })
}
