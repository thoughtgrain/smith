/**
 * Newt's detail column: the open draft or a day's note, in the writing column.
 *
 * A thin header carries the save state in words ("Saved 11:00 AM · 412 words"), Focus (⇧⌘F) and
 * Star. When a save finds the file changed on disk, a banner says so and offers Keep mine or
 * Load from disk; nothing is written until one is picked. The format bar floats over a
 * selection; ⌃⌥F moves focus into it.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '@craft-agent/ui'
import { cn } from '@/lib/utils'
import { DetailEmptyState } from '../app-shell/DetailEmptyState'
import type { WritingNavigationState } from '../../../shared/types'
import { WritingEditor, type WritingEditorHandle } from './WritingEditor'
import { FormatBar } from './FormatBar'
import { DailyPromptCard } from './DailyPromptCard'
import type { AtMenuContext } from './at-menu'
import { dayTitle, useDraft, useWritingLibrary } from './useWriting'
import type { Selection } from './markdown-format'
import { localDayString } from './sections'

export interface WritingPageProps {
  navState: WritingNavigationState
}

export function WritingPage({ navState }: WritingPageProps) {
  const { t } = useTranslation()
  const details = navState.details
  // Today with nothing picked opens today's note
  if (!details && navState.section === 'today') {
    const today = localDayString(new Date())
    return <DraftView key={`daily/${today}.md`} path={`daily/${today}.md`} day={today} />
  }
  if (!details) {
    return <DetailEmptyState message={t(navState.section === 'today' || navState.section === 'daily' ? 'writing.emptyDay' : 'writing.emptyDraft')} />
  }
  const path = details.type === 'draft' ? details.path : `daily/${details.date}.md`
  return <DraftView key={path} path={path} day={details.type === 'day' ? details.date : null} />
}

function countWords(text: string): number {
  return (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length
}

export interface WritingSurfaceProps {
  docKey: string
  title: string
  text: string
  onChange(text: string): void
  /** The save state in words ("Saved 11:00 AM"), or '' */
  status: string
  /** Star toggle; omitted when the draft isn't in the library yet */
  starred?: boolean
  onToggleStar?(): void
  /** A save found the file changed on disk */
  conflict?: { onKeepMine(): void; onUseTheirs(): void } | null
  /** Start in Focus mode (the playground's Focus variant) */
  defaultFocusMode?: boolean
  /** Above the text, inside the measure: the daily prompt on a day's note */
  before?: React.ReactNode
  /** What the @ menu offers */
  atContext?: AtMenuContext | null
}

/**
 * The writing column with its header and format bar, without loading or saving: WritingPage
 * gives it a draft, the playground gives it local text.
 */
