/**
 * Home: the welcome screen Smith opens on. Kept a starting point rather than a dashboard: a
 * greeting, the day's check-in when there is one, a box to start a chat, one line of what's going
 * on (each piece opens its detail on request), and the last few things to pick up again, over a
 * background picture (Settings › Home). Full width, like Draw.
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
import { agoParts, dayPart, type AttentionKind } from './home-attention'
import { useHomeData, useMinuteClock, type AttentionRow, type RecentItem } from './useHomeData'

const ATTENTION_SHOWN = 5

export function HomePage() {
  const { t, i18n } = useTranslation()
  const now = useMinuteClock()
  const data = useHomeData(now)
  const bg = useHomeBackground()
  const onPicture = bg.hasPicture
  const date = new Date(now)
  const locale = i18n.resolvedLanguage

  const panel = onPicture
    ? 'rounded-2xl bg-background/90 shadow-elev-2 backdrop-blur-xl'
    : 'rounded-2xl bg-raised shadow-elev-1'

  return (
    <div className="relative h-full min-h-0 overflow-hidden rounded-[inherit]">
      <HomeBackdrop background={bg.background} dim={bg.settings?.background.dim ?? 35} />
      <div className="relative h-full overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-[760px] flex-col gap-5 px-6 pb-8 pt-[8vh] sm:px-10">
          {/* White on a picture: it sits on the backdrop's dark floor, not on a theme surface */}
          {/* eslint-disable-next-line smith-styles/no-raw-palette-colors */}
          <header className={cn(onPicture ? 'text-white' : 'text-foreground')}>
            {/* eslint-disable-next-line smith-styles/no-raw-palette-colors */}
            <p className={cn('text-label', onPicture ? 'text-white' : 'text-secondary')}>
              {new Intl.DateTimeFormat(locale, { weekday: 'long', month: 'long', day: 'numeric' }).format(date)}
            </p>
            <h1 className="mt-1 font-serif text-[clamp(2.5rem,5vw,4rem)] leading-none tracking-[-0.01em]">
              {t(`home.greeting.${dayPart(date)}`)}
            </h1>
          </header>

          <CheckIn />

          <Composer className={panel} />

          <Glance className={panel} data={data} now={now} />

          <ContinueList className={panel} items={data.recent} now={now} />

          <div className="mt-auto">
            <BackgroundFooter state={bg} />
          </div>
        </div>
      </div>
    </div>
  )
}

