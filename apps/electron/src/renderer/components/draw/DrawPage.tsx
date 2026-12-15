/**
 * Draw (docs/draw/plan.md): the drawings in this workspace, or one open on the canvas.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Glyph } from '@craft-agent/ui'
import type { DrawingSummary, LoadedDrawing } from '@craft-agent/shared/drawings/types'
import { useAppShellContext } from '@/context/AppShellContext'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '@/lib/navigate'
import { Button } from '@/components/ui/button'
import { EntityListEmptyScreen } from '@/components/ui/entity-list-empty'
import { FromChatsFilter, FromSessionLink } from '@/components/app-shell/FromSession'
import { PreviewWell } from '@/components/ui/preview-well'
import { useInView } from '@/hooks/useInView'
import type { DrawNavigationState } from '../../../shared/types'
import { DrawEditor } from './DrawEditor'

export function DrawPage({ navState }: { navState: DrawNavigationState }) {
  const { activeWorkspaceId } = useAppShellContext()
  if (!activeWorkspaceId) return null
  return navState.details
    ? <DrawingLoader key={navState.details.slug} workspaceId={activeWorkspaceId} slug={navState.details.slug} />
    : <DrawHome workspaceId={activeWorkspaceId} />
}

function DrawingLoader({ workspaceId, slug }: { workspaceId: string; slug: string }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const [state, setState] = React.useState<{ loaded?: LoadedDrawing; error?: string; round: number }>({ round: 0 })
  const load = React.useCallback(() => {
    window.electronAPI.getDrawing(workspaceId, slug)
      .then(loaded => setState(s => ({ loaded, round: s.round + 1 })))
      .catch(err => setState(s => ({ error: err instanceof Error ? err.message : String(err), round: s.round })))
  }, [workspaceId, slug])
  React.useEffect(load, [load])

  if (state.error) {
    return (
      <EntityListEmptyScreen icon={<Glyph name="warning" />} title={t('draw.editor.openFailed')} description={state.error}>
        <Button type="button" variant="secondary" onClick={() => navigate(routes.view.draw())}>{t('draw.editor.back')}</Button>
      </EntityListEmptyScreen>
    )
  }
  if (!state.loaded) return <p role="status" className="px-gutter py-4 text-label text-tertiary">{t('draw.editor.opening')}</p>
  return (
    <DrawEditor
      key={state.round}
      workspaceId={workspaceId}
      slug={slug}
      initial={state.loaded.drawing}
      version={state.loaded.version}
      onReload={load}
    />
  )
}

function DrawHome({ workspaceId }: { workspaceId: string }) {
  const { t, i18n } = useTranslation()
  const { navigate } = useNavigation()
  const [list, setList] = React.useState<DrawingSummary[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  // "From chats": only drawings a chat made. Offered once at least one exists.
  const [fromChats, setFromChats] = React.useState(false)
  const anyFromChats = !!list?.some(d => d.sessionId)
  const shown = fromChats && anyFromChats ? (list ?? []).filter(d => d.sessionId) : list ?? []

  React.useEffect(() => {
    let live = true
    window.electronAPI.listDrawings(workspaceId)
      .then(d => { if (live) setList(d) })
      .catch(err => { if (live) setError(err instanceof Error ? err.message : String(err)) })
    const off = window.electronAPI.onDrawingsChanged((ws, drawings) => { if (ws === workspaceId) setList(drawings) })
    return () => { live = false; off() }
  }, [workspaceId])

  const open = (slug: string) => navigate(routes.view.draw({ type: 'drawing', slug }))

  const create = async () => {
    setBusy(true)
    try {
      const created = await window.electronAPI.createDrawing(workspaceId, t('draw.home.untitled'))
      open(created.slug)
    } catch (err) {
      toast.error(t('draw.home.createFailed'), { description: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(false)
    }
  }

  const copy = async (d: DrawingSummary) => {
    try {
      await window.electronAPI.duplicateDrawing(workspaceId, d.slug)
    } catch (err) {
      toast.error(t('draw.home.copyFailed'), { description: err instanceof Error ? err.message : String(err) })
    }
  }

  const trash = async (d: DrawingSummary) => {
    try {
      await window.electronAPI.trashDrawing(workspaceId, d.slug)
      toast(t('draw.home.trashed', { name: d.name }), { description: t('draw.home.trashedHint') })
    } catch (err) {
      toast.error(t('draw.home.trashFailed'), { description: err instanceof Error ? err.message : String(err) })
    }
  }

  const when = (iso: string) => new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso))

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 px-gutter">
        <h1 className="truncate text-label-lg font-semibold">{t('sidebar.draw')}</h1>
        <div className="flex items-center gap-2">
          {anyFromChats && <FromChatsFilter pressed={fromChats} onPressedChange={setFromChats} />}
          <Button type="button" variant="secondary" onClick={create} disabled={busy}>
            <Glyph name="plus" className="size-4" /> {t('draw.home.new')}
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {error ? (
          <p role="alert" className="px-gutter py-4 text-label text-destructive">{error}</p>
        ) : list && list.length === 0 ? (
          <EntityListEmptyScreen icon={<Glyph name="pen-nib" />} title={t('draw.home.emptyTitle')} description={t('draw.home.emptyDescription')}>
            <Button type="button" variant="secondary" onClick={create} disabled={busy}>
              <Glyph name="plus" className="size-4" /> {t('draw.home.new')}
            </Button>
          </EntityListEmptyScreen>
        ) : (
          <ul className="mx-auto grid w-full max-w-[1440px] grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4 px-gutter pb-8 pt-1">
            {shown.map(d => (
              <DrawTile
                key={d.slug}
                workspaceId={workspaceId}
                drawing={d}
                edited={t('draw.home.edited', { when: when(d.updatedAt) })}
                onOpen={() => open(d.slug)}
                onCopy={() => copy(d)}
                onTrash={() => trash(d)}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

/**
 * One drawing in the library: its first page as a thumbnail over Draw's soft branding, then name,
 * counts, the chat it came from and its actions. The name is the tile's one link, stretched over
 * the whole card (after:inset-0), so a click anywhere opens it; the buttons sit above that layer.
 */
