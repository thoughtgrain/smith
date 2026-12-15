/**
 * Navigation helpers
 *
 * Small pure helpers over `NavigationState`. Keep these stateless and free of
 * React/Jotai imports — they're consumed both inside hooks (PanelStackContainer)
 * and in synchronous callbacks (CompactBackButton).
 */

import type { NavigationState } from '../../shared/types'

/**
 * Returns true when the focused panel's nav state is in "detail" mode —
 * i.e. the user has drilled past the navigator into a specific item.
 *
 * Used by compact-mode logic to flip the layout from navigator-only to
 * content-only with a back-button overlay.
 *
 * Per-navigator semantics:
 * - sessions: a session is selected
 * - settings: a subpage is selected (bare `settings` route → false)
 * - sources / skills / automations: a detail item is selected
 * - pages: always — both the library grid and a page render in the content
 *   panel (pages has no navigator list to fall back to)
 * - writing: a draft or a day's note is open (the month or list is the navigator)
 * - feed: an entry or a topic's page is open (the topic cards or the entries are the navigator)
 * - workbench: always — Home and a project both render full width, like pages
 * - draw: always — the drawings and a drawing both render full width, like workbench
 * - shopping: always — every section and an open picker render full width, like draw
 * - home: always — the welcome screen renders full width
 * - todos: always — the task list and an open task render full width over the Home picture
 */
export function isDetailNavState(navState: NavigationState | null): boolean {
  if (!navState) return false
  switch (navState.navigator) {
    case 'sessions':
      return navState.details !== null
    case 'settings':
      return navState.subpage !== null
    case 'sources':
    case 'skills':
    case 'automations':
    case 'projects':
      return navState.details !== null
    case 'home':
    case 'todos':
    case 'pages':
    case 'workbench':
    case 'draw':
    case 'shopping':
      return true
    case 'writing':
    case 'feed':
      return navState.details !== null
  }
}
