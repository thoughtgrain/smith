/**
 * One project in Workbench: files and layers on the left, the canvas in the middle, the inspector
 * on the right. With no file open, the middle shows what Workbench found in the folder.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import {
  flattenLayers, withPreviews, type CaptureMatch, type ComponentDefinition, type Control, type CssControl, type DeclarationOp, type HostToFrame, type PatchOp, type ScanResult, type WorkbenchProject,
} from '@craft-agent/workbench/canvas'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '@/lib/navigate'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { AskBar } from './AskBar'
import { BrowserBar } from './BrowserBar'
import { Canvas } from './Canvas'
import { FoundPanel } from './FoundPanel'
import { Inspector } from './Inspector'
import { LayersTree } from './LayersTree'
import { BREAKPOINTS, defaultBreakpoint, type BreakpointId } from './patterns'
import { HistoryList } from './HistoryList'
import { InstallBanner } from './InstallBanner'
import { TurnPanel } from './TurnPanel'
import { useCanvasDocument, useFileHistory, useWorkbenchTurn } from './useWorkbench'

interface Props {
  project: WorkbenchProject
  file: string | null
}

function FileList({ scan, file, projectId }: { scan: ScanResult; file: string | null; projectId: string }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const [filter, setFilter] = React.useState('')
  const files = scan.canvasFiles.filter(f => f.toLowerCase().includes(filter.trim().toLowerCase()))
  return (
    <div className="flex min-h-0 flex-col">
      <div className="px-3 pb-1.5 pt-2">
        <label htmlFor="wb-file-filter" className="sr-only">{t('workbench.files.filter')}</label>
        <Input
          id="wb-file-filter"
          type="search"
          value={filter}
          onChange={e => setFilter(e.target.value)}
          placeholder={t('workbench.files.filter')}
          className="h-control"
        />
      </div>
      <ul aria-label={t('workbench.files.label')} className="min-h-0 overflow-y-auto pb-1">
        {files.map(f => {
          const name = f.split('/').pop()!
          const dir = f.slice(0, f.length - name.length)
          return (
            <li key={f}>
              <a
                href={`#${f}`}
                aria-current={f === file ? 'page' : undefined}
                onClick={e => { e.preventDefault(); navigate(routes.view.workbench({ type: 'project', projectId, file: f })) }}
                className={cn(
                  'mx-1.5 flex h-7 items-center gap-1.5 rounded-md px-2 text-label outline-none focus-visible:ring-2 focus-visible:ring-focus',
                  f === file ? 'bg-fill-selected font-medium text-foreground' : 'text-secondary hover:bg-fill-hover',
                )}
                title={f}
              >
                <Glyph name="file-code" className="size-3.5 shrink-0 text-tertiary" />
                <span className="truncate">{name}</span>
                {dir && <span className="min-w-0 truncate text-label-sm text-tertiary">{dir.replace(/\/$/, '')}</span>}
              </a>
            </li>
          )
        })}
        {files.length === 0 && <li className="px-3 py-1 text-caption text-tertiary">{t('workbench.files.none')}</li>}
      </ul>
    </div>
  )
}

const EMPTY_TOKENS: never[] = []

export function ProjectView({ project, file }: Props) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const { record, scan } = project
  const { document, error, loading, reload, items, enqueue, dismiss } = useCanvasDocument(record.id, file)
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [previews, setPreviews] = React.useState<Map<string, string[]>>(new Map())
  // Plain CSS: per layer, the declarations previewed inline until the write lands ('' = removed)
  const [stylePreviews, setStylePreviews] = React.useState<Map<string, Record<string, string>>>(new Map())
  const [breakpoint, setBreakpoint] = React.useState<BreakpointId>(() => defaultBreakpoint(file))
  const send = React.useRef<((nodeId: string, message: HostToFrame) => void) | null>(null)
  const turns = useWorkbenchTurn(record.id, reload)
  const historyKey = turns.history.map(h => `${h.id}:${h.status}`).join(',')
  const fileHistory = useFileHistory(record.id, document?.file ?? null, document?.version ?? null, historyKey)
  const [railTab, setRailTab] = React.useState<'layers' | 'history'>('layers')
  // Whether a local edit model is set, so the inspector can edit classes built in code
  const [editModel, setEditModel] = React.useState(false)
  React.useEffect(() => {
    let live = true
    window.electronAPI.getWorkbenchModels().then(m => { if (live) setEditModel(m.edit.effective !== null) }, () => undefined)
    return () => { live = false }
  }, [])

  const layers = React.useMemo(() => flattenLayers(document?.roots ?? []), [document])
  const width = BREAKPOINTS.find(b => b.id === breakpoint)!.width

  // A new document is what's on disk: previews it already holds are dropped
  React.useEffect(() => { setPreviews(new Map()); setStylePreviews(new Map()) }, [document])
  React.useEffect(() => { setSelectedId(null); setBreakpoint(defaultBreakpoint(file)) }, [file])
  React.useEffect(() => {
    if (selectedId && document && !layers.has(selectedId)) setSelectedId(null)
  }, [layers, selectedId, document])

  const node = selectedId ? layers.get(selectedId)?.node ?? null : null

  // A component instance: changes go to this call site; its definition can be opened instead
  const [definition, setDefinition] = React.useState<ComponentDefinition | null>(null)
  React.useEffect(() => {
    setDefinition(null)
    if (node?.kind !== 'component' || !node.tag) return
    let live = true
    window.electronAPI.findWorkbenchComponent(record.id, node.tag).then(d => { if (live) setDefinition(d) }, () => undefined)
    return () => { live = false }
  }, [record.id, node?.id, node?.kind, node?.tag])
  // Selected once the definition's file (or a picked layer's) opens
  const selectAfterOpen = React.useRef<string | null>(null)
  // A layer picked on the project's page in the browser: select it, opening its file when needed
  const onPicked = React.useCallback((match: CaptureMatch) => {
    if (document?.file === match.file) {
      setSelectedId(match.nodeId)
      return
    }
    selectAfterOpen.current = match.nodeId
    navigate(routes.view.workbench({ type: 'project', projectId: record.id, file: match.file }))
  }, [document?.file, navigate, record.id])
  const openComponent = React.useCallback(() => {
    if (!definition) return
    selectAfterOpen.current = definition.rootId
    navigate(routes.view.workbench({ type: 'project', projectId: record.id, file: definition.file }))
  }, [definition, navigate, record.id])
  React.useEffect(() => {
    const pending = selectAfterOpen.current
    if (pending && document && layers.has(pending)) {
      selectAfterOpen.current = null
      setSelectedId(pending)
    }
  }, [document, layers])

  // History on layers: kept turns anchored to the selected layer, or to one inside it
  const layerHistory = React.useMemo(() => {
    if (!selectedId) return []
    const inside = (id: string | null): boolean => {
      for (let at = id; at; at = layers.get(at)?.parentId ?? null) if (at === selectedId) return true
      return false
    }
    const seen = new Map<string, 'self' | 'child'>()
    for (const a of fileHistory.anchors) {
      if (!a.nodeId || !inside(a.nodeId)) continue
      const via = a.nodeId === selectedId ? 'self' : 'child'
      if (seen.get(a.turnId) !== 'self') seen.set(a.turnId, via)
    }
    return turns.history.filter(h => seen.has(h.id)).map(turn => ({ turn, via: seen.get(turn.id)! }))
  }, [selectedId, layers, fileHistory.anchors, turns.history])
  const lost = fileHistory.anchors.filter(a => a.state === 'orphaned' || a.state === 'ambiguous')
  const classes = node ? previews.get(node.id) ?? node.classes : []

  const cssState = node && document?.styling === 'css' ? document.nodeStyles[node.id] : undefined
  const declarations = React.useMemo(
    () => withPreviews(cssState?.declarations ?? {}, node ? stylePreviews.get(node.id) : undefined),
    [cssState, node, stylePreviews],
  )

  const onCssChange = React.useCallback((control: CssControl, property: string, value: string, op: DeclarationOp, label: string) => {
    if (!node) return
    setStylePreviews(prev => new Map(prev).set(node.id, { ...prev.get(node.id), [property]: value }))
    send.current?.(node.id, { type: 'style', id: node.id, property, value })
    enqueue(node.id, control.id, op, label)
  }, [node, enqueue])

  const onChange = React.useCallback((control: Control, next: string[], op: PatchOp, label: string) => {
    if (!node) return
    setPreviews(prev => new Map(prev).set(node.id, next))
    send.current?.(node.id, { type: 'preview', id: node.id, classes: next })
    enqueue(node.id, control.id, op, label)
  }, [node, enqueue])

  // Words edited on the canvas: the frame already shows them; the queue writes setText
  const onEditText = React.useCallback((layerId: string, textId: string, before: string, after: string) => {
    const short = (s: string) => (s.length > 24 ? `${s.slice(0, 24)}…` : s)
    enqueue(layerId, 'text', { op: 'setText', id: textId, text: after }, `${t('workbench.inspector.text')} “${short(before)}” → “${short(after)}”`)
  }, [enqueue, t])

  const onReady = React.useCallback((fn: (nodeId: string, message: HostToFrame) => void) => { send.current = fn }, [])

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-subtle px-gutter">
        <Button size="sm" variant="ghost" onClick={() => navigate(routes.view.workbench())}>
          <Glyph name="arrow-left" className="size-3.5" /> {t('sidebar.workbench')}
        </Button>
        <h1 className="min-w-0 truncate text-label-lg font-semibold">
          {scan.name}
          {file && <span className="font-normal text-tertiary"> / {file}</span>}
        </h1>
        <div className="ml-auto flex items-center gap-2">
          <BrowserBar projectId={record.id} onPicked={onPicked} />
          {file && (
            <div role="radiogroup" aria-label={t('workbench.breakpoint.label')} className="flex rounded-md bg-foreground-5 p-0.5">
              {BREAKPOINTS.map(b => (
                <button
                  key={b.id}
                  type="button"
                  role="radio"
                  aria-checked={breakpoint === b.id}
                  onClick={() => setBreakpoint(b.id)}
                  className={cn(
                    'h-control-sm rounded-sm px-2 text-label-sm outline-none focus-visible:ring-2 focus-visible:ring-focus',
                    breakpoint === b.id ? 'bg-raised font-medium shadow-elev-1' : 'text-secondary',
                  )}
                >
                  {t(`workbench.breakpoint.${b.id}`)} <span className="tabular-nums text-tertiary">{b.width}</span>
                </button>
              ))}
            </div>
          )}
          {file && (
            <Button size="sm" variant="ghost" onClick={reload} title={t('workbench.reloadHint')}>
              <Glyph name="sync" className="size-3.5" /> {t('workbench.reload')}
            </Button>
          )}
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[260px_minmax(0,1fr)_320px]">
        <nav aria-label={t('workbench.files.label')} className="flex min-h-0 flex-col border-r border-subtle">
          <h2 className="px-3 pt-3 text-label-sm font-semibold text-secondary">{t('workbench.files.label')}</h2>
          <div className="flex max-h-[45%] min-h-0 flex-col">
            <FileList scan={scan} file={file} projectId={record.id} />
          </div>
          <div role="tablist" aria-label={t('workbench.history.railLabel')} className="flex gap-1 border-t border-subtle px-2 pt-2">
            {(['layers', 'history'] as const).map(tab => (
              <button
                key={tab}
                type="button"
                role="tab"
                id={`wb-tab-${tab}`}
                aria-selected={railTab === tab}
                aria-controls={`wb-panel-${tab}`}
                tabIndex={railTab === tab ? 0 : -1}
                onClick={() => setRailTab(tab)}
                onKeyDown={e => {
                  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                    const next = railTab === 'layers' ? 'history' : 'layers'
                    setRailTab(next)
                    ;(e.currentTarget.parentElement?.querySelector(`#wb-tab-${next}`) as HTMLElement | null)?.focus()
                  }
                }}
                className={cn(
                  'h-control-sm rounded-sm px-2 text-label-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-focus',
                  railTab === tab ? 'bg-fill-selected text-foreground' : 'text-secondary hover:bg-fill-hover',
                )}
              >
                {t(tab === 'layers' ? 'workbench.layers.label' : 'workbench.history.label')}
                {tab === 'history' && lost.length > 0 && <span className="ml-1 text-caption text-tertiary">({t('workbench.history.lostCount', { count: lost.length })})</span>}
              </button>
            ))}
          </div>
          <div id={`wb-panel-${railTab}`} role="tabpanel" aria-labelledby={`wb-tab-${railTab}`} className="min-h-0 flex-1 overflow-y-auto pt-1">
            {railTab === 'history' ? (
              <HistoryList
                history={turns.history}
                shownId={turns.turn?.id ?? null}
                onShow={turns.show}
                lost={lost}
                node={node}
                onReattach={a => { if (node) void fileHistory.reattach(a, node.id) }}
              />
            ) : document ? <LayersTree key={document.file} layers={layers} selectedId={selectedId} onSelect={setSelectedId} /> : (
              <p className="px-3 py-2 text-caption text-tertiary">{t('workbench.layers.noFile')}</p>
            )}
          </div>
        </nav>

        <div className="flex min-h-0 flex-col">
        <main className="relative min-h-0 flex-1" aria-label={t('workbench.canvas.label')}>
          {!file ? (
            <FoundPanel scan={scan} projectId={record.id} />
          ) : error ? (
            <div role="alert" className="p-6 text-label">
              <p className="font-medium text-destructive">{t('workbench.openFailed')}</p>
              <p className="mt-1 text-secondary">{error}</p>
            </div>
          ) : !document ? (
            <p role="status" className="p-6 text-label text-tertiary">{loading ? t('workbench.opening') : ''}</p>
          ) : (
            <>
              <Canvas
                frames={document.frames}
                css={document.css}
                width={width}
                layers={layers}
                selectedId={selectedId}
                onSelect={setSelectedId}
                onReady={onReady}
                onEditText={onEditText}
              />
              {document.needsInstall && <InstallBanner projectId={record.id} onInstalled={reload} />}
              {document.notes.length > 0 && !document.needsInstall && (
                <div className="absolute left-3 top-3 max-w-[60%] rounded-md bg-raised px-3 py-2 text-caption text-secondary shadow-elev-1">
                  {document.notes.map(n => <p key={n}>{n}</p>)}
                </div>
              )}
            </>
          )}
        </main>
          {turns.turn && (
            <TurnPanel turn={turns.turn} error={turns.error} onKeep={() => void turns.keep()} onSkip={() => void turns.skip()} onRevert={() => void turns.revert()} onDismiss={turns.dismiss} />
          )}
          <AskBar file={document ? document.file : null} node={node} busy={turns.busy} onAsk={turns.ask} />
        </div>

        <aside aria-label={t('workbench.inspector.label')} className="min-h-0 border-l border-subtle">
          <Inspector
            node={node}
            file={document?.file ?? file ?? ''}
            styling={document?.styling ?? 'css'}
            theme={document?.theme ?? {}}
            classes={classes}
            onChange={onChange}
            tokens={document?.tokens ?? EMPTY_TOKENS}
            cssState={cssState}
            declarations={declarations}
            onCssChange={onCssChange}
            items={items}
            onDismiss={dismiss}
            editModel={editModel}
            history={layerHistory}
            onShowTurn={turns.show}
            component={node?.kind === 'component' ? { definition, open: openComponent } : undefined}
          />
        </aside>
      </div>
    </div>
  )
}
