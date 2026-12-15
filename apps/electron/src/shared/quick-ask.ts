/**
 * Quick Ask (spike): the contract between the main-process controller (`main/quick-ask/`), the preload
 * (`window.electronAPI.quickAsk`) and the Quick Ask window (`renderer/quick-ask/`).
 *
 * Everything travels over direct IPC with `invoke`. Main never pushes into the window: the window
 * pulls its events with a long poll (`quickAsk:nextEvent`), so no raw `webContents.send` is needed.
 * Coordinates are DIP; inside the window they are relative to the window's top-left corner.
 */

import type { FileAttachment } from '@smith/shared/protocol'
import type { ThinkingLevel } from '@smith/shared/agent/thinking-levels'
import type { QuickAskDoubleTap, QuickAskOpenWith } from '@smith/shared/config'

export type { QuickAskDoubleTap, QuickAskOpenWith }

export const QUICK_ASK_SHORTCUT = 'Control+Alt+Space'

/** What a trigger opens: the pie, or the panel (Settings → Quick Ask → Opens). */
export type QuickAskSurface = QuickAskOpenWith

/**
 * What opened Quick Ask. Both are held down when Quick Ask opens: a double-tap's second press reports
 * its release (`trigger-release`), while ⌃⌥Space's release only shows in the window's own key and
 * pointer events (once the window is key).
 */
export type QuickAskTriggerSource = 'double-tap' | 'shortcut'

export interface QuickAskPoint {
  x: number
  y: number
}

export interface QuickAskRect {
  x: number
  y: number
  width: number
  height: number
}

/** How the selection was read: the Accessibility API, the ⌘C fallback, or nothing. */
export type QuickAskCaptureMethod = 'accessibility' | 'clipboard' | 'none' | 'other'

export interface QuickAskSelection {
  text: string
  method: QuickAskCaptureMethod
  /** selection-hook's raw `SelectionMethod` and `PositionLevel`, kept for the report. */
  rawMethod: number
  posLevel: number
  /** The selection's bounds in window coordinates, when the app reported them. */
  bounds: QuickAskRect | null
  programName: string
  isFullscreen?: boolean
}

export interface QuickAskSelectionResult {
  selection: QuickAskSelection | null
  /** The whole read, measured in the native host: Accessibility, then any ⌘C fallback. */
  latencyMs: number
  /** The ⌘C fallback, when Accessibility found nothing and it ran (for the measurements). */
  copy?: { posted: boolean; copied: boolean; restored: boolean; ms: number } | null
  error?: string
}

/** Where the capture came from. Filled by JXA (`osascript`), so it arrives after the selection. */
export interface QuickAskProvenance {
  pid: number | null
  bundleId: string | null
  appName: string | null
  windowTitle: string | null
  /** The browser's current URL (Safari and Chromium browsers, via Apple Events). */
  url: string | null
  /** Why the window title or URL is missing, e.g. no Accessibility grant or a refused Apple Event. */
  notes: string[]
  latencyMs: number
  /** A browser's URL is still being asked for: another provenance event follows, with it or a note. */
  urlPending?: boolean
}

export interface QuickAskRecentScreenshot {
  path: string
  name: string
  ageSeconds: number
}

/** The session Quick Ask sends to ("Send Quick Ask here"). None means a new session for each question. */
export interface QuickAskTargetRef {
  /** The workspace's id in this app, for a remote workspace too (its sessions carry the server's id). */
  workspaceId: string
  sessionId: string
}

/** What Smith's windows show: whether Quick Ask is switched on, and its target while it is. */
export interface QuickAskTargetState {
  enabled: boolean
  /** Null while Quick Ask is off, even with a stored target. */
  target: QuickAskTargetRef | null
}

/** A session Quick Ask can send to: the target, and the rows of the panel's target menu. */
export interface QuickAskSessionSummary extends QuickAskTargetRef {
  /** The session's title; null until it has one. */
  name: string | null
  /** The start of the last message, for a session without a title. */
  preview: string | null
  lastMessageAt: number | null
  /** A turn is running: a message sent now is queued or steered into it. */
  isProcessing: boolean
  llmConnection?: string
  model?: string
  thinkingLevel?: ThinkingLevel
}

