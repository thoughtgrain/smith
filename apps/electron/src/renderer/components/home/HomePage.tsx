/**
 * Home: the welcome screen Smith opens on. A starting point, not a dashboard: one question in the
 * middle of the picture ("What should we work on?"), the chat box under it with a few starts it
 * has learnt from you (start-suggestions.ts) and today's tasks, then one row of quiet pills for
 * what's going on and what to pick up again, each opening below on request. The day's check-in
 * is a small tag above, and the picture's controls sit in the corner. Glass surfaces stay at 90%
 * so text on them keeps AA over any picture.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { PanelsTopLeft } from 'lucide-react'
import { Glyph } from '@smith/ui'
import { cn } from '@/lib/utils'
import { routes } from '@/lib/navigate'
import { useNavigation } from '@/contexts/NavigationContext'
import { useAppShellContext } from '@/context/AppShellContext'
import { useSmithModules } from '@/hooks/useSmithModules'
import { HomeBackdrop, useHomeBackground } from './HomeBackground'
import { CheckIn } from './DailyQuestion'
import { TasksPanel } from './TasksPanel'
import { FitnessPanel, useFitness } from './FitnessPanel'
import { todayKey, useTodos } from '@/components/todos/useTodos'
import { useStartChat } from '@/components/todos/todo-hooks'
import { useAtomValue } from 'jotai'
import { projectsAtom } from '@/atoms/projects'
import { agoParts, type AttentionKind } from './home-attention'
import { rankStarts, type StartKind } from './start-suggestions'
import { useHomeData, useMinuteClock, type AttentionRow, type HomeData, type RecentItem } from './useHomeData'

const ATTENTION_SHOWN = 5

export function HomePage() {
  const { t, i18n } = useTranslation()
  const now = useMinuteClock()
  const data = useHomeData(now)
  const bg = useHomeBackground()
  const onPicture = bg.hasPicture
  const inputId = React.useId()

  // Glass on the picture: blurred and saturated, with a light inner edge; 90% keeps text at AA
  const glass = onPicture
    ? 'bg-background/90 shadow-elev-2 backdrop-blur-2xl backdrop-saturate-150 ring-1 ring-inset ring-[color-mix(in_oklab,var(--background)_55%,transparent)]'
    : 'bg-raised shadow-elev-1'

  return (
    <div className="relative h-full min-h-0 overflow-hidden rounded-[inherit]">
      <HomeBackdrop background={bg.background} dim={bg.settings?.background.dim ?? 35} />
      <div className="relative h-full overflow-y-auto">
        <div className="flex min-h-full flex-col items-center px-6 pb-20 pt-[14vh] sm:px-10">
          <div className="flex w-full max-w-[640px] flex-col items-center gap-4">
            <CheckIn />
            {/* White on a picture: it sits on the backdrop's dark floor, not on a theme surface */}
            {/* eslint-disable-next-line smith-styles/no-raw-palette-colors */}
            <header className={cn('flex flex-col items-center gap-1 text-center', onPicture ? 'text-white' : 'text-foreground')}>
              <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.01em]">
                <label htmlFor={inputId}>{t('home.ask.title')}</label>
              </h1>
              {/* eslint-disable-next-line smith-styles/no-raw-palette-colors */}
              <p className={cn('text-label', onPicture ? 'text-white' : 'text-secondary')}>
                {new Intl.DateTimeFormat(i18n.resolvedLanguage, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(now))}
              </p>
            </header>

            <Composer className={cn('w-full rounded-2xl', glass)} inputId={inputId} data={data} now={now} />

            <Glance glass={glass} data={data} now={now} />
          </div>
        </div>
      </div>
      <PictureControls state={bg} glass={glass} />
    </div>
  )
}

