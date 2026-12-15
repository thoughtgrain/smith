/**
 * The Writing view's detail column: the open draft or a day's note, in the writing column.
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
import { FromSessionLink } from '@/components/app-shell/FromSession'
import { DailyPromptCard } from './DailyPromptCard'
import { ProposalCard } from './ProposalCard'
import { StyleNotePopover } from './StyleNote'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { Margin, useMargin, type MarginIO } from './Margin'
import { ensureFrontMatterId, parseFrontMatter } from '@craft-agent/shared/writing/front-matter'
import type { MarginSidecar } from '@craft-agent/shared/writing/sidecar-types'
import type { MarginTurnRequest } from '@craft-agent/shared/writing/margin'
import { paragraphAt, type AtMenuContext } from './at-menu'
import { findFrontMatter } from './front-matter'
import { pickProposal, type Proposal, type ProposalConfig } from './proposals'
import type { QuickAction, QuickActionRequest, QuickActionResult, QuickTone } from '@craft-agent/shared/writing/quick-actions'
import { toast } from 'sonner'
import { useNavigation } from '@/contexts/NavigationContext'
import { routes } from '../../../shared/routes'
import { dayTitle, useDraft, useWritingLibrary } from './useWriting'
import type { Selection } from './markdown-format'
import { localDayString } from './sections'
import { idInsertion, titleTarget } from './markdown-format'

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
  /** Runs a quick action (the local writing model); the playground passes a fake */
  runQuickAction?(req: QuickActionRequest): Promise<QuickActionResult>
  /** The Margin's storage and model; without it there's no Margin */
  margin?: Omit<MarginIO, 'docId'>
  /** The library's default style note (Settings → Writing) */
  defaultStyleNote?: string | null
}

const BUSY_KEYS: Record<QuickAction, string> = {
  shorten: 'writing.quick.busy.shorten',
  simplify: 'writing.quick.busy.simplify',
  fixGrammar: 'writing.quick.busy.fixGrammar',
  tone: 'writing.quick.busy.tone',
  summary: 'writing.quick.busy.summary',
  title: 'writing.quick.busy.title',
}
const LABEL_KEYS: Record<QuickAction, string> = {
  shorten: 'writing.quick.shorten',
  simplify: 'writing.quick.simplify',
  fixGrammar: 'writing.quick.fixGrammar',
  tone: 'writing.quick.changeTone',
  summary: 'writing.quick.summary',
  title: 'writing.quick.title',
}

/**
 * The writing column with its header and format bar, without loading or saving: WritingPage
 * gives it a draft, the playground gives it local text.
 */
// Typewriter scrolling is a habit, not a property of a draft, so it's remembered for the app.
// Storage can be unavailable (a locked-down profile); then it just starts off each time.
const TYPEWRITER_KEY = 'writing.typewriter'
function readTypewriter(): boolean {
  try { return window.localStorage.getItem(TYPEWRITER_KEY) === '1' } catch { return false }
}
function writeTypewriter(on: boolean): void {
  try { window.localStorage.setItem(TYPEWRITER_KEY, on ? '1' : '0') } catch { /* not remembered */ }
}

