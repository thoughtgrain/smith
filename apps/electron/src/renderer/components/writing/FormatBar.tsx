/**
 * The floating format bar (Newt canvas, Writing board): over a selection, nothing on screen
 * otherwise. Paragraph style, bold, italic, strikethrough, inline code, link, and Insert for the
 * rest of the Markdown set, then Rewrite: the quick actions, whose results come back as proposals
 * (proposals.ts), never straight into the text. It's glass (`glass-control`), one of the few surfaces our rule lets
 * be. Every button has a label and a tooltip with its shortcut; ⌃⌥F moves focus into the bar
 * (WritingPage), Escape returns it to the text.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph, Tooltip, TooltipContent, TooltipTrigger, type GlyphName } from '@craft-agent/ui'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { QuickAction, QuickTone } from '@craft-agent/shared/writing/quick-actions'
import {
  blockStyleAt,
  insertBlock,
  insertLink,
  setBlockStyle,
  toggleInlineMark,
  type BlockStyle,
  type FormatEdit,
  type InlineMark,
  type InsertBlock,
  type Selection,
} from './markdown-format'

export interface FormatBarProps {
  /** Where the selection is on screen; the bar sits above it */
  anchor: { left: number; right: number; top: number }
  text: string
  selection: Selection
  apply(make: (text: string, sel: Selection) => FormatEdit): void
  onEscape(): void
  /** Focus moved into or out of the bar (it stays up while it has focus) */
  onFocusWithin?(inside: boolean): void
  /** Runs a quick action on the selection; omitted, the Rewrite menu isn't shown */
  onQuickAction?(action: QuickAction, tone?: QuickTone): void
  /** A quick action is running, so the menu waits */
  quickActionBusy?: boolean
  /** Comment on the selection in the Margin; omitted, the button isn't shown */
  onComment?(): void
}

const REWRITES: Array<{ action: Exclude<QuickAction, 'tone' | 'title'>; glyph: GlyphName; key: string }> = [
  { action: 'shorten', glyph: 'collapse', key: 'writing.quick.shorten' },
  { action: 'simplify', glyph: 'text', key: 'writing.quick.simplify' },
  { action: 'fixGrammar', glyph: 'style-check', key: 'writing.quick.fixGrammar' },
]

const TONES: Array<{ tone: QuickTone; key: string }> = [
  { tone: 'friendlier', key: 'writing.quick.tone.friendlier' },
  { tone: 'formal', key: 'writing.quick.tone.formal' },
  { tone: 'direct', key: 'writing.quick.tone.direct' },
  { tone: 'casual', key: 'writing.quick.tone.casual' },
]

const STYLES: Array<{ style: BlockStyle; key: string }> = [
  { style: 'body', key: 'writing.format.body' },
  { style: 'h1', key: 'writing.format.h1' },
  { style: 'h2', key: 'writing.format.h2' },
  { style: 'h3', key: 'writing.format.h3' },
  { style: 'quote', key: 'writing.format.quote' },
  { style: 'bullet', key: 'writing.format.bullet' },
  { style: 'number', key: 'writing.format.number' },
  { style: 'task', key: 'writing.format.checklist' },
]

const MARKS: Array<{ mark: InlineMark; glyph: GlyphName; key: string; keys: string }> = [
  { mark: 'bold', glyph: 'bold', key: 'writing.format.bold', keys: 'Meta+B' },
  { mark: 'italic', glyph: 'italic', key: 'writing.format.italic', keys: 'Meta+I' },
  { mark: 'strikethrough', glyph: 'strikethrough', key: 'writing.format.strikethrough', keys: 'Shift+Meta+X' },
  { mark: 'code', glyph: 'code', key: 'writing.format.code', keys: 'Meta+E' },
]

const INSERTS: Array<{ block: InsertBlock; glyph: GlyphName; key: string }> = [
  { block: 'checklist', glyph: 'checklist', key: 'writing.format.checklist' },
  { block: 'codeBlock', glyph: 'code-block', key: 'writing.format.codeBlock' },
  { block: 'table', glyph: 'table', key: 'writing.format.table' },
  { block: 'image', glyph: 'image', key: 'writing.format.image' },
  { block: 'footnote', glyph: 'footnote', key: 'writing.format.footnote' },
  { block: 'divider', glyph: 'divider', key: 'writing.format.divider' },
]

const BAR_HEIGHT = 38
const GAP = 10

