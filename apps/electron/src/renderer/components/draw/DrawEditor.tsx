/**
 * One drawing open, laid out like Figma's UI3: a slim header (name, view controls, save state),
 * pages and layers on the left, the canvas in the middle with the tools floating at its foot, and a
 * right panel with two tabs: Design (the inspector, or Inspect in Dev Mode) and AI (a Smith chat
 * working on the drawing, with whichever model it uses).
 *
 * Editor-wide keys work from the canvas and the layers tree (never while typing in a field):
 * undo and redo, duplicate, delete, group, layer order, hide, lock, select all, the clipboard, and
 * the layout-grid toggle (Ctrl-G on a Mac, Ctrl-Shift-4 elsewhere, as in Figma).
 * Both toolbars follow the ARIA toolbar pattern: one tab stop, arrow keys between their buttons.
 * The panel tabs follow the ARIA tabs pattern: arrow keys move and select, Home and End jump.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Glyph, type GlyphName } from '@craft-agent/ui'
import {
  applyOps, autoLayoutFor, copyLayers, deleteLayers, duplicate, frameAround, getNode, getPage, group, make, pasteClip, reorder, topmostOf, ungroup,
  type Clip, type Drawing, type Order,
} from '@craft-agent/draw'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '@/lib/navigate'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { isMac } from '@/lib/platform'
import { DrawCanvas, type CanvasZoom } from './DrawCanvas'
import { DrawInspector } from './DrawInspector'
import { DrawAIPanel } from './DrawAIPanel'
import { DrawInspectPanel } from './DrawInspectPanel'
import { DrawBrushBar } from './DrawBrushBar'
import { AssetsPanel } from './DrawTokens'
import { DrawLayers, DrawPages } from './DrawLayers'
import { importImage } from './DrawActions'
import { useDrawingEditor, type Tool } from './useDrawingEditor'
import { toPage } from './gestures'

interface ToolDef { id: Tool; glyph: GlyphName; key?: string }

/**
 * The tools in Figma's groups. A group with more than one tool shows the last one used and opens
 * a menu of the rest; one with a single tool is a plain button.
 */
const TOOL_GROUPS: { id: string; tools: ToolDef[] }[] = [
  { id: 'move', tools: [{ id: 'select', glyph: 'pointer', key: 'V' }, { id: 'hand', glyph: 'hand', key: 'H' }] },
  { id: 'frame', tools: [{ id: 'frame', glyph: 'frame', key: 'F' }] },
  {
    id: 'shape',
    tools: [
      { id: 'rect', glyph: 'square', key: 'R' },
      { id: 'line', glyph: 'line', key: 'L' },
      { id: 'arrow', glyph: 'arrow-line', key: '⇧L' },
      { id: 'ellipse', glyph: 'circle', key: 'O' },
      { id: 'polygon', glyph: 'polygon' },
      { id: 'star', glyph: 'star' },
    ],
  },
  { id: 'vector', tools: [{ id: 'pen', glyph: 'pen-nib', key: 'P' }, { id: 'pencil', glyph: 'pen', key: '⇧P' }, { id: 'brush', glyph: 'brush', key: 'B' }] },
  { id: 'text', tools: [{ id: 'text', glyph: 'text', key: 'T' }] },
]

const IMAGE_TYPES = 'image/png,image/jpeg,image/gif,image/webp'

type Panel = 'design' | 'inspect' | 'ai'
/** Design Mode edits; Dev Mode (Shift-D) inspects and measures, and never changes the drawing */
const DESIGN_PANELS: Panel[] = ['design', 'ai']
const DEV_PANELS: Panel[] = ['inspect', 'ai']

const IS_MAC = isMac

/** Arrow keys, Home and End between a toolbar's buttons, keeping one of them in the tab order */
function rovingKeys(e: React.KeyboardEvent, root: HTMLElement | null) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
  const buttons = Array.from(root?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? [])
  const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length
  buttons.forEach((b, j) => (b.tabIndex = j === next ? 0 : -1))
  buttons[next]?.focus()
  e.preventDefault()
}

