/**
 * The front matter chip: the `---` block at the top of a draft folds into one quiet line
 * ("Front matter · id, tags") while I'm writing, and opens as the raw lines when I go into it.
 *
 * Why: the block is metadata the Writing view and other tools read (the draft id that ties the Margin's
 * sidecar to the file, maybe tags or a date). Shown raw it reads as the first lines of the
 * draft; hidden completely, I'd never know it was there or be able to fix it.
 *
 * How it opens:
 * - clicking the chip, which puts the cursor at the end of the last field;
 * - the Up arrow from the first line under it (the keyboard way in);
 * - any selection that lands inside the block (find, undo).
 * It folds again as soon as the cursor leaves. The file is never changed by any of this.
 *
 * A cursor can't sit before a folded block: typing there would go in front of the opening
 * `---` and break the block, so a collapsed cursor at the very start moves to the first line
 * after it (opening a draft, Cmd-Up).
 *
 * Block decorations have to come from a state field (a view plugin can't provide them), which
 * is why this isn't part of the `frontMatter` line styling in editor-theme.ts. That plugin still
 * styles the lines while the block is open.
 */

import { EditorSelection, EditorState, Prec, StateField, type Extension, type Text } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, keymap, type DecorationSet } from '@codemirror/view'
import i18n from 'i18next'
import { glyphSvg } from '@craft-agent/ui/glyph'

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?=\r?\n|$)/
/** Only the start of the file is read: front matter longer than this isn't front matter */
const SCAN_CHARS = 4000

export interface FrontMatterBlock {
  /** Always 0 */
  from: number
  /** The end of the closing `---` line (before its line break) */
  to: number
  /** The end of the last line inside the block, where a click puts the cursor */
  lastField: number
  /** The field names, in order ("id", "tags") */
  keys: string[]
}

/** The block at the top of the text, or null */
export function findFrontMatter(doc: Text | string): FrontMatterBlock | null {
  const head = typeof doc === 'string' ? doc.slice(0, SCAN_CHARS) : doc.sliceString(0, Math.min(doc.length, SCAN_CHARS))
  const match = FRONT_MATTER.exec(head)
  if (!match) return null
  const body = match[1] ?? ''
  const keys = body.split(/\r?\n/).map(line => /^([A-Za-z0-9_][\w-]*)\s*:/.exec(line)?.[1]).filter((k): k is string => !!k)
  const to = match[0].length
  // The body starts after "---\n" (or "---\r\n"); its last line ends where the body does
  const bodyStart = match[0].indexOf('\n') + 1
  return { from: 0, to, lastField: bodyStart + body.length, keys }
}

/** Whether the block is open: the cursor (head) is inside it, past its very start */
export function isOpen(state: EditorState, block: FrontMatterBlock): boolean {
  const head = state.selection.main.head
  return head > block.from && head <= block.to
}

class ChipWidget extends WidgetType {
  constructor(readonly keys: readonly string[], readonly lastField: number) {
    super()
  }

  eq(other: ChipWidget) {
    return other.lastField === this.lastField && other.keys.join() === this.keys.join()
  }

  toDOM(view: EditorView): HTMLElement {
    const row = document.createElement('div')
    row.className = 'cm-writing-fm-row'
    const chip = document.createElement('button')
    chip.type = 'button'
    chip.className = 'cm-writing-fm-chip'
    const fields = this.keys.join(', ')
    const title = i18n.t('writing.frontMatter.chip')
    chip.innerHTML = glyphSvg('tag', 12)
    const words = document.createElement('span')
    words.textContent = fields ? `${title} · ${fields}` : title
    chip.append(words)
    chip.setAttribute('aria-label', fields ? i18n.t('writing.frontMatter.label', { fields }) : title)
    chip.title = i18n.t('writing.frontMatter.hint')
    // mousedown, not click: the editor would otherwise move the cursor first
    chip.addEventListener('mousedown', event => {
      event.preventDefault()
      view.dispatch({ selection: EditorSelection.cursor(this.lastField), scrollIntoView: true })
      view.focus()
    })
    row.append(chip)
    return row
  }

  ignoreEvent() {
    return true
  }
}

function decorations(state: EditorState): DecorationSet {
  const block = findFrontMatter(state.doc)
  if (!block || isOpen(state, block)) return Decoration.none
  return Decoration.set(Decoration.replace({ widget: new ChipWidget(block.keys, block.lastField), block: true }).range(block.from, block.to))
}

const chipField = StateField.define<DecorationSet>({
  create: decorations,
  update(value, tr) {
    return tr.docChanged || tr.selection ? decorations(tr.state) : value
  },
  provide: field => EditorView.decorations.from(field),
})

/** A collapsed cursor at the very start of a folded block goes to the line after it */
const keepCursorOut = EditorState.transactionFilter.of(tr => {
  if (!tr.selection) return tr
  const sel = tr.newSelection.main
  if (!sel.empty || sel.head !== 0) return tr
  const block = findFrontMatter(tr.newDoc)
  if (!block) return tr
  const after = Math.min(tr.newDoc.length, block.to + 1)
  return [tr, { selection: EditorSelection.cursor(after), sequential: true }]
})

/** Up from the first line under the folded block opens it, at the end of its last field */
const openFromBelow = Prec.high(keymap.of([{
  key: 'ArrowUp',
  run: view => {
    const { state } = view
    const sel = state.selection.main
    const block = findFrontMatter(state.doc)
    if (!sel.empty || !block || isOpen(state, block)) return false
    if (state.doc.lineAt(sel.head).number !== state.doc.lineAt(block.to).number + 1) return false
    view.dispatch({ selection: EditorSelection.cursor(block.lastField), scrollIntoView: true })
    return true
  },
}]))

export function frontMatterChip(): Extension {
  return [chipField, keepCursorOut, openFromBelow]
}