export const FormatBar = React.forwardRef<HTMLDivElement, FormatBarProps>(function FormatBar(
  { anchor, text, selection, apply, onEscape, onFocusWithin, onQuickAction, quickActionBusy = false, onComment },
  ref,
) {
  const { t } = useTranslation()
  const current = blockStyleAt(text, selection.from)
  const currentLabel = t(STYLES.find(s => s.style === current)!.key)
  // Above the selection, or below it when there's no room at the top of the window
  const top = anchor.top - BAR_HEIGHT - GAP < 8 ? anchor.top + 28 : anchor.top - BAR_HEIGHT - GAP
  const left = Math.max(8, anchor.left - 8)

  // Shortcuts in words, never key symbols: "Shift-Command-X" from the aria form "Shift+Meta+X"
  const shortcutWords = (keys: string) => keys.split('+').map(k => (k === 'Meta' ? t('writing.keys.command') : k === 'Shift' ? t('writing.keys.shift') : k)).join('-')

  const tool = (glyph: GlyphName, label: string, keys: string | null, onClick: () => void) => (
    <Tooltip key={label}>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-keyshortcuts={keys ?? undefined}
          onMouseDown={e => e.preventDefault()}
          onClick={onClick}
          className="inline-flex size-[30px] items-center justify-center rounded-md bg-transparent text-foreground state-overlay motion-press"
        >
          <Glyph name={glyph} size={16} />
        </button>
      </TooltipTrigger>
      <TooltipContent>{keys ? `${label} (${shortcutWords(keys)})` : label}</TooltipContent>
    </Tooltip>
  )

  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={t('writing.format.toolbar')}
      onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); onEscape() } }}
      onFocus={() => onFocusWithin?.(true)}
      // Menus render in a portal, so focus inside an open menu still counts (onOpenChange above)
      onBlur={e => {
        const next = e.relatedTarget as Element | null
        if (!e.currentTarget.contains(next) && !next?.closest('[role="menu"]')) onFocusWithin?.(false)
      }}
      className="glass-control popover-styled fixed z-50 flex items-center gap-px p-1"
      style={{ top, left }}
    >
      <DropdownMenu onOpenChange={open => onFocusWithin?.(open)}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`${t('writing.format.style')}: ${currentLabel}`}
            onMouseDown={e => e.preventDefault()}
            className="inline-flex h-[30px] items-center gap-1.5 rounded-md bg-transparent pl-2.5 pr-2 text-label text-foreground state-overlay"
          >
            {currentLabel}
            <Glyph name="chevron-down" size={12} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" onCloseAutoFocus={e => e.preventDefault()}>
          {STYLES.map(({ style, key }) => (
            <DropdownMenuItem key={style} onSelect={() => apply((tx, s) => setBlockStyle(tx, s, style))}>
              <span className="w-3.5" aria-hidden="true">{style === current ? <Glyph name="check" size={12} /> : null}</span>
              <span>{t(key)}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <span aria-hidden="true" className="mx-1 h-[18px] w-px bg-border" />
      {MARKS.map(m => tool(m.glyph, t(m.key), m.keys, () => apply((tx, s) => toggleInlineMark(tx, s, m.mark))))}
      {tool('link', t('writing.format.link'), 'Meta+K', () => apply(insertLink))}
      <span aria-hidden="true" className="mx-1 h-[18px] w-px bg-border" />
      <DropdownMenu onOpenChange={open => onFocusWithin?.(open)}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            onMouseDown={e => e.preventDefault()}
            className={cn('inline-flex h-[30px] items-center gap-1.5 rounded-md bg-transparent px-2.5 text-label text-foreground state-overlay')}
          >
            <Glyph name="plus" size={16} />
            {t('writing.format.insert')}
            <Glyph name="chevron-down" size={12} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" onCloseAutoFocus={e => e.preventDefault()}>
          {INSERTS.map(({ block, glyph, key }) => (
            <DropdownMenuItem key={block} onSelect={() => apply((tx, s) => insertBlock(tx, s, block))}>
              <Glyph name={glyph} size={16} />
              <span>{t(key)}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {onComment && (
        <>
          <span aria-hidden="true" className="mx-1 h-[18px] w-px bg-border" />
          <button
            type="button"
            onMouseDown={e => e.preventDefault()}
            onClick={onComment}
            className="inline-flex h-[30px] items-center gap-1.5 rounded-md bg-transparent px-2.5 text-label text-foreground state-overlay"
          >
            <Glyph name="comment" size={16} />
            {t('writing.margin.comment')}
          </button>
        </>
      )}
      {onQuickAction && (
        <>
          <span aria-hidden="true" className="mx-1 h-[18px] w-px bg-border" />
          <DropdownMenu onOpenChange={open => onFocusWithin?.(open)}>
            <DropdownMenuTrigger asChild disabled={quickActionBusy}>
              <button
                type="button"
                onMouseDown={e => e.preventDefault()}
                className="inline-flex h-[30px] items-center gap-1.5 rounded-md bg-transparent px-2.5 text-label text-foreground state-overlay disabled:opacity-50"
              >
                <Glyph name="spark" size={16} />
                {t('writing.quick.rewrite')}
                <Glyph name="chevron-down" size={12} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" onCloseAutoFocus={e => e.preventDefault()}>
              {REWRITES.map(({ action, glyph, key }) => (
                <DropdownMenuItem key={action} onSelect={() => onQuickAction(action)}>
                  <Glyph name={glyph} size={16} />
                  <span>{t(key)}</span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <Glyph name="chat" size={16} />
                  <span>{t('writing.quick.changeTone')}</span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {TONES.map(({ tone, key }) => (
                    <DropdownMenuItem key={tone} onSelect={() => onQuickAction('tone', tone)}>
                      <span>{t(key)}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => onQuickAction('summary')}>
                <Glyph name="outline" size={16} />
                <span>{t('writing.quick.summary')}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}
    </div>
  )
})
