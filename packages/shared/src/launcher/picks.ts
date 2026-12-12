/**
 * Remembers what I pick for which query, so the things I reach for rise. Counts per item id with
 * the last-picked time; old picks fade with a 30-day half-life, so a project I stopped working on
 * drops back on its own. Ported from Lookout's PickHistory; storage is the caller's (a JSON file in
 * the main process), so this stays pure.
 */

export interface PickEntry {
  weight: number
  /** Epoch ms */
  last: number
}

export type PickTable = Record<string, PickEntry>

const HALF_LIFE_MS = 30 * 24 * 3600 * 1000
const MAX_ENTRIES = 500
const KEEP_ENTRIES = 400

export function decayed(entry: PickEntry, now: number): number {
  return entry.weight * Math.pow(0.5, (now - entry.last) / HALF_LIFE_MS)
}

/** The table with one more pick of `id`, pruned to the most-used 400 past 500 entries */
export function recordPick(table: PickTable, id: string, now = Date.now()): PickTable {
  const entry = table[id]
  const next: PickTable = { ...table, [id]: { weight: (entry ? decayed(entry, now) : 0) + 1, last: now } }
  const ids = Object.keys(next)
  if (ids.length <= MAX_ENTRIES) return next
  const kept = ids.sort((a, b) => decayed(next[b]!, now) - decayed(next[a]!, now)).slice(0, KEEP_ENTRIES)
  return Object.fromEntries(kept.map(k => [k, next[k]!]))
}

/** Up to about +15 for something picked every day, nothing for something never picked */
export function pickBoost(table: PickTable, id: string, now = Date.now()): number {
  const entry = table[id]
  if (!entry) return 0
  return Math.min(15, Math.log1p(decayed(entry, now)) * 6)
}
