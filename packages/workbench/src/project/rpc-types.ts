/**
 * What the `workbench:*` channels send back (packages/server-core/src/handlers/rpc/workbench.ts).
 * Types only, so the renderer can import them through `@craft-agent/workbench/canvas`.
 */

import type { ModelEditOutcome } from '../agent/types'
import type { CanvasDocument } from './document'
import type { ProjectRecord } from './registry'
import type { ScanResult } from './scan'

export interface WorkbenchProjectListing extends ProjectRecord {
  /** The folder is gone (moved or deleted) since it was last opened */
  missing: boolean
}

export interface WorkbenchProject {
  record: ProjectRecord
  scan: ScanResult
}

export type WorkbenchWriteResult =
  | {
      ok: true
      document: CanvasDocument
      linesChanged: number
      /**
       * Ops the code bridge couldn't place (a className built at runtime) went to the edit model,
       * one at a time: how each did, by its index in the ops sent
       */
      byModel?: { index: number; outcome: ModelEditOutcome }[]
    }
  | { ok: false; reason: 'changed'; document: CanvasDocument }