export interface QuickAskInvocation {
  id: string
  /** `Date.now()` in main when the shortcut fired; the window reports its first frame against it. */
  at: number
  /**
   * The target's workspace when there is a target, else the last focused Smith window's (local or
   * remote). The window's preload connects to that workspace's server.
   */
  workspaceId: string | null
  /** That workspace's name, for the panel to say where it sends; null when there's only one workspace. */
  workspaceLabel: string | null
  /**
   * Where the question goes; null for a new session. A local target is checked at the shortcut
   * (archived → null); a remote one is what was last known, and a `target` event follows its check.
   */
  target: QuickAskSessionSummary | null
  cursor: QuickAskPoint
  windowSize: { width: number; height: number }
  /** True when the window had to reload for another workspace, which delays the first frame. */
  reloaded: boolean
  /** Whether macOS lets Smith read selections and type into apps (Accessibility), at the shortcut. */
  accessibility: boolean
  /** See `QuickAskStatus.packaged`. */
  packaged: boolean
  surface: QuickAskSurface
  trigger: QuickAskTriggerSource
  /** For the pie's Translate (BCP 47): your recent picks, then macOS's preferred languages. */
  languages: string[]
}

export type QuickAskFollowStrategy = 'off' | 'poll' | 'mousemove'

export type QuickAskEvent =
  | { type: 'invoke'; invocation: QuickAskInvocation }
  | { type: 'selection'; invocationId: string; result: QuickAskSelectionResult }
  /** Sent once the frontmost app is known, and again when a browser's URL arrives (or fails). */
  | { type: 'provenance'; invocationId: string; provenance: QuickAskProvenance; recentScreenshot: QuickAskRecentScreenshot | null }
  /** Main wants the window gone (shortcut pressed again); the window animates out, then calls hide. */
  | { type: 'dismiss'; reason: string }
  /** The follow strategy changed (in Settings): track the pointer with it, or stop. */
  | { type: 'follow'; strategy: QuickAskFollowStrategy }
  /**
   * The target changed (a session's menu in Smith, or it was archived), or a remote target's check
   * came back with its current title and state; the panel updates its chip.
   */
  | { type: 'target'; target: QuickAskSessionSummary | null }
  /**
   * The double-tap's second press ended. `interrupted`: a key press or click came while it was
   * held, so it was a ⌘ shortcut (tap ⌘, then ⌘C), not the pie. Never sent before the `invoke`.
   */
  | { type: 'trigger-release'; invocationId: string; heldMs: number; interrupted: boolean }
  /** Whether the source app's focused element takes text: Replace, or only Copy. After provenance. */
  | { type: 'editable'; invocationId: string; editable: boolean }

export type QuickAskPermissionKind = 'accessibility' | 'screen' | 'automation'

export interface QuickAskStatus {
  /** macOS only. */
  supported: boolean
  enabled: boolean
  running: boolean
  shortcut: string
  shortcutRegistered: boolean
  accessibility: boolean
  /** `systemPreferences.getMediaAccessStatus('screen')`. */
  screenRecording: string
  /**
   * False for a dev build. macOS gives a process the permissions of the app that launched it, so a
   * dev build started from a terminal has the terminal's grants, not Smith's.
   */
  packaged: boolean
  /** Spike item 3: keep the companion next to the pointer while the panel is closed, and how to track it. */
  follow: QuickAskFollowStrategy
  /** The session Quick Ask sends to, as stored (checked again at each shortcut). */
  target: QuickAskTargetRef | null
  /** Where the spike writes its measurements. */
  metricsPath: string | null
  /** Why Quick Ask can't run here (thin-client mode, another platform). */
  unavailableReason?: string
  doubleTap: QuickAskDoubleTap
  openWith: QuickAskOpenWith
  /** The double-tap's tap: whether it runs, and why not (no Accessibility, the addon is missing). */
  doubleTapRunning: boolean
  doubleTapProblem?: 'accessibility' | 'unavailable'
}

export type QuickAskInsertMode = 'auto' | 'type' | 'paste'

export interface QuickAskInsertRequest {
  invocationId: string
  text: string
  mode: QuickAskInsertMode
  /** Show the window again afterwards (click-through, not key), for a notice by the cursor. */
  confirm?: boolean
}

export interface QuickAskInsertResult {
  ok: boolean
  mode: 'type' | 'paste'
  error?: string
  /** Whether the source app was still frontmost, or had to be re-activated. */
  reactivated?: boolean
  clipboardRestored?: boolean
  durationMs: number
}

export interface QuickAskScreenshot {
  path: string
  name: string
  /** A 160 px wide data URL for the chip. */
  thumbnailDataUrl: string
  /** Ready for `storeAttachment` / `sendMessage`. Built in main, so the window never reads paths. */
  attachment: FileAttachment
}

/** A session's connection, model and thinking level, as picked in the panel's model menu. */
export interface QuickAskSessionModel {
  llmConnection?: string
  model?: string
  thinkingLevel?: ThinkingLevel
}

/** The new session, with the connection, model and thinking level it got (defaults resolved). */
export interface QuickAskCreateSessionResult extends QuickAskSessionModel {
  sessionId: string
  workspaceId: string
}