export function WritingSurface({ docKey, title, text, onChange, status, starred, onToggleStar, conflict, defaultFocusMode = false, before, atContext }: WritingSurfaceProps) {
  const { t } = useTranslation()
  const editor = React.useRef<WritingEditorHandle>(null)
  const bar = React.useRef<HTMLDivElement>(null)
  const [focusMode, setFocusMode] = React.useState(defaultFocusMode)
  const [selection, setSelection] = React.useState<{ sel: Selection; hasFocus: boolean }>({ sel: { from: 0, to: 0 }, hasFocus: false })
  const [anchor, setAnchor] = React.useState<{ left: number; right: number; top: number } | null>(null)
  // Whether focus is in the bar (or one of its menus): state so the bar re-renders, mirrored in a
  // ref for the selection callback
  const [barFocused, setBarFocused] = React.useState(false)
  const barHasFocus = React.useRef(false)
  const setBarFocus = React.useCallback((inside: boolean) => { barHasFocus.current = inside; setBarFocused(inside) }, [])

  const onSelection = React.useCallback((sel: Selection, hasFocus: boolean) => {
    setSelection({ sel, hasFocus })
    const rect = sel.from !== sel.to ? editor.current?.selectionRect() : null
    if (rect) setAnchor({ left: rect.left, right: rect.right, top: rect.top })
    else if (!barHasFocus.current) setAnchor(null)
  }, [])

  // ⇧⌘F Focus mode, ⌃⌥F into the format bar
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        setFocusMode(f => !f)
      } else if (e.ctrlKey && e.altKey && e.code === 'KeyF' && anchor) {
        e.preventDefault()
        setBarFocus(true)
        bar.current?.querySelector<HTMLButtonElement>('button')?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [anchor, setBarFocus])

  const words = countWords(text)

  const showBar = anchor && selection.sel.from !== selection.sel.to && (selection.hasFocus || barFocused)

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-end gap-3 px-4 py-2 text-caption text-tertiary">
        {/* Save state in words, announced politely when it changes */}
        <span role="status" aria-live="polite" className="tabular-nums">
          {status}{status ? ' · ' : ''}{t('writing.words', { count: words })}
        </span>
        {onToggleStar && (
          <button
            type="button"
            aria-pressed={!!starred}
            onClick={onToggleStar}
            className="inline-flex h-control items-center gap-1.5 rounded-md bg-transparent px-2 text-label text-foreground state-overlay"
          >
            <Glyph name="star" size={14} />
            {starred ? t('writing.unstar') : t('writing.star')}
          </button>
        )}
        <button
          type="button"
          aria-pressed={focusMode}
          aria-keyshortcuts="Shift+Meta+F"
          title={`${t('writing.focus')} ⇧⌘F`}
          onClick={() => setFocusMode(f => !f)}
          className={cn('inline-flex h-control items-center gap-1.5 rounded-md bg-transparent px-2 text-label text-foreground state-overlay', focusMode && 'bg-foreground/[0.06]')}
        >
          <Glyph name="focus" size={14} />
          {t('writing.focus')}
        </button>
      </header>

      {conflict && (
        <div role="alert" className="mx-4 mb-2 flex flex-wrap items-center gap-3 rounded-lg bg-raised px-3 py-2 shadow-elev-1">
          <Glyph name="warning" size={16} className="text-info-text" />
          <div className="min-w-0 flex-1">
            <p className="text-label font-medium text-foreground">{t('writing.conflict.title')}</p>
            <p className="text-caption text-secondary">{t('writing.conflict.body')}</p>
          </div>
          <button type="button" onClick={conflict.onUseTheirs} className="h-control rounded-md px-2.5 text-label state-overlay">
            {t('writing.conflict.useTheirs')}
          </button>
          <button type="button" onClick={conflict.onKeepMine} className="h-control rounded-md bg-raised px-2.5 text-label font-medium shadow-elev-1 state-overlay">
            {t('writing.conflict.keepMine')}
          </button>
        </div>
      )}

      {before && !focusMode && <div className="mx-auto w-full max-w-[calc(64ch+48px)] px-6 pb-1">{before}</div>}

      <WritingEditor
        ref={editor}
        docKey={docKey}
        value={text}
        onChange={onChange}
        onSelection={onSelection}
        focus={focusMode}
        label={t('writing.editorLabel', { title })}
        atContext={atContext}
        className="min-h-0 flex-1"
      />

      {showBar && (
        <FormatBar
          ref={bar}
          anchor={anchor}
          text={text}
          selection={selection.sel}
          apply={make => editor.current?.apply(make)}
          onEscape={() => { setBarFocus(false); editor.current?.focus() }}
          onFocusWithin={setBarFocus}
        />
      )}
    </div>
  )
}

function DraftView({ path, day }: { path: string; day: string | null }) {
  const { t, i18n } = useTranslation()
  const draft = useDraft(path, () => (day ? `# ${dayTitle(day, i18n.resolvedLanguage)}\n\n` : ''))
  const { library } = useWritingLibrary()
  const entry = library?.entries.find(e => e.path === path)
  const atContext = React.useMemo<AtMenuContext | null>(() => library ? {
    docPath: path,
    drafts: library.entries.filter(e => !e.day).map(e => ({ path: e.path, title: e.title, modifiedAt: e.modifiedAt })),
    today: localDayString(new Date()),
    locale: i18n.resolvedLanguage,
    labels: {
      dates: t('writing.at.dates'),
      drafts: t('writing.drafts'),
      today: t('writing.today'),
      yesterday: t('writing.at.yesterday'),
      tomorrow: t('writing.at.tomorrow'),
      draftDetail: edited => t('writing.at.draftDetail', { edited }),
    },
  } : null, [library, path, i18n.resolvedLanguage, t])
  if (draft.status === 'loading') return <div className="h-full" aria-busy="true" />

  const savedAt = draft.savedAt ? new Date(draft.savedAt).toLocaleTimeString(i18n.resolvedLanguage, { hour: 'numeric', minute: '2-digit' }) : null
  const status =
    draft.status === 'saving' ? t('writing.status.saving')
    : draft.status === 'unsaved' ? t('writing.status.unsaved')
    : draft.status === 'error' ? t('writing.status.error', { error: draft.error ?? '' })
    : draft.missing ? t('writing.status.new')
    : savedAt ? t('writing.status.savedAt', { time: savedAt }) : ''

  return (
    <WritingSurface
      docKey={path}
      title={entry?.title ?? path}
      text={draft.text}
      onChange={draft.edit}
      status={status}
      starred={entry?.starred}
      onToggleStar={entry ? () => void window.electronAPI.setWritingFlags(path, { starred: !entry.starred }) : undefined}
      conflict={draft.status === 'conflict' ? { onKeepMine: () => void draft.keepMine(), onUseTheirs: () => void draft.useTheirs() } : null}
      before={day ? <DailyPromptCard day={day} /> : undefined}
      atContext={atContext}
    />
  )
}
