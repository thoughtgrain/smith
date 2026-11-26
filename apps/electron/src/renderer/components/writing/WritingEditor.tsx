/**
 * The writing column's editor: CodeMirror 6 on the Markdown file, byte for byte. Nothing is
 * re-serialised: what's on screen is the file, and `onChange` hands back exactly the text typed.
 *
 * The view is created once per document (`docKey`); the parent passes new text in only when the
 * file changed on disk and there are no unsaved edits, so typing never fights a reload. Formatting
 * goes through `apply()`, the same pure edits the format bar and the shortcuts use.
 */

import * as React from 'react'
import { Annotation, EditorState, Compartment } from '@codemirror/state'
import { EditorView, keymap, drawSelection } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { writingTheme, writingHighlight, focusMode, frontMatter, typewriter as typewriterScrolling, monospace as monospaceText } from './editor-theme'
import { findFrontMatter, frontMatterChip } from './front-matter'
import { toggleInlineMark, insertLink, type FormatEdit, type Selection } from './markdown-format'
import { atMenu, type AtMenuContext } from './at-menu'
import { authorship, authorshipField, setAuthorship as setAuthorshipEffect, showAuthorship as showAuthorshipEffect, type Span } from './authorship'
import { threads, threadField, setThreads as setThreadsEffect, setActiveThread as setActiveThreadEffect, type ThreadRange, type ThreadConfig } from './threads'
import { overlapsProposal, proposalField, proposals, propose as addProposalTo, restoreProposals as restoreProposalsIn, acceptProposal, discardProposal, moveToProposal, type Proposal, type ProposalConfig } from './proposals'

/** Marks the reload of an outside change, so it isn't reported back as an edit */
const outsideChange = Annotation.define<boolean>()

export interface WritingEditorHandle {
  /** Applies a formatting edit as one undoable step and keeps focus in the text */
  apply(make: (text: string, sel: Selection) => FormatEdit): void
  focus(): void
  /** Screen rectangle of the selection, for placing the format bar */
  selectionRect(): { left: number; right: number; top: number; bottom: number } | null
  /** The selection with some text either side, for a quick action */
  selectionContext(): { from: number; to: number; text: string; before: string; after: string }
  /** Shows a proposal; false when one already covers that text */
  propose(proposal: Proposal): boolean
  /** The proposals in the text now, where they are now */
  pendingProposals(): readonly Proposal[]
  /** Puts back saved proposals without moving the cursor; returns the ones that fit */
  restoreProposals(list: readonly Proposal[]): Proposal[]
  /** Whether a proposal already covers this range */
  hasProposalAt(from: number, to: number): boolean
  acceptProposal(id?: string): boolean
  discardProposal(id?: string): boolean
  /** Moves the cursor to the next (1) or previous (-1) proposal */
  moveToProposal(direction: 1 | -1): boolean
  /** Screen rectangle of a proposal's frame, for placing its card */
  proposalRect(id: string): DOMRect | null
  /** The Margin's passages: set them, read where they are now, mark the open one */
  setThreads(list: ThreadRange[]): void
  threadRanges(): ThreadRange[]
  setActiveThread(id: string | null): void
  /** Scrolls a passage into view and puts the cursor at its start */
  revealRange(from: number, to: number): void
  /** Selects a range (the Margin's "Ask for help" selects the paragraph it comments on) */
  select(from: number, to: number): void
  /** The current text (the parent's copy can lag a keystroke) */
  docText(): string
  /** Authorship: the helper's spans, and whether they're shown */
  authorshipSpans(): Span[]
  setAuthorshipSpans(spans: Span[]): void
  setShowAuthorship(show: boolean): void
}

export interface WritingEditorProps {
  docKey: string
  /** The document text. Changing it replaces the editor's text (an outside change, reloaded). */
  value: string
  onChange(text: string): void
  /** Called with the selection whenever it changes (empty when only a cursor) */
  onSelection?(sel: Selection, hasFocus: boolean): void
  focus?: boolean
  /** Typewriter scrolling: the current line stays in the middle */
  typewriter?: boolean
  /** The whole draft in SF Mono (a per-draft choice) */
  monospace?: boolean
  label: string
  className?: string
  /** What the @ menu offers (dates and drafts); without it, `@` is just a character */
  atContext?: AtMenuContext | null
  /** Proposal words and the live region; without it, proposals still work, in English */
  proposalConfig?: ProposalConfig
  /** Called with the pending proposals whenever they change */
  onProposals?(list: readonly Proposal[]): void
  /** Pins in the text: what a click on one does, and its accessible name */
  threadConfig?: ThreadConfig
  /** Called when the Margin's passages move (an edit around them) */
  onThreadsMoved?(list: readonly ThreadRange[]): void
  /** Called when the helper's spans change (an accepted proposal, or an edit to that text) */
  onAuthorship?(spans: readonly Span[]): void
}

