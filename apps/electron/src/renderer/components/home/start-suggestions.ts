/**
 * What to offer under "What should we work on?": the things you usually start, learnt from what
 * you've actually made (pure, tested). Nothing is sent anywhere and no model is asked: it's
 * counting, weighted so recent habits count more and the same part of the day counts more.
 *
 * - A chat in a project counts towards "New chat in <project>"
 * - Drafts, drawings and pages count towards "New draft", "New drawing", "New page"
 * Each counts by when it was made, fading by half every two weeks, and half as much again when it
 * was made in the same part of the day as now (morning, afternoon, evening, night).
 * With little history, the defaults fill the rest so the row never jumps around empty.
 */

export type StartKind = 'project' | 'draft' | 'drawing' | 'page'

export interface StartEvent {
  kind: StartKind
  /** A project's id, for kind 'project' */
  project?: string
  at: number
}

export interface StartSuggestion {
  kind: StartKind
  project?: string
  score: number
}

const HALF_LIFE_MS = 14 * 86_400_000
const SAME_PART_BONUS = 1.5
/** Older than this doesn't count at all */
const WINDOW_MS = 90 * 86_400_000

export function dayPartOf(at: number): 0 | 1 | 2 | 3 {
  const h = new Date(at).getHours()
  return h < 5 ? 3 : h < 12 ? 0 : h < 17 ? 1 : h < 22 ? 2 : 3
}

export function rankStarts(events: readonly StartEvent[], now: number, opts: { available: readonly StartKind[]; max?: number }): StartSuggestion[] {
  const max = opts.max ?? 3
  const part = dayPartOf(now)
  const scores = new Map<string, StartSuggestion>()
  for (const e of events) {
    if (!opts.available.includes(e.kind) || (e.kind === 'project' && !e.project)) continue
    const age = now - e.at
    if (age < 0 || age > WINDOW_MS) continue
    const weight = 0.5 ** (age / HALF_LIFE_MS) * (dayPartOf(e.at) === part ? SAME_PART_BONUS : 1)
    const key = e.kind === 'project' ? `project:${e.project}` : e.kind
    const cur = scores.get(key) ?? { kind: e.kind, ...(e.project && e.kind === 'project' ? { project: e.project } : {}), score: 0 }
    cur.score += weight
    scores.set(key, cur)
  }
  const ranked = [...scores.values()].sort((a, b) => b.score - a.score || a.kind.localeCompare(b.kind))
  // At most two projects, so the plain starts don't disappear behind one busy project
  const out: StartSuggestion[] = []
  let projects = 0
  for (const s of ranked) {
    if (out.length >= max) break
    if (s.kind === 'project') { if (projects >= 2) continue; projects++ }
    out.push(s)
  }
  for (const kind of ['draft', 'drawing', 'page'] as const) {
    if (out.length >= max) break
    if (opts.available.includes(kind) && !out.some(s => s.kind === kind)) out.push({ kind, score: 0 })
  }
  return out
}
