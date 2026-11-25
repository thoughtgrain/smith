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
import { writingTheme, writingHighlight, focusMode } from './editor-theme'
import { toggleInlineMark, insertLink, type FormatEdit, type Selection } from './markdown-format'
import { atMenu, type AtMenuContext } from './at-menu'

/** Marks the reload of an outside change, so it isn't reported back as an edit */
const outsideChange = Annotation.define<boolean>()

export interface WritingEditorHandle {
  /** Applies a formatting edit as one undoable step and keeps focus in the text */
  apply(make: (text: string, sel: Selection) => FormatEdit): void
  focus(): void
  /** Screen rectangle of the selection, for placing the format bar */
  selectionRect(): { left: number; right: number; top: number; bottom: number } | null
}

export interface WritingEditorProps {
  docKey: string
  /** The document text. Changing it replaces the editor's text (an outside change, reloaded). */
  value: string
  onChange(text: string): void
  /** Called with the selection whenever it changes (empty when only a cursor) */
  onSelection?(sel: Selection, hasFocus: boolean): void
  focus?: boolean
  label: string
  className?: string
  /** What the @ menu offers (dates and drafts); without it, `@` is just a character */
  atContext?: AtMenuContext | null
}

export const WritingEditor = React.forwardRef<WritingEditorHandle, WritingEditorProps>(function WritingEditor(
  { docKey, value, onChange, onSelection, focus = false, label, className, atContext },
  ref,
) {
  const host = React.useRef<HTMLDivElement>(null)
  const view = React.useRef<EditorView | null>(null)
  const focusSlot = React.useRef(new Compartment())
  const onChangeRef = React.useRef(onChange)
  const onSelectionRef = React.useRef(onSelection)
  const atContextRef = React.useRef(atContext)
  onChangeRef.current = onChange
  onSelectionRef.current = onSelection
  atContextRef.current = atContext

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
        extensions: [
          history(),
          drawSelection(),
          // Tab is left alone so it still moves focus out of the editor
          keymap.of([...defaultKeymap, ...historyKeymap]),
          formatKeys,
          atMenu(() => atContextRef.current ?? null),
          markdown(),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': label, 'aria-multiline': 'true', spellcheck: 'true', autocapitalize: 'sentences' }),
          writingTheme,
          writingHighlight,
          focusSlot.current.of(focus ? focusMode : []),
          EditorView.updateListener.of(update => {
            if (update.docChanged && !update.transactions.some(tr => tr.annotation(outsideChange))) {
              onChangeRef.current(update.state.doc.toString())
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

  return <div ref={host} className={className} data-newt-editor="" />
})
