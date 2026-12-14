/**
 * One open drawing: its undo history, selection, page, tool and view, plus saving.
 *
 * Saving: every change saves itself shortly after it settles (SAVE_DELAY_MS), one save at a time,
 * each carrying the version the last one returned. If the file changed under us (another window, a
 * sync, a hand edit) the save is refused and the editor stops saving and says so, rather than
 * overwriting the other change.
 *
 * Text layers that size themselves (auto width or auto height) are refitted in the same commit as
 * the change that touched them, so the size never lags the text by an undo step.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import {
  applyOps, reflow, canRedo, canUndo, commit as commitHistory, createHistory, getNode, OpError, redo as redoHistory, seal, undo as undoHistory,
  syncVariables, type Drawing, type History, type Op, type StrokeBrush, type TextNode, usedAssets,
} from '@craft-agent/draw'
import { fittedSize } from './text-layout'

export type Tool = 'select' | 'hand' | 'frame' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'polygon' | 'star' | 'pen' | 'pencil' | 'brush' | 'text'

/** Tools that make a layer from a drag (or a click, at a default size) */
export type ShapeTool = Exclude<Tool, 'select' | 'hand' | 'pen' | 'pencil' | 'brush'>

/** What the brush tool paints with, chosen in the brush bar before drawing (as in Figma Draw) */
export interface BrushStyle {
  brush: StrokeBrush
  width: number
  color: string
  /** A hand-drawn wobble on top of the brush */
  dynamic: boolean
}
export type SaveState = 'saved' | 'unsaved' | 'saving' | 'conflict' | 'error'

export interface Viewport {
  /** Screen position of page coordinate 0,0, in CSS pixels from the canvas's top-left */
  x: number
  y: number
  zoom: number
}

export const MIN_ZOOM = 0.02
export const MAX_ZOOM = 64
const SAVE_DELAY_MS = 600

export interface DrawingEditor {
  /** Where the drawing lives, for storing assets such as an image fill's file */
  workspaceId: string
  slug: string
  doc: Drawing
  history: History
  pageId: string
  setPageId: (id: string) => void
  selection: string[]
  select: (ids: string[]) => void
  tool: Tool
  setTool: (tool: Tool) => void
  viewport: Viewport
  setViewport: (v: Viewport | ((v: Viewport) => Viewport)) => void
  /**
   * Applies ops as one undo step. Returns false (and reports) when they can't apply. Commits with
   * the same `merge` key in quick succession are one step; `sticky` merges across pauses too.
   */
  commit: (ops: Op[], label: string, merge?: string, options?: CommitOptions) => boolean
  /** Ends a merged gesture, so the next change is its own undo step */
  endGesture: () => void
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
  saveState: SaveState
  saveError: string | null
  assets: Record<string, string | undefined>
  /** A fill whose gradient or mesh handles show on the canvas */
  paintEdit: { id: string; index: number } | null
  setPaintEdit: (edit: { id: string; index: number } | null) => void
  /** The last message for the live region */
  announcement: string
  announce: (text: string) => void
  /** Whether frames draw their layout grids */
  showGrids: boolean
  setShowGrids: (show: boolean) => void
  brushStyle: BrushStyle
  setBrushStyle: (style: BrushStyle) => void
}

/** Text layers touched by these ops, refitted against the drawing after them */
export interface CommitOptions {
  /** Merge with the last commit of the same key however long ago it was (a pen path) */
  sticky?: boolean
  /** Leave auto layout alone this time (a drag in progress inside an auto-layout frame) */
  noReflow?: boolean
}

/** The layers ops touch, and the parents they leave or join, for refitting and reflow */
function touchedBy(before: Drawing, ops: Op[]): Set<string> {
  const ids = new Set<string>()
  for (const op of ops) {
    if (op.type === 'set') ids.add(op.id)
    if (op.type === 'create') { op.nodes.forEach(n => ids.add(n.id)); ids.add(op.parent) }
    if (op.type === 'delete') { const parent = getNode(before, op.id)?.parent; if (parent) ids.add(parent) }
    if (op.type === 'move') { ids.add(op.id); ids.add(op.parent); const from = getNode(before, op.id)?.parent; if (from) ids.add(from) }
  }
  return ids
}

/**
 * The ops that follow from a change: text layers that size themselves are refitted, then auto
 * layout reflows; a filled text can rewrap when its width changes, so it goes round again.
 */
