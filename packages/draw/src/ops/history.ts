/**
 * Undo and redo over applyOps.
 *
 * The history is a plain value, like the drawing, so the view keeps it in
 * state and every function returns a new one. One gesture is one undo step:
 * commits that share a `merge` key within `MERGE_WINDOW_MS` of each other
 * fold into one entry (a drag sends a commit per pointer move; Undo should
 * put the shape back where the drag began, not one pixel back).
 */

import { applyOps, type Op } from './ops.ts';
import type { Drawing } from '../model/types.ts';

export const MERGE_WINDOW_MS = 1_000;
export const HISTORY_LIMIT = 500;

export interface HistoryEntry {
  /** Shown in the Edit menu and announced: "Undo Move" */
  label: string;
  ops: Op[];
  inverse: Op[];
  merge?: string;
  at: number;
}

export interface History {
  doc: Drawing;
  past: HistoryEntry[];
  future: HistoryEntry[];
}

export function createHistory(doc: Drawing): History {
  return { doc, past: [], future: [] };
}

export interface CommitOptions {
  label: string;
  /** Commits with the same key in quick succession become one undo step */
  merge?: string;
  /**
   * Merge however long it's been since the last commit with this key. For gestures with pauses in
   * them, like drawing a path point by point; they end with seal().
   */
  sticky?: boolean;
  /** For tests; defaults to Date.now() */
  now?: number;
}

/** Applies ops and records them. Throws OpError and leaves history unchanged if they can't apply. */
export function commit(h: History, ops: Op[], options: CommitOptions): History {
  if (ops.length === 0) return h;
  const { doc, inverse } = applyOps(h.doc, ops);
  const now = options.now ?? Date.now();
  const last = h.past[h.past.length - 1];
  if (last && options.merge && last.merge === options.merge && (options.sticky || now - last.at <= MERGE_WINDOW_MS)) {
    // The merged entry's inverse undoes the new ops first, then the older ones.
    const merged: HistoryEntry = { ...last, ops: [...last.ops, ...ops], inverse: [...inverse, ...last.inverse], at: now };
    return { doc, past: [...h.past.slice(0, -1), merged], future: [] };
  }
  const entry: HistoryEntry = { label: options.label, ops, inverse, merge: options.merge, at: now };
  return { doc, past: [...h.past, entry].slice(-HISTORY_LIMIT), future: [] };
}

export function canUndo(h: History): boolean {
  return h.past.length > 0;
}

export function canRedo(h: History): boolean {
  return h.future.length > 0;
}

export function undo(h: History): History {
  const entry = h.past[h.past.length - 1];
  if (!entry) return h;
  const { doc } = applyOps(h.doc, entry.inverse);
  return { doc, past: h.past.slice(0, -1), future: [entry, ...h.future] };
}

export function redo(h: History): History {
  const [entry, ...rest] = h.future;
  if (!entry) return h;
  const { doc, inverse } = applyOps(h.doc, entry.ops);
  // Redo never merges with what comes next.
  return { doc, past: [...h.past, { ...entry, inverse, merge: undefined }], future: rest };
}

/** Ends merging, so the next commit starts its own step (on pointer up, field blur) */
export function seal(h: History): History {
  const last = h.past[h.past.length - 1];
  if (!last?.merge) return h;
  return { ...h, past: [...h.past.slice(0, -1), { ...last, merge: undefined }] };
}