function Composer({ className, inputId, data, now }: { className: string; inputId: string; data: HomeData; now: number }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const { activeWorkspaceId } = useAppShellContext()
  const modules = useSmithModules()
  const projects = useAtomValue(projectsAtom)
  const { todos } = useTodos()
  const startChat = useStartChat()
  const [text, setText] = React.useState('')

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const input = text.trim()
    if (!input) return
    navigate(routes.action.newSession({ input, send: true }))
    setText('')
  }

  const newDraft = async () => {
    try {
      const path = await window.electronAPI.createWritingDraft(t('writing.untitled'), '')
      navigate(routes.view.writing('drafts', { type: 'draft', path }))
    } catch {
      toast.error(t('writing.newDraftFailed'))
    }
  }
  const newDrawing = async () => {
    if (!activeWorkspaceId) return
    try {
      const created = await window.electronAPI.createDrawing(activeWorkspaceId, t('draw.home.untitled'))
      navigate(routes.view.draw({ type: 'drawing', slug: created.slug }))
    } catch (err) {
      toast.error(t('draw.home.createFailed'), { description: err instanceof Error ? err.message : String(err) })
    }
  }
  const newPage = async () => {
    if (!activeWorkspaceId) return
    try {
      const created = await window.electronAPI.createPage(activeWorkspaceId, { name: t('pages.newPage'), kind: 'interactive' })
      navigate(routes.view.pages(created.slug))
    } catch (err) {
      toast.error(t('toast.pageCreateFailed'), { description: err instanceof Error ? err.message : String(err) })
    }
  }

  // Learnt starts (what you usually make, at this time of day), then up to two of today's tasks
  const available: StartKind[] = ['page', ...(modules.writing ? ['draft' as const] : []), ...(modules.draw ? ['drawing' as const] : []), ...(projects.length ? ['project' as const] : [])]
  const projectStarts = data.starts.filter(e => e.kind !== 'project' || projects.some(p => p.config.id === e.project))
  const today = todayKey(new Date(now))
  const dueTasks = todos
    .filter(x => !x.completed && ((x.due && x.due.date <= today) || (x.deadline && x.deadline <= today)) && !x.chats?.some(c => c.kind === 'started'))
    .slice(0, 2)
  // Four at most, so the row stays one calm line: tasks first, then what you usually start
  const starts = rankStarts(projectStarts, now, { available, max: 4 - dueTasks.length })

  const chip = 'inline-flex h-8 max-w-full items-center gap-1.5 rounded-full bg-fill-hover px-3 text-label text-foreground outline-none transition-colors hover:bg-fill-pressed focus-visible:ring-2 focus-visible:ring-focus'

  return (
    <form onSubmit={submit} className={cn(className, 'flex flex-col gap-3 p-3 pl-4')}>
      <div className="flex items-center gap-2">
        <input
          id={inputId}
          type="text"
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={t('home.ask.placeholder')}
          autoComplete="off"
          className="h-11 min-w-0 flex-1 rounded-t-md border-b border-control bg-transparent px-1 text-copy-lg text-foreground placeholder:text-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        />
        <button
          type="submit"
          disabled={!text.trim()}
          aria-label={t('home.ask.send')}
          title={t('home.ask.send')}
          className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-solid text-on-accent transition-opacity disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
        >
          <Glyph name="arrow-up" className="size-4" />
        </button>
      </div>
      <div role="group" aria-label={t('home.start.label')} className="flex flex-wrap items-center gap-1.5">
        {dueTasks.map(todo => (
          <button key={`${todo.source}:${todo.id}`} type="button" className={chip} onClick={() => startChat(todo)}>
            <Glyph name="checklist" aria-hidden className="size-3.5 shrink-0 text-accent" />
            <span className="truncate">{t('home.start.task', { title: todo.title })}</span>
          </button>
        ))}
        {starts.map(s => {
          if (s.kind === 'project') {
            const project = projects.find(p => p.config.id === s.project)
            if (!project) return null
            return (
              <button key={`p:${s.project}`} type="button" className={chip} onClick={() => navigate(routes.action.newSession({ project: project.config.id }))}>
                <Glyph name="folder" aria-hidden className="size-3.5 shrink-0" />
                <span className="truncate">{t('home.start.inProject', { name: project.config.name })}</span>
              </button>
            )
          }
          if (s.kind === 'draft') return <button key="draft" type="button" className={chip} onClick={newDraft}><Glyph name="pen" aria-hidden className="size-3.5" />{t('home.new.draft')}</button>
          if (s.kind === 'drawing') return <button key="drawing" type="button" className={chip} onClick={newDrawing}><Glyph name="pen-nib" aria-hidden className="size-3.5" />{t('home.new.drawing')}</button>
          return <button key="page" type="button" className={chip} onClick={newPage}><PanelsTopLeft aria-hidden className="size-3.5" strokeWidth={1.75} />{t('home.new.page')}</button>
        })}
      </div>
    </form>
  )
}

function useAgo(now: number) {
  const { t } = useTranslation()
  return (at: number | null) => {
    if (at == null) return ''
    const { unit, count } = agoParts(at, now)
    if (unit === 'justNow') return t('home.justNow')
    return t(`time.${unit}Ago`, { count })
  }
}

const ATTENTION_MARK: Record<AttentionKind, React.ReactNode> = {
  approval: <Glyph name="shield-check" className="size-4 text-accent" />,
  review: <Glyph name="eye" className="size-4 text-foreground" />,
  flagged: <Glyph name="flag" className="size-4 text-foreground" />,
  unread: <span className="size-2 rounded-full bg-accent" />,
  working: <span className="size-2.5 rounded-full border-2 border-accent motion-safe:animate-pulse" />,
}

