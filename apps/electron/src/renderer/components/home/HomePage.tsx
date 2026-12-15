/**
 * Home: the welcome screen Smith opens on. A greeting, a box to start a chat, what needs the
 * person's attention, today's numbers and recent work, over a background picture
 * (Settings › Home). Full width, like Draw.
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
import { useInView } from '@/hooks/useInView'
import { PreviewWell } from '@/components/ui/preview-well'
import { HomeBackdrop, useHomeBackground } from './HomeBackground'
import { CheckIn } from './DailyQuestion'
import { TasksPanel } from './TasksPanel'
import { FitnessPanel } from './FitnessPanel'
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
        <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-5 px-6 pb-8 pt-12 sm:px-10">
          {/* White on a picture: it sits on the backdrop's dark floor, not on a theme surface */}
          {/* eslint-disable-next-line smith-styles/no-raw-palette-colors */}
          <header className={cn(onPicture ? 'text-white' : 'text-foreground')}>
            {/* eslint-disable-next-line smith-styles/no-raw-palette-colors */}
            <p className={cn('text-label', onPicture ? 'text-white/90' : 'text-secondary')}>
              {new Intl.DateTimeFormat(locale, { weekday: 'long', month: 'long', day: 'numeric' }).format(date)}
            </p>
            <h1 className="mt-1 font-serif text-[clamp(2.5rem,5vw,4rem)] leading-none tracking-[-0.01em]">
              {t(`home.greeting.${dayPart(date)}`)}
            </h1>
          </header>

          <CheckIn />

          <Composer className={panel} />


          <div className="grid items-start gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(420px,100%),1fr))]">
            <AttentionPanel className={panel} rows={data.attention} now={now} />
            <TasksPanel className={panel} />
            <TodayPanel className={panel} data={data} locale={locale} now={now} />
            <FitnessPanel className={panel} />
          </div>

          <RecentPanel className={panel} items={data.recent} now={now} />

          <BackgroundFooter state={bg} />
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
        className="h-11 rounded-lg bg-transparent px-1.5 text-title text-foreground placeholder:text-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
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

