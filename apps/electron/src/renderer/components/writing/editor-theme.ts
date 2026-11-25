/**
 * The writing column's look, from the Newt design (docs/writing-focus.md, "Combined design"):
 * SF Pro Text 17 px at 1.65, a 64-character measure, Markdown marks kept visible in SF Mono at
 * secondary text. Colours are Craft's theme roles, which are solved for contrast in every
 * theme and mode, so the column passes 4.5:1 wherever it's drawn.
 *
 * Focus mode dims everything outside the paragraph being written to tertiary text (still
 * ≥ 4.5:1, so it's de-emphasised, never unreadable) instead of lowering opacity.
 */

import { EditorView, Decoration, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { RangeSetBuilder, type Extension } from '@codemirror/state'
import { tags } from '@lezer/highlight'

const PROSE = '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif'
const MONO = 'ui-monospace, "SF Mono", Menlo, monospace'

export const writingTheme: Extension = EditorView.theme({
  '&': {
    height: '100%',
    color: 'var(--text)',
    backgroundColor: 'transparent',
    fontSize: '17px',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: PROSE, lineHeight: '1.65', overflow: 'auto' },
  '.cm-content': {
    maxWidth: '64ch',
    margin: '0 auto',
    padding: '24px 24px 40vh',
    caretColor: 'var(--accent-text)',
  },
  '.cm-line': { padding: '0' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent-text)', borderLeftWidth: '2px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
    backgroundColor: 'var(--selection) !important',
  },
  // Focus mode: the whole line in tertiary text, marks and links included
  '.cm-newt-dim, .cm-newt-dim *': { color: 'var(--text-tertiary) !important' },
  // Proposals (proposals.ts): the old text struck through, the new text framed in mark blue with
  // a tab label. Strike, frame and label carry the meaning, never colour alone.
  '.cm-newt-struck': { textDecoration: 'line-through', textDecorationThickness: '1.5px', color: 'var(--text-tertiary)' },
  '.cm-newt-proposal': {
    boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone',
    background: 'color-mix(in srgb, var(--mark-raw) 9%, transparent)',
    boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--mark-raw) 55%, transparent)',
    borderRadius: '5px', padding: '2px 4px', margin: '0 2px',
  },
  '.cm-newt-proposal-tab': {
    display: 'inline-block', marginRight: '6px', padding: '0 6px', borderRadius: '4px',
    fontFamily: PROSE, fontSize: '11px', fontWeight: '600', lineHeight: '18px', verticalAlign: '2px',
    color: 'var(--mark-text)', background: 'color-mix(in srgb, var(--mark-raw) 16%, transparent)',
  },
  '.cm-newt-proposal-text': { color: 'var(--text)', whiteSpace: 'pre-wrap' },
  '.cm-newt-proposal-actions': { display: 'inline-flex', gap: '4px', marginLeft: '8px', verticalAlign: '1px' },
  '.cm-newt-proposal-actions button': {
    font: `600 12px/20px ${PROSE}`, padding: '0 8px', borderRadius: '5px', border: 'none', cursor: 'pointer',
  },
  '.cm-newt-proposal-accept': { background: 'var(--success-solid)', color: 'var(--on-success)' },
  '.cm-newt-proposal-discard': { background: 'var(--fill-hover)', color: 'var(--text)' },
  '.cm-newt-proposal-actions button:focus-visible': { outline: '2px solid var(--focus-ring)', outlineOffset: '1px' },

  // The @ menu: a popover (popover-styled supplies the surface, glass where it's on)
  // CodeMirror's own tooltip colours win over .popover-styled on specificity, so the surface is
  // set here: the popover fill, or the glass fill in a glass window (base.css sets the variable)
  '.cm-tooltip.newt-at-menu': {
    border: 'none', fontFamily: PROSE, fontSize: '13px', padding: '4px', minWidth: '260px',
    background: 'var(--newt-menu-fill, var(--surface-floating))', color: 'var(--text)',
  },
  '.cm-tooltip.newt-at-menu > ul': { fontFamily: PROSE, maxHeight: '18em' },
  '.cm-tooltip.newt-at-menu > ul > completion-section': {
    display: 'block', padding: '6px 8px 2px', border: 'none',
    fontSize: '11px', fontWeight: '600', color: 'var(--text-tertiary)',
  },
  '.cm-tooltip.newt-at-menu > ul > li.newt-at-option': {
    display: 'flex', alignItems: 'baseline', gap: '8px', padding: '5px 8px', borderRadius: '6px', color: 'var(--text)',
  },
  // Selected: a fill and a full outline (the focus-ring role, ≥ 3:1 on every surface), not colour alone
  '.cm-tooltip.newt-at-menu > ul > li[aria-selected]': {
    background: 'var(--fill-selected)', color: 'var(--text)', boxShadow: 'inset 0 0 0 1.5px var(--focus-ring)',
  },
  '.cm-tooltip.newt-at-menu .cm-completionDetail': { marginLeft: 'auto', fontStyle: 'normal', color: 'var(--text-tertiary)', fontSize: '12px' },
  '.cm-tooltip.newt-at-menu .cm-completionMatchedText': { textDecoration: 'none', fontWeight: '600' },
})

export const writingHighlight: Extension = syntaxHighlighting(HighlightStyle.define([
  // The marks themselves (#, **, _, `, >, -, [](…)): visible, quieter, monospaced
  { tag: tags.processingInstruction, fontFamily: MONO, fontSize: '0.88em', color: 'var(--text-secondary)' },
  { tag: tags.heading1, fontSize: '1.6em', fontWeight: '700', lineHeight: '1.3' },
  { tag: tags.heading2, fontSize: '1.3em', fontWeight: '700', lineHeight: '1.35' },
  { tag: tags.heading3, fontSize: '1.12em', fontWeight: '650' },
  { tag: [tags.heading4, tags.heading5, tags.heading6], fontWeight: '650' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: tags.monospace, fontFamily: MONO, fontSize: '0.9em' },
  // Links are underlined, never told apart by colour alone
  { tag: tags.link, color: 'var(--accent-text)', textDecoration: 'underline' },
  { tag: tags.url, color: 'var(--text-secondary)', fontFamily: MONO, fontSize: '0.88em' },
  { tag: tags.quote, fontStyle: 'italic' },
]))

/** The paragraph around a position: the run of non-blank lines that contains it */
export function paragraphRange(doc: { lines: number; line(n: number): { text: string; from: number; to: number } }, lineNumber: number): { first: number; last: number } {
  const blank = (n: number) => doc.line(n).text.trim() === ''
  if (blank(lineNumber)) return { first: lineNumber, last: lineNumber }
  let first = lineNumber
  while (first > 1 && !blank(first - 1)) first--
  let last = lineNumber
  while (last < doc.lines && !blank(last + 1)) last++
  return { first, last }
}

const dim = Decoration.line({ class: 'cm-newt-dim' })

function focusDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  const doc = view.state.doc
  const head = doc.lineAt(view.state.selection.main.head).number
  const { first, last } = paragraphRange(doc, head)
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = doc.lineAt(pos)
      if (line.number < first || line.number > last) builder.add(line.from, line.from, dim)
      pos = line.to + 1
    }
  }
  return builder.finish()
}

/** Focus mode: everything outside the current paragraph in tertiary text */
export const focusMode: Extension = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(view: EditorView) {
    this.decorations = focusDecorations(view)
  }
  update(update: ViewUpdate) {
    if (update.docChanged || update.selectionSet || update.viewportChanged) this.decorations = focusDecorations(update.view)
  }
}, { decorations: v => v.decorations })