function Composer({ className }: { className: string }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const { activeWorkspaceId } = useAppShellContext()
  const modules = useSmithModules()
  const [text, setText] = React.useState('')
  const inputId = React.useId()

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

  const chip = 'inline-flex h-9 items-center gap-1.5 rounded-full border border-subtle bg-background/70 px-3.5 text-label text-foreground transition-colors hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus'

  return (
    <form onSubmit={submit} className={cn(className, 'flex flex-col gap-2 p-4')}>
      <label htmlFor={inputId} className="px-1.5 text-label font-semibold text-foreground">{t('home.ask.label')}</label>
      <input
        id={inputId}
        type="text"
        value={text}
        onChange={e => setText(e.target.value)}
        placeholder={t('home.ask.placeholder')}
        autoComplete="off"
        className="h-11 rounded-t-lg border-b border-control bg-transparent px-1.5 text-title text-foreground placeholder:text-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      />
      <div className="flex flex-wrap items-center gap-2">
        {modules.writing && (
          <button type="button" className={chip} onClick={newDraft}><Glyph name="pen" className="size-3.5" />{t('home.new.draft')}</button>
        )}
        {modules.draw && (
          <button type="button" className={chip} onClick={newDrawing}><Glyph name="pen-nib" className="size-3.5" />{t('home.new.drawing')}</button>
        )}
        <button type="button" className={chip} onClick={newPage}><PanelsTopLeft className="size-3.5" strokeWidth={1.75} />{t('home.new.page')}</button>
        <button
          type="submit"
          disabled={!text.trim()}
          aria-label={t('home.ask.send')}
          title={t('home.ask.send')}
          className="ml-auto grid size-10 place-items-center rounded-full bg-accent-solid text-on-accent transition-opacity disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
        >
          <Glyph name="arrow-up" className="size-4" />
        </button>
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

type GlanceKey = 'attention' | 'tasks' | 'fitness'

/**
 * One quiet line of what's going on: what needs you, tasks due, yesterday's steps, unread Feed.
 * Each piece opens its detail right below (or goes to its view), one at a time, so Home stays a
 * starting point rather than a dashboard. Pieces with nothing to say are left out.
 */
function Glance({ className, data, now }: { className: string; data: ReturnType<typeof useHomeData>; now: number }) {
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

  type Item = { key: string; label: string; expands?: GlanceKey; go?: () => void }
  const items: Item[] = []
  items.push({
    key: 'attention',
    label: data.attention.length ? t('home.glance.attention', { count: data.attention.length }) : t('home.glance.attentionNone'),
    ...(data.attention.length ? { expands: 'attention' as const } : {}),
  })
  if (todoState) {
    items.push({
      key: 'tasks',
      label: due ? t('home.glance.tasksDue', { count: due }) : openTasks ? t('home.glance.tasksOpen', { count: openTasks }) : t('home.glance.tasksNone'),
      expands: 'tasks',
    })
  }
  // Steps only while they're fresh: today's file, or last night's
  const yesterday = todayKey(new Date(now - 86_400_000))
  if (lastDay?.steps !== undefined && (lastDay.date === today || lastDay.date === yesterday)) {
    const steps = lastDay.steps.toLocaleString(locale)
    items.push({ key: 'fitness', label: lastDay.date === today ? t('home.glance.stepsToday', { steps }) : t('home.glance.steps', { steps }), expands: 'fitness' })
  }
  if (data.feedUnread) {
    items.push({ key: 'feed', label: t('home.glance.feed', { count: data.feedUnread }), go: () => navigate(routes.view.feed()) })
  }

  const chip = 'inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-label text-foreground outline-none transition-colors hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-focus'

  return (
    <section aria-label={t('home.glance.label')} className={cn(className, 'flex flex-col px-3 py-2')}>
      <ul className="flex flex-wrap items-center gap-x-1 gap-y-1">
        {items.map((item, i) => (
          <li key={item.key} className="flex items-center">
            {i > 0 && <span aria-hidden className="mx-1 text-secondary">·</span>}
            {item.expands ? (
              <button
                type="button"
                className={cn(chip, open === item.expands && 'bg-foreground/[0.06]')}
                aria-expanded={open === item.expands}
                aria-controls={detailId}
                onClick={() => setOpen(cur => (cur === item.expands ? null : item.expands!))}
              >
                {item.label}
                <Glyph name="chevron-down" className={cn('size-3 text-secondary transition-transform', open === item.expands && 'rotate-180')} />
              </button>
            ) : item.go ? (
              <button type="button" className={chip} onClick={item.go}>{item.label}</button>
            ) : (
              <span className="px-3 text-label text-secondary">{item.label}</span>
            )}
          </li>
        ))}
      </ul>
      <div id={detailId}>
        {open === 'attention' && <AttentionPanel className="px-2 pb-1" rows={data.attention} now={now} />}
        {open === 'tasks' && <TasksPanel className="px-2 pb-1" />}
        {open === 'fitness' && <FitnessPanel className="px-2 pb-1" data={fitness} />}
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

function BackgroundFooter({ state }: { state: ReturnType<typeof useHomeBackground> }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const bg = state.background
  if (!bg || bg.source === 'none') return null

  const credit =
    bg.source === 'unsplash' ? t('home.background.fromUnsplash')
    : 'problem' in bg ? t(`home.background.problem.${bg.problem}`)
    : t('home.background.fromFolder', { name: bg.name })

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <p className="rounded-full bg-background/90 px-3 py-1.5 text-label text-foreground shadow-elev-1 backdrop-blur-xl">{credit}</p>
      {!('problem' in bg) ? (
        <button
          type="button"
          onClick={state.showAnother}
          disabled={state.busy}
          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-background/90 px-3.5 text-label font-medium text-foreground shadow-elev-1 backdrop-blur-xl outline-none hover:bg-background focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-60"
        >
          <Glyph name="image" className="size-3.5" />{t('home.background.showAnother')}
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => navigate(routes.view.settings('home'))}
        className="inline-flex h-9 items-center rounded-full bg-background/90 px-3.5 text-label font-medium text-foreground shadow-elev-1 backdrop-blur-xl outline-none hover:bg-background focus-visible:ring-2 focus-visible:ring-focus"
      >
        {t('home.background.settings')}
      </button>
    </div>
  )
}
