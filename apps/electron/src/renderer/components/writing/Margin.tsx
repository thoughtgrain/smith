/**
 * The Margin (the Writing board): comments on passages, each a thread with the writing model.
 * A question gets a reply in the thread; a request ("tighten this") comes back as a proposal on
 * the card, the same as a quick action. Nothing the model writes reaches the text until I accept it.
 *
 * - `useMargin` owns the threads: loading the draft's sidecar (`.writing/drafts/<id>.json`), keeping
 *   anchors where the passages are now (threads.ts), saving with a hash check, and running turns
 *   (`writing:marginTurn`, the Writing view's bounded loop on the local model).
 * - `Margin` is the column: one card per thread with its number, the passage, the messages and a
 *   reply field. The safelight (an amber dot and words) shows while the model works.
 *
 * Accessibility: the column is a complementary landmark; each thread is a group named by its
 * number and passage; new messages are announced politely; the reply field sends with Return
 * (Shift-Return for a new line) and Escape goes back to the text.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Glyph } from '@craft-agent/ui'
import { cn } from '@/lib/utils'
import {
  anchorFor,
  countWordsIn,
  reanchorSidecar,
  type MarginMessage,
  type MarginSidecar,
  type MarginThread,
} from '@craft-agent/shared/writing/sidecar-types'
import type { MarginTurnRequest, MarginTurnResult } from '@craft-agent/shared/writing/margin'
import type { WritingEditorHandle } from './WritingEditor'
import type { Proposal } from './proposals'
import type { ThreadRange } from './threads'
import type { Span } from './authorship'

export interface MarginIO {
  /** Library path of the draft */
  path: string
  /** The draft's id; with `create`, adds one to its front matter first (an undoable edit) */
  docId(create: boolean): string | null
  load(id: string): Promise<{ sidecar: MarginSidecar; hash: string | null }>
  save(id: string, sidecar: MarginSidecar, baseHash: string | null): Promise<{ ok: true; hash: string } | { ok: false; current: MarginSidecar; hash: string | null }>
  runTurn(req: MarginTurnRequest): Promise<MarginTurnResult>
}

const SAVE_DELAY_MS = 600