export function WritingSurface({ docKey, title, text, onChange, status, starred, onToggleStar, conflict, defaultFocusMode = false, before, atContext, runQuickAction, margin: marginBase, defaultStyleNote = null }: WritingSurfaceProps) {
  const { t } = useTranslation()
  const editor = React.useRef<WritingEditorHandle>(null)
  const bar = React.useRef<HTMLDivElement>(null)
  const [focusMode, setFocusMode] = React.useState(defaultFocusMode)
  const [typewriter, setTypewriter] = React.useState(readTypewriter)
  const { navigate } = useNavigation()
  const [busy, setBusy] = React.useState<QuickAction | null>(null)
  const [pendingList, setPendingList] = React.useState<readonly Proposal[]>([])
  const pending = pendingList.length
  const [cardRect, setCardRect] = React.useState<{ left: number; top: number; bottom: number } | null>(null)

  // The Margin: the draft's id comes from its front matter, added on the first comment
  const marginIO = React.useMemo<MarginIO | undefined>(() => marginBase && {
    ...marginBase,
    docId: create => {
      const ed = editor.current
      if (!ed) return null
      const current = ed.docText()
      const existing = parseFrontMatter(current).data.id
      if (existing || !create) return existing ?? null
      const { text: next, id } = ensureFrontMatterId(current, () => crypto.randomUUID().replace(/-/g, '').slice(0, 16))
      ed.apply((tx, sel) => idInsertion(tx, next, sel))
      return id
    },
  }, [marginBase])
  const margin = useMargin(editor, marginIO, docKey, defaultStyleNote)
  const [showAuthorship, setShowAuthorship] = React.useState(false)
  // The style note's popover, opened from the More menu
  const [styleOpen, setStyleOpen] = React.useState(false)
  const openingStyle = React.useRef(false)
  const moreButton = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => { editor.current?.setShowAuthorship(showAuthorship) }, [showAuthorship, docKey])
  const [showMargin, setShowMargin] = React.useState(false)
  React.useEffect(() => { if (margin.threads.some(th => !th.resolved && th.messages.length > 0)) setShowMargin(true) }, [docKey, margin.threads.length > 0]) // eslint-disable-line react-hooks/exhaustive-deps
  const threadConfig = React.useMemo(() => ({
    onPin: (id: string) => { setShowMargin(true); margin.open(id) },
    pinLabel: (n: number) => t('writing.margin.pin', { n }),
  }), [margin.open, t]) // eslint-disable-line react-hooks/exhaustive-deps
  const comment = React.useCallback(() => {
    setShowMargin(true)
    margin.startComment()
    setBarFocus(false)
  }, [margin.startComment]) // eslint-disable-line react-hooks/exhaustive-deps
  // "Ask for help" from the @ menu: a Margin thread on the paragraph the cursor is in
  const atWithHelp = React.useMemo<AtMenuContext | null | undefined>(() => {
    if (!atContext || !margin.enabled) return atContext
    return {
      ...atContext,
      help: {
        section: t('writing.at.helpSection'),
        label: t('writing.at.help'),
        detail: t('writing.at.helpDetail'),
        ask: () => {
          const ed = editor.current
          if (!ed) return
          const doc = ed.docText()
          const range = paragraphAt(doc, ed.selectionContext().from, (findFrontMatter(doc)?.to ?? -1) + 1)
          if (!range) { toast(t('writing.at.helpNothing')); return }
          ed.select(range.from, range.to)
          comment()
        },
      },
    }
  }, [atContext, margin.enabled, comment, t])
  const [spoken, setSpoken] = React.useState('')

  const proposalConfig = React.useMemo<ProposalConfig>(() => ({
    strings: {
      position: (index, count) => t('writing.proposal.position', { index, count }),
      accept: t('writing.proposal.accept'),
      discard: t('writing.proposal.discard'),
      announce: (index, count, label, proposed) => t('writing.proposal.announce', { index, count, label, text: proposed }),
      accepted: t('writing.proposal.accepted'),
      discarded: t('writing.proposal.discarded'),
    },
    // Clear first so the same words twice are still read out
    announce: words => { setSpoken(''); requestAnimationFrame(() => setSpoken(words)) },
  }), [t])

  const quickAction = React.useCallback(async (action: QuickAction, tone?: QuickTone) => {
    const ed = editor.current
    if (!ed || !runQuickAction || busy) return
    const ctx = ed.selectionContext()
    const whole = action === 'title'
    if (!whole && !ctx.text.trim()) return
    const target = whole ? titleTarget(text)
      : action === 'summary' ? { from: ctx.to, to: ctx.to, prefix: '\n\n', suffix: '' }
      : { from: ctx.from, to: ctx.to, prefix: '', suffix: '' }
    if (ed.hasProposalAt(target.from, target.to)) {
      proposalConfig.announce(t('writing.quick.alreadyProposed'))
      return
    }
    setBusy(action)
    try {
      const result = await runQuickAction(whole
        ? { action, text, styleNote: margin.effectiveStyleNote }
        : { action, tone, text: ctx.text, before: ctx.before, after: ctx.after, styleNote: margin.effectiveStyleNote })
      if (!result.ok) {
        if (result.reason === 'noLocalModel') {
          toast.error(t('writing.quick.noLocalModel'), { action: { label: t('settings.writing.title'), onClick: () => navigate(routes.view.settings('writing')) } })
        } else {
          toast.error(t('writing.quick.failed'), { description: result.message })
        }
        return
      }
      const label = action === 'tone' && tone ? t(`writing.quick.tone.${tone}`) : t(LABEL_KEYS[action])
      const placed = ed.propose({
        id: `${action}-${Date.now()}`,
        from: target.from,
        to: target.to,
        text: target.prefix + result.text + target.suffix,
        label,
        model: result.model,
      })
      if (!placed) proposalConfig.announce(t('writing.quick.alreadyProposed'))
    } finally {
      setBusy(null)
    }
  }, [busy, navigate, proposalConfig, runQuickAction, t, text])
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

  // The proposal the keys act on gets the card; it follows the cursor, edits and scrolling
  const active = pickProposal(pendingList, selection.sel.to)
  const activeIndex = active ? [...pendingList].sort((a, b) => a.from - b.from).findIndex(p => p.id === active.id) : -1
  React.useLayoutEffect(() => {
    if (!active) { setCardRect(null); return }
    let frame = 0
    const place = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const r = editor.current?.proposalRect(active.id)
        setCardRect(r ? { left: r.left, top: r.top, bottom: r.bottom } : null)
      })
    }
    place()
    const scroller = document.querySelector(`[data-writing-editor] .cm-scroller`)
    scroller?.addEventListener('scroll', place, { passive: true })
    window.addEventListener('resize', place)
    return () => {
      cancelAnimationFrame(frame)
      scroller?.removeEventListener('scroll', place)
      window.removeEventListener('resize', place)
    }
  }, [active?.id, active?.from, active?.text, text, focusMode])

  return (
    <div className="flex h-full flex-col">
      {/* Buttons never wrap; the status line gives way first (truncated; it is still read out whole) */}
      <header className="flex items-center justify-end gap-1 px-4 py-2 text-caption text-tertiary [&>button]:shrink-0 [&>button]:whitespace-nowrap">
        {/* Save state in words, announced politely when it changes */}
        <span role="status" aria-live="polite" className="mr-2 min-w-0 flex-1 truncate text-right tabular-nums">
          {busy ? `${t(BUSY_KEYS[busy])} · ` : ''}
          {pending > 0 ? `${t('writing.proposal.pending', { count: pending })} · ` : ''}
          {showAuthorship ? `${margin.helperWords > 0 ? t('writing.authorship.helperWords', { count: margin.helperWords }) : t('writing.authorship.allMine')} · ` : ''}
          {status}{status ? ' · ' : ''}{t('writing.words', { count: words })}
        </span>
        {/* Proposals and their keys, read out (proposals.ts) */}
        <span aria-live="polite" className="sr-only">{spoken}</span>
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
          title={t('writing.focusHint')}
          onClick={() => setFocusMode(f => !f)}
          className={cn('inline-flex h-control items-center gap-1.5 rounded-md bg-transparent px-2 text-label text-foreground state-overlay', focusMode && 'bg-foreground/[0.06]')}
        >
          <Glyph name="focus" size={14} />
          {t('writing.focus')}
        </button>
        {margin.enabled && (
          <button
            type="button"
            aria-pressed={showMargin}
            onClick={() => setShowMargin(m => !m)}
            className={cn('inline-flex h-control items-center gap-1.5 rounded-md bg-transparent px-2 text-label text-foreground state-overlay', showMargin && 'bg-foreground/[0.06]')}
          >
            <Glyph name="comment" size={14} />
            {t('writing.margin.title')}
          </button>
        )}
        {/* The tools used now and then: a title idea, the style note, and how the page shows */}
        <StyleNotePopover
          open={styleOpen}
          onOpenChange={setStyleOpen}
          note={margin.styleNote}
          defaultNote={defaultStyleNote}
          onSave={margin.setStyleNote}
          returnFocusRef={moreButton}
        >
          <span className="inline-flex">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  ref={moreButton}
                  type="button"
                  aria-label={t('writing.more')}
                  title={t('writing.more')}
                  className="inline-flex size-control items-center justify-center rounded-md bg-transparent text-foreground state-overlay"
                >
                  <Glyph name="more" size={16} />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="min-w-[220px]"
                // The style note opens right after the menu closes: keep focus for its text box
                onCloseAutoFocus={e => { if (openingStyle.current) { e.preventDefault(); openingStyle.current = false } }}
              >
                {runQuickAction && (
                  <DropdownMenuItem disabled={!!busy} onSelect={() => void quickAction('title')}>
                    <Glyph name="spark" size={14} />
                    {t('writing.quick.suggestTitle')}
                  </DropdownMenuItem>
                )}
                {margin.enabled && (
                  <DropdownMenuItem onSelect={() => { openingStyle.current = true; setTimeout(() => setStyleOpen(true), 0) }}>
                    <Glyph name="pen" size={14} />
                    {margin.styleNote ? t('writing.style.editOwn') : t('writing.style.menu')}
                  </DropdownMenuItem>
                )}
                {(runQuickAction || margin.enabled) && <DropdownMenuSeparator />}
                <DropdownMenuLabel>{t('writing.view.button')}</DropdownMenuLabel>
                <DropdownMenuCheckboxItem checked={showAuthorship} onCheckedChange={on => setShowAuthorship(on)}>
                  {t('writing.authorship.button')}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={typewriter}
                  onCheckedChange={on => { setTypewriter(on); writeTypewriter(on); editor.current?.focus() }}
                  title={t('writing.view.typewriterHint')}
                >
                  {t('writing.view.typewriter')}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={margin.monospace}
                  onCheckedChange={on => { margin.setMonospace(on); editor.current?.focus() }}
                  title={t('writing.view.monospaceHint')}
                >
                  {t('writing.view.monospace')}
                </DropdownMenuCheckboxItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </span>
        </StyleNotePopover>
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

      <div className="flex min-h-0 flex-1">
      <WritingEditor
        ref={editor}
        docKey={docKey}
        value={text}
        onChange={onChange}
        onSelection={onSelection}
        focus={focusMode}
        typewriter={typewriter}
        monospace={margin.monospace}
        label={t('writing.editorLabel', { title })}
        atContext={atWithHelp}
        proposalConfig={proposalConfig}
        onProposals={list => { setPendingList(list); margin.onProposals(list) }}
        threadConfig={threadConfig}
        onThreadsMoved={margin.onThreadsMoved}
        onAuthorship={margin.onAuthorship}
        className="min-h-0 min-w-0 flex-1"
      />
      {margin.enabled && showMargin && !focusMode && (
        <Margin margin={margin} onBackToText={() => editor.current?.focus()} />
      )}
      </div>

      {active && cardRect && !showBar && (
        <ProposalCard
          proposal={active}
          index={activeIndex + 1}
          count={pendingList.length}
          anchor={cardRect}
          onAccept={() => editor.current?.acceptProposal(active.id)}
          onDiscard={() => editor.current?.discardProposal(active.id)}
          onNext={() => editor.current?.moveToProposal(1)}
          onEscape={() => editor.current?.focus()}
        />
      )}

      {showBar && (
        <FormatBar
          ref={bar}
          anchor={anchor}
          text={text}
          selection={selection.sel}
          apply={make => editor.current?.apply(make)}
          onEscape={() => { setBarFocus(false); editor.current?.focus() }}
          onFocusWithin={setBarFocus}
          onQuickAction={runQuickAction ? (action, tone) => void quickAction(action, tone) : undefined}
          onComment={margin.enabled ? comment : undefined}
          quickActionBusy={!!busy}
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
  const [defaultStyleNote, setDefaultStyleNote] = React.useState<string | null>(null)
  React.useEffect(() => { void window.electronAPI.getWritingStyle().then(setDefaultStyleNote).catch(() => {}) }, [])
  const marginBase = React.useMemo(() => ({
    path,
    load: (id: string) => window.electronAPI.getWritingSidecar(id),
    save: (id: string, sidecar: MarginSidecar, baseHash: string | null) => window.electronAPI.saveWritingSidecar(id, sidecar, baseHash),
    runTurn: (req: MarginTurnRequest) => window.electronAPI.runMarginTurn(req),
  }), [path])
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
      before={day ? <DailyPromptCard day={day} /> : entry?.sessionId ? <FromSessionLink sessionId={entry.sessionId} className="mb-3" /> : undefined}
      atContext={atContext}
      runQuickAction={req => window.electronAPI.runQuickAction(req)}
      margin={marginBase}
      defaultStyleNote={defaultStyleNote}
    />
  )
}
