/**
 * The writing column's look, from the Writing design (docs/writing-focus.md, "Combined design"):
 * SF Pro Text 17 px at 1.65, a 64-character measure, Markdown marks kept visible in SF Mono at
 * secondary text. Colours are Craft's theme roles, which are solved for contrast in every
 * theme and mode, so the column passes 4.5:1 wherever it's drawn.
 *
 * Focus mode dims everything outside the paragraph being written to tertiary text (still
 * ≥ 4.5:1, so it's de-emphasised, never unreadable) instead of lowering opacity.
 */

import { EditorView, Decoration, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorState, RangeSetBuilder, type Extension } from '@codemirror/state'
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
  '.cm-writing-dim, .cm-writing-dim *': { color: 'var(--text-tertiary) !important' },
  // Proposals (proposals.ts): the old text struck through, the new text framed in mark blue with
  // a tab label. Strike, frame and label carry the meaning, never colour alone.
  '.cm-writing-struck': { textDecoration: 'line-through', textDecorationThickness: '1.5px', color: 'var(--text-tertiary)' },
  '.cm-writing-proposal': {
    boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone',
    background: 'color-mix(in srgb, var(--mark-raw) 9%, transparent)',
    boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--mark-raw) 55%, transparent)',
    borderRadius: '5px', padding: '2px 4px', margin: '0 2px',
  },
  '.cm-writing-proposal-tab': {
    display: 'inline-block', marginRight: '6px', padding: '0 6px', borderRadius: '4px',
    fontFamily: PROSE, fontSize: '11px', fontWeight: '600', lineHeight: '18px', verticalAlign: '2px',
    color: 'var(--mark-text)', background: 'color-mix(in srgb, var(--mark-raw) 16%, transparent)',
  },
  '.cm-writing-proposal-text': { color: 'var(--text)', whiteSpace: 'pre-wrap' },

  // Front matter: quiet, monospaced, never read as a heading (Markdown would make `id: …` over
  // its closing `---` a level-two heading)
  // The folded front matter (front-matter.ts): a quiet chip, outlined so it reads as a control
  // (--border-control, 3:1) and not as text, with the words in tertiary text (AA on every preset)
  '.cm-writing-fm-row': { padding: '2px 0 10px' },
  '.cm-writing-fm-chip': {
    display: 'inline-flex', alignItems: 'center', gap: '6px', maxWidth: '100%',
    padding: '2px 8px', borderRadius: '6px', border: '1px solid var(--border-control)',
    background: 'transparent', color: 'var(--text-tertiary)', cursor: 'pointer',
    fontFamily: PROSE, fontSize: '12px', lineHeight: '18px',
  },
  '.cm-writing-fm-chip > span': { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  '.cm-writing-fm-chip:hover': { color: 'var(--text-secondary)', borderColor: 'var(--text-tertiary)' },
  '.cm-writing-fm-chip:focus-visible': { outline: '2px solid var(--focus-ring, var(--accent))', outlineOffset: '2px' },
  '.cm-writing-frontmatter, .cm-writing-frontmatter *': {
    fontFamily: `${MONO} !important`, fontSize: '13px !important', fontWeight: '400 !important',
    fontStyle: 'normal !important', lineHeight: '1.5 !important', color: 'var(--text-tertiary) !important', textDecoration: 'none !important',
  },

  // Authorship (authorship.ts): the helper's text in a lighter weight with a dotted underline,
  // never told apart by colour
  '.cm-writing-helper': {
    fontWeight: '300', textDecoration: 'underline dotted', textDecorationThickness: '1.5px',
    textDecorationColor: 'var(--text-tertiary)', textUnderlineOffset: '5px',
  },

  // Margin passages (threads.ts): a dotted mark-blue underline and a numbered pin
  '.cm-writing-anchor': {
    textDecoration: 'underline dotted', textDecorationColor: 'var(--mark-text)', textDecorationThickness: '2px', textUnderlineOffset: '4px',
  },
  '.cm-writing-anchor-active': { background: 'color-mix(in srgb, var(--mark-raw) 12%, transparent)', borderRadius: '3px' },
  '.cm-writing-pin': {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', verticalAlign: '0.35em',
    minWidth: '16px', height: '16px', padding: '0 4px', margin: '0 2px', borderRadius: '8px', border: 'none', cursor: 'pointer',
    font: `700 10px/16px ${PROSE}`, color: 'var(--mark-text)',
    background: 'color-mix(in srgb, var(--mark-raw) 14%, transparent)',
    boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--mark-raw) 50%, transparent)',
  },
  '.cm-writing-pin-active': { background: 'var(--mark-text)', color: 'var(--surface-paper)', boxShadow: 'none' },
  '.cm-writing-pin:focus-visible': { outline: '2px solid var(--focus-ring)', outlineOffset: '1px' },

  // The @ menu: a popover (popover-styled supplies the surface, glass where it's on)
  // CodeMirror's own tooltip colours win over .popover-styled on specificity, so the surface is
  // set here: the popover fill, or the glass fill in a glass window (base.css sets the variable)
  '.cm-tooltip.writing-at-menu': {
    border: 'none', fontFamily: PROSE, fontSize: '13px', padding: '4px', minWidth: '260px',
    background: 'var(--writing-menu-fill, var(--surface-floating))', color: 'var(--text)',
  },
  '.cm-tooltip.writing-at-menu > ul': { fontFamily: PROSE, maxHeight: '18em' },
  '.cm-tooltip.writing-at-menu > ul > completion-section': {
    display: 'block', padding: '6px 8px 2px', border: 'none',
    fontSize: '11px', fontWeight: '600', color: 'var(--text-tertiary)',
    // CodeMirror dims section names to 0.7, which takes tertiary text under 4.5:1
    opacity: '1',
  },
  '.cm-tooltip.writing-at-menu > ul > li.writing-at-option': {
    display: 'flex', alignItems: 'baseline', gap: '8px', padding: '5px 8px', borderRadius: '6px', color: 'var(--text)',
  },
  // Selected: a fill and a full outline (the focus-ring role, ≥ 3:1 on every surface), not colour alone
  '.cm-tooltip.writing-at-menu > ul > li[aria-selected]': {
    background: 'var(--fill-selected)', color: 'var(--text)', boxShadow: 'inset 0 0 0 1.5px var(--focus-ring)',
  },
  '.cm-tooltip.writing-at-menu .cm-completionDetail': { marginLeft: 'auto', fontStyle: 'normal', color: 'var(--text-tertiary)', fontSize: '12px' },
  '.cm-tooltip.writing-at-menu .cm-completionMatchedText': { textDecoration: 'none', fontWeight: '600' },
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

