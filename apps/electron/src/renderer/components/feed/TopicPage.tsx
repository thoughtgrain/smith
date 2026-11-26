/**
 * A topic's page (the Topics artboard): what it's about, what counts as signal and as hype for
 * it, two weeks of what stood out (Scout's patterns and signal), and its feeds.
 *
 * The topic's file belongs to Scout and Lookout (~/knowledge/topics/<slug>/topic.md), so the
 * page reads it and doesn't edit it: following a proposal or changing a topic happens in
 * Lookout's Topics, and Feed picks the change up on its next read.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '../../../shared/routes'
import { DetailEmptyState } from '../app-shell/DetailEmptyState'
import { RatingChip } from './RatingChip'
import { patternWords } from './feed-sections'
import { useFeedTopic } from './useFeed'

export function TopicPage({ slug }: { slug: string }) {
  const { t, i18n } = useTranslation()
  const { navigate } = useNavigation()
  const { detail, error, loading } = useFeedTopic(slug)
  const short = React.useMemo(() => new Intl.DateTimeFormat(i18n.resolvedLanguage, { month: 'short', day: 'numeric' }), [i18n.resolvedLanguage])

  if (loading) return <DetailEmptyState message={t('feed.loading')} />
  if (error) return <DetailEmptyState message={error} />
  if (!detail) return <DetailEmptyState message={t('feed.topicGone')} />

  const { topic, stoodOut, feeds } = detail
  const unread = feeds.reduce((n, f) => n + f.unread, 0)
  const proposed = topic.status === 'proposed'

  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <div className="mx-auto w-full max-w-[calc(64ch+48px)] px-6 pb-16 pt-4">
        <header className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            {proposed && <p className="text-caption font-medium text-tertiary">{t('feed.topic.proposal')}</p>}
            <h1 className="font-serif text-display text-foreground text-balance">{topic.name}</h1>
          </div>
          {!proposed && unread > 0 && (
            <button
              type="button"
              onClick={() => navigate(routes.view.feed(`topic:${topic.slug}`))}
              className="inline-flex h-control items-center gap-1.5 rounded-md bg-raised px-2.5 text-label font-medium shadow-elev-1 state-overlay"
            >
              <Glyph name="feed" size={14} />
              {t('feed.topic.readUnread', { count: unread })}
            </button>
          )}
        </header>
        {topic.summary && <p className="mt-3 font-serif text-copy-lg text-secondary">{topic.summary}</p>}

        {proposed && (
          <div className="mt-4 rounded-lg bg-foreground-2 px-4 py-3">
            {topic.proposalNote && <p className="text-label text-foreground">{topic.proposalNote}</p>}
            <p className="mt-1 text-caption text-secondary">{t('feed.topic.decideInLookout')}</p>
          </div>
        )}

        {(topic.signalLooksLike.length > 0 || topic.hypeLooksLike.length > 0) && (
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <Definition title={t('feed.topic.signal')} lines={topic.signalLooksLike} />
            <Definition title={t('feed.topic.hype')} lines={topic.hypeLooksLike} />
          </div>
        )}

        {!proposed && (
          <section aria-labelledby="feed-stood-out" className="mt-8">
            <h2 id="feed-stood-out" className="text-title text-foreground">{t('feed.topic.stoodOut')}</h2>
            {stoodOut.length === 0 ? (
              <p className="mt-2 text-label text-secondary">{t('feed.topic.nothingStoodOut')}</p>
            ) : (
              <ul className="mt-3 flex flex-col gap-3">
                {stoodOut.map(item => (
                  <li key={`${item.rating}|${item.pattern ?? item.link}`} className="rounded-lg bg-foreground-2 px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <RatingChip rating={item.rating} />
                      <span className="text-label font-semibold text-foreground">
                        {item.rating === 'pattern' && item.pattern ? patternWords(item.pattern) : item.title}
                      </span>
                      <span className="text-caption text-tertiary">
                        {item.rating === 'pattern' ? t('feed.rating.seenTimes', { count: item.seen }) : short.format(new Date(`${item.date}T12:00:00`))}
                      </span>
                    </div>
                    {item.rating === 'pattern' && <p className="mt-1 text-label text-foreground">{item.title}</p>}
                    {item.why && <p className="mt-1 text-label text-secondary">{item.why}</p>}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-caption text-tertiary">{t('feed.topic.stoodOutNote')}</p>
          </section>
        )}

        <section aria-labelledby="feed-topic-feeds" className="mt-8">
          <h2 id="feed-topic-feeds" className="text-title text-foreground">{t('feed.topic.feeds')}</h2>
          {feeds.length === 0 ? (
            <p className="mt-2 text-label text-secondary">{t('feed.topic.noFeeds')}</p>
          ) : (
            <ul className="mt-2 flex flex-col">
              {feeds.map(feed => (
                <li key={feed.url}>
                  <button
                    type="button"
                    onClick={() => navigate(routes.view.feed(`feed:${feed.url}`))}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start state-overlay"
                  >
                    <Glyph name="feed" size={14} className="text-tertiary" />
                    <span className="min-w-0 flex-1 truncate text-label text-foreground">{feed.name}</span>
                    <span className="text-caption text-tertiary">{t('feed.topics.unread', { count: feed.unread })}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

function Definition({ title, lines }: { title: string; lines: string[] }) {
  if (lines.length === 0) return null
  return (
    <section className="rounded-lg bg-foreground-2 px-4 py-3">
      <h2 className="text-label font-semibold text-foreground">{title}</h2>
      <ul className="mt-1 flex list-disc flex-col gap-1 ps-5 text-label text-secondary">
        {lines.map(line => <li key={line}>{line}</li>)}
      </ul>
    </section>
  )
}
