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
  AskScope, CanvasDocument, ResolvedAnchor, WorkbenchOp, WorkbenchAskResult, WorkbenchProject, WorkbenchProjectListing, WorkbenchTurn,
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
  op: WorkbenchOp
  status: EditStatus
  /** Lines changed, or why it failed */
  detail?: string
  /** Written by the edit model (a className built in code), not the code bridge */
  model?: string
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
      // Ops the code bridge couldn't place went to the edit model: each says how it did
      const byModel = new Map((result.ok ? result.byModel ?? [] : []).map(m => [batch[m.index]!.key, m.outcome]))
      const directLines = result.ok
        ? result.linesChanged - [...byModel.values()].reduce((n, o) => n + (o.ok ? o.linesChanged : 0), 0)
        : 0
      setItems(list => {
        const next = list.map((i): EditItem => {
          if (!keys.has(i.key)) return i
          if (!result.ok) return { ...i, status: 'conflict' }
          const outcome = byModel.get(i.key)
          if (!outcome) return { ...i, status: 'written', detail: String(directLines) }
          return outcome.ok
            ? { ...i, status: 'written', detail: String(outcome.linesChanged), model: outcome.model }
            : { ...i, status: 'failed', detail: outcome.message }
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

  const enqueue = React.useCallback((nodeId: string, group: string, op: WorkbenchOp, label: string) => {
    setItems(list => {
      // A newer change to the same control on the same layer replaces a queued one
      const same = (i: EditItem) => i.status === 'queued' && i.nodeId === nodeId && i.group === group
      const kept = list.filter(i => !same(i))
      const previous = list.find(same)
      const merged: WorkbenchOp = previous && previous.op.op === 'setClasses' && op.op === 'setClasses'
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

/** How often an open turn is checked on while the chat works */
export const TURN_POLL_MS = 1500

const isOpen = (t: WorkbenchTurn | null | undefined) => t?.status === 'running' || t?.status === 'checking'
const isPending = (t: WorkbenchTurn) => isOpen(t) || t.status === 'ready'

/**
 * The project's ask-bar turns: the one shown in the proposal panel (the newest still running,
 * being checked or waiting for Keep or Skip, or one I opened from History) and the project's
 * history (kept and reverted turns, newest first). A running turn is checked on every
 * TURN_POLL_MS. `onFilesChanged` fires when a turn's changes land on disk (ready), or are put back
 * (skipped, reverted), so the canvas reloads.
 */
export function useWorkbenchTurn(projectId: string, onFilesChanged: () => void) {
  const [all, setAll] = React.useState<WorkbenchTurn[]>([])
  const [shownId, setShownId] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const changed = React.useRef(onFilesChanged)
  changed.current = onFilesChanged

  const put = React.useCallback((next: WorkbenchTurn | null) => {
    if (!next) return
    setAll(list => [next, ...list.filter(t => t.id !== next.id)].sort((a, b) => b.createdAt - a.createdAt))
  }, [])

  React.useEffect(() => {
    let live = true
    setAll([])
    setShownId(null)
    window.electronAPI.listWorkbenchTurns(projectId).then(
      turns => {
        if (!live) return
        setAll(turns)
        setShownId(turns.find(isPending)?.id ?? null)
      },
      err => { if (live) setError(message(err)) },
    )
    return () => { live = false }
  }, [projectId])

  const turn = all.find(t => t.id === shownId) ?? null
  const history = React.useMemo(() => all.filter(t => t.status === 'kept' || t.status === 'reverted'), [all])

  // Check on an open turn until it settles
  const openId = all.find(t => isOpen(t))?.id ?? null
  React.useEffect(() => {
    if (!openId) return
    let live = true
    const timer = setInterval(() => {
      window.electronAPI.getWorkbenchTurn(openId).then(next => {
        if (!live || !next) return
        if (next.status === 'ready') changed.current()
        put(next)
      }, () => undefined)
    }, TURN_POLL_MS)
    return () => { live = false; clearInterval(timer) }
  }, [openId, put])

  const ask = React.useCallback(async (scope: AskScope, text: string): Promise<WorkbenchAskResult> => {
    setError(null)
    const result = await window.electronAPI.askWorkbench(projectId, scope, text)
    if (result.ok) {
      put(result.turn)
      setShownId(result.turn.id)
    }
    return result
  }, [projectId, put])

  const act = React.useCallback(async (call: (id: string) => Promise<WorkbenchTurn | null>, filesChange: boolean) => {
    if (!turn) return
    setError(null)
    try {
      put(await call(turn.id))
      if (filesChange) changed.current()
    } catch (err) {
      setError(message(err))
    }
  }, [turn, put])

  const keep = React.useCallback(() => act(id => window.electronAPI.keepWorkbenchTurn(id), false), [act])
  const skip = React.useCallback(() => act(id => window.electronAPI.skipWorkbenchTurn(id), true), [act])
  const revert = React.useCallback(() => act(id => window.electronAPI.revertWorkbenchTurn(id), true), [act])

  /** Opens a turn from History in the proposal panel */
  const show = React.useCallback((id: string) => setShownId(id), [])
  /** Closes the panel, unless the turn shown still needs Keep or Skip */
  const dismiss = React.useCallback(() => setShownId(id => {
    const t = all.find(x => x.id === id)
    return t && isPending(t) ? id : null
  }), [all])

  return { turn, history, error, ask, keep, skip, revert, show, dismiss, busy: all.some(t => isOpen(t)) }
}

/**
 * The kept turns tied to layers in the open file, resolved against it as it is now. Reloads
 * whenever the file changes on disk (its version) or history changes.
 */
export function useFileHistory(projectId: string, file: string | null, version: string | null, historyKey: string) {
  const [anchors, setAnchors] = React.useState<ResolvedAnchor[]>([])
  const [tick, setTick] = React.useState(0)
  React.useEffect(() => {
    if (!file) { setAnchors([]); return }
    let live = true
    window.electronAPI.getWorkbenchFileHistory(projectId, file).then(a => { if (live) setAnchors(a) }, () => { if (live) setAnchors([]) })
    return () => { live = false }
  }, [projectId, file, version, historyKey, tick])

  const reattach = React.useCallback(async (anchor: ResolvedAnchor, nodeId: string) => {
    if (!file) return
    await window.electronAPI.reattachWorkbenchAnchor(anchor.turnId, anchor.index, file, nodeId)
    setTick(n => n + 1)
  }, [file])

  return { anchors, reattach }
}
