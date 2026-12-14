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
