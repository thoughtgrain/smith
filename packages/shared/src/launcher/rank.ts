/**
 * Puts every provider's results in one list: by score with learned picks added, ties broken by
 * the kinds' order, a cap per kind so one noisy provider can't push the rest away, and then the
 * groups in kind order with the top hit first.
 */

import { pickBoost, type PickTable } from './picks.ts'
import { LAUNCHER_KINDS, type LauncherItem, type LauncherKind } from './types.ts'

export interface RankOptions {
  picks?: PickTable
  /** My order of kinds; kinds it leaves out keep their built-in place after it */
  kindOrder?: readonly LauncherKind[]
  perKind?: number
  now?: number
}

export interface RankedResults {
  /** The best result overall, also listed in its group */
  top: LauncherItem | null
  groups: { kind: LauncherKind; items: LauncherItem[] }[]
}

export function kindOrder(custom: readonly LauncherKind[] = []): LauncherKind[] {
  const known = custom.filter(k => (LAUNCHER_KINDS as readonly string[]).includes(k))
  return [...new Set([...known, ...LAUNCHER_KINDS])]
}

export function rankResults(items: readonly LauncherItem[], opts: RankOptions = {}): RankedResults {
  const order = kindOrder(opts.kindOrder)
  const rankOf = (k: LauncherKind) => order.indexOf(k)
  const perKind = opts.perKind ?? 6
  const scored = items.map(item => ({ item, total: item.score + (opts.picks ? pickBoost(opts.picks, item.id, opts.now) : 0) }))
  scored.sort((a, b) => b.total - a.total || rankOf(a.item.kind) - rankOf(b.item.kind) || a.item.title.localeCompare(b.item.title))
  const groups = order.map(kind => ({ kind, items: scored.filter(s => s.item.kind === kind).slice(0, perKind).map(s => s.item) }))
    .filter(g => g.items.length)
  return { top: scored[0]?.item ?? null, groups }
}
