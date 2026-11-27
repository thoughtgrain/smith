/**
 * A rating as a chip, after Lookout's RatingChip (TopicsView.swift): the word is always there, so
 * a rating never rests on colour alone. Pattern is the strongest mark (solid accent, with its
 * glyph), Signal an accent tint with a dot, Hype quiet. A rating made on this Mac carries
 * "on device" in words next to it, so it never reads as confident as Scout's.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import type { FeedRating, RatingSource } from '@craft-agent/shared/feed/types'
import { cn } from '@/lib/utils'

export interface RatingChipProps {
  rating: FeedRating
  by?: RatingSource
  /** For a pattern: how many items share it, this one included */
  seen?: number
  className?: string
}

export function RatingChip({ rating, by, seen, className }: RatingChipProps) {
  const { t } = useTranslation()
  const word = t(`feed.rating.${rating}`)
  const label = rating === 'pattern' && seen && seen > 1 ? t('feed.rating.patternSeen', { count: seen }) : word
  return (
    <span className={cn('inline-flex items-center gap-1.5', className)}>
      <span
        className={cn(
          'inline-flex h-5 items-center gap-1 rounded-full px-2 text-caption font-semibold',
          rating === 'pattern' && 'bg-accent-solid text-on-accent',
          rating === 'signal' && 'bg-accent-tint text-accent',
          rating === 'hype' && 'bg-foreground-5 text-secondary',
        )}
      >
        {/* 13, not 11: below that the pattern tile's quadrants close up */}
        {rating === 'pattern' && <Glyph name="pattern" size={13} />}
        {rating === 'signal' && <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />}
        {label}
      </span>
      {by === 'device' && (
        <span className="inline-flex items-center gap-1 text-caption text-tertiary">
          <Glyph name="on-device" size={11} />
          {t('feed.rating.onDevice')}
        </span>
      )}
    </span>
  )
}
