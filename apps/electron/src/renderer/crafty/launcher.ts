/**
 * Quick Ask's launcher mode, the pure parts (docs/lookout/plan.md, phase 1): when the panel
 * searches, which result Return runs on its own, and what the hint under the field says.
 *
 * The panel asks by default. The launcher takes Return only when it's clearly what I meant: a
 * calculator answer, or a strong match (the start of a name, or a web address) while nothing is
 * selected in the app underneath, since a selection means I came to ask about it. A `?` in front
 * always asks.
 */

import type { LauncherItem } from '@craft-agent/shared/launcher'

/** Scores at or above this select themselves: an exact name or its start */
export const AUTO_SELECT_SCORE = 85

export function launcherQuery(input: string, active: boolean): string | null {
  if (!active) return null
  const q = input.trim()
  if (!q || q.startsWith('?') || q.length > 200 || q.includes('\n')) return null
  return q
}

export function autoSelect(items: readonly LauncherItem[], hasSelection: boolean): number {
  const top = items[0]
  if (!top) return -1
  if (top.kind === 'calculator') return 0
  return !hasSelection && top.score >= AUTO_SELECT_SCORE ? 0 : -1
}

/** Strips the `?` that forces asking */
export function askText(input: string): string {
  return input.trim().startsWith('?') ? input.trim().slice(1).trim() : input
}

export const KIND_LABELS: Record<LauncherItem['kind'], string> = {
  calculator: 'Calculator',
  applications: 'Applications',
  projects: 'Projects',
  files: 'Files',
  system: 'Commands',
  web: 'Web',
}
