/**
 * The rating box on top of an article: what the item is (pattern, signal, hype), who said so
 * (Scout, or the model on this Mac), why, and which projects it relates to.
 *
 * For a rating made on this Mac it also shows how the pattern was found, step by step: the query
 * the model wrote, the earlier items that came back with whether each one matched, and what it
 * concluded. Under that, three corrections: Keep the Pattern, Just Signal, It's Hype. A
 * correction wins and is kept; it never goes to Scout.
 *
 * An item nobody has rated yet gets a button to rate it on this Mac now.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Glyph } from '@craft-agent/ui'
import type { DeviceRating, FeedRow } from '@craft-agent/shared/feed/types'
import { cn } from '@/lib/utils'
import { RatingChip } from './RatingChip'
import { patternWords } from './feed-sections'

export interface RatingBoxProps {
  row: FeedRow
  device: DeviceRating | null
}

const button = 'inline-flex h-control items-center gap-1.5 rounded-md px-2.5 text-label state-overlay disabled:opacity-50'

export function RatingBox({ row, device }: RatingBoxProps) {
  const { t, i18n } = useTranslation()
  const [busy, setBusy] = React.useState<'rate' | 'correct' | null>(null)
  const rating = row.rating
  const time = React.useMemo(() => new Intl.DateTimeFormat(i18n.resolvedLanguage, { hour: 'numeric', minute: '2-digit' }), [i18n.resolvedLanguage])
  const short = React.useMemo(() => new Intl.DateTimeFormat(i18n.resolvedLanguage, { month: 'short', day: 'numeric' }), [i18n.resolvedLanguage])

  const rate = async () => {
    setBusy('rate')
    try {
      const result = await window.electronAPI.rateFeedItem(row.id)
      if (!result.ok) toast.error(result.reason === 'noModel' ? t('feed.rate.noModel') : t('feed.rate.failed', { reason: result.message ?? '' }))
    } catch (err) {
      toast.error(t('feed.rate.failed', { reason: err instanceof Error ? err.message : String(err) }))
    } finally {
      setBusy(null)
    }
  }

  const correct = async (to: 'keep' | 'signal' | 'hype') => {
    setBusy('correct')
    try {
      await window.electronAPI.correctFeedRating(row.id, to)
    } catch (err) {
      toast.error(t('feed.correct.failed', { reason: err instanceof Error ? err.message : String(err) }))
    } finally {
      setBusy(null)
    }
  }

  if (!rating) {
    return (
      <section aria-label={t('feed.rating.label')} className="flex flex-wrap items-center gap-3 rounded-lg bg-foreground-2 px-4 py-3">
        <p className="min-w-0 flex-1 text-label text-secondary">
          {row.slug === '~following' ? t('feed.rating.notRatedFollowing') : t('feed.rating.notRated')}
        </p>
        <button type="button" onClick={() => void rate()} disabled={busy !== null} className={cn(button, 'bg-raised font-medium shadow-elev-1')}>
          <Glyph name="on-device" size={14} />
          {busy === 'rate' ? t('feed.rate.running') : t('feed.rate.button')}
        </button>
      </section>
    )
  }

  const isDevice = rating.by === 'device'
  const patternId = rating.pattern ?? device?.pattern
  const patternTitle = device?.patternName ?? (patternId ? patternWords(patternId) : null)
  const search = isDevice ? device?.search : undefined
  const matched = search?.matches.filter(m => m.matched) ?? []

  return (
    <section aria-label={t('feed.rating.label')} className="rounded-lg bg-foreground-2 px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <RatingChip rating={rating.rating} />
        {patternTitle && rating.rating === 'pattern' && <span className="text-label font-semibold text-foreground">{patternTitle}</span>}
        <span className="text-caption text-tertiary">
          {rating.rating === 'pattern' && rating.patternSeen && rating.patternSeen > 1 ? `${t('feed.rating.seenTimes', { count: rating.patternSeen })} · ` : ''}
          {isDevice
            ? t('feed.rating.byDevice', { time: device ? time.format(new Date(device.at)) : '' })
            : t('feed.rating.byScout')}
        </span>
      </div>

      {rating.why && <p className="mt-2 text-label text-foreground">{rating.why}</p>}

      {rating.projects.length > 0 && (
        <p className="mt-2 flex flex-wrap items-center gap-1.5 text-caption text-secondary">
          <span>{t('feed.rating.relatesTo')}</span>
          {rating.projects.map(p => (
            <span key={p} className="inline-flex h-5 items-center gap-1 rounded-full bg-foreground-5 px-2 text-foreground">
              <Glyph name="project" size={11} />
              {p}
            </span>
          ))}
        </p>
      )}

      {search && (
        <details className="mt-3 group">
          <summary className="inline-flex cursor-default list-none items-center gap-1 rounded text-label font-medium text-foreground focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
            <Glyph name="chevron-right" size={12} className="transition-transform group-open:rotate-90 motion-reduce:transition-none" />
            {t('feed.how.title')}
          </summary>
          <ol className="mt-2 flex list-decimal flex-col gap-2 ps-5 text-label text-secondary marker:text-tertiary">
            <li>
              {t('feed.how.searched')}{' '}
              <code className="rounded bg-foreground-5 px-1.5 py-0.5 font-mono text-caption text-foreground">{search.query}</code>
            </li>
            <li>
              {search.matches.length === 0 ? t('feed.how.nothingCameBack') : t('feed.how.cameBack', { count: search.matches.length })}
              {search.matches.length > 0 && (
                <ul className="mt-1.5 flex flex-col gap-1">
                  {search.matches.map(m => (
                    <li key={m.id} className="flex items-baseline gap-3">
                      <span className="w-14 shrink-0 text-caption tabular-nums text-tertiary">{short.format(new Date(`${m.date}T12:00:00`))}</span>
                      <span className={cn('min-w-0 flex-1', m.matched ? 'text-foreground' : 'text-secondary')}>{m.title}</span>
                      <span className={cn('shrink-0 text-caption', m.matched ? 'font-semibold text-accent' : 'text-tertiary')}>
                        {m.matched ? t('feed.how.matches') : t('feed.how.no')}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
            {search.matches.length > 0 && (
              <li>
                {matched.length === 0
                  ? t('feed.how.noneMatched')
                  : t('feed.how.continues', { items: matched.map(m => short.format(new Date(`${m.date}T12:00:00`))).join(', ') })}
              </li>
            )}
          </ol>
        </details>
      )}

      {isDevice && (
        device?.corrected ? (
          <p className="mt-3 text-caption text-tertiary">{t('feed.correct.done')}</p>
        ) : (
          <div role="group" aria-label={t('feed.correct.label')} className="mt-3 flex flex-wrap gap-2">
            {rating.rating === 'pattern' && (
              <button type="button" disabled={busy !== null} onClick={() => void correct('keep')} className={cn(button, 'bg-raised font-medium shadow-elev-1')}>
                {t('feed.correct.keepPattern')}
              </button>
            )}
            {rating.rating !== 'signal' && (
              <button type="button" disabled={busy !== null} onClick={() => void correct('signal')} className={button}>
                {t('feed.correct.justSignal')}
              </button>
            )}
            {rating.rating === 'signal' && (
              <button type="button" disabled={busy !== null} onClick={() => void correct('keep')} className={button}>
                {t('feed.correct.keepSignal')}
              </button>
            )}
            {rating.rating !== 'hype' && (
              <button type="button" disabled={busy !== null} onClick={() => void correct('hype')} className={button}>
                {t('feed.correct.itsHype')}
              </button>
            )}
            {rating.rating === 'hype' && (
              <button type="button" disabled={busy !== null} onClick={() => void correct('keep')} className={button}>
                {t('feed.correct.keepHype')}
              </button>
            )}
          </div>
        )
      )}
    </section>
  )
}