export const WritingEditor = React.forwardRef<WritingEditorHandle, WritingEditorProps>(function WritingEditor(
  { docKey, value, onChange, onSelection, focus = false, typewriter = false, monospace = false, label, className, atContext, proposalConfig, onProposals, threadConfig, onThreadsMoved, onAuthorship },
  ref,
) {
  const host = React.useRef<HTMLDivElement>(null)
  const view = React.useRef<EditorView | null>(null)
  const focusSlot = React.useRef(new Compartment())
  const typewriterSlot = React.useRef(new Compartment())
  const monospaceSlot = React.useRef(new Compartment())
  const onChangeRef = React.useRef(onChange)
  const onSelectionRef = React.useRef(onSelection)
  const atContextRef = React.useRef(atContext)
  onChangeRef.current = onChange
  onSelectionRef.current = onSelection
  atContextRef.current = atContext
  const proposalConfigRef = React.useRef(proposalConfig)
  proposalConfigRef.current = proposalConfig
  const onProposalsRef = React.useRef(onProposals)
  onProposalsRef.current = onProposals
  const threadConfigRef = React.useRef(threadConfig)
  threadConfigRef.current = threadConfig
  const onThreadsMovedRef = React.useRef(onThreadsMoved)
  onThreadsMovedRef.current = onThreadsMoved
  const onAuthorshipRef = React.useRef(onAuthorship)
  onAuthorshipRef.current = onAuthorship

  const apply = React.useCallback((make: (text: string, sel: Selection) => FormatEdit) => {
    const v = view.current
    if (!v) return
    const sel = v.state.selection.main
    const edit = make(v.state.doc.toString(), { from: sel.from, to: sel.to })
    v.dispatch({
      changes: edit.changes,
      selection: { anchor: edit.selection.from, head: edit.selection.to },
      userEvent: 'input.format',
      scrollIntoView: true,
    })
    v.focus()
  }, [])

  React.useImperativeHandle(ref, () => ({
    apply,
    focus: () => view.current?.focus(),
    selectionRect: () => {
      const v = view.current
      if (!v) return null
      const sel = v.state.selection.main
      const a = v.coordsAtPos(sel.from)
      const b = v.coordsAtPos(sel.to)
      if (!a || !b) return null
      return { left: Math.min(a.left, b.left), right: Math.max(a.right, b.right), top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom) }
    },
    selectionContext: () => {
      const v = view.current
      if (!v) return { from: 0, to: 0, text: '', before: '', after: '' }
      const { from, to } = v.state.selection.main
      const doc = v.state.doc
      return { from, to, text: doc.sliceString(from, to), before: doc.sliceString(Math.max(0, from - 600), from), after: doc.sliceString(to, Math.min(doc.length, to + 600)) }
    },
    propose: proposal => {
      const v = view.current
      if (!v || overlapsProposal(v.state.field(proposalField), proposal.from, proposal.to)) return false
      addProposalTo(v, proposal)
      return true
    },
    pendingProposals: () => view.current?.state.field(proposalField) ?? [],
    restoreProposals: list => (view.current ? restoreProposalsIn(view.current, list) : []),
    hasProposalAt: (from, to) => !!view.current && overlapsProposal(view.current.state.field(proposalField), from, to),
    acceptProposal: id => !!view.current && acceptProposal(view.current, id),
    discardProposal: id => !!view.current && discardProposal(view.current, id),
    moveToProposal: direction => !!view.current && moveToProposal(view.current, direction),
    setThreads: list => view.current?.dispatch({ effects: setThreadsEffect.of(list) }),
    threadRanges: () => view.current?.state.field(threadField).list ?? [],
    setActiveThread: id => view.current?.dispatch({ effects: setActiveThreadEffect.of(id) }),
    revealRange: (from, to) => {
      const v = view.current
      if (!v) return
      v.dispatch({ selection: { anchor: Math.min(from, v.state.doc.length) }, effects: EditorView.scrollIntoView(Math.min(to, v.state.doc.length), { y: 'center' }) })
    },
    select: (from, to) => view.current?.dispatch({ selection: { anchor: from, head: to } }),
    docText: () => view.current?.state.doc.toString() ?? '',
    authorshipSpans: () => view.current?.state.field(authorshipField).spans ?? [],
    setAuthorshipSpans: spans => view.current?.dispatch({ effects: setAuthorshipEffect.of(spans) }),
    setShowAuthorship: show => view.current?.dispatch({ effects: showAuthorshipEffect.of(show) }),
    proposalRect: id => {
      const frames = view.current?.dom.querySelectorAll<HTMLElement>(`[data-proposal="${CSS.escape(id)}"]`)
      if (!frames || frames.length === 0) return null
      // A frame that wraps has one box per line; the card goes under the last one
      const rects = frames[frames.length - 1]!.getClientRects()
      return rects.length ? rects[rects.length - 1]! : frames[frames.length - 1]!.getBoundingClientRect()
    },
  }), [apply])

  // One view per document
  React.useEffect(() => {
    if (!host.current) return
    const formatKeys = keymap.of([
      { key: 'Mod-b', run: () => (apply((t, s) => toggleInlineMark(t, s, 'bold')), true) },
      { key: 'Mod-i', run: () => (apply((t, s) => toggleInlineMark(t, s, 'italic')), true) },
      { key: 'Mod-Shift-x', run: () => (apply((t, s) => toggleInlineMark(t, s, 'strikethrough')), true) },
      { key: 'Mod-e', run: () => (apply((t, s) => toggleInlineMark(t, s, 'code')), true) },
      { key: 'Mod-k', run: () => (apply(insertLink), true) },
    ])
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        // Start under the front matter, which shows folded as a chip
        selection: { anchor: Math.min(value.length, (findFrontMatter(value)?.to ?? -1) + 1) },
        extensions: [
          history(),
          drawSelection(),
          // Tab is left alone so it still moves focus out of the editor
          keymap.of([...defaultKeymap, ...historyKeymap]),
          formatKeys,
          atMenu(() => atContextRef.current ?? null),
          authorship(),
          threads({
            onPin: id => threadConfigRef.current?.onPin(id),
            pinLabel: n => threadConfigRef.current?.pinLabel(n) ?? `Comment ${n}`,
          }),
          proposals({
            strings: {
              position: (i, n) => proposalConfigRef.current?.strings.position(i, n) ?? `Proposal ${i} of ${n}`,
              get accept() { return proposalConfigRef.current?.strings.accept ?? 'Accept' },
              get discard() { return proposalConfigRef.current?.strings.discard ?? 'Discard' },
              announce: (i, n, l, t) => proposalConfigRef.current?.strings.announce(i, n, l, t) ?? `Proposal ${i} of ${n} from ${l}: ${t}`,
              get accepted() { return proposalConfigRef.current?.strings.accepted ?? 'Accepted' },
              get discarded() { return proposalConfigRef.current?.strings.discarded ?? 'Discarded' },
            },
            announce: text => proposalConfigRef.current?.announce(text),
          }),
          markdown(),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': label, 'aria-multiline': 'true', spellcheck: 'true', autocapitalize: 'sentences' }),
          writingTheme,
          writingHighlight,
          frontMatter,
          frontMatterChip(),
          focusSlot.current.of(focus ? focusMode : []),
          typewriterSlot.current.of(typewriter ? typewriterScrolling : []),
          monospaceSlot.current.of(monospace ? monospaceText : []),
          EditorView.updateListener.of(update => {
            if (update.docChanged && !update.transactions.some(tr => tr.annotation(outsideChange))) {
              onChangeRef.current(update.state.doc.toString())
            }
            const spansBefore = update.startState.field(authorshipField).spans
            const spansAfter = update.state.field(authorshipField).spans
            if (spansBefore !== spansAfter) onAuthorshipRef.current?.(spansAfter)
            if (update.docChanged && update.state.field(threadField).list.length > 0) {
              onThreadsMovedRef.current?.(update.state.field(threadField).list)
            }
            if (update.startState.field(proposalField) !== update.state.field(proposalField)) {
              onProposalsRef.current?.(update.state.field(proposalField))
            }
            if (update.selectionSet || update.focusChanged || update.docChanged) {
              const sel = update.state.selection.main
              onSelectionRef.current?.({ from: sel.from, to: sel.to }, update.view.hasFocus)
            }
          }),
        ],
      }),
    })
    view.current = v
    return () => {
      v.destroy()
      view.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recreated per document only
  }, [docKey])

  // An outside change to the file, reloaded: replace the text, keep the cursor where it can stay
  React.useEffect(() => {
    const v = view.current
    if (!v) return
    const current = v.state.doc.toString()
    if (current === value) return
    const head = Math.min(v.state.selection.main.head, value.length)
    v.dispatch({ changes: { from: 0, to: current.length, insert: value }, selection: { anchor: head }, annotations: outsideChange.of(true) })
  }, [value])

  React.useEffect(() => {
    view.current?.dispatch({ effects: focusSlot.current.reconfigure(focus ? focusMode : []) })
  }, [focus])

  React.useEffect(() => {
    const v = view.current
    if (!v) return
    v.dispatch({ effects: typewriterSlot.current.reconfigure(typewriter ? typewriterScrolling : []) })
    // Turning it on centres the line I'm on straight away
    if (typewriter && v.hasFocus) v.dispatch({ effects: EditorView.scrollIntoView(v.state.selection.main.head, { y: 'center' }) })
  }, [typewriter])

  React.useEffect(() => {
    view.current?.dispatch({ effects: monospaceSlot.current.reconfigure(monospace ? monospaceText : []) })
  }, [monospace])

  return <div ref={host} className={className} data-writing-editor="" />
})