const dim = Decoration.line({ class: 'cm-writing-dim' })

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

const frontMatterLine = Decoration.line({ class: 'cm-writing-frontmatter' })
const FRONT_MATTER = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/

function frontMatterDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  const doc = view.state.doc
  const head = doc.sliceString(0, Math.min(doc.length, 4000))
  const match = FRONT_MATTER.exec(head)
  if (match) {
    const end = doc.lineAt(Math.max(0, match[0].replace(/\r?\n$/, '').length)).number
    for (let n = 1; n <= end; n++) builder.add(doc.line(n).from, doc.line(n).from, frontMatterLine)
  }
  return builder.finish()
}

/** Styles the `---` block at the top as quiet metadata */
export const frontMatter: Extension = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(view: EditorView) {
    this.decorations = frontMatterDecorations(view)
  }
  update(update: ViewUpdate) {
    if (update.docChanged) this.decorations = frontMatterDecorations(update.view)
  }
}, { decorations: v => v.decorations })

/**
 * Typewriter scrolling: the line I'm writing stays in the middle of the window, so my eyes stay
 * in one place and the text moves instead. Only typing, deleting and keyboard moves re-centre;
 * a click or a drag doesn't, since jumping the page under the pointer would lose my place. The
 * bottom padding lets the last line reach the middle too. The scroll is instant, never animated,
 * so Reduce Motion has nothing to skip.
 */
export const typewriter: Extension = [
  EditorState.transactionExtender.of(tr => {
    if (!tr.docChanged && !tr.selection) return null
    if (tr.isUserEvent('select.pointer') || !(tr.isUserEvent('input') || tr.isUserEvent('delete') || tr.isUserEvent('select') || tr.isUserEvent('undo') || tr.isUserEvent('redo'))) return null
    return { effects: EditorView.scrollIntoView(tr.newSelection.main.head, { y: 'center' }) }
  }),
  EditorView.theme({ '.cm-content': { paddingBottom: '50vh' } }),
]

/** Monospace, per draft: the whole text in SF Mono, a size down so the measure stays near 64 */
export const monospace: Extension = EditorView.theme({
  '.cm-content': { fontFamily: MONO, fontSize: '15px' },
})
