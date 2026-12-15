/**
 * Draw's storage shapes, without any file code, so the protocol and the
 * renderer can name them.
 */

import type { Drawing } from '@craft-agent/draw';

export interface DrawingSummary {
  slug: string;
  name: string;
  pages: number;
  layers: number;
  /** ISO time of the last save */
  updatedAt: string;
  /** The chat that made it, when a chat did */
  sessionId?: string;
}

export interface LoadedDrawing {
  slug: string;
  drawing: Drawing;
  /** Pass back with the next save */
  version: string;
}

/** What a save returns: the editor keeps its own document */
export interface SavedDrawing {
  slug: string;
  version: string;
}

/** What an edit from outside the editor (a chat's Draw tools) did, so an open editor can follow it */
export interface DrawingChange {
  /** The version the edit started from; an editor at this version applies `ops` itself */
  fromVersion: string
  toVersion: string
  /** Every op applied, auto layout's reflow included, in order */
  ops: import('@craft-agent/draw').Op[]
  label: string
}

/** A request from the AI panel */
export interface DrawAskRequest {
  text: string
  /** The page in view and the selected layers, so "this" and "here" mean something */
  pageId: string
  selection: string[]
  /** Continue this chat instead of starting one */
  sessionId?: string
}

export interface DrawAskResult {
  sessionId: string
}
