/**
 * Grid auto layout, the way Figma's (and CSS grid) works, so the canvas and the HTML export agree.
 *
 * - Tracks are a fixed size, `fill` (an equal share of what's left; CSS `1fr`) or `hug` (as big
 *   as the biggest one-track child in it; CSS `max-content`). In a frame that hugs an axis, fill
 *   tracks hug too, since there's no leftover to share.
 * - A child with a `gridCell` goes there (clamped to the columns); the rest fill the free cells
 *   row by row, one cell each. Rows past the ones given are added as hug rows, like CSS's implicit
 *   `grid-auto-rows: max-content`.
 * - A child that fills an axis stretches to its cell (within its limits); otherwise it keeps its
 *   size and sits in the cell by the layout's justify (across) and align (down).
 */

import type { DrawNode, FrameNode, GridCell, GridTrack } from '../model/types.ts';
import { clampTo } from '../geometry/constraints.ts';

export interface GridPlaced {
  id: string;
  cell: GridCell;
}

/** Which cell each child gets, explicit cells first, then the rest in reading order */
export function gridCells(columns: number, kids: readonly DrawNode[]): { placed: GridPlaced[]; rows: number } {
  const taken = new Set<string>();
  const key = (r: number, c: number) => `${r}:${c}`;
  const fits = (r: number, c: number, rs: number, cs: number) => {
    if (c + cs - 1 > columns) return false;
    for (let i = r; i < r + rs; i++) for (let j = c; j < c + cs; j++) if (taken.has(key(i, j))) return false;
    return true;
  };
  const take = (r: number, c: number, rs: number, cs: number) => {
    for (let i = r; i < r + rs; i++) for (let j = c; j < c + cs; j++) taken.add(key(i, j));
  };
  const placed: GridPlaced[] = [];
  let rows = 0;
  for (const k of kids) {
    if (!k.gridCell) continue;
    const cs = Math.min(k.gridCell.columnSpan, columns);
    const c = Math.min(Math.max(1, k.gridCell.column), columns - cs + 1);
    const cell = { column: c, row: k.gridCell.row, columnSpan: cs, rowSpan: k.gridCell.rowSpan };
    take(cell.row, c, cell.rowSpan, cs);
    placed.push({ id: k.id, cell });
    rows = Math.max(rows, cell.row + cell.rowSpan - 1);
  }
  let r = 1;
  let c = 1;
  for (const k of kids) {
    if (k.gridCell) continue;
    while (!fits(r, c, 1, 1)) {
      c++;
      if (c > columns) { c = 1; r++; }
    }
    take(r, c, 1, 1);
    placed.push({ id: k.id, cell: { column: c, row: r, columnSpan: 1, rowSpan: 1 } });
    rows = Math.max(rows, r);
  }
  return { placed, rows };
}

/** Track sizes along one axis */
function sizeTracks(
  tracks: GridTrack[],
  inner: number,
  gap: number,
  hugging: boolean,
  items: { start: number; span: number; size: number; fills: boolean }[],
): number[] {
  const hug = (i: number) => Math.max(0, ...items.filter(it => it.span === 1 && it.start === i && !it.fills).map(it => it.size));
  const sizes = tracks.map((t, i) => (typeof t === 'number' ? t : t === 'hug' || hugging ? hug(i) : 0));
  const fills = tracks.map((t, i) => (t === 'fill' && !hugging ? i : -1)).filter(i => i >= 0);
  if (fills.length) {
    const used = sizes.reduce((a, b) => a + b, 0) + Math.max(0, tracks.length - 1) * gap;
    const share = Math.max(0, (inner - used) / fills.length);
    for (const i of fills) sizes[i] = share;
  }
  return sizes;
}

export interface GridBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Solves one grid frame: where each child goes and how big, and the frame's own size when it hugs.
 * `sizing` reads a layer's fill, hug or fixed per axis (autolayout.ts owns that).
 */
export function solveGridBoxes(
  frame: FrameNode,
  kids: readonly DrawNode[],
  sizing: (n: DrawNode, axis: 'h' | 'v') => 'fill' | 'hug' | 'fixed',
): { boxes: GridBox[]; width: number; height: number } {
  const L = frame.layout!;
  const G = L.grid!;
  const [pt, pr, pb, pl] = L.padding;
  const { placed, rows } = gridCells(G.columns.length, kids);
  const rowTracks: GridTrack[] = [...G.rows, ...Array.from({ length: Math.max(0, rows - G.rows.length) }, () => 'hug' as const)];
  const byId = new Map(kids.map(k => [k.id, k]));
  const hugW = sizing(frame, 'h') === 'hug';
  const hugH = sizing(frame, 'v') === 'hug';
  const w = (k: DrawNode) => clampTo(k.limits, 'width', k.width);
  const h = (k: DrawNode) => clampTo(k.limits, 'height', k.height);
  const cols = sizeTracks(G.columns, frame.width - pl - pr, G.columnGap, hugW,
    placed.map(p => ({ start: p.cell.column - 1, span: p.cell.columnSpan, size: w(byId.get(p.id)!), fills: sizing(byId.get(p.id)!, 'h') === 'fill' })));
  const rowSizes = sizeTracks(rowTracks, frame.height - pt - pb, G.rowGap, hugH,
    placed.map(p => ({ start: p.cell.row - 1, span: p.cell.rowSpan, size: h(byId.get(p.id)!), fills: sizing(byId.get(p.id)!, 'v') === 'fill' })));
  const offset = (sizes: number[], gap: number, i: number) => sizes.slice(0, i).reduce((a, b) => a + b, 0) + i * gap;
  const span = (sizes: number[], gap: number, i: number, n: number) => sizes.slice(i, i + n).reduce((a, b) => a + b, 0) + (n - 1) * gap;
  const width = hugW ? clampTo(frame.limits, 'width', pl + pr + span(cols, G.columnGap, 0, cols.length)) : frame.width;
  const height = hugH ? clampTo(frame.limits, 'height', pt + pb + span(rowSizes, G.rowGap, 0, rowSizes.length)) : frame.height;
  const across = (free: number, how: 'start' | 'center' | 'end' | 'space-between') => (how === 'center' ? free / 2 : how === 'end' ? free : 0);
  const boxes = placed.map(p => {
    const k = byId.get(p.id)!;
    const cx = pl + offset(cols, G.columnGap, p.cell.column - 1);
    const cy = pt + offset(rowSizes, G.rowGap, p.cell.row - 1);
    const cw = span(cols, G.columnGap, p.cell.column - 1, p.cell.columnSpan);
    const ch = span(rowSizes, G.rowGap, p.cell.row - 1, p.cell.rowSpan);
    const bw = sizing(k, 'h') === 'fill' ? clampTo(k.limits, 'width', cw) : w(k);
    const bh = sizing(k, 'v') === 'fill' ? clampTo(k.limits, 'height', ch) : h(k);
    return { id: k.id, x: cx + across(cw - bw, L.justify), y: cy + across(ch - bh, L.align), width: bw, height: bh };
  });
  return { boxes, width, height };
}

/** A grid's tracks as CSS */
export function gridTemplate(tracks: GridTrack[]): string {
  return tracks.map(t => (t === 'fill' ? 'minmax(0, 1fr)' : t === 'hug' ? 'max-content' : `${Math.round(t * 100) / 100}px`)).join(' ');
}
