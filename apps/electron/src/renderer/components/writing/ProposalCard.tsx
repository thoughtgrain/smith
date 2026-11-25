/**
 * The proposal card: Accept and Discard for a proposal, on a small floating card under it, so
 * the text itself only shows the struck-through words and the framed new ones.
 *
 * It belongs to the proposal the keys act on (the one the cursor is in, else the next one), so
 * what the card offers and what ⌘↩ / ⌘⌫ do are always the same thing. It's a floating control,
 * so it's glass where glass is on (our glass rule), and it never takes focus on its own: Tab from
 * the text reaches its buttons, Escape goes back to the text.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import { cn } from '@/lib/utils'
import type { Proposal } from './proposals'

export interface ProposalCardProps {
  proposal: Proposal
  index: number
  count: number
  /** Where the proposal's frame is on screen; the card sits under it */
  anchor: { left: number; bottom: number; top: number }
  onAccept(): void
  onDiscard(): void
  onNext(): void
  onEscape(): void
}

const CARD_WIDTH = 320

export function ProposalCard({ proposal, index, count, anchor, onAccept, onDiscard, onNext, onEscape }: ProposalCardProps) {
  const { t } = useTranslation()
  const below = anchor.bottom + 8
  // Under the frame, or above it near the bottom of the window
  const top = below + 96 > window.innerHeight ? Math.max(8, anchor.top - 96 - 8) : below
  const left = Math.min(Math.max(8, anchor.left), window.innerWidth - CARD_WIDTH - 8)

  return (
    <div
      role="group"
      aria-label={t('writing.proposal.position', { index, count })}
      onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); onEscape() } }}
      className="glass-control popover-styled fixed z-40 flex flex-col gap-2 p-2.5"
      style={{ top, left, width: CARD_WIDTH }}
    >
      <div className="flex items-center gap-1.5 text-caption">
        <Glyph name="proposal" size={14} className="text-[var(--mark-text)]" />
        <span className="font-semibold text-[var(--mark-text)]">{t('writing.proposal.position', { index, count })}</span>
        <span className="truncate text-tertiary">· {proposal.label}{proposal.model ? ` · ${proposal.model}` : ''}</span>
      </div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onMouseDown={e => e.preventDefault()}
          onClick={onAccept}
          aria-keyshortcuts="Meta+Enter"
          title={t('writing.proposal.acceptKeys')}
          className="inline-flex h-control items-center rounded-md bg-[var(--success-solid)] px-2.5 text-label font-semibold text-[var(--on-success)] motion-press focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          <Glyph name="check" size={14} className="mr-1" />
          {t('writing.proposal.accept')}
        </button>
        <button
          type="button"
          onMouseDown={e => e.preventDefault()}
          onClick={onDiscard}
          aria-keyshortcuts="Meta+Backspace"
          title={t('writing.proposal.discardKeys')}
          className="inline-flex h-control items-center rounded-md bg-[var(--fill-hover)] px-2.5 text-label text-foreground state-overlay focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          {t('writing.proposal.discard')}
        </button>
        {count > 1 && (
          <button
            type="button"
            onMouseDown={e => e.preventDefault()}
            onClick={onNext}
            aria-keyshortcuts="Alt+Meta+ArrowDown"
          title={t('writing.proposal.nextKeys')}
            className={cn('ml-auto inline-flex h-control items-center rounded-md px-2 text-label text-foreground state-overlay focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]')}
          >
            {t('writing.proposal.next')}
            <Glyph name="chevron-down" size={12} className="ml-1" />
          </button>
        )}
      </div>
    </div>
  )
}