function TodayPanel({ className, data, locale, now }: { className: string; data: ReturnType<typeof useHomeData>; locale?: string; now: number }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const headingId = React.useId()

  const nextLabel = React.useMemo(() => {
    if (!data.nextAutomation) return null
    const at = data.nextAutomation.at
    const sameDay = new Date(now).toDateString() === at.toDateString()
    const fmt = new Intl.DateTimeFormat(locale, sameDay ? { hour: 'numeric', minute: '2-digit' } : { weekday: 'short', hour: 'numeric', minute: '2-digit' })
    return fmt.format(at)
  }, [data.nextAutomation, locale, now])

  const tiles: { key: string; value: string; label: string; go: () => void }[] = []
  if (data.feedUnread != null) {
    tiles.push({ key: 'feed', value: String(data.feedUnread), label: t('home.today.feed'), go: () => navigate(routes.view.feed()) })
  }
  if (data.wordsToday != null) {
    tiles.push({ key: 'words', value: data.wordsToday.toLocaleString(locale), label: t('home.today.words'), go: () => navigate(routes.view.writing()) })
  }
  if (data.nextAutomation && nextLabel) {
    tiles.push({ key: 'next', value: nextLabel, label: t('home.today.next', { name: data.nextAutomation.name }), go: () => navigate(routes.view.automations()) })
  }
  if (tiles.length === 0) return null

  return (
    <section aria-labelledby={headingId} className={cn(className, 'px-5 pb-5 pt-4')}>
      <h2 id={headingId} className="text-label-lg font-semibold text-foreground">{t('home.today.title')}</h2>
      <ul className="mt-3 grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(120px,100%),1fr))]">
        {tiles.map(tile => (
          <li key={tile.key}>
            <button
              type="button"
              onClick={tile.go}
              className="flex h-full w-full flex-col items-start gap-0.5 rounded-xl bg-foreground/[0.04] p-3 text-left outline-none transition-colors hover:bg-foreground/[0.08] focus-visible:ring-2 focus-visible:ring-focus"
            >
              <span className="font-serif text-[2rem] leading-tight text-foreground">{tile.value}</span>
              <span className="text-label text-secondary">{tile.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function RecentPanel({ className, items, now }: { className: string; items: RecentItem[]; now: number }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const headingId = React.useId()

  return (
    <section aria-labelledby={headingId} className={cn(className, 'px-5 pb-5 pt-4')}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={headingId} className="text-label-lg font-semibold text-foreground">{t('home.recent.title')}</h2>
        <a
          href={`#${routes.view.allSessions()}`}
          onClick={e => { e.preventDefault(); navigate(routes.view.allSessions()) }}
          className="rounded-sm text-label font-medium text-foreground underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          {t('sidebar.allSessions')}
        </a>
      </div>
      {items.length === 0 ? (
        <p className="mt-2 text-label text-secondary">{t('home.recent.empty')}</p>
      ) : (
        <ul className="mt-3 grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(200px,100%),1fr))]">
          {items.map(item => <RecentCard key={`${item.kind}:${item.id}`} item={item} now={now} />)}
        </ul>
      )}
    </section>
  )
}

const RECENT_MARK: Record<RecentItem['kind'], React.ReactNode> = {
  chat: <Glyph name="chat" size={16} />,
  draft: <Glyph name="pen" size={16} />,
  drawing: <Glyph name="pen-nib" size={16} />,
  page: <PanelsTopLeft className="size-4" strokeWidth={1.75} />,
}

function RecentCard({ item, now }: { item: RecentItem; now: number }) {
  const { t } = useTranslation()
  const { navigate } = useNavigation()
  const { activeWorkspaceId } = useAppShellContext()
  const ago = useAgo(now)
  const [wellRef, inView] = useInView<HTMLDivElement>()
  const [src, setSrc] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!inView || !activeWorkspaceId) return
    let live = true
    if (item.kind === 'drawing') {
      window.electronAPI.getDrawingThumbnail(activeWorkspaceId, item.id)
        .then(th => { if (live) setSrc(th.svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(th.svg)}` : null) })
        .catch(() => {})
    } else if (item.kind === 'page') {
      window.electronAPI.getPageThumbnail(activeWorkspaceId, item.id)
        .then(th => { if (live) setSrc(th?.dataUrl ?? null) })
        .catch(() => {})
    }
    return () => { live = false }
  }, [inView, activeWorkspaceId, item.kind, item.id, item.at])

  const route =
    item.kind === 'chat' ? routes.view.allSessions(item.id)
    : item.kind === 'draft' ? routes.view.writing('drafts', { type: 'draft', path: item.id })
    : item.kind === 'drawing' ? routes.view.draw({ type: 'drawing', slug: item.id })
    : routes.view.pages(item.id)

  const meta = item.kind === 'draft' && item.words != null
    ? t('home.recent.words', { count: item.words })
    : ago(item.at)

  return (
    <li className="group relative flex flex-col overflow-hidden rounded-xl bg-background shadow-elev-1 transition-[translate,box-shadow] duration-fast ease-out hover:translate-y-[calc(-2px*var(--motion-scale))] hover:shadow-elev-2">
      {item.kind === 'draft' && item.excerpt ? (
        <div aria-hidden className="relative aspect-[16/10] w-full overflow-hidden border-b border-subtle bg-sunken p-3">
          <p className="line-clamp-5 font-serif text-[0.8rem] leading-snug text-secondary">{item.excerpt}</p>
        </div>
      ) : (
        <PreviewWell
          wellRef={wellRef}
          src={src}
          fit={item.kind === 'drawing' ? 'contain' : 'cover'}
          tint="var(--accent-tint)"
          mark={RECENT_MARK[item.kind]}
        />
      )}
      <div className="flex min-w-0 flex-col px-3 pb-3 pt-2.5">
        <a
          href={`#${route}`}
          onClick={e => { e.preventDefault(); navigate(route) }}
          className="truncate rounded-sm text-label-lg font-semibold text-foreground outline-none after:absolute after:inset-0 after:rounded-xl after:content-[''] hover:underline focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-focus"
        >
          {item.title || t('home.untitled')}
        </a>
        <span className="mt-0.5 truncate text-label text-secondary">{t(`home.recent.kind.${item.kind}`)} · {meta}</span>
      </div>
    </li>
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
