/**
 * Authorship in the writing column (writing-focus.md, "Authorship"): every character remembers
 * whether I typed it or accepted it from the writing helper.
 *
 * - Accepting a proposal (a transaction with the `input.proposal` user event, proposals.ts) adds
 *   the inserted text as a helper span.
 * - Anything else I insert is mine, even inside a helper span, which splits around it.
 * - Deleting helper text removes it from the span; spans follow every edit around them.
 *
 * With the display on, helper text is set in a lighter weight with a dotted underline: two cues,
 * never colour alone. The spans are saved in the draft's sidecar (Margin.tsx), never in the file.
 */

import { StateEffect, StateField, type ChangeDesc, type Extension, type Transaction } from '@codemirror/state'
import { Decoration, EditorView } from '@codemirror/view'

export interface Span {
  from: number
  to: number
}

export const setAuthorship = StateEffect.define<Span[]>()
export const showAuthorship = StateEffect.define<boolean>()

/** Merges touching or overlapping spans and drops empty ones */
export function normalizeSpans(spans: Span[]): Span[] {
  const sorted = spans.filter(s => s.to > s.from).sort((a, b) => a.from - b.from)
  const out: Span[] = []
  for (const s of sorted) {
    const last = out[out.length - 1]
    if (last && s.from <= last.to) last.to = Math.max(last.to, s.to)
    else out.push({ ...s })
  }
  return out
}

/** Takes a range out of the spans (text I wrote, inside or next to helper text) */
export function subtractRange(spans: Span[], from: number, to: number): Span[] {
  if (to <= from) return spans
  return spans.flatMap(s => {
    if (to <= s.from || from >= s.to) return [s]
    const parts: Span[] = []
    if (s.from < from) parts.push({ from: s.from, to: from })
    if (to < s.to) parts.push({ from: to, to: s.to })
    return parts
  })
}

/** Where the spans are after a change, with what it inserted marked as the helper's or mine */
export function mapSpans(spans: Span[], changes: ChangeDesc, inserted: Span[], fromHelper: boolean): Span[] {
  // Inclusive mapping, so text typed inside a span lands in it and is then taken out below
  let mapped = spans.map(s => ({ from: changes.mapPos(s.from, -1), to: changes.mapPos(s.to, 1) }))
  for (const r of inserted) mapped = subtractRange(mapped, r.from, r.to)
  if (fromHelper) mapped = mapped.concat(inserted)
  return normalizeSpans(mapped)
}

function insertedRanges(tr: Transaction): Span[] {
  const out: Span[] = []
  tr.changes.iterChanges((_fromA, _toA, fromB, toB) => { if (toB > fromB) out.push({ from: fromB, to: toB }) })
  return out
}

export const authorshipField = StateField.define<{ spans: Span[]; show: boolean }>({
  create: () => ({ spans: [], show: false }),
  update(value, tr) {
    let spans = value.spans
    if (tr.docChanged) spans = mapSpans(spans, tr.changes, insertedRanges(tr), tr.isUserEvent('input.proposal'))
    let show = value.show
    for (const e of tr.effects) {
      if (e.is(setAuthorship)) spans = normalizeSpans(e.value)
      if (e.is(showAuthorship)) show = e.value
    }
    return spans === value.spans && show === value.show ? value : { spans, show }
  },
})

const helperMark = Decoration.mark({ class: 'cm-writing-helper' })

const authorshipDecorations = EditorView.decorations.compute([authorshipField], state => {
  const { spans, show } = state.field(authorshipField)
  if (!show || spans.length === 0) return Decoration.none
  return Decoration.set(spans.map(s => helperMark.range(s.from, s.to)), true)
})

export function authorship(): Extension {
  return [authorshipField, authorshipDecorations]
}
