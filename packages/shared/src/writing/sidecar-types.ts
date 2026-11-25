/**
 * The Margin's data, browser-safe: what a draft's sidecar holds and how anchors find their
 * place again. The Node read/write is sidecar.ts.
 */

/** A passage in a draft: where it was, what it said, and a little text either side */
export interface Anchor {
  from: number
  to: number
  text: string
  before: string
  after: string
}

export interface MarginMessage {
  id: string
  role: 'me' | 'model'
  text: string
  at: number
  /** The model that wrote it */
  model?: string
  /** A request answered with a proposal: the proposal's id while it's in the text */
  proposalId?: string
  /** The proposed text, kept with the message so it can be shown in the text again later */
  proposal?: string
  /** What the proposal changed, in a sentence */
  note?: string
  /** Settled: accepted or discarded */
  settled?: 'accepted' | 'discarded'
}

export interface MarginThread {
  id: string
  anchor: Anchor
  messages: MarginMessage[]
  createdAt: number
  resolved?: boolean
  /** The passage couldn't be found again after an edit elsewhere */
  lost?: boolean
}

/** A proposal kept between sessions; `anchor` is the text it would replace (empty for an insertion) */
export interface StoredProposal {
  id: string
  text: string
  label: string
  model: string
  threadId?: string
  anchor: Anchor
}

export interface MarginSidecar {
  version: 1
  threads: MarginThread[]
  proposals: StoredProposal[]
}

/** How much text either side an anchor keeps */
export const ANCHOR_CONTEXT = 40

export function anchorFor(doc: string, from: number, to: number): Anchor {
  return {
    from,
    to,
    text: doc.slice(from, to),
    before: doc.slice(Math.max(0, from - ANCHOR_CONTEXT), from),
    after: doc.slice(to, to + ANCHOR_CONTEXT),
  }
}

function commonSuffix(a: string, b: string): number {
  let n = 0
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++
  return n
}

function commonPrefix(a: string, b: string): number {
  let n = 0
  while (n < a.length && n < b.length && a[n] === b[n]) n++
  return n
}

/**
 * Where an anchor is in the text now: the same place if the passage is still there, else the
 * occurrence whose surroundings match best (nearest to the old place on a tie), else null.
 * An insertion point (empty passage) is found by the text either side of it.
 */
export function reanchor(doc: string, anchor: Anchor): Anchor | null {
  if (anchor.text && doc.slice(anchor.from, anchor.to) === anchor.text) return anchorFor(doc, anchor.from, anchor.to)
  const candidates: number[] = []
  if (anchor.text) {
    for (let i = doc.indexOf(anchor.text); i >= 0; i = doc.indexOf(anchor.text, i + 1)) candidates.push(i)
  } else {
    const joint = anchor.before + anchor.after
    if (!joint) return null
    for (let i = doc.indexOf(joint); i >= 0; i = doc.indexOf(joint, i + 1)) candidates.push(i + anchor.before.length)
  }
  if (candidates.length === 0) return null
  let best = candidates[0]!
  let bestScore = -1
  for (const at of candidates) {
    const end = at + anchor.text.length
    const score = commonSuffix(doc.slice(Math.max(0, at - ANCHOR_CONTEXT), at), anchor.before) + commonPrefix(doc.slice(end, end + ANCHOR_CONTEXT), anchor.after)
    if (score > bestScore || (score === bestScore && Math.abs(at - anchor.from) < Math.abs(best - anchor.from))) {
      best = at
      bestScore = score
    }
  }
  return anchorFor(doc, best, best + anchor.text.length)
}

/** Checks every thread and proposal against the text: moved ones follow, lost threads are marked, lost proposals go */
export function reanchorSidecar(doc: string, sidecar: MarginSidecar): MarginSidecar {
  return {
    version: 1,
    threads: sidecar.threads.map(t => {
      const a = reanchor(doc, t.anchor)
      return a ? { ...t, anchor: a, lost: undefined } : { ...t, lost: true }
    }),
    proposals: sidecar.proposals.flatMap(p => {
      const a = reanchor(doc, p.anchor)
      return a ? [{ ...p, anchor: a }] : []
    }),
  }
}
