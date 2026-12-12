/**
 * Workbench's Home: open a folder, or pick up a recent project. Opening a folder only reads it,
 * and the project page shows what it found before anything changes.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Glyph } from '@craft-agent/ui'
import type { WorkbenchProjectListing } from '@craft-agent/workbench/canvas'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '@/lib/navigate'
import { Button } from '@/components/ui/button'
import { EntityListEmptyScreen } from '@/components/ui/entity-list-empty'
import { useWorkbenchProjects } from './useWorkbench'
import { frameworkName } from './patterns'

export function WorkbenchHome() {
  const { t, i18n } = useTranslation()
  const { navigate } = useNavigation()
  const projects = useWorkbenchProjects()
  const [opening, setOpening] = React.useState(false)

  const openFolder = React.useCallback(async () => {
    const folder = await window.electronAPI.openFolderDialog()
    if (!folder) return
    setOpening(true)
    try {
      const { record } = await window.electronAPI.openWorkbenchFolder(folder)
      navigate(routes.view.workbench({ type: 'project', projectId: record.id }))
    } catch (err) {
      toast.error(t('workbench.home.openFailed'), { description: err instanceof Error ? err.message : String(err) })
    } finally {
      setOpening(false)
    }
  }, [navigate, t])

  // New project: an empty folder I pick (or make in the dialog) gets a React project on plain CSS and
  // opens on its blank page. No framework questions (docs/workbench/plan.md → Decisions)
  const newProject = React.useCallback(async () => {
    const folder = await window.electronAPI.openFolderDialog()
    if (!folder) return
    setOpening(true)
    try {
      const { record, page } = await window.electronAPI.newWorkbenchProject(folder)
      navigate(routes.view.workbench({ type: 'project', projectId: record.id, file: page }))
    } catch (err) {
      toast.error(t('workbench.home.newFailed'), { description: err instanceof Error ? err.message : String(err) })
    } finally {
      setOpening(false)
    }
  }, [navigate, t])

  const remove = React.useCallback(async (p: WorkbenchProjectListing) => {
    await window.electronAPI.removeWorkbenchProject(p.id)
    projects.reload()
  }, [projects])

  const when = (ms: number) => new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(ms)
  const list = projects.value ?? []

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 px-gutter">
        <h1 className="truncate text-label-lg font-semibold">{t('sidebar.workbench')}</h1>
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" onClick={newProject} disabled={opening} title={t('workbench.home.newProjectHint')}>
            <Glyph name="plus" className="size-4" /> {t('workbench.home.newProject')}
          </Button>
          <Button type="button" variant="secondary" onClick={openFolder} disabled={opening}>
            <Glyph name="folder" className="size-4" /> {t('workbench.home.openFolder')}
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {projects.error ? (
          <p role="alert" className="px-gutter py-4 text-label text-destructive">{projects.error}</p>
        ) : list.length === 0 && !projects.loading ? (
          <EntityListEmptyScreen
            icon={<Glyph name="layers" />}
            title={t('workbench.home.emptyTitle')}
            description={t('workbench.home.emptyDescription')}
          >
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={openFolder} disabled={opening}>
                <Glyph name="folder" className="size-4" /> {t('workbench.home.openFolder')}
              </Button>
              <Button type="button" variant="ghost" onClick={newProject} disabled={opening}>
                <Glyph name="plus" className="size-4" /> {t('workbench.home.newProject')}
              </Button>
            </div>
          </EntityListEmptyScreen>
        ) : (
          <>
            <h2 className="px-gutter pb-2 pt-1 text-label font-semibold text-secondary">{t('workbench.home.recent')}</h2>
            <ul className="mx-auto grid w-full max-w-[1440px] grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4 px-gutter pb-8">
              {list.map(p => (
                <li key={p.id} className="flex flex-col rounded-lg bg-raised p-4 shadow-elev-1">
                  <h3 className="truncate text-label-lg font-semibold">
                    {p.missing ? p.name : (
                      <a
                        href={`#${routes.view.workbench({ type: 'project', projectId: p.id })}`}
                        onClick={e => { e.preventDefault(); navigate(routes.view.workbench({ type: 'project', projectId: p.id, ...(p.lastFile ? { file: p.lastFile } : {}) })) }}
                        className="inline-flex min-h-6 max-w-full items-center truncate rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-focus hover:underline"
                      >
                        {p.name}
                      </a>
                    )}
                  </h3>
                  <p className="mt-0.5 truncate font-mono text-label-sm text-tertiary" title={p.root}>{p.root}</p>
                  {p.summary && (
                    <p className="mt-2 text-caption text-secondary">
                      {t('workbench.home.summary', { framework: frameworkName(p.summary.framework), styling: t(`workbench.styling.${p.summary.styling}`), count: p.summary.files })}
                    </p>
                  )}
                  <div className="mt-3 flex items-center justify-between gap-2">
                    {p.missing ? (
                      <span className="inline-flex items-center gap-1 rounded-sm bg-destructive-tint px-1.5 py-px text-label-sm text-destructive">
                        <Glyph name="warning" className="size-3.5" /> {t('workbench.home.missing')}
                      </span>
                    ) : (
                      <span className="text-caption text-tertiary">{t('workbench.home.opened', { when: when(p.openedAt) })}</span>
                    )}
                    <Button type="button" size="sm" variant="ghost" onClick={() => remove(p)} aria-label={t('workbench.home.removeNamed', { name: p.name })}>
                      {t('workbench.home.remove')}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  )
}
