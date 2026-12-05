/**
 * The ask bar's turns and the edit model's writes, as the `workbench:*` channels send them.
 * Types only, so the renderer can import them through `@craft-agent/workbench/canvas`.
 */

import type { Fingerprint } from '../anchors/fingerprint'

/** A layer a turn touched, as a fingerprint; `manual` when I attached it to a layer by hand */
export type TurnAnchor = Fingerprint & { manual?: boolean }

/** What an ask is about: one layer, the open file (a page), or the whole project */
export type AskScope =
  | { kind: 'layer'; file: string; layerId: string }
  | { kind: 'page'; file: string }
  | { kind: 'project' }

export type TurnStatus =
  /** The chat is working */
  | 'running'
  /** The turn ended; the checks are running */
  | 'checking'
  /** Changes and checks are in: keep or skip */
  | 'ready'
  | 'kept'
  | 'skipped'
  /** Kept, then taken back from history */
  | 'reverted'
  /** It didn't start, or the snapshot couldn't be read back */
  | 'failed'

export interface TurnChange {
  /** Path relative to the project root */
  file: string
  kind: 'added' | 'modified' | 'deleted'
  /** Unified diff, trimmed past DIFF_MAX_CHARS */
  diff: string
  added: number
  removed: number
  /** sha256 of the file as the turn left it (absent when deleted); Skip only restores a file still at this */
  afterHash?: string
}

/** `page`: the running page in the browser, when the project is open there (browser/page-check.ts) */
export type CheckId = 'parse' | 'names' | 'types' | 'page'

export interface CheckProblem {
  file: string
  line?: number
  message: string
}

export interface CheckResult {
  id: CheckId
  status: 'pass' | 'fail' | 'skipped'
  /** Why it was skipped, or a summary line */
  note?: string
  problems: CheckProblem[]
}

export interface WorkbenchTurn {
  id: string
  projectId: string
  /** The Coding-mode chat the turn runs in */
  sessionId: string
  scope: AskScope
  /** What I asked, as typed */
  text: string
  /** The agent model's connection slug */
  connection: string
  createdAt: number
  status: TurnStatus
  changes: TurnChange[]
  checks: CheckResult[]
  /** Why it failed, or what Skip couldn't put back */
  message?: string
  /** After Skip: files put back, and files left because they changed after the turn */
  restored?: string[]
  leftAsIs?: string[]
  /** The layers it touched, for history on layers */
  anchors?: TurnAnchor[]
  /** When kept in a jj project: its jj change id (Workbench-Thread trailer) */
  jjChange?: string
  /** When kept */
  keptAt?: number
  /** After Revert: when, and files that couldn't be put back because later edits touched the same lines */
  revertedAt?: number
  conflicts?: string[]
}

/** A turn's anchor in the open file, resolved against what's on disk now (agent/history.ts) */
export interface ResolvedAnchor {
  turnId: string
  index: number
  state: 'exact' | 'moved' | 'manual' | 'ambiguous' | 'orphaned'
  nodeId: string | null
  tag: string
  text: string
}

export type WorkbenchAskResult =
  | { ok: true; turn: WorkbenchTurn }
  | { ok: false; reason: 'noAgentModel' | 'tooLarge' | 'busy'; message: string }

/** How the edit model did with one edit the code bridge couldn't place */
export type ModelEditOutcome =
  | { ok: true; linesChanged: number; model: string }
  | { ok: false; reason: 'noEditModel' | 'declined' | 'invalid' | 'timeout' | 'changed'; message: string }
