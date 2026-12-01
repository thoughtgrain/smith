/**
 * Workbench data for the renderer: recent projects, one project's scan, the open canvas document,
 * and the edit queue that writes inspector changes back to source (docs/workbench/plan.md).
 *
 * The edit queue is why the inspector never waits: a change previews on the canvas at once, joins
 * the queue as Queued, and a short pause later everything queued for the file goes out in one
 * write. Each item then says Writing, Written, or why it didn't land, in words.
 */

import * as React from 'react'
import type {
  CanvasDocument, PatchOp, WorkbenchProject, WorkbenchProjectListing,
} from '@craft-agent/workbench/canvas'

export interface Loaded<T> {
  value: T | null
  error: string | null
  loading: boolean
  reload: () => void
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** Loads `fn(key)` whenever the key changes; a stale answer for an old key is dropped */
export function useLoad<T>(key: string | null, fn: (key: string) => Promise<T>): Loaded<T> {
  const [state, setState] = React.useState<{ key: string | null; value: T | null; error: string | null; loading: boolean }>(
    { key: null, value: null, error: null, loading: key !== null },
  )
  const [tick, setTick] = React.useState(0)
  const fnRef = React.useRef(fn)
  fnRef.current = fn
  React.useEffect(() => {
    if (key === null) {
      setState({ key, value: null, error: null, loading: false })
      return
    }
    let live = true
    setState(s => ({ key, value: s.key === key ? s.value : null, error: null, loading: true }))
    fnRef.current(key).then(
      value => live && setState({ key, value, error: null, loading: false }),
      err => live && setState({ key, value: null, error: message(err), loading: false }),
    )
    return () => { live = false }
  }, [key, tick])
  return { value: state.value, error: state.error, loading: state.loading, reload: () => setTick(t => t + 1) }
}

export function useWorkbenchProjects(): Loaded<WorkbenchProjectListing[]> {
  return useLoad<WorkbenchProjectListing[]>('projects', () => window.electronAPI.listWorkbenchProjects())
}

export function useWorkbenchProject(id: string): Loaded<WorkbenchProject> {
  return useLoad<WorkbenchProject>(id, key => window.electronAPI.getWorkbenchProject(key))
}

export type EditStatus = 'queued' | 'writing' | 'written' | 'conflict' | 'failed'

export interface EditItem {
  key: number
  /** The layer it changes */
  nodeId: string
  /** Which control made it, so a newer change to the same control replaces a queued one */
  group: string
  /** What changed, in words: "Padding p-4 → p-6" */
  label: string
  op: PatchOp
  status: EditStatus
  /** Lines changed, or why it failed */
  detail?: string
}

/** How long the queue waits for more edits before writing */
export const QUEUE_DELAY_MS = 450
/** Written items stay listed this long, so the last few are visible */
const KEEP_WRITTEN = 8

/**
 * The open file and its edit queue. `onWritten` gets the new document after every write, and
 * after a conflict (the file changed on disk), so the canvas always shows what's on disk.
 */
export function useCanvasDocument(projectId: string, file: string | null) {
  const doc = useLoad<CanvasDocument>(file ? `${projectId}\u0000${file}` : null, key => {
    const [id, path] = key.split('\u0000') as [string, string]
    return window.electronAPI.openWorkbenchFile(id, path)
  })
  const [document, setDocument] = React.useState<CanvasDocument | null>(null)
  React.useEffect(() => { setDocument(doc.value) }, [doc.value])

  const [items, setItems] = React.useState<EditItem[]>([])
  const nextKey = React.useRef(1)
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const writing = React.useRef(false)
  const docRef = React.useRef(document)
  docRef.current = document
  const itemsRef = React.useRef(items)
  itemsRef.current = items

  // A new file starts with an empty queue
  React.useEffect(() => { setItems([]) }, [projectId, file])

  const flush = React.useCallback(async () => {
    timer.current = null
    const current = docRef.current
    if (!current || writing.current) return
    const batch = itemsRef.current.filter(i => i.status === 'queued')
    if (batch.length === 0) return
    writing.current = true
    const keys = new Set(batch.map(i => i.key))
    setItems(list => list.map(i => (keys.has(i.key) ? { ...i, status: 'writing' } : i)))
    try {
      const result = await window.electronAPI.writeWorkbenchEdits(projectId, current.file, current.version, batch.map(i => i.op))
      setDocument(result.document)
      setItems(list => {
        const next = list.map(i => {
          if (!keys.has(i.key)) return i
          return result.ok
            ? { ...i, status: 'written' as const, detail: String(result.linesChanged) }
            : { ...i, status: 'conflict' as const }
        })
        const written = next.filter(i => i.status === 'written')
        const drop = new Set(written.slice(0, Math.max(0, written.length - KEEP_WRITTEN)).map(i => i.key))
        return next.filter(i => !drop.has(i.key))
      })
    } catch (err) {
      setItems(list => list.map(i => (keys.has(i.key) ? { ...i, status: 'failed', detail: message(err) } : i)))
    } finally {
      writing.current = false
      // Edits made while this write ran go out next
      if (itemsRef.current.some(i => i.status === 'queued')) timer.current = setTimeout(flush, QUEUE_DELAY_MS)
    }
  }, [projectId])

  const enqueue = React.useCallback((nodeId: string, group: string, op: PatchOp, label: string) => {
    setItems(list => {
      // A newer change to the same control on the same layer replaces a queued one
      const same = (i: EditItem) => i.status === 'queued' && i.nodeId === nodeId && i.group === group
      const kept = list.filter(i => !same(i))
      const previous = list.find(same)
      const merged: PatchOp = previous && previous.op.op === 'setClasses' && op.op === 'setClasses'
        ? { op: 'setClasses', id: op.id, add: op.add, remove: [...new Set([...(previous.op.remove ?? []), ...(op.remove ?? [])])].filter(c => !op.add.includes(c)) }
        : op
      return [...kept, { key: nextKey.current++, nodeId, group, label: previous ? `${previous.label.split(' → ')[0]} → ${label.split(' → ').pop()}` : label, op: merged, status: 'queued' }]
    })
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(flush, QUEUE_DELAY_MS)
  }, [flush])

  React.useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  const dismiss = React.useCallback((key: number) => setItems(list => list.filter(i => i.key !== key)), [])

  return { document, error: doc.error, loading: doc.loading, reload: doc.reload, items, enqueue, dismiss }
}