function DrawTile({ workspaceId, drawing: d, edited, onOpen, onCopy, onTrash }: {
  workspaceId: string
  drawing: DrawingSummary
  edited: string
  onOpen: () => void
  onCopy: () => void
  onTrash: () => void
}) {
  const { t } = useTranslation()
  const [wellRef, inView] = useInView<HTMLDivElement>()
  const [src, setSrc] = React.useState<string | null>(null)

  // Fetched once the tile is near the viewport, and again after every save (updatedAt)
  React.useEffect(() => {
    if (!inView) return
    let live = true
    window.electronAPI.getDrawingThumbnail(workspaceId, d.slug)
      .then(thumb => { if (live) setSrc(thumb.svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(thumb.svg)}` : null) })
      .catch(() => { if (live) setSrc(null) })
    return () => { live = false }
  }, [inView, workspaceId, d.slug, d.updatedAt])

  return (
    <li className="group relative flex flex-col overflow-hidden rounded-lg bg-raised shadow-elev-1 transition-[translate,box-shadow] duration-fast ease-out hover:translate-y-[calc(-2px*var(--motion-scale))] hover:shadow-elev-2">
      <PreviewWell wellRef={wellRef} src={src} fit="contain" tint="var(--accent-tint)" mark={<Glyph name="pen-nib" size={16} />} />
      <div className="flex min-w-0 flex-col px-4 pb-3 pt-3">
        <h2 className="truncate text-label-lg font-semibold">
          <a
            href={`#${routes.view.draw({ type: 'drawing', slug: d.slug })}`}
            onClick={e => { e.preventDefault(); onOpen() }}
            className="inline-flex min-h-6 max-w-full items-center truncate rounded-sm outline-none after:absolute after:inset-0 after:rounded-lg after:content-[''] hover:underline focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-focus"
          >
            {d.name}
          </a>
        </h2>
        <p className="mt-0.5 text-caption text-secondary">{t('draw.home.pages', { count: d.pages })} · {t('draw.home.layers', { count: d.layers })}</p>
        {d.sessionId && <FromSessionLink sessionId={d.sessionId} className="relative z-10 mt-1 self-start" />}
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-caption text-tertiary">{edited}</span>
          <div className="relative z-10 flex gap-1">
            <Button type="button" size="sm" variant="ghost" onClick={onCopy} aria-label={t('draw.home.duplicateNamed', { name: d.name })} title={t('draw.home.duplicate')} className="size-7 p-0">
              <Glyph name="duplicate" className="size-3.5" />
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={onTrash} aria-label={t('draw.home.trashNamed', { name: d.name })} title={t('draw.home.trash')} className="size-7 p-0">
              <Glyph name="trash" className="size-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </li>
  )
}