function uid(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

/** Keeps the thread with more messages when two versions of the sidecar meet */
function mergeThreads(ours: MarginThread[], theirs: MarginThread[]): MarginThread[] {
  const byId = new Map(theirs.map(t => [t.id, t]))
  for (const t of ours) {
    const other = byId.get(t.id)
    if (!other || t.messages.length >= other.messages.length) byId.set(t.id, t)
  }
  return [...byId.values()]
}

/** The thread whose message put a proposal in the text */
function threadFor(threads: readonly MarginThread[], proposalId: string): string | undefined {
  return threads.find(th => th.messages.some(m => m.proposalId === proposalId))?.id
}

export function useMargin(editor: React.RefObject<WritingEditorHandle | null>, io: MarginIO | undefined, docKey: string, defaultStyleNote?: string | null) {
  const { t } = useTranslation()
  const [threads, setThreadsState] = React.useState<MarginThread[]>([])
  const [openId, setOpenId] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState<Set<string>>(new Set())
  const [composerFocus, setComposerFocus] = React.useState(0)
  const hash = React.useRef<string | null>(null)
  const id = React.useRef<string | null>(null)
  const saveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const threadsRef = React.useRef(threads)
  threadsRef.current = threads
  // Authorship spans (authorship.ts) and this draft's style note live in the same sidecar
  const spans = React.useRef<readonly Span[]>([])
  const [helperWords, setHelperWords] = React.useState(0)
  const [styleNote, setStyleNoteState] = React.useState<string | null>(null)
  const styleNoteRef = React.useRef<string | null>(null)
  styleNoteRef.current = styleNote
  const [monospace, setMonospaceState] = React.useState(false)
  const monospaceRef = React.useRef(false)
  monospaceRef.current = monospace

  // Pins in the text follow the threads that aren't resolved or lost, numbered by position
  const pushRanges = React.useCallback((list: MarginThread[]) => {
    const visible = list.filter(th => !th.resolved && !th.lost).sort((a, b) => a.anchor.from - b.anchor.from)
    editor.current?.setThreads(visible.map((th, i) => ({ id: th.id, n: i + 1, from: th.anchor.from, to: th.anchor.to })))
  }, [editor])

  const setThreads = React.useCallback((next: MarginThread[] | ((prev: MarginThread[]) => MarginThread[])) => {
    setThreadsState(prev => {
      const value = typeof next === 'function' ? next(prev) : next
      pushRanges(value)
      return value
    })
  }, [pushRanges])

  const save = React.useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(async () => {
      if (!io || !id.current) return
      const doc = editor.current?.docText() ?? ''
      const sidecar: MarginSidecar = {
        version: 1,
        threads: threadsRef.current.filter(th => th.messages.length > 0),
        // Proposals still waiting in the text (quick actions and Margin requests), so a reload
        // or a restart doesn't lose them; each one remembers its thread, if it has one
        proposals: (editor.current?.pendingProposals() ?? []).map(p => ({
          id: p.id,
          text: p.text,
          label: p.label,
          model: p.model,
          ...(threadFor(threadsRef.current, p.id) ? { threadId: threadFor(threadsRef.current, p.id) } : {}),
          anchor: anchorFor(doc, p.from, p.to),
        })),
        ...(spans.current.length ? { authorship: spans.current.map(s => anchorFor(doc, s.from, s.to)) } : {}),
        ...(styleNoteRef.current ? { styleNote: styleNoteRef.current } : {}),
        ...(monospaceRef.current ? { monospace: true } : {}),
      }
      try {
        let result = await io.save(id.current, sidecar, hash.current)
        if (!result.ok) {
          // Changed elsewhere (another window): merge by thread and try once more
          const merged = { ...sidecar, threads: mergeThreads(sidecar.threads, result.current.threads) }
          result = await io.save(id.current, merged, result.hash)
          if (result.ok) setThreads(prev => mergeThreads(prev, merged.threads))
        }
        if (result.ok) hash.current = result.hash
      } catch (err) {
        console.error('[Margin] save failed:', err)
      }
    }, SAVE_DELAY_MS)
  }, [io, setThreads])

  // Load the draft's sidecar and put each passage where it is now
  React.useEffect(() => {
    let live = true
    setThreadsState([])
    setStyleNoteState(null)
    setMonospaceState(false)
    setHelperWords(0)
    spans.current = []
    hash.current = null
    id.current = io?.docId(false) ?? null
    if (!io || !id.current) return
    void io.load(id.current).then(({ sidecar, hash: h }) => {
      if (!live) return
      hash.current = h
      const doc = editor.current?.docText() ?? ''
      const placed = reanchorSidecar(doc, sidecar)
      // Proposals first, so the thread messages that point at them stay "in the text"
      editor.current?.restoreProposals(placed.proposals.map(p => ({ id: p.id, from: p.anchor.from, to: p.anchor.to, text: p.text, label: p.label, model: p.model })))
      threadsRef.current = placed.threads
      setThreads(placed.threads)
      setStyleNoteState(placed.styleNote ?? null)
      setMonospaceState(placed.monospace === true)
      const restored = (placed.authorship ?? []).map(a => ({ from: a.from, to: a.to }))
      spans.current = restored
      editor.current?.setAuthorshipSpans(restored)
      setHelperWords(restored.reduce((n, s) => n + countWordsIn(doc.slice(s.from, s.to)), 0))
    })
    return () => {
      live = false
      if (saveTimer.current) clearTimeout(saveTimer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per document
  }, [docKey])

  /** The editor moved passages (an edit around them): keep the anchors current and save */
  const onThreadsMoved = React.useCallback((ranges: readonly ThreadRange[]) => {
    const doc = editor.current?.docText() ?? ''
    const at = new Map(ranges.map(r => [r.id, r]))
    setThreadsState(prev => prev.map(th => {
      const r = at.get(th.id)
      return r ? { ...th, anchor: anchorFor(doc, r.from, r.to) } : th
    }))
    save()
  }, [editor, save])

  /** The helper's spans changed: count their words, give the draft an id if it needs one, save */
  const onAuthorship = React.useCallback((next: readonly Span[]) => {
    spans.current = next
    const doc = editor.current?.docText() ?? ''
    setHelperWords(next.reduce((n, s) => n + countWordsIn(doc.slice(s.from, s.to)), 0))
    if (!io) return
    // Not inside the editor's own update: adding the id is an edit of its own
    setTimeout(() => {
      if (spans.current.length && !id.current) id.current = io.docId(true)
      if (id.current) save()
    }, 0)
  }, [editor, io, save])

  /** This draft's style note; null goes back to the library's default */
  const setStyleNote = React.useCallback((note: string | null) => {
    const value = note?.trim() ? note.trim().slice(0, 1000) : null
    setStyleNoteState(value)
    styleNoteRef.current = value
    if (!io) return
    if (!id.current && value) id.current = io.docId(true)
    if (id.current) save()
  }, [io, save])

  /** SF Mono for this draft; kept in its sidecar, so the draft gets an id the first time */
  const setMonospace = React.useCallback((on: boolean) => {
    setMonospaceState(on)
    monospaceRef.current = on
    if (!io) return
    if (!id.current && on) id.current = io.docId(true)
    if (id.current) save()
  }, [io, save])

  const open = React.useCallback((threadId: string | null) => {
    setOpenId(threadId)
    editor.current?.setActiveThread(threadId)
    const th = threadsRef.current.find(x => x.id === threadId)
    if (th && !th.lost) editor.current?.revealRange(th.anchor.from, th.anchor.to)
  }, [editor])

  /** Comment on the selection: a new thread, open, with the reply field focused */
  const startComment = React.useCallback(() => {
    const ed = editor.current
    if (!ed || !io) return
    if (!ed.selectionContext().text.trim()) return
    // The id goes in first; the selection follows the inserted lines
    id.current = io.docId(true)
    const sel = ed.selectionContext()
    const doc = ed.docText()
    const thread: MarginThread = { id: uid('t'), anchor: anchorFor(doc, sel.from, sel.to), messages: [], createdAt: Date.now() }
    setThreads(prev => [...prev, thread])
    setOpenId(thread.id)
    ed.setActiveThread(thread.id)
    setComposerFocus(n => n + 1)
  }, [editor, io, setThreads])

  const send = React.useCallback(async (threadId: string, text: string) => {
    const ed = editor.current
    const th = threadsRef.current.find(x => x.id === threadId)
    if (!ed || !io || !th || !text.trim()) return
    const mine: MarginMessage = { id: uid('m'), role: 'me', text: text.trim(), at: Date.now() }
    const messages = [...th.messages, mine]
    setThreads(prev => prev.map(x => (x.id === threadId ? { ...x, messages } : x)))
    save()
    setBusy(prev => new Set(prev).add(threadId))
    try {
      const range = ed.threadRanges().find(r => r.id === threadId)
      const doc = ed.docText()
      const anchor = range ? anchorFor(doc, range.from, range.to) : th.anchor
      const result = await io.runTurn({
        path: io.path,
        ...(styleNoteRef.current || defaultStyleNote ? { styleNote: styleNoteRef.current ?? defaultStyleNote ?? undefined } : {}),
        document: doc,
        passage: { text: anchor.text, before: anchor.before, after: anchor.after },
        messages: messages.map(m => ({ role: m.role, text: m.proposal ? `${m.text}\n(Proposed: ${m.proposal})` : m.text })),
      })
      if (!result.ok) {
        if (result.reason === 'noLocalModel') toast.error(t('writing.quick.noLocalModel'))
        else toast.error(t('writing.margin.failed'), { description: result.message })
        return
      }
      let reply: MarginMessage
      if (result.action === 'propose') {
        const proposalId = uid('p')
        const placed = ed.propose({ id: proposalId, from: anchor.from, to: anchor.to, text: result.text, label: t('writing.margin.request'), model: result.model })
        reply = { id: uid('m'), role: 'model', model: result.model, at: Date.now(), text: result.note || t('writing.margin.proposed'), proposal: result.text, note: result.note, ...(placed ? { proposalId } : {}) }
      } else {
        reply = { id: uid('m'), role: 'model', model: result.model, at: Date.now(), text: result.text }
      }
      setThreads(prev => prev.map(x => (x.id === threadId ? { ...x, messages: [...x.messages, reply] } : x)))
      save()
    } finally {
      setBusy(prev => { const next = new Set(prev); next.delete(threadId); return next })
    }
  }, [editor, io, save, setThreads, t, defaultStyleNote])

  /** A proposal left the text: record whether it was accepted (the passage now reads as proposed) */
  const onProposals = React.useCallback((pending: readonly Proposal[]) => {
    const live = new Set(pending.map(p => p.id))
    const doc = editor.current?.docText() ?? ''
    let changed = false
    const next = threadsRef.current.map(th => ({
      ...th,
      messages: th.messages.map(m => {
        if (!m.proposalId || live.has(m.proposalId) || m.settled) return m
        changed = true
        const accepted = !!m.proposal && doc.includes(m.proposal)
        return { ...m, proposalId: undefined, settled: accepted ? 'accepted' as const : 'discarded' as const }
      }),
    }))
    if (changed) setThreads(next)
    // Any change to the waiting proposals is saved; a draft gets its id with its first proposal,
    // outside the editor's own update (adding the id is an edit of its own)
    if (!io) return
    setTimeout(() => {
      if (pending.length && !id.current) id.current = io.docId(true)
      if (id.current) save()
    }, 0)
  }, [editor, io, save, setThreads])

  /** Shows a proposal from the thread in the text again (after a reload or a discard) */
  const reshow = React.useCallback((threadId: string, messageId: string) => {
    const ed = editor.current
    const th = threadsRef.current.find(x => x.id === threadId)
    const m = th?.messages.find(x => x.id === messageId)
    const range = ed?.threadRanges().find(r => r.id === threadId)
    if (!ed || !th || !m?.proposal || !range) return
    const proposalId = uid('p')
    if (!ed.propose({ id: proposalId, from: range.from, to: range.to, text: m.proposal, label: t('writing.margin.request'), model: m.model ?? '' })) return
    setThreads(prev => prev.map(x => (x.id !== threadId ? x : { ...x, messages: x.messages.map(y => (y.id === messageId ? { ...y, proposalId, settled: undefined } : y)) })))
  }, [editor, setThreads, t])

  const resolve = React.useCallback((threadId: string) => {
    setThreads(prev => prev.map(x => (x.id === threadId ? { ...x, resolved: true } : x)))
    if (openId === threadId) { setOpenId(null); editor.current?.setActiveThread(null) }
    save()
  }, [editor, openId, save, setThreads])

  const discardDraftThread = React.useCallback((threadId: string) => {
    setThreads(prev => prev.filter(x => x.id !== threadId || x.messages.length > 0))
  }, [setThreads])

  return {
    threads, openId, busy, composerFocus, open, startComment, send, resolve, reshow, onThreadsMoved, onProposals, discardDraftThread,
    onAuthorship, helperWords, styleNote, setStyleNote, monospace, setMonospace,
    /** What goes with a request: this draft's note, else the library's default */
    effectiveStyleNote: styleNote ?? defaultStyleNote ?? undefined,
    enabled: !!io,
  }
}

export type MarginState = ReturnType<typeof useMargin>

export function Margin({ margin, onBackToText, className }: { margin: MarginState; onBackToText(): void; className?: string }) {
  const { t, i18n } = useTranslation()
  const time = React.useMemo(() => new Intl.DateTimeFormat(i18n.resolvedLanguage, { hour: 'numeric', minute: '2-digit' }), [i18n.resolvedLanguage])
  const visible = margin.threads.filter(th => !th.resolved).sort((a, b) => (a.lost === b.lost ? a.anchor.from - b.anchor.from : a.lost ? 1 : -1))
  const numbered = visible.filter(th => !th.lost)

  return (
    <aside aria-label={t('writing.margin.title')} className={cn('flex min-h-0 w-[320px] shrink-0 flex-col border-l border-subtle', className)}>
      <h2 className="px-4 pb-2 pt-3 text-label font-semibold text-foreground">
        {t('writing.margin.title')} <span className="font-normal text-tertiary">· {t('writing.margin.threads', { count: numbered.length })}</span>
      </h2>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 pb-4">
        {visible.length === 0 && <p className="px-1 py-2 text-label-sm text-secondary">{t('writing.margin.empty')}</p>}
        {visible.map(th => (
          <ThreadCard
            key={th.id}
            thread={th}
            n={th.lost ? null : numbered.indexOf(th) + 1}
            open={margin.openId === th.id}
            busy={margin.busy.has(th.id)}
            focusComposer={margin.openId === th.id ? margin.composerFocus : 0}
            time={time}
            onOpen={() => margin.open(th.id)}
            onSend={text => void margin.send(th.id, text)}
            onResolve={() => margin.resolve(th.id)}
            onReshow={messageId => margin.reshow(th.id, messageId)}
            onCancel={() => { margin.discardDraftThread(th.id); onBackToText() }}
            onEscape={onBackToText}
          />
        ))}
      </div>
    </aside>
  )
}

interface ThreadCardProps {
  thread: MarginThread
  n: number | null
  open: boolean
  busy: boolean
  focusComposer: number
  time: Intl.DateTimeFormat
  onOpen(): void
  onSend(text: string): void
  onResolve(): void
  onReshow(messageId: string): void
  onCancel(): void
  onEscape(): void
}

function ThreadCard({ thread, n, open, busy, focusComposer, time, onOpen, onSend, onResolve, onReshow, onCancel, onEscape }: ThreadCardProps) {
  const { t } = useTranslation()
  const [draft, setDraft] = React.useState('')
  const field = React.useRef<HTMLTextAreaElement>(null)
  const isNew = thread.messages.length === 0
  React.useEffect(() => { if (focusComposer) field.current?.focus() }, [focusComposer])

  const submit = () => {
    if (!draft.trim() || busy) return
    onSend(draft)
    setDraft('')
  }

  const passage = thread.anchor.text.replace(/\s+/g, ' ').trim()

  return (
    <section
      role="group"
      aria-label={n ? t('writing.margin.threadLabel', { n, passage: passage.slice(0, 80) }) : t('writing.margin.lostLabel')}
      onClick={() => { if (!open) onOpen() }}
      className={cn(
        'rounded-lg bg-raised p-3 shadow-elev-1',
        // The open thread: a frame as well as the tint, never colour alone
        open && 'ring-2 ring-[var(--focus-ring)]',
      )}
    >
      <div className="flex items-start gap-2">
        {n ? (
          <span aria-hidden="true" className="mt-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--mark-raw)_14%,transparent)] px-1 text-[10px] font-bold text-[var(--mark-text)] ring-1 ring-inset ring-[color-mix(in_srgb,var(--mark-raw)_50%,transparent)]">{n}</span>
        ) : (
          <Glyph name="unlink" size={14} className="mt-0.5 text-tertiary" />
        )}
        <p className="line-clamp-2 flex-1 text-label-sm italic text-secondary">
          {thread.lost ? t('writing.margin.lost') : `“${passage}”`}
        </p>
        {!isNew && (
          <button
            type="button"
            onClick={e => { e.stopPropagation(); onResolve() }}
            title={t('writing.margin.resolve')}
            aria-label={t('writing.margin.resolve')}
            className="inline-flex size-control-sm items-center justify-center rounded-sm text-secondary state-overlay"
          >
            <Glyph name="check" size={14} />
          </button>
        )}
      </div>

      {thread.messages.length > 0 && (
        <ol aria-live="polite" className="mt-2 space-y-2">
          {thread.messages.map(m => (
            <li key={m.id} className="text-label">
              <p className="text-caption text-tertiary">
                {/* "Writing helper", with the model's name on hover (Settings → Writing says which) */}
                {m.role === 'me' ? t('writing.margin.me') : <span title={m.model || undefined}>{t('writing.margin.model')}</span>} · {time.format(new Date(m.at))}
              </p>
              <p className="whitespace-pre-wrap text-foreground">{m.text}</p>
              {m.proposal && (
                <p className="mt-1 flex flex-wrap items-center gap-2 text-caption">
                  <span className="inline-flex items-center gap-1 rounded-sm bg-[color-mix(in_srgb,var(--mark-raw)_12%,transparent)] px-1.5 py-0.5 font-medium text-[var(--mark-text)]">
                    <Glyph name="proposal" size={12} />
                    {m.proposalId ? t('writing.margin.inText') : m.settled === 'accepted' ? t('writing.margin.accepted') : m.settled === 'discarded' ? t('writing.margin.discarded') : t('writing.margin.notInText')}
                  </span>
                  {!m.proposalId && m.settled !== 'accepted' && !thread.lost && (
                    <button type="button" onClick={e => { e.stopPropagation(); onReshow(m.id) }} className="rounded-sm px-1 font-medium text-[var(--mark-text)] underline underline-offset-2">
                      {t('writing.margin.showAgain')}
                    </button>
                  )}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}

      {busy && (
        <p role="status" className="mt-2 flex items-center gap-2 text-caption text-secondary">
          {/* The safelight: amber, a filled dot, and words; it pulses only without Reduce Motion */}
          <span aria-hidden="true" className="relative inline-flex size-2.5">
            <span className="absolute inset-0 rounded-full bg-[var(--info-raw)] motion-safe:animate-ping motion-safe:opacity-60" />
            <span className="relative inline-flex size-2.5 rounded-full bg-[var(--info-raw)] ring-1 ring-[var(--info-text)]" />
          </span>
          {t('writing.margin.drafting')}
        </p>
      )}

      {open && !thread.lost && (
        <form onSubmit={e => { e.preventDefault(); submit() }} className="mt-2 flex flex-col gap-1.5" onClick={e => e.stopPropagation()}>
          <textarea
            ref={field}
            rows={2}
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit() }
              if (e.key === 'Escape') { e.preventDefault(); isNew && !draft.trim() ? onCancel() : onEscape() }
            }}
            aria-label={isNew ? t('writing.margin.commentLabel') : t('writing.margin.replyLabel')}
            placeholder={isNew ? t('writing.margin.commentPlaceholder') : t('writing.margin.replyPlaceholder')}
            className="resize-none rounded-md bg-[var(--fill-hover)] px-2.5 py-1.5 text-label text-foreground placeholder:text-tertiary outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          />
          <div className="flex justify-end gap-1.5">
            {isNew && (
              <button type="button" onClick={onCancel} className="h-control-sm rounded-sm px-2 text-label-sm text-foreground state-overlay">{t('common.cancel')}</button>
            )}
            <button type="submit" disabled={!draft.trim() || busy} className="h-control-sm rounded-sm bg-raised px-2.5 text-label-sm font-medium text-foreground shadow-elev-1 state-overlay disabled:opacity-50">
              {isNew ? t('writing.margin.comment') : t('writing.margin.reply')}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