function consequences(before: Drawing, ops: Op[], reflowToo: boolean): Op[] {
  const extra: Op[] = []
  let doc = applyOps(before, ops).doc
  let touched = touchedBy(before, ops)
  // A layer that lands in another frame (moved, pasted, made) takes that frame's variable modes
  const arrived = ops.flatMap(o => (o.type === 'move' ? [o.id] : o.type === 'create' ? o.nodes.map(n => n.id) : []))
  const varSync = arrived.length ? syncVariables(doc, arrived) : []
  if (varSync.length) {
    extra.push(...varSync)
    doc = applyOps(doc, varSync).doc
    touched = new Set([...touched, ...varSync.map(o => (o as { id: string }).id)])
  }
  for (let round = 0; round < 3 && touched.size; round++) {
    const fit = refitOps(doc, touched)
    const afterFit = fit.length ? applyOps(doc, fit).doc : doc
    const flow = reflowToo ? reflow(afterFit, new Set([...touched, ...fit.map(o => (o as { id: string }).id)])) : []
    if (!fit.length && !flow.length) break
    extra.push(...fit, ...flow)
    const next = flow.length ? applyOps(afterFit, flow).doc : afterFit
    touched = touchedBy(doc, flow)
    doc = next
  }
  return extra
}

function refitOps(doc: Drawing, ids: Set<string>): Op[] {
  const extra: Op[] = []
  for (const id of ids) {
    const node = getNode(doc, id)
    if (node?.type !== 'text') continue
    const size = fittedSize(node as TextNode)
    if (size) extra.push({ type: 'set', id, props: size })
  }
  return extra
}

interface Options {
  workspaceId: string
  slug: string
  initial: Drawing
  version: string
  onError: (message: string) => void
}

