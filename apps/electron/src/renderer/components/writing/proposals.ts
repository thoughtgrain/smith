/**
 * Proposals in the writing column: what a quick action (and later the Margin) suggests, shown
 * in the text without becoming the text. The rule from the Writing plan holds: the AI proposes, I
 * dispose. Nothing a model writes lands in the file until I accept it.
 *
 * - The text a proposal would replace stays in place, struck through in tertiary text (the
 *   strike carries the meaning, not the colour).
 * - The new text follows in a mark-blue frame with a tab label ("Proposal 1 of 2 · Shorten"; the
 *   model's name is its tooltip). Accept and Discard are on a card under the proposal the keys act on
 *   (ProposalCard.tsx), not in the text.
 * - ⌘↩ accepts the proposal the cursor is in or next to, ⌘⌫ discards it, ⌥⌘↓ / ⌥⌘↑ move between
 *   them. Each move is announced through `announce` (a polite live region in the page).
 * - A proposal follows the edits around it. If I edit the text it would replace, it's dropped:
 *   it was a suggestion for words that aren't there any more.
 *
 * Proposals are editor state for now; they move into the draft's sidecar with the Margin
 * (view plan, step 5, decision 2).
 */

import { Facet, Prec, StateEffect, StateField, type ChangeDesc, type EditorState, type Extension } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, keymap, type DecorationSet } from '@codemirror/view'

export interface Proposal {
  id: string
  /** The range it replaces; equal for an insertion (a summary, a new title) */
  from: number
  to: number
  /** The proposed text */
  text: string
  /** What made it, for the tab label ("Shorten") */
  label: string
  /** The model that wrote it */
  model: string
}

export interface ProposalStrings {
  /** "Proposal {{index}} of {{count}}" */
  position(index: number, count: number): string
  accept: string
  discard: string
  /** Read out when the cursor reaches a proposal */
  announce(index: number, count: number, label: string, text: string): string
  accepted: string
  discarded: string
}

export interface ProposalConfig {
  strings: ProposalStrings
  /** Sends text to the page's polite live region */
  announce(text: string): void
}

export const proposalConfig = Facet.define<ProposalConfig, ProposalConfig | null>({
  combine: values => values[0] ?? null,
})

export const addProposal = StateEffect.define<Proposal>()
export const removeProposal = StateEffect.define<string>()

/**
 * Where a proposal sits after a change, or null when the change touched the text it replaces
 * (strictly inside it; typing right before or after it is fine).
 */
export function mapProposal(p: Proposal, changes: ChangeDesc): Proposal | null {
  let touched = false
  changes.iterChangedRanges((fromA, toA) => {
    if (p.from === p.to) {
      if (fromA < p.from && toA > p.from) touched = true
    } else if (fromA < p.to && toA > p.from) {
      touched = true
    }
  })
  if (touched) return null
  const from = changes.mapPos(p.from, 1)
  const to = p.from === p.to ? from : changes.mapPos(p.to, -1)
  return { ...p, from, to: Math.max(from, to) }
}

/** The proposal a command acts on: the one the cursor is in, else the next one, else the last */
export function pickProposal(list: readonly Proposal[], head: number): Proposal | null {
  if (list.length === 0) return null
  const sorted = [...list].sort((a, b) => a.from - b.from)
  return sorted.find(p => head >= p.from && head <= p.to)
    ?? sorted.find(p => p.from >= head)
    ?? sorted[sorted.length - 1]!
}

/** Two proposals can't cover the same text */
export function overlapsProposal(list: readonly Proposal[], from: number, to: number): boolean {
  return list.some(p => (from < p.to && to > p.from) || (from === to && from > p.from && from < p.to) || (p.from === p.to && p.from > from && p.from < to))
}

export const proposalField = StateField.define<Proposal[]>({
  create: () => [],
  update(list, tr) {
    let next = tr.docChanged
      ? list.map(p => mapProposal(p, tr.changes)).filter((p): p is Proposal => p !== null)
      : list
    for (const effect of tr.effects) {
      if (effect.is(addProposal)) next = [...next, effect.value].sort((a, b) => a.from - b.from)
      else if (effect.is(removeProposal)) next = next.filter(p => p.id !== effect.value)
    }
    return next
  },
})

class ProposalWidget extends WidgetType {
  constructor(readonly proposal: Proposal, readonly index: number, readonly count: number) {
    super()
  }

  eq(other: ProposalWidget) {
    return other.proposal.id === this.proposal.id && other.proposal.text === this.proposal.text && other.index === this.index && other.count === this.count
  }

  toDOM(view: EditorView): HTMLElement {
    const config = view.state.facet(proposalConfig)
    const s = config?.strings
    const wrap = document.createElement('span')
    wrap.className = 'cm-writing-proposal'
    wrap.dataset.proposal = this.proposal.id
    wrap.setAttribute('role', 'group')
    const position = s ? s.position(this.index + 1, this.count) : `${this.index + 1}/${this.count}`
    wrap.setAttribute('aria-label', `${position}, ${this.proposal.label}`)

    const tab = document.createElement('span')
    tab.className = 'cm-writing-proposal-tab'
    tab.textContent = [position, this.proposal.label].filter(Boolean).join(' · ')
    if (this.proposal.model) tab.title = this.proposal.model

    const text = document.createElement('span')
    text.className = 'cm-writing-proposal-text'
    text.textContent = this.proposal.text

    wrap.append(tab, text)
    return wrap
  }

