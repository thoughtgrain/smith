/**
 * SVG path data (the `d` attribute) to Draw's chains of points, so a chat can draw a vector by
 * writing the path it means: an illustration, an icon, a logo mark.
 *
 * Handled: M, L, H, V, C, S, Q, T and Z, absolute and relative. Quadratic curves become the exact
 * cubic. Arcs (A) are approximated by a straight line to their end, and the caller is told, since
 * a model asked for illustration rarely needs them and a silent wrong shape would be worse.
 */

import type { PathPoint, SubPath } from '../model/types.ts';

export interface ParsedPath {
  subpaths: SubPath[];
  /** Commands that were approximated or skipped */
  notes: string[];
}

const TOKEN = /([MmLlHhVvCcSsQqTtAaZz])|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;
const MAX_POINTS = 20_000;

export function parseSvgPath(d: string): ParsedPath {
  const tokens: (string | number)[] = [];
  for (const m of d.matchAll(TOKEN)) tokens.push(m[1] ?? Number(m[2]));
  const subpaths: SubPath[] = [];
  const notes = new Set<string>();
  let cur: SubPath | null = null;
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  // The last curve's second control point, for S and T
  let lastC: { x: number; y: number } | null = null;
  let lastQ: { x: number; y: number } | null = null;
  let i = 0;
  let cmd = '';
  let count = 0;

  const num = () => {
    const v = tokens[i];
    if (typeof v !== 'number') throw new Error(`Expected a number in the path data near "${String(v ?? 'the end')}"`);
    i++;
    return v;
  };
  const last = (): PathPoint => cur!.points[cur!.points.length - 1]!;
  const begin = (px: number, py: number) => {
    cur = { closed: false, points: [{ x: px, y: py }] };
    subpaths.push(cur);
    startX = px;
    startY = py;
  };
  const lineTo = (px: number, py: number) => {
    if (!cur) begin(x, y);
    cur!.points.push({ x: px, y: py });
    count++;
  };
  const curveTo = (c1x: number, c1y: number, c2x: number, c2y: number, px: number, py: number) => {
    if (!cur) begin(x, y);
    const from = last();
    from.out = { x: c1x - from.x, y: c1y - from.y };
    cur!.points.push({ x: px, y: py, in: { x: c2x - px, y: c2y - py } });
    count++;
  };

  while (i < tokens.length && count < MAX_POINTS) {
    const tk = tokens[i];
    if (typeof tk === 'string') { cmd = tk; i++; }
    else if (!cmd) throw new Error('Path data has to start with a command such as M');
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    switch (cmd.toUpperCase()) {
      case 'M': {
        x = ox + num(); y = oy + num();
        begin(x, y);
        // Further pairs after M are lines
        cmd = rel ? 'l' : 'L';
        lastC = lastQ = null;
        break;
      }
      case 'L': x = ox + num(); y = oy + num(); lineTo(x, y); lastC = lastQ = null; break;
      case 'H': x = ox + num(); lineTo(x, y); lastC = lastQ = null; break;
      case 'V': y = oy + num(); lineTo(x, y); lastC = lastQ = null; break;
      case 'C': {
        const c1x = ox + num(), c1y = oy + num(), c2x = ox + num(), c2y = oy + num();
        x = ox + num(); y = oy + num();
        curveTo(c1x, c1y, c2x, c2y, x, y);
        lastC = { x: c2x, y: c2y }; lastQ = null;
        break;
      }
      case 'S': {
        const c1x = lastC ? 2 * x - lastC.x : x, c1y = lastC ? 2 * y - lastC.y : y;
        const c2x = ox + num(), c2y = oy + num();
        x = ox + num(); y = oy + num();
        curveTo(c1x, c1y, c2x, c2y, x, y);
        lastC = { x: c2x, y: c2y }; lastQ = null;
        break;
      }
      case 'Q':
      case 'T': {
        const q: { x: number; y: number } = cmd.toUpperCase() === 'Q' ? { x: ox + num(), y: oy + num() } : lastQ ? { x: 2 * x - lastQ.x, y: 2 * y - lastQ.y } : { x, y };
        const px = ox + num(), py = oy + num();
        // The cubic that draws the same quadratic: controls two thirds of the way to q
        curveTo(x + (2 / 3) * (q.x - x), y + (2 / 3) * (q.y - y), px + (2 / 3) * (q.x - px), py + (2 / 3) * (q.y - py), px, py);
        x = px; y = py;
        lastQ = q; lastC = null;
        break;
      }
      case 'A': {
        for (let k = 0; k < 5; k++) num();
        x = ox + num(); y = oy + num();
        lineTo(x, y);
        notes.add('Arcs (A) are drawn as straight lines; use C curves for round shapes');
        lastC = lastQ = null;
        break;
      }
      case 'Z': {
        if (cur) {
          const c = cur as SubPath;
          const end = c.points[c.points.length - 1]!;
          // A closing point on top of the start is the start
          if (c.points.length > 1 && Math.abs(end.x - startX) < 1e-6 && Math.abs(end.y - startY) < 1e-6) {
            c.points[0]!.in = end.in;
            c.points.pop();
          }
          c.closed = true;
        }
        x = startX; y = startY;
        cur = null;
        cmd = '';
        lastC = lastQ = null;
        break;
      }
      default:
        i++;
    }
  }
  if (count >= MAX_POINTS) notes.add(`Stopped at ${MAX_POINTS} points`);
  return { subpaths: subpaths.filter(sp => sp.points.length > 1 || sp.closed), notes: [...notes] };
}
