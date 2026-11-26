/**
 * Feed's middle column (docs/feed/plan.md).
 *
 * - Topics: what Scout follows, one card per topic (unread, patterns, feeds), with Scout's
 *   proposals above them. A card opens the topic's page on the right.
 * - Every other section: entries grouped by day, newest day first. Within a day patterns come
 *   first, then signal, then the rest; hype folds under a count. Unread entries are in bold and
 *   say "Unread" to a screen reader, so it's never the weight alone.
 *
 * While this column is on screen the feeds refresh every 30 minutes (useFeedRefresh). J and K
 * walk the entries and R refreshes; the article pane has the rest of the keys.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import type { FeedOverview, FeedRow } from '@craft-agent/shared/feed/types'
import { cn } from '@/lib/utils'
import { ScrollArea } from '@/components/ui/scroll-area'
import { EntityRow } from '@/components/ui/entity-row'
import { EntityListEmptyScreen } from '@/components/ui/entity-list-empty'
import { useNavigation } from '@/contexts/NavigationContext'
import { useAction } from '@/actions'
import { routes } from '../../../shared/routes'
import type { FeedNavigationState } from '../../../shared/types'
import { RatingChip } from './RatingChip'
import { dayHeading, feedSectionTitle, groupByDay, localDay, stepRow, visibleOrder } from './feed-sections'
import { refreshFeed, useFeedList, useFeedOverview, useFeedRefresh } from './useFeed'

export interface FeedNavigatorProps {
  navState: FeedNavigationState
  className?: string
}

const toolButton = 'inline-flex h-control items-center gap-1.5 rounded-md bg-transparent px-2 text-label text-foreground state-overlay disabled:opacity-50'

export function FeedNavigator({ navState, className }: FeedNavigatorProps) {
  useFeedRefresh()
  const { t } = useTranslation()
  const { overview, error, refreshing } = useFeedOverview()

  useAction('feed.refresh', () => void refreshFeed(true))

  const title = feedSectionTitle(navState.section, overview)
  const heading = 'name' in title ? title.name : t(title.labelKey)

  const refreshButton = (
    <button
      type="button"
      onClick={() => void refreshFeed(true)}
      disabled={refreshing}
      aria-keyshortcuts="R"
      title={t('feed.refreshHint')}
      className={toolButton}
    >
      <Glyph name="sync" size={14} className={cn(refreshing && 'animate-spin motion-reduce:animate-none')} />
      {refreshing ? t('feed.refreshing') : t('feed.refresh')}
    </button>
  )

  if (error && !overview) {
    return (
      <div className={cn('flex flex-1 min-h-0 flex-col', className)}>
        <EntityListEmptyScreen icon={<Glyph name="warning" size={20} />} title={t('feed.loadError')} description={error} />
      </div>
    )
  }

  return (
    <div className={cn('flex flex-1 min-h-0 flex-col', className)}>
      {navState.section === 'topics'
        ? <TopicCards navState={navState} overview={overview} refreshButton={refreshButton} />
        : <EntryList navState={navState} overview={overview} heading={heading} refreshButton={refreshButton} />}
    </div>
  )
}

// MARK: Topics

function TopicCards({ navState, overview, refreshButton }: { navState: FeedNavigationState; overview: FeedOverview | null; refreshButton: React.ReactNode }) {
  const { t, i18n } = useTranslation()
  const { navigate } = useNavigation()
  const openSlug = navState.details?.type === 'topic' ? navState.details.slug : null

  if (overview && !overview.hasTopics) {
    return (
      <EntityListEmptyScreen icon={<Glyph name="topic" size={20} />} title={t('feed.noScout.title')} description={t('feed.noScout.body')}>
        <button type="button" onClick={() => navigate(routes.view.feed('following'))} className="inline-flex h-control items-center gap-1 rounded-md bg-raised px-2.5 text-label font-medium shadow-elev-1 state-overlay">
          <Glyph name="broadcast" size={14} />
          {t('feed.section.following')}
        </button>
      </EntityListEmptyScreen>
    )
  }

  const proposals = overview?.topics.filter(topic => topic.status === 'proposed') ?? []
  const followed = overview?.topics.filter(topic => topic.status === 'active' || topic.status === 'paused') ?? []
  const lastRun = overview?.lastScoutRun ? new Date(overview.lastScoutRun) : null
  const ranAt = lastRun && !Number.isNaN(lastRun.getTime())
    ? new Intl.DateTimeFormat(i18n.resolvedLanguage, lastRun.toDateString() === new Date().toDateString() ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(lastRun)
    : null

  const card = (topic: FeedOverview['topics'][number]) => (
    <li key={topic.slug}>
      <EntityRow
        isSelected={openSlug === topic.slug}
        onClick={() => navigate(routes.view.feed('topics', { type: 'topic', slug: topic.slug }))}
        icon={<Glyph name={topic.status === 'proposed' ? 'proposal' : 'topic'} size={14} className="text-tertiary" />}
        title={topic.name}
        subtitle={
          <span className="text-caption text-tertiary">
            {topic.status === 'proposed'
              ? t('feed.topics.proposed')
              : [
                  t('feed.topics.unread', { count: topic.unread }),
                  t('feed.topics.patterns', { count: topic.patterns }),
                  t('feed.topics.feeds', { count: topic.feeds }),
                  ...(topic.status === 'paused' ? [t('feed.topics.paused')] : []),
                ].join(' · ')}
          </span>
        }
      />
    </li>
  )

  return (
    <>
      <div className="flex items-center gap-2 px-3 pb-2">
        <p className="min-w-0 flex-1 truncate text-caption text-tertiary">
          {ranAt ? t('feed.topics.scoutRan', { time: ranAt }) : t('feed.topics.scoutNotRun')}
        </p>
        {refreshButton}
      </div>
      <ScrollArea className="flex-1">
        {proposals.length > 0 && (
          <>
            <h3 className="px-3 pb-1 pt-1 text-caption font-medium text-tertiary">{t('feed.topics.proposals')}</h3>
            <ul aria-label={t('feed.topics.proposals')} className="pb-2">{proposals.map(card)}</ul>
          </>
        )}
        <h3 className="px-3 pb-1 pt-1 text-caption font-medium text-tertiary">{t('feed.topics.following')}</h3>
        {overview && followed.length === 0 ? (
          <p className="px-3 py-2 text-label-sm text-secondary">{t('feed.topics.none')}</p>
        ) : (
          <ul aria-label={t('feed.topics.following')} className="pb-2">{followed.map(card)}</ul>
        )}
        <FailureNote overview={overview} />
      </ScrollArea>
    </>
  )
}

// MARK: Entries

function EntryList({ navState, overview, heading, refreshButton }: { navState: FeedNavigationState; overview: FeedOverview | null; heading: string; refreshButton: React.ReactNode }) {
  const { t, i18n } = useTranslation()
  const { navigate } = useNavigation()
  const { rows, error } = useFeedList(navState.section)
  const openId = navState.details?.type === 'item' ? navState.details.id : null
  const [openHype, setOpenHype] = React.useState<Set<string>>(new Set())
  const listRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => { setOpenHype(new Set()) }, [navState.section])

  const groups = React.useMemo(() => groupByDay(rows ?? []), [rows])
  const order = React.useMemo(() => visibleOrder(groups, openHype), [groups, openHype])
  const today = localDay(new Date())
  const time = React.useMemo(() => new Intl.DateTimeFormat(i18n.resolvedLanguage, { hour: 'numeric', minute: '2-digit' }), [i18n.resolvedLanguage])

  const open = React.useCallback((row: FeedRow) => {
    navigate(routes.view.feed(navState.section, { type: 'item', id: row.id }))
  }, [navigate, navState.section])

  // An entry opened from J or K (or a link) folds its day's hype open when it's hype
  React.useEffect(() => {
    if (!openId || !rows) return
    const row = rows.find(r => r.id === openId)
    if (row?.rating?.rating === 'hype' && !openHype.has(row.day)) setOpenHype(s => new Set(s).add(row.day))
    const el = listRef.current?.querySelector(`[data-feed-id="${CSS.escape(openId)}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [openId, rows, openHype])

  const step = (by: 1 | -1) => {
    const next = stepRow(order, openId, by)
    if (next) open(next)
  }
  useAction('feed.next', () => step(1), undefined, [order, openId])
  useAction('feed.previous', () => step(-1), undefined, [order, openId])

  const row = (r: FeedRow) => {
    const when = r.published ? new Date(r.published) : null
    const stamp = when && !Number.isNaN(when.getTime()) && r.day === today ? time.format(when) : null
    return (
      <li key={r.id}>
        <EntityRow
          isSelected={openId === r.id}
          onClick={() => open(r)}
          dataAttributes={{ 'data-feed-id': r.id }}
          icon={<Glyph name={r.slug === '~following' ? 'broadcast' : 'feed'} size={14} className="text-tertiary" />}
          title={
            <span className={cn(!r.read && 'font-semibold')}>
              {!r.read && <span className="sr-only">{t('feed.unread')}, </span>}
              {r.title}
            </span>
          }
          titleSuffix={r.starred ? <Glyph name="star" size={12} label={t('feed.starred')} className="text-tertiary" /> : undefined}
          subtitle={
            <span className="flex flex-col gap-1">
              {r.rating && <RatingChip rating={r.rating.rating} by={r.rating.by} seen={r.rating.patternSeen} />}
              <span className="truncate text-caption text-tertiary">
                {[r.source, navState.section.startsWith('topic:') || r.slug === '~following' ? null : r.topicName, stamp].filter(Boolean).join(' · ')}
              </span>
              {r.summary && r.rating?.rating !== 'hype' && <span className="line-clamp-2 text-tertiary">{r.summary}</span>}
            </span>
          }
        />
      </li>
    )
  }

  if (error && !rows) {
    return <EntityListEmptyScreen icon={<Glyph name="warning" size={20} />} title={t('feed.loadError')} description={error} />
  }

  const count = rows?.length ?? 0
  return (
    <>
      <div className="flex items-center gap-2 px-3 pb-2">
        <p className="min-w-0 flex-1 truncate text-caption text-tertiary">
          {rows ? t('feed.items', { count }) : t('feed.loading')}
        </p>
        {refreshButton}
      </div>
      {rows && count === 0 ? (
        <EntityListEmptyScreen icon={<Glyph name="feed" size={20} />} title={heading} description={t(navState.section === 'unread' ? 'feed.empty.unread' : navState.section === 'starred' ? 'feed.empty.starred' : 'feed.empty.section')} />
      ) : (
        <ScrollArea className="flex-1">
          <div ref={listRef}>
            {groups.map(group => (
              <section key={group.day} aria-label={dayHeading(group.day, today, t, i18n.resolvedLanguage)}>
                <h3 className="px-3 pb-1 pt-2 text-caption font-medium text-tertiary">
                  {dayHeading(group.day, today, t, i18n.resolvedLanguage)}
                </h3>
                <ul className="pb-1">{group.rows.map(row)}</ul>
                {group.hype.length > 0 && (
                  <>
                    <button
                      type="button"
                      aria-expanded={openHype.has(group.day)}
                      onClick={() => setOpenHype(s => {
                        const next = new Set(s)
                        if (next.has(group.day)) next.delete(group.day)
                        else next.add(group.day)
                        return next
                      })}
                      className="mx-3 mb-1 inline-flex h-control items-center gap-1 rounded-md px-1.5 text-label-sm text-secondary state-overlay"
                    >
                      <Glyph name="chevron-right" size={12} className={cn('transition-transform motion-reduce:transition-none', openHype.has(group.day) && 'rotate-90')} />
                      {openHype.has(group.day) ? t('feed.hypeShown', { count: group.hype.length }) : t('feed.hypeFolded', { count: group.hype.length })}
                    </button>
                    {openHype.has(group.day) && <ul className="pb-1">{group.hype.map(row)}</ul>}
                  </>
                )}
              </section>
            ))}
          </div>
          <FailureNote overview={overview} />
        </ScrollArea>
      )}
    </>
  )
}

/** Feeds that didn't come through last time, folded, with Lookout's wording for why */
function FailureNote({ overview }: { overview: FeedOverview | null }) {
  const { t } = useTranslation()
  const failures = overview?.failures ?? []
  if (failures.length === 0) return null
  return (
    <details className="group mx-3 my-3 rounded-lg bg-foreground-2 px-3 py-2 text-label-sm text-secondary">
      <summary className="flex cursor-default list-none items-center gap-1 [&::-webkit-details-marker]:hidden">
        <Glyph name="chevron-right" size={12} className="transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        <Glyph name="warning" size={12} />
        {t('feed.failures', { count: failures.length })}
      </summary>
      <ul className="mt-1.5 flex flex-col gap-1">
        {failures.map(f => (
          <li key={f.feedUrl} className="break-all">
            <span className="text-foreground">{f.feedUrl}</span> · {f.reason}
          </li>
        ))}
      </ul>
    </details>
  )
}