function AttentionPanel({ className, rows, now }: { className: string; rows: AttentionRow[]; now: number }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const ago = useAgo(now)
  const headingId = React.useId()
  const shown = rows.slice(0, ATTENTION_SHOWN)

  return (
    <section aria-labelledby={headingId} className={cn(className, 'flex flex-col px-5 pb-3 pt-4')}>
      <h2 id={headingId} className="text-label-lg font-semibold text-foreground">
        {rows.length === 0 ? t('home.attention.none') : t('home.attention.title', { count: rows.length })}
      </h2>
      {rows.length === 0 ? (
        <p className="mt-1 pb-2 text-label text-secondary">{t('home.attention.noneHint')}</p>
      ) : (
        <ul className="mt-2">
          {shown.map(row => (
            <li key={row.sessionId} className="border-t border-subtle first:border-t-0">
              <a
                href={`#${routes.view.allSessions(row.sessionId)}`}
                onClick={e => { e.preventDefault(); navigate(routes.view.allSessions(row.sessionId)) }}
                className="flex min-h-12 items-center gap-3 rounded-md px-1 py-2 outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-focus"
              >
                <span aria-hidden className="grid size-5 shrink-0 place-items-center">{ATTENTION_MARK[row.kind]}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-label-lg font-medium text-foreground">{row.title || t('home.untitledChat')}</span>
                  <span className="truncate text-label text-secondary">
                    {t(`home.attention.${row.kind}`)}{row.at != null ? ` · ${ago(row.at)}` : ''}
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {rows.length > ATTENTION_SHOWN && (
        <a
          href={`#${routes.view.allSessions()}`}
          onClick={e => { e.preventDefault(); navigate(routes.view.allSessions()) }}
          className="mt-1 self-start rounded-sm px-1 py-1 text-label font-medium text-foreground underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          {t('home.attention.seeAll', { count: rows.length })}
        </a>
      )}
    </section>
  )
}

type GlanceKey = 'attention' | 'tasks' | 'fitness' | 'continue'

/**
 * One row of quiet pills: what needs you, tasks due, steps, unread Feed, and what to pick up
 * again. Each opens its detail below (or goes to its view), one at a time. Pills with nothing to
 * say are left out.
 */
function Glance({ glass, data, now }: { glass: string; data: HomeData; now: number }) {
  const { t, i18n } = useTranslation()
  const { navigate } = useNavigation()
  const { state: todoState, todos } = useTodos()
  const fitness = useFitness()
  const [open, setOpen] = React.useState<GlanceKey | null>(null)
  const detailId = React.useId()
  const locale = i18n.resolvedLanguage

  const today = todayKey(new Date(now))
  const due = todos.filter(x => !x.completed && x.due && x.due.date <= today).length
  const openTasks = todos.filter(x => !x.completed).length
  const lastDay = fitness?.days[fitness.days.length - 1]

  type Item = { key: string; label: string; glyph: Parameters<typeof Glyph>[0]['name']; expands?: GlanceKey; go?: () => void }
  const items: Item[] = []
  if (data.attention.length) items.push({ key: 'attention', glyph: 'hand', label: t('home.glance.attention', { count: data.attention.length }), expands: 'attention' })
  if (todoState && openTasks) {
    items.push({ key: 'tasks', glyph: 'checklist', label: due ? t('home.glance.tasksDue', { count: due }) : t('home.glance.tasksOpen', { count: openTasks }), expands: 'tasks' })
  }
  // Steps only while they're fresh: today's file, or last night's
  const yesterday = todayKey(new Date(now - 86_400_000))
  if (lastDay?.steps !== undefined && (lastDay.date === today || lastDay.date === yesterday)) {
    const steps = lastDay.steps.toLocaleString(locale)
    items.push({ key: 'fitness', glyph: 'heart', label: lastDay.date === today ? t('home.glance.stepsToday', { steps }) : t('home.glance.steps', { steps }), expands: 'fitness' })
  }
  if (data.feedUnread) items.push({ key: 'feed', glyph: 'feed', label: t('home.glance.feed', { count: data.feedUnread }), go: () => navigate(routes.view.feed()) })
  if (data.recent.length) items.push({ key: 'continue', glyph: 'history', label: t('home.continue.title'), expands: 'continue' })
  if (items.length === 0) return null

  const pill = cn('inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-label text-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus', glass)

  return (
    <section aria-label={t('home.glance.label')} className="flex w-full flex-col items-center gap-3">
      <ul className="flex flex-wrap items-center justify-center gap-2">
        {items.map(item => (
          <li key={item.key}>
            {item.expands ? (
              <button
                type="button"
                className={cn(pill, open === item.expands && 'ring-2 ring-inset ring-[var(--border-control)]')}
                aria-expanded={open === item.expands}
                aria-controls={detailId}
                onClick={() => setOpen(cur => (cur === item.expands ? null : item.expands!))}
              >
                <Glyph name={item.glyph} aria-hidden className="size-3.5 text-secondary" />
                {item.label}
                <Glyph name="chevron-down" aria-hidden className={cn('size-3 text-secondary transition-transform', open === item.expands && 'rotate-180')} />
              </button>
            ) : (
              <button type="button" className={pill} onClick={item.go}>
                <Glyph name={item.glyph} aria-hidden className="size-3.5 text-secondary" />{item.label}
              </button>
            )}
          </li>
        ))}
      </ul>
      <div id={detailId} className="w-full empty:hidden">
        {open === 'attention' && <AttentionPanel className={cn('rounded-2xl', glass)} rows={data.attention} now={now} />}
        {open === 'tasks' && <TasksPanel className={cn('rounded-2xl p-4', glass)} />}
        {open === 'fitness' && <FitnessPanel className={cn('rounded-2xl p-4', glass)} data={fitness} />}
        {open === 'continue' && <ContinueList className={cn('rounded-2xl', glass)} items={data.recent} now={now} />}
      </div>
    </section>
  )
}
const RECENT_MARK: Record<RecentItem['kind'], React.ReactNode> = {
  chat: <Glyph name="chat" className="size-4" />,
  draft: <Glyph name="pen" className="size-4" />,
  drawing: <Glyph name="pen-nib" className="size-4" />,
  page: <PanelsTopLeft className="size-4" strokeWidth={1.75} />,
}

const CONTINUE_COUNT = 3

/** Pick up where you left off: the last few things you worked on, as plain links. */
function ContinueList({ className, items, now }: { className: string; items: RecentItem[]; now: number }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const ago = useAgo(now)
  const headingId = React.useId()
  if (items.length === 0) return null

  const routeOf = (item: RecentItem) =>
    item.kind === 'chat' ? routes.view.allSessions(item.id)
    : item.kind === 'draft' ? routes.view.writing('drafts', { type: 'draft', path: item.id })
    : item.kind === 'drawing' ? routes.view.draw({ type: 'drawing', slug: item.id })
    : routes.view.pages(item.id)

  return (
    <section aria-labelledby={headingId} className={cn(className, 'px-5 pb-3 pt-4')}>
      <h2 id={headingId} className="text-label font-semibold text-secondary">{t('home.continue.title')}</h2>
      <ul className="mt-1">
        {items.slice(0, CONTINUE_COUNT).map(item => {
          const route = routeOf(item)
          return (
            <li key={`${item.kind}:${item.id}`}>
              <a
                href={`#${route}`}
                onClick={e => { e.preventDefault(); navigate(route) }}
                className="-mx-2 flex min-h-11 items-center gap-3 rounded-md px-2 outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-focus"
              >
                <span aria-hidden className="text-secondary">{RECENT_MARK[item.kind]}</span>
                <span className="min-w-0 flex-1 truncate text-copy text-foreground">{item.title || t('home.untitled')}</span>
                <span className="shrink-0 text-label text-secondary">{t(`home.recent.kind.${item.kind}`)} · {ago(item.at)}</span>
              </a>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** The picture's controls, small in the corner: where it's from, another one, and its settings */
function PictureControls({ state, glass }: { state: ReturnType<typeof useHomeBackground>; glass: string }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const bg = state.background
  if (!bg || bg.source === 'none') return null

  const credit =
    bg.source === 'unsplash' ? t('home.background.fromUnsplash')
    : 'problem' in bg ? t(`home.background.problem.${bg.problem}`)
    : bg.name
  const icon = 'grid size-8 place-items-center rounded-full text-foreground outline-none hover:bg-fill-hover focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-60'

  return (
    <div className={cn('absolute bottom-4 right-4 flex items-center gap-1 rounded-full p-1', glass)}>
      <p className="max-w-[16rem] truncate px-2.5 text-label-sm text-secondary" title={credit}>{credit}</p>
      {!('problem' in bg) && (
        <button type="button" onClick={state.showAnother} disabled={state.busy} className={icon} aria-label={t('home.background.showAnother')} title={t('home.background.showAnother')}>
          <Glyph name="image" aria-hidden className="size-4" />
        </button>
      )}
      <button type="button" onClick={() => navigate(routes.view.settings('home'))} className={icon} aria-label={t('home.background.settings')} title={t('home.background.settings')}>
        <Glyph name="settings" aria-hidden className="size-4" />
      </button>
    </div>
  )
}