interface Props {
  workspaceId: string
  slug: string
  initial: Drawing
  version: string
  /** Loads the drawing again from disk (after a conflict) */
  onReload: () => void
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) return false
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
}

export function DrawEditor({ workspaceId, slug, initial, version, onReload }: Props) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const onError = React.useCallback((message: string) => toast.error(t('draw.editor.cannotDo'), { description: message }), [t])
  const editor = useDrawingEditor({ workspaceId, slug, initial, version, onError })
  const { doc, selection, select, commit, announce, pageId, tool, setTool } = editor
  const zoom = React.useRef<CanvasZoom>(null)
  const [pointEdit, setPointEdit] = React.useState<string | null>(null)
  const fileInput = React.useRef<HTMLInputElement>(null)
  const toolbar = React.useRef<HTMLDivElement>(null)
  const viewbar = React.useRef<HTMLDivElement>(null)
  const [panel, setPanel] = React.useState<Panel>('design')
  const [devMode, setDevMode] = React.useState(false)
  const [leftTab, setLeftTab] = React.useState<'layers' | 'assets'>('layers')
  const PANELS = devMode ? DEV_PANELS : DESIGN_PANELS
  // The tool each group shows on its button: the one last picked from it
  const [groupPick, setGroupPick] = React.useState<Record<string, Tool>>({})
  const [name, setName] = React.useState(doc.name)
  React.useEffect(() => setName(doc.name), [doc.name])

  // ---- Editor-wide keys ----
  function onKeyDown(e: React.KeyboardEvent) {
    if (isTyping(e.target)) return
    const mod = e.metaKey || e.ctrlKey
    const key = e.key.toLowerCase()
    if (!mod && !e.altKey && e.shiftKey && key === 'd') { e.preventDefault(); toggleDevMode(); return }
    if (mod && e.shiftKey && key === 'k' && !devMode) { e.preventDefault(); fileInput.current?.click(); return }
    const ids = topmostOf(doc, selection)
    const run = (fn: () => void) => { e.preventDefault(); fn() }
    if (mod && key === 'z' && !devMode) return run(() => (e.shiftKey ? editor.redo() : editor.undo()))
    if (mod && key === 'y' && !devMode) return run(editor.redo)
    if (mod && key === 'a') return run(selectAll)
    // Dev Mode reads only: undo, redo and every editing key stop here (copy still works through onCopy)
    if (devMode) return
    const gridKey = IS_MAC ? e.ctrlKey && !e.metaKey && !e.shiftKey && key === 'g' : e.ctrlKey && e.shiftKey && e.code === 'Digit4'
    if (gridKey) return run(toggleGrids)
    if (!ids.length) return
    if (mod && key === 'd') return run(() => {
      const d = duplicate(doc, ids)
      if (commit(d.ops, t('draw.action.duplicate'))) { select(d.ids); announce(t('draw.editor.duplicated', { count: d.ids.length })) }
    })
    if (!mod && (e.key === 'Delete' || e.key === 'Backspace')) return run(() => {
      if (commit(deleteLayers(doc, ids), t('draw.action.delete'))) { select([]); announce(t('draw.editor.deleted', { count: ids.length })) }
    })
    if (mod && key === 'g' && !e.shiftKey) return run(() => {
      const g = group(doc, ids)
      if (g && commit(g.ops, t('draw.action.group'))) { select([g.id]); announce(t('draw.editor.grouped', { count: ids.length })) }
    })
    if (mod && key === 'g' && e.shiftKey) return run(() => {
      const u = ungroup(doc, ids)
      if (u.ids.length && commit(u.ops, t('draw.action.ungroup'))) { select(u.ids); announce(t('draw.editor.ungrouped', { count: u.ids.length })) }
    })
    if (mod && (e.key === ']' || e.key === '[' || e.code === 'BracketRight' || e.code === 'BracketLeft')) return run(() => {
      const up = e.key === ']' || e.code === 'BracketRight'
      const order: Order = e.shiftKey ? (up ? 'front' : 'back') : (up ? 'forward' : 'backward')
      if (commit(reorder(doc, ids, order), t('draw.action.order'))) announce(t(`draw.order.${order}Done`))
    })
    if (!mod && !e.altKey && e.shiftKey && key === 'a') return run(toggleAutoLayout)
    if (mod && e.shiftKey && key === 'h') return run(() => toggleFlag('visible'))
    if (mod && e.shiftKey && key === 'l') return run(() => toggleFlag('locked'))
  }

  function toggleFlag(flag: 'visible' | 'locked') {
    const nodes = topmostOf(doc, selection).map(id => getNode(doc, id)!).filter(Boolean)
    const value = !nodes.every(n => n[flag])
    commit(nodes.map(n => ({ type: 'set' as const, id: n.id, props: { [flag]: value } })), flag === 'visible' ? t('draw.action.visibility') : t('draw.action.lock'))
    announce(t(flag === 'visible' ? (value ? 'draw.editor.shown' : 'draw.editor.hidden') : (value ? 'draw.editor.locked' : 'draw.editor.unlocked'), { count: nodes.length }))
  }

  /** Shift-A: auto layout on a frame (or off again), or a new auto-layout frame around the selection */
  function toggleAutoLayout() {
    const ids = topmostOf(doc, selection)
    const only = ids.length === 1 ? getNode(doc, ids[0]!) : undefined
    if (only?.type === 'frame' && only.layout) {
      if (commit([{ type: 'set', id: only.id, props: { layout: undefined } }], t('draw.action.autoLayout'))) announce(t('draw.editor.autoLayoutOff', { name: only.name }))
      return
    }
    if (only?.type === 'frame') {
      if (commit(autoLayoutFor(doc, only.id), t('draw.action.autoLayout'))) announce(t('draw.editor.autoLayoutOn', { name: only.name }))
      return
    }
    const wrapped = frameAround(doc, ids, t('draw.layer.frameN', { n: Object.values(doc.nodes).filter(n => n.type === 'frame').length + 1 }))
    if (!wrapped) return
    const after = applyOps(doc, wrapped.ops).doc
    if (commit([...wrapped.ops, ...autoLayoutFor(after, wrapped.id)], t('draw.action.autoLayout'))) {
      select([wrapped.id])
      announce(t('draw.editor.autoLayoutWrapped', { count: ids.length }))
    }
  }

  function toggleDevMode() {
    const next = !devMode
    setDevMode(next)
    setPanel(p => (p === 'ai' ? p : next ? 'inspect' : 'design'))
    if (next) { setTool('select'); setPointEdit(null) }
    announce(t(next ? 'draw.dev.on' : 'draw.dev.off'))
  }

  function pickTool(id: Tool, group?: string) {
    if (group) setGroupPick(g => ({ ...g, [group]: id }))
    setTool(id)
    // After the menu closes (it would otherwise put focus back on its button)
    requestAnimationFrame(() => document.getElementById('draw-canvas-host')?.querySelector<HTMLElement>('[role="group"]')?.focus())
  }

  function toggleGrids() {
    const next = !editor.showGrids
    editor.setShowGrids(next)
    announce(t(next ? 'draw.editor.gridsShown' : 'draw.editor.gridsHidden'))
  }

  function onPanelKey(e: React.KeyboardEvent) {
    const i = PANELS.indexOf(panel)
    const next = e.key === 'ArrowRight' ? PANELS[(i + 1) % PANELS.length]
      : e.key === 'ArrowLeft' ? PANELS[(i - 1 + PANELS.length) % PANELS.length]
      : e.key === 'Home' ? PANELS[0] : e.key === 'End' ? PANELS[PANELS.length - 1] : undefined
    if (!next) return
    e.preventDefault()
    setPanel(next)
    document.getElementById(`draw-tab-${next}`)?.focus()
  }

  function selectAll() {
    const parent = selection.length ? getNode(doc, selection[0]!)?.parent ?? pageId : pageId
    const list = getPage(doc, parent)?.children ?? (getNode(doc, parent) as { children?: string[] } | undefined)?.children ?? []
    const ids = list.filter(id => !getNode(doc, id)?.locked)
    select(ids)
    announce(t('draw.canvas.selectedCount', { count: ids.length }))
  }

  // ---- Clipboard: layers travel as JSON text, so they paste between drawings and windows ----
  function onCopy(e: React.ClipboardEvent, cut = false) {
    if (isTyping(e.target) || selection.length === 0) return
    e.preventDefault()
    const clip = copyLayers(doc, selection)
    e.clipboardData.setData('text/plain', JSON.stringify(clip))
    if (cut && !devMode && commit(deleteLayers(doc, selection), t('draw.action.cut'))) select([])
    announce(t(cut ? 'draw.editor.cut' : 'draw.editor.copied', { count: clip.nodes.length }))
  }

  async function onPaste(e: React.ClipboardEvent) {
    if (isTyping(e.target) || devMode) return
    const file = Array.from(e.clipboardData.files).find(f => IMAGE_TYPES.includes(f.type))
    if (file) {
      e.preventDefault()
      await addImage(file)
      return
    }
    const text = e.clipboardData.getData('text/plain')
    let clip: Clip | null = null
    try {
      const parsed = JSON.parse(text)
      if (parsed?.format === 'smith-drawing-clip' && Array.isArray(parsed.nodes)) clip = parsed
    } catch { /* not ours */ }
    if (!clip) return
    e.preventDefault()
    // Into the selected frame, else beside the selection, else the page; nudged when it would land on itself
    const target = selection.length === 1 && getNode(doc, selection[0]!)?.type === 'frame' ? selection[0]! : (selection.length ? getNode(doc, selection[0]!)?.parent ?? pageId : pageId)
    const onItself = clip.nodes.some(group => selection.includes(group[0]!.id))
    const pasted = pasteClip(doc, clip, target, onItself ? 10 : 0)
    if (commit(pasted.ops, t('draw.action.paste'))) {
      select(pasted.ids)
      announce(t('draw.editor.pasted', { count: pasted.ids.length }))
    }
  }

  // ---- Images ----
  async function addImage(file: File, at?: { x: number; y: number }) {
    try {
      const { asset, width, height } = await importImage(workspaceId, slug, file)
      const scale = Math.min(1, 800 / Math.max(width, height))
      const w = Math.round(width * scale)
      const h = Math.round(height * scale)
      const el = document.getElementById('draw-canvas-host')
      const center = at ?? toPage(editor.viewport, { x: (el?.clientWidth ?? 800) / 2, y: (el?.clientHeight ?? 600) / 2 })
      const page = getPage(doc, pageId)!
      const node = make.image(pageId, asset, { x: Math.round(center.x - w / 2), y: Math.round(center.y - h / 2), width: w, height: h, name: file.name.replace(/\.[^.]+$/, '') || t('draw.layer.image') })
      if (commit([{ type: 'create', nodes: [node], parent: pageId, index: page.children.length }], t('draw.action.addImage'))) {
        select([node.id])
        announce(t('draw.editor.imageAdded', { name: node.name }))
      }
    } catch (err) {
      toast.error(t('draw.editor.imageFailed'), { description: err instanceof Error ? err.message : String(err) })
    }
  }

  function onDrop(e: React.DragEvent) {
    if (devMode) return
    const file = Array.from(e.dataTransfer.files).find(f => IMAGE_TYPES.includes(f.type))
    if (!file) return
    e.preventDefault()
    const host = document.getElementById('draw-canvas-host')!.getBoundingClientRect()
    void addImage(file, toPage(editor.viewport, { x: e.clientX - host.left, y: e.clientY - host.top }))
  }

  const renameDrawing = () => {
    const next = name.trim()
    if (next && next !== doc.name) commit([{ type: 'doc.set', props: { name: next.slice(0, 200) } }], t('draw.action.renameDrawing'))
    else setName(doc.name)
  }

  const saveLabel = {
    saved: t('draw.save.saved'),
    unsaved: t('draw.save.unsaved'),
    saving: t('draw.save.saving'),
    conflict: t('draw.save.conflict'),
    error: t('draw.save.error'),
  }[editor.saveState]

  const iconButton = 'size-8 p-0'
  const divider = <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />

  return (
    <div className="flex h-full min-h-0 flex-col" onKeyDown={onKeyDown} onCopy={e => onCopy(e)} onCut={e => onCopy(e, true)} onPaste={e => void onPaste(e)}>
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-subtle px-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => navigate(routes.view.draw())} aria-label={t('draw.editor.back')} title={t('draw.editor.back')} className={iconButton}>
          <Glyph name="chevron-left" className="size-4" />
        </Button>
        <label className="sr-only" htmlFor="draw-name">{t('draw.editor.name')}</label>
        <input
          id="draw-name"
          value={name}
          onChange={e => setName(e.target.value)}
          onBlur={renameDrawing}
          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
          className="h-8 w-56 min-w-0 rounded-md bg-transparent px-2 text-label-lg font-semibold outline-none hover:bg-fill-hover focus-visible:ring-2 focus-visible:ring-focus"
        />
        {devMode && (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-focus px-2 py-0.5 text-label-sm font-semibold">
            <Glyph name="code" className="size-3.5" />{t('draw.dev.badge')}
          </span>
        )}
        <p role="status" className={cn('flex shrink-0 items-center gap-1 text-label-sm', editor.saveState === 'conflict' || editor.saveState === 'error' ? 'text-destructive' : 'text-tertiary')}>
          {(editor.saveState === 'conflict' || editor.saveState === 'error') && <Glyph name="warning" className="size-3.5" />}
          {saveLabel}
        </p>

        <div ref={viewbar} role="toolbar" aria-label={t('draw.editor.view')} onKeyDown={e => rovingKeys(e, viewbar.current)} className="ml-auto flex items-center gap-0.5">
          <Button type="button" variant="ghost" size="sm" tabIndex={0} aria-pressed={editor.showGrids} aria-keyshortcuts={IS_MAC ? 'Control+G' : 'Control+Shift+4'}
            className={cn(iconButton, editor.showGrids && 'bg-fill-selected')} aria-label={t('draw.editor.grids')} title={`${t('draw.editor.grids')} (${IS_MAC ? '⌃G' : 'Ctrl+Shift+4'})`} onClick={toggleGrids}>
            <Glyph name="grid" className="size-4" />
          </Button>
          {divider}
          <Button type="button" variant="ghost" size="sm" tabIndex={-1} className={iconButton} aria-label={t('draw.editor.zoomOut')} title={`${t('draw.editor.zoomOut')} (-)`} onClick={() => zoom.current?.zoomBy(0.8)}>
            <Glyph name="zoom-out" className="size-4" />
          </Button>
          <Button type="button" variant="ghost" size="sm" tabIndex={-1} className="h-8 min-w-14 px-1.5 font-mono text-label-sm tabular-nums" aria-label={t('draw.editor.zoomReset', { zoom: Math.round(editor.viewport.zoom * 100) })} title={t('draw.editor.zoomResetHint')} onClick={() => zoom.current?.actualSize()}>
            {Math.round(editor.viewport.zoom * 100)}%
          </Button>
          <Button type="button" variant="ghost" size="sm" tabIndex={-1} className={iconButton} aria-label={t('draw.editor.zoomIn')} title={`${t('draw.editor.zoomIn')} (+)`} onClick={() => zoom.current?.zoomBy(1.25)}>
            <Glyph name="zoom-in" className="size-4" />
          </Button>
          <Button type="button" variant="ghost" size="sm" tabIndex={-1} className={iconButton} aria-label={t('draw.editor.fit')} title={`${t('draw.editor.fit')} (⇧1)`} onClick={() => zoom.current?.fitAll()}>
            <Glyph name="expand" className="size-4" />
          </Button>
        </div>
        <input ref={fileInput} type="file" accept={IMAGE_TYPES} className="hidden" aria-hidden="true" tabIndex={-1}
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void addImage(f) }} />
      </header>

      {editor.saveState === 'conflict' && (
        <div role="alert" className="flex items-center gap-3 border-b border-subtle bg-destructive-tint px-4 py-2 text-label">
          <span className="flex-1">{t('draw.save.conflictBody')}</span>
          <Button type="button" size="sm" variant="secondary" onClick={onReload}>{t('draw.save.reload')}</Button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <aside aria-label={t('draw.editor.pagesAndLayers')} className="flex w-60 shrink-0 flex-col border-r border-subtle">
          {/* Layers and Assets, as in Figma's left panel; arrow keys move between the two tabs */}
          <div role="tablist" aria-label={t('draw.editor.leftPanel')} className="flex h-10 shrink-0 items-center gap-1 border-b border-subtle px-2"
            onKeyDown={e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); const next = leftTab === 'layers' ? 'assets' : 'layers'; setLeftTab(next); document.getElementById(`draw-left-${next}`)?.focus() } }}>
            {(['layers', 'assets'] as const).map(tab => (
              <button key={tab} id={`draw-left-${tab}`} type="button" role="tab" aria-selected={leftTab === tab} aria-controls={`draw-left-panel-${tab}`} tabIndex={leftTab === tab ? 0 : -1}
                onClick={() => setLeftTab(tab)}
                className={cn('h-7 rounded-md px-2.5 text-label-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-focus',
                  leftTab === tab ? 'bg-fill-selected text-primary' : 'text-secondary hover:bg-fill-hover hover:text-primary')}>
                {t(`draw.editor.tab.${tab}`)}
              </button>
            ))}
          </div>
          <div id="draw-left-panel-layers" role="tabpanel" aria-labelledby="draw-left-layers" hidden={leftTab !== 'layers'} className="flex min-h-0 flex-1 flex-col">
            <DrawPages editor={editor} />
            <DrawLayers editor={editor} />
          </div>
          {leftTab === 'assets' && (
            <div id="draw-left-panel-assets" role="tabpanel" aria-labelledby="draw-left-assets" className="flex min-h-0 flex-1 flex-col">
              <AssetsPanel editor={editor} />
            </div>
          )}
        </aside>
        <div id="draw-canvas-host" className="relative min-w-0 flex-1" onDragOver={e => { if (Array.from(e.dataTransfer.items).some(i => i.kind === 'file')) e.preventDefault() }} onDrop={onDrop}>
          <DrawCanvas editor={editor} zoomRef={zoom} pointEdit={pointEdit} setPointEdit={setPointEdit} onCreated={() => undefined} inspect={devMode} />

          {tool === 'brush' && !devMode && <DrawBrushBar editor={editor} />}
          {/* The tools float at the foot of the canvas, as in Figma's UI3, so the canvas gets the full height */}
          <div
            ref={toolbar}
            role="toolbar"
            aria-label={t('draw.editor.tools')}
            onKeyDown={e => rovingKeys(e, toolbar.current)}
            className="absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-xl border border-subtle bg-background p-1 shadow-elev-3"
          >
            {(devMode ? TOOL_GROUPS.slice(0, 1) : TOOL_GROUPS).map((g, gi) => {
              const active = g.tools.some(x => x.id === tool)
              const shown = g.tools.find(x => x.id === tool) ?? g.tools.find(x => x.id === groupPick[g.id]) ?? g.tools[0]!
              return (
                <div key={g.id} className="flex items-center">
                  <Button
                    type="button"
                    variant={active ? 'secondary' : 'ghost'}
                    size="sm"
                    tabIndex={gi === 0 ? 0 : -1}
                    aria-pressed={tool === shown.id}
                    aria-keyshortcuts={shown.key?.replace('⇧', 'Shift+')}
                    aria-label={t(`draw.tool.${shown.id}`)}
                    title={shown.key ? `${t(`draw.tool.${shown.id}`)} (${shown.key})` : t(`draw.tool.${shown.id}`)}
                    onClick={() => pickTool(shown.id, g.id)}
                    className={cn('size-9 p-0', active && 'bg-fill-selected')}
                  >
                    <Glyph name={shown.glyph} className="size-4" />
                  </Button>
                  {g.tools.length > 1 && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button type="button" variant="ghost" size="sm" tabIndex={-1} className="h-9 w-6 p-0" aria-label={t(`draw.toolGroup.${g.id}`)} title={t(`draw.toolGroup.${g.id}`)}>
                          <Glyph name="chevron-down" className="size-3" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent side="top" align="start" sideOffset={10} className="min-w-52"
                        // Picking a tool sends focus to the canvas (pickTool), so the tool's keys work at once;
                        // only Escape (nothing picked) returns it to the menu button
                        onCloseAutoFocus={e => { if (document.activeElement?.closest('#draw-canvas-host')) e.preventDefault() }}>
                        <DropdownMenuRadioGroup value={active ? tool : ''} onValueChange={v => pickTool(v as Tool, g.id)}>
                          {g.tools.map(x => (
                            <DropdownMenuRadioItem key={x.id} value={x.id} className="gap-2">
                              <Glyph name={x.glyph} className="size-4" />
                              {t(`draw.tool.${x.id}`)}
                              {x.key && <DropdownMenuShortcut>{x.key}</DropdownMenuShortcut>}
                            </DropdownMenuRadioItem>
                          ))}
                        </DropdownMenuRadioGroup>
                        {g.id === 'shape' && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="gap-2" onSelect={() => fileInput.current?.click()}>
                              <Glyph name="image" className="size-4" />
                              {t('draw.tool.image')}
                              <DropdownMenuShortcut>{IS_MAC ? '⇧⌘K' : 'Ctrl+Shift+K'}</DropdownMenuShortcut>
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              )
            })}
            {!devMode && (
              <>
                {divider}
                <Button type="button" variant="ghost" size="sm" tabIndex={-1} className="size-9 p-0" disabled={!editor.canUndo} aria-label={t('draw.editor.undo')} title={`${t('draw.editor.undo')} (${IS_MAC ? '⌘Z' : 'Ctrl+Z'})`} onClick={editor.undo}>
                  <Glyph name="undo" className="size-4" />
                </Button>
                <Button type="button" variant="ghost" size="sm" tabIndex={-1} className="size-9 p-0" disabled={!editor.canRedo} aria-label={t('draw.editor.redo')} title={`${t('draw.editor.redo')} (${IS_MAC ? '⇧⌘Z' : 'Ctrl+Y'})`} onClick={editor.redo}>
                  <Glyph name="redo" className="size-4" />
                </Button>
              </>
            )}
            {divider}
            {/* Dev Mode, as in Figma: a switch at the end of the toolbar (Shift-D) */}
            <Button type="button" variant="ghost" size="sm" tabIndex={-1} aria-pressed={devMode} aria-keyshortcuts="Shift+D" title={`${t('draw.dev.toggle')} (⇧D)`}
              onClick={toggleDevMode}
              className={cn('h-9 gap-1.5 px-2.5', devMode && 'bg-fill-selected font-semibold ring-1 ring-inset ring-focus')}>
              <Glyph name="code" className="size-4" />
              <span className="text-label-sm">{t('draw.dev.toggle')}</span>
            </Button>
          </div>
        </div>
        <aside aria-label={t('draw.panel.label')} className="flex w-72 shrink-0 flex-col border-l border-subtle">
          <div role="tablist" aria-label={t('draw.panel.label')} onKeyDown={onPanelKey} className="flex h-10 shrink-0 items-center gap-1 border-b border-subtle px-2">
            {PANELS.map(p => (
              <button
                key={p}
                id={`draw-tab-${p}`}
                type="button"
                role="tab"
                aria-selected={panel === p}
                aria-controls={`draw-tabpanel-${p}`}
                tabIndex={panel === p ? 0 : -1}
                onClick={() => setPanel(p)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-label-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-focus',
                  panel === p ? 'bg-fill-selected text-primary' : 'text-secondary hover:bg-fill-hover hover:text-primary',
                )}
              >
                {t(`draw.panel.${p}`)}
              </button>
            ))}
          </div>
          {PANELS.map(p => (
            <div key={p} id={`draw-tabpanel-${p}`} role="tabpanel" aria-labelledby={`draw-tab-${p}`} hidden={panel !== p} className="min-h-0 flex-1 overflow-y-auto">
              {/* The AI panel stays mounted so a running ask keeps its history while you switch tabs */}
              {p === 'design' && panel === 'design' && <DrawInspector editor={editor} />}
              {p === 'ai' && <DrawAIPanel editor={editor} workspaceId={workspaceId} slug={slug} />}
              {p === 'inspect' && panel === 'inspect' && <DrawInspectPanel editor={editor} />}
            </div>
          ))}
        </aside>
      </div>
    </div>
  )
}