  ignoreEvent() {
    return true
  }
}

function decorations(state: EditorState): DecorationSet {
  const list = state.field(proposalField)
  const ranges = []
  for (let i = 0; i < list.length; i++) {
    const p = list[i]!
    if (p.to > p.from) ranges.push(Decoration.mark({ class: 'cm-writing-struck', attributes: { 'data-proposal-old': p.id } }).range(p.from, p.to))
    ranges.push(Decoration.widget({ widget: new ProposalWidget(p, i, list.length), side: 1 }).range(p.to))
  }
  return Decoration.set(ranges, true)
}

const proposalDecorations = EditorView.decorations.compute([proposalField], decorations)

function announce(view: EditorView, text: string) {
  view.state.facet(proposalConfig)?.announce(text)
}

/** The proposal the keys act on now (the card shows this one) */
export function activeProposal(state: EditorState): Proposal | null {
  return pickProposal(state.field(proposalField), state.selection.main.head)
}

export function acceptProposal(view: EditorView, id?: string): boolean {
  const list = view.state.field(proposalField)
  const p = id ? list.find(x => x.id === id) : pickProposal(list, view.state.selection.main.head)
  if (!p) return false
  view.dispatch({
    changes: { from: p.from, to: p.to, insert: p.text },
    effects: removeProposal.of(p.id),
    selection: { anchor: p.from + p.text.length },
    userEvent: 'input.proposal',
    scrollIntoView: true,
  })
  const s = view.state.facet(proposalConfig)?.strings
  if (s) announce(view, s.accepted)
  view.focus()
  return true
}

export function discardProposal(view: EditorView, id?: string): boolean {
  const list = view.state.field(proposalField)
  const p = id ? list.find(x => x.id === id) : pickProposal(list, view.state.selection.main.head)
  if (!p) return false
  view.dispatch({ effects: removeProposal.of(p.id), userEvent: 'proposal.discard' })
  const s = view.state.facet(proposalConfig)?.strings
  if (s) announce(view, s.discarded)
  view.focus()
  return true
}

export function moveToProposal(view: EditorView, direction: 1 | -1): boolean {
  const list = view.state.field(proposalField)
  if (list.length === 0) return false
  const head = view.state.selection.main.head
  const target = direction > 0
    ? list.find(p => p.from > head) ?? list[0]!
    : [...list].reverse().find(p => p.to < head) ?? list[list.length - 1]!
  view.dispatch({ selection: { anchor: target.from }, scrollIntoView: true })
  const s = view.state.facet(proposalConfig)?.strings
  const index = list.indexOf(target)
  if (s) announce(view, s.announce(index + 1, list.length, target.label, target.text))
  return true
}

/** Adds a proposal and reads it out */
/** Puts back proposals saved with the draft: no cursor move and nothing read out, since I didn't just ask for them */
export function restoreProposals(view: EditorView, list: readonly Proposal[]): Proposal[] {
  const placed: Proposal[] = []
  for (const proposal of list) {
    if (proposal.from < 0 || proposal.to > view.state.doc.length || overlapsProposal(view.state.field(proposalField), proposal.from, proposal.to)) continue
    view.dispatch({ effects: addProposal.of(proposal) })
    placed.push(proposal)
  }
  return placed
}

export function propose(view: EditorView, proposal: Proposal): void {
  // The cursor moves to the proposal, so its card shows (the format bar gives way) and the keys act on it
  view.dispatch({ effects: addProposal.of(proposal), selection: { anchor: proposal.to } })
  const list = view.state.field(proposalField)
  const s = view.state.facet(proposalConfig)?.strings
  const index = list.findIndex(p => p.id === proposal.id)
  if (s) announce(view, s.announce(index + 1, list.length, proposal.label, proposal.text))
}

// Above the default keymap, which binds ⌘↩ (new line) and ⌘⌫ (delete to line start); both fall
// through to those when there's no proposal
const proposalKeys = Prec.high(keymap.of([
  { key: 'Mod-Enter', run: view => acceptProposal(view) },
  // Only while there are proposals; otherwise ⌘⌫ keeps its usual meaning
  { key: 'Mod-Backspace', run: view => view.state.field(proposalField).length > 0 && discardProposal(view) },
  { key: 'Mod-Alt-ArrowDown', run: view => moveToProposal(view, 1) },
  { key: 'Mod-Alt-ArrowUp', run: view => moveToProposal(view, -1) },
]))

/** The extension: state, decorations and keys. `config` gives the words and the live region. */
export function proposals(config: ProposalConfig): Extension {
  return [proposalConfig.of(config), proposalField, proposalDecorations, proposalKeys]
}