export function useDrawingEditor({ workspaceId, slug, initial, version, onError }: Options): DrawingEditor {
  const { t } = useTranslation()
  const [history, setHistory] = React.useState<History>(() => createHistory(initial))
  const [pageId, setPageIdState] = React.useState(initial.pages[0]!.id)
  const [selection, setSelection] = React.useState<string[]>([])
  const [tool, setTool] = React.useState<Tool>('select')
  const [viewports, setViewports] = React.useState<Record<string, Viewport>>({})
  const [saveState, setSaveState] = React.useState<SaveState>('saved')
  const [saveError, setSaveError] = React.useState<string | null>(null)
  const [assets, setAssets] = React.useState<Record<string, string | undefined>>({})
  const [announcement, setAnnouncement] = React.useState('')
  const [paintEdit, setPaintEdit] = React.useState<{ id: string; index: number } | null>(null)
  /** Layout grids show by default, like Figma; Ctrl-G hides them while you look at the design itself */
  const [showGrids, setShowGrids] = React.useState(true)
  const [brushStyle, setBrushStyle] = React.useState<BrushStyle>({ brush: { type: 'stretch', preset: 'ink' }, width: 8, color: '#1f1e1b', dynamic: false })

  const historyRef = React.useRef(history)
  historyRef.current = history
  const versionRef = React.useRef(version)
  const savedDoc = React.useRef(initial)
  const saving = React.useRef(false)
  const stopped = React.useRef(false)

  const doc = history.doc

  const announce = React.useCallback((text: string) => {
    // Re-announcing the same words needs a change the screen reader notices.
    setAnnouncement(prev => (prev === text ? `${text} ` : text))
  }, [])

  const commit = React.useCallback((ops: Op[], label: string, merge?: string, options: CommitOptions = {}): boolean => {
    if (ops.length === 0) return true
    try {
      setHistory(h => {
        return commitHistory(h, [...ops, ...consequences(h.doc, ops, !options.noReflow)], { label, merge, sticky: options.sticky })
      })
      return true
    } catch (err) {
      if (err instanceof OpError) {
        onError(err.message)
        return false
      }
      throw err
    }
  }, [onError])

  // setHistory's updater runs synchronously for a click, but React may call it later; check the
  // ops up front so a refused edit is reported where it happened.
  const safeCommit = React.useCallback((ops: Op[], label: string, merge?: string, options?: CommitOptions) => {
    try {
      applyOps(historyRef.current.doc, ops)
    } catch (err) {
      if (err instanceof OpError) {
        onError(err.message)
        return false
      }
      throw err
    }
    return commit(ops, label, merge, options)
  }, [commit, onError])

  const endGesture = React.useCallback(() => setHistory(h => seal(h)), [])
  const undo = React.useCallback(() => {
    const entry = historyRef.current.past[historyRef.current.past.length - 1]
    setHistory(h => undoHistory(h))
    if (entry) announce(t('draw.editor.undid', { label: entry.label }))
  }, [announce, t])
  const redo = React.useCallback(() => {
    const entry = historyRef.current.future[0]
    setHistory(h => redoHistory(h))
    if (entry) announce(t('draw.editor.redid', { label: entry.label }))
  }, [announce, t])

  // The selection and page follow the document: undo can remove what was selected.
  React.useEffect(() => {
    setSelection(sel => {
      const kept = sel.filter(id => getNode(doc, id))
      return kept.length === sel.length ? sel : kept
    })
    if (!doc.pages.some(p => p.id === pageId)) setPageIdState(doc.pages[0]!.id)
  }, [doc, pageId])

  // Images: load each asset once, as a data URL
  React.useEffect(() => {
    const wanted = usedAssets(doc)
    for (const asset of wanted) {
      if (asset in assets) continue
      setAssets(a => ({ ...a, [asset]: undefined }))
      window.electronAPI.readDrawingAsset(workspaceId, slug, asset)
        .then(url => setAssets(a => ({ ...a, [asset]: url })))
        .catch(() => { /* drawn as a placeholder */ })
    }
  }, [doc, assets, workspaceId, slug])

  // Saving
  const save = React.useCallback(async () => {
    if (saving.current || stopped.current) return
    const target = historyRef.current.doc
    if (target === savedDoc.current) return
    saving.current = true
    setSaveState('saving')
    try {
      const result = await window.electronAPI.saveDrawing(workspaceId, slug, target, versionRef.current)
      versionRef.current = result.version
      savedDoc.current = target
      setSaveError(null)
      setSaveState(historyRef.current.doc === target ? 'saved' : 'unsaved')
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setSaveError(message)
      if (/changed on disk/.test(message)) {
        stopped.current = true
        setSaveState('conflict')
      } else {
        setSaveState('error')
      }
    } finally {
      saving.current = false
      // A change made while this save was in flight is saved next, not left for the change after it
      if (!stopped.current && historyRef.current.doc !== savedDoc.current) setTimeout(() => { void saveRef.current() }, SAVE_DELAY_MS)
    }
  }, [workspaceId, slug])
  const saveRef = React.useRef(save)
  saveRef.current = save

  React.useEffect(() => {
    if (doc === savedDoc.current || stopped.current) return
    setSaveState(s => (s === 'saving' ? s : 'unsaved'))
    const timer = setTimeout(() => { void save() }, SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [doc, save, saveState])

  // Leaving the drawing saves what's pending.
  React.useEffect(() => () => { void save() }, [save])

  // A chat changed this drawing with Draw's tools. When the editor is at the version the change
  // started from and has nothing unsaved, the same ops become one undo step here (so Undo takes back
  // what the chat did) and the editor adopts the saved version. Otherwise it stops saving and offers
  // to reload, like any change made elsewhere.
  React.useEffect(() => window.electronAPI.onDrawingsChanged((ws, _list, changedSlug, change) => {
    if (ws !== workspaceId || changedSlug !== slug || !change) return
    if (change.toVersion === versionRef.current) return
    const clean = historyRef.current.doc === savedDoc.current && !saving.current
    if (change.fromVersion !== versionRef.current || !clean) {
      stopped.current = true
      setSaveState('conflict')
      return
    }
    try {
      // Text the chat made has a guessed size; refitting it here (and auto layout after it) is
      // part of the same undo step, and gets saved as an ordinary change
      const onDisk = applyOps(historyRef.current.doc, change.ops).doc
      const extra = consequences(historyRef.current.doc, change.ops, true)
      const next = commitHistory(historyRef.current, [...change.ops, ...extra], { label: change.label })
      historyRef.current = next
      savedDoc.current = extra.length ? onDisk : next.doc
      versionRef.current = change.toVersion
      setHistory(next)
      announce(t('draw.editor.changedByChat', { label: change.label }))
    } catch {
      stopped.current = true
      setSaveState('conflict')
    }
  }), [workspaceId, slug, announce, t])

  const viewport = viewports[pageId] ?? { x: 80, y: 80, zoom: 1 }
  const setViewport = React.useCallback((v: Viewport | ((v: Viewport) => Viewport)) => {
    setViewports(all => {
      const current = all[pageId] ?? { x: 80, y: 80, zoom: 1 }
      const next = typeof v === 'function' ? v(current) : v
      return { ...all, [pageId]: { ...next, zoom: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next.zoom)) } }
    })
  }, [pageId])

  const setPageId = React.useCallback((id: string) => {
    setPageIdState(id)
    setSelection([])
  }, [])

  return {
    workspaceId,
    slug,
    doc,
    history,
    pageId,
    setPageId,
    selection,
    select: setSelection,
    tool,
    setTool,
    viewport,
    setViewport,
    commit: safeCommit,
    endGesture,
    undo,
    redo,
    canUndo: canUndo(history),
    canRedo: canRedo(history),
    saveState,
    saveError,
    assets,
    paintEdit: paintEdit && selection.includes(paintEdit.id) && (getNode(doc, paintEdit.id)?.fills[paintEdit.index]?.type ?? 'solid') !== 'solid' && getNode(doc, paintEdit.id)?.fills[paintEdit.index]?.type !== 'pattern' ? paintEdit : null,
    setPaintEdit,
    announcement,
    announce,
    showGrids,
    setShowGrids,
    brushStyle,
    setBrushStyle,
  }
}