export type QuickAskRewriteStyle = 'improve' | 'shorter' | 'friendlier' | 'formal' | 'fix'

export const QUICK_ASK_REWRITE_STYLES: readonly QuickAskRewriteStyle[] = ['improve', 'shorter', 'friendlier', 'formal', 'fix']

/** Longest selection a one-shot takes: about a long email. */
export const QUICK_ASK_TRANSFORM_MAX_CHARS = 20_000

/** A one-shot change of the selection (the pie's Rewrite and Translate). */
export type QuickAskTransform =
  | { kind: 'rewrite'; style: QuickAskRewriteStyle }
  /** `language`: an English language name, e.g. "Hungarian". */
  | { kind: 'translate'; language: string }

export interface QuickAskTransformRequest {
  invocationId: string
  transform: QuickAskTransform
  text: string
  /** The connection to use (the panel's pick); unset takes the workspace's default. */
  model?: QuickAskSessionModel
  /** A Translate's language as a BCP 47 code: once it worked, it leads the next sub-pie. */
  languageCode?: string
}

export interface QuickAskTransformResult {
  text: string
  durationMs: number
}

/** A measurement from the window (first frame, follow rate, …), appended to the spike's JSONL. */
export interface QuickAskMetric {
  kind: string
  invocationId?: string
  [key: string]: unknown
}

/** `window.electronAPI.quickAsk` (Electron only). The window-only calls are refused for other windows. */
export interface QuickAskApi {
  // Any window (Settings)
  getStatus(): Promise<QuickAskStatus>
  setEnabled(enabled: boolean): Promise<QuickAskStatus>
  openPermissionSettings(kind: QuickAskPermissionKind): Promise<void>
  requestAccessibility(): Promise<boolean>
  setFollow(strategy: QuickAskFollowStrategy): Promise<void>
  /**
   * "Send Quick Ask here" (a session's menu, the panel's target menu), or null for a new session each
   * time. `workspaceId` is the workspace's id in this app, also for a remote workspace. Rejects a
   * session that can't take it (archived, hidden, not found) or whose server can't be reached.
   */
  setTarget(target: QuickAskTargetRef | null): Promise<QuickAskTargetRef | null>
  /** Smith's windows follow the target (the session menu's item, the composer's Quick Ask chip). */
  onTargetChanged(callback: (state: QuickAskTargetState) => void): () => void
  setDoubleTap(value: QuickAskDoubleTap): Promise<QuickAskStatus>
  setOpenWith(value: QuickAskOpenWith): Promise<QuickAskStatus>

  // Quick Ask window only
  nextEvent(): Promise<QuickAskEvent>
  cursor(): Promise<QuickAskPoint>
  setInteractive(interactive: boolean): Promise<void>
  focusPanel(invocationId: string): Promise<void>
  hide(reason: string): Promise<void>
  /** Unset fields take the workspace's defaults, like any new session. */
  createSession(invocationId: string, model?: QuickAskSessionModel): Promise<QuickAskCreateSessionResult>
  /** The invocation's workspace sessions for the target menu, most recent first. */
  listSessions(invocationId: string): Promise<QuickAskSessionSummary[]>
  insert(request: QuickAskInsertRequest): Promise<QuickAskInsertResult>
  captureRegion(invocationId: string): Promise<QuickAskScreenshot | null>
  /** The recent screenshot the invocation offered (with its `provenance` event). */
  useRecentScreenshot(invocationId: string): Promise<QuickAskScreenshot | null>
  openInSmith(workspaceId: string, sessionId: string): Promise<void>
  /** Smith itself, as you left it (the pie hub's Smith mark): Quick Ask hides, Smith comes forward. */
  openSmith(invocationId: string): Promise<void>
  metric(metric: QuickAskMetric): Promise<void>
  /** Move the pointer to a point in the window (the pie moved in from an edge). */
  warp(invocationId: string, point: QuickAskPoint): Promise<boolean>
  /**
   * Give the keyboard back to the app underneath and stay up, click-through: a notice after the
   * pie (Send to). The next trigger opens a new invocation; `hide` takes the notice down.
   */
  resignKey(invocationId: string): Promise<void>
  /** Rewrite or translate the selection: one completion, outside any session. */
  transform(request: QuickAskTransformRequest): Promise<QuickAskTransformResult>
  /** The launcher: apps, files, projects, the calculator, commands (docs/lookout/plan.md) */
  launcherSearch(query: string): Promise<import('@smith/shared/launcher').LauncherSearch>
  /** Runs one of the latest results' actions, by ids */
  launcherRun(itemId: string, actionId: string): Promise<import('@smith/shared/launcher').LauncherRunResult>
}
