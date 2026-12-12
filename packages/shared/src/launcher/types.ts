/**
 * The launcher's result model, shared by the main-process providers and Quick Ask's panel.
 * Results carry data only: the panel sends an action's id back, and the main process runs it, so
 * nothing the renderer holds can run a command by itself.
 */

/** Kinds, in the default order of their groups; a tie for top hit goes to the earlier kind */
export const LAUNCHER_KINDS = ['calculator', 'applications', 'projects', 'files', 'system', 'web'] as const
export type LauncherKind = (typeof LAUNCHER_KINDS)[number]

export interface LauncherAction {
  /** Stable within its item: `open`, `reveal`, `copy` */
  id: string
  title: string
  /** A Lookout glyph name for the action's icon */
  glyph?: string
  /** Keys shown next to it, like ["⌘", "Return"]; the first action is always Return */
  keys?: string[]
  /** Moves or deletes something, so it asks before running */
  confirm?: string
}

export interface LauncherItem {
  /** Unique across all results: `app:/Applications/Notes.app` */
  id: string
  kind: LauncherKind
  title: string
  subtitle?: string
  /** A glyph name, or `file:<path>` for an app or file icon the main process can draw */
  icon?: string
  score: number
  actions: LauncherAction[]
  /** What VoiceOver hears for the kind ("Application", "Calculator result") */
  spokenKind: string
}

export interface LauncherSearch {
  query: string
  items: LauncherItem[]
  /** Providers that couldn't answer, in words, for a quiet line under the results */
  notes?: string[]
}

export type LauncherRunResult =
  | { outcome: 'close' }
  | { outcome: 'setQuery'; query: string }
  | { outcome: 'message'; text: string }
