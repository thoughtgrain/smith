/**
 * Layout grids: the columns, rows and square grids drawn over a frame, and the edges layers snap to.
 *
 * The rules follow Figma's "stretch" and "center" grids. With `size` 0 the bands stretch: the
 * margins come off both sides, the gutters come out between bands, and what's left is shared
 * equally. With a `size`, every band is that wide and the whole set is centred, so the margin is
 * ignored. A square grid is just lines every `size` units from the frame's top-left corner.
 */

import type { LayoutGrid } from '../model/types.ts';
import type { Box } from './transform.ts';

/** The most lines a square grid draws or snaps to; past that the grid is noise at any zoom */
export const MAX_GRID_LINES = 400;

/** One column or row band, in the frame's own coordinates */
export interface GridBand {
  axis: 'x' | 'y';
  start: number;
  size: number;
}

/** Bands for a columns or rows grid; empty for a square grid or one with nothing to show */
export function gridBands(grid: LayoutGrid, width: number, height: number): GridBand[] {
  if (grid.kind === 'grid' || grid.count < 1) return [];
  const axis = grid.kind === 'columns' ? 'x' : 'y';
  const span = axis === 'x' ? width : height;
  const count = Math.floor(grid.count);
  const gutters = grid.gutter * (count - 1);
  let band: number;
  let start: number;
  if (grid.size > 0) {
    band = grid.size;
    start = (span - (band * count + gutters)) / 2;
  } else {
    band = (span - grid.margin * 2 - gutters) / count;
    start = grid.margin;
  }
  if (band <= 0) return [];
  return Array.from({ length: count }, (_, i) => ({ axis, start: start + i * (band + grid.gutter), size: band }));
}

/** Line positions for a square grid, along one axis, in the frame's own coordinates */
export function gridLines(grid: LayoutGrid, span: number): number[] {
  if (grid.kind !== 'grid' || grid.size <= 0) return [];
  const lines: number[] = [];
  for (let v = grid.size; v < span && lines.length < MAX_GRID_LINES; v += grid.size) lines.push(v);
  return lines;
}

/**
 * Snap targets for a frame's visible grids, as page-space boxes. A band becomes a box whose edges
 * are the band's edges; a grid line becomes a zero-width box. Both line up with `snapBox`, which
 * only looks at edges and centres.
 */
export function gridSnapBoxes(grids: readonly LayoutGrid[] | undefined, frame: Box): Box[] {
  const boxes: Box[] = [];
  for (const g of grids ?? []) {
    if (!g.visible) continue;
    for (const b of gridBands(g, frame.width, frame.height)) {
      boxes.push(
        b.axis === 'x'
          ? { x: frame.x + b.start, y: frame.y, width: b.size, height: frame.height }
          : { x: frame.x, y: frame.y + b.start, width: frame.width, height: b.size },
      );
    }
    for (const x of gridLines(g, frame.width)) boxes.push({ x: frame.x + x, y: frame.y, width: 0, height: frame.height });
    for (const y of gridLines(g, frame.height)) boxes.push({ x: frame.x, y: frame.y + y, width: frame.width, height: 0 });
  }
  return boxes;
}

/** A sensible first grid for a frame, like the one Figma adds: 12 columns on wide frames, 4 on phones */
export function defaultGrid(width: number): LayoutGrid {
  const phone = width < 600;
  return {
    kind: 'columns',
    count: phone ? 4 : 12,
    gutter: phone ? 16 : 24,
    margin: phone ? 16 : 32,
    size: 0,
    color: '#ff4d4d',
    opacity: 0.1,
    visible: true,
  };
}
