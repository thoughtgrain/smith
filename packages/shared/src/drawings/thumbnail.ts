/**
 * Thumbnails for Draw's library: a drawing's first page as one small SVG (@craft-agent/draw's
 * exportPageSvg). Built on request from the saved file, so there's nothing to keep in step on
 * disk; the RPC caches the result per file version.
 *
 * Images are embedded as data URLs while they're small, so a thumbnail never makes the library
 * pull megabytes of photos to draw a 240px tile. Bigger images are left out and the tile's own
 * backdrop shows through where they'd be.
 */

import { exportPageSvg, usedAssets } from '@craft-agent/draw';
import { drawingAssetBytes, loadDrawing, readDrawingAsset } from './storage.ts';

/** Images up to this size are embedded in a thumbnail */
export const THUMBNAIL_ASSET_MAX_BYTES = 1_500_000;
/** All embedded images together stay under this */
export const THUMBNAIL_ASSETS_TOTAL_BYTES = 4_000_000;
/** The thumbnail's own width/height cap, in px */
export const THUMBNAIL_MAX_SIZE = 640;

export interface DrawingThumbnail {
  /** The drawing file's version the SVG was made from */
  version: string;
  /** Standalone SVG markup, or null when the first page has nothing visible */
  svg: string | null;
}

export function drawingThumbnail(workspaceRoot: string, slug: string): DrawingThumbnail {
  const { drawing, version } = loadDrawing(workspaceRoot, slug);
  const page = drawing.pages[0];
  if (!page) return { version, svg: null };

  const hrefs: Record<string, string> = {};
  let total = 0;
  for (const asset of usedAssets(drawing)) {
    try {
      const size = drawingAssetBytes(workspaceRoot, slug, asset);
      if (size === null || size > THUMBNAIL_ASSET_MAX_BYTES || total + size > THUMBNAIL_ASSETS_TOTAL_BYTES) continue;
      hrefs[asset] = readDrawingAsset(workspaceRoot, slug, asset);
      total += size;
    } catch {
      // A missing or unreadable image is left out, like a big one
    }
  }

  const svg = exportPageSvg(drawing, page.id, { maxSize: THUMBNAIL_MAX_SIZE, assetHref: a => hrefs[a] });
  return { version, svg: svg ?? null };
}
