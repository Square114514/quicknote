export interface Note {
  id: number
  title: string
  content: string
  category: string
  summary: string
  is_pinned: number
  revision: number
}

export function saveQueue(initial: Note, send: (value: Note) => Promise<Note>,
  persist: (draft: Note | null) => void, report: (status: string, value: Note) => void) {
  let latest = initial
  let pending = false
  let conflict: Note | undefined
  let active: Promise<Note | null> | undefined
  let timer: ReturnType<typeof setTimeout>
  async function drain() {
    while (pending) {
      const sent = latest
      report('saving', latest)
      try {
        const result = await send(sent)
        pending = latest !== sent
        latest = pending ? { ...latest, revision: result.revision } : result
        persist(pending ? latest : null)
      } catch (err) {
        const response = (err as { response?: {status: number, data: {data: Note}} }).response
        if (response?.status === 409) conflict = response.data.data
        report(conflict ? 'conflict' : 'error', latest)
        return null
      }
    }
    report('saved', latest)
    return latest
  }
  function flush() {
    clearTimeout(timer)
    if (conflict) return Promise.resolve(null)
    if (!pending) return Promise.resolve(latest)
    return active ??= drain().finally(() => { active = undefined })
  }
  function edit(patch: Partial<Note>) {
    latest = { ...latest, ...patch }
    pending = true
    persist(latest)
    report(conflict ? 'conflict' : 'unsaved', latest)
    clearTimeout(timer)
    timer = setTimeout(flush, 800)
  }
  function resolve(keepLocal: boolean) {
    if (!conflict) return
    const server = conflict
    conflict = undefined
    if (keepLocal) {
      latest = { ...latest, revision: server.revision }
      persist(latest)
      return flush()
    }
    pending = false
    latest = server
    persist(null)
    report('saved', latest)
  }
  return { edit, flush, resolve, current: () => latest }
}
