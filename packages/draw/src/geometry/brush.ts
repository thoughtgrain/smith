/**
 * Brushes and dynamic strokes, like Figma Draw's: what a path's stroke looks like when it's more
 * than a plain line. Everything comes out as SVG path data in the layer's own coordinates, so the
 * canvas, the SVG export and the HTML export draw exactly the same thing.
 *
 * How it works. The path's stroke chains (the same ones a plain stroke follows) are flattened into
 * polylines with their running length. Then:
 *
 * - A dynamic stroke pushes each point sideways by smooth 1-D noise of its distance along the line,
 *   so the wobble is the same every time and doesn't jump when the path is edited elsewhere.
 * - A stretch brush offsets the polyline to both sides by half a width that varies along the
 *   line (the brush's profile), and joins the two sides into one filled ribbon.
 * - A scatter brush stamps a small shape every `spacing` widths, sized and turned with seeded jitter.
 *
 * Randomness is seeded from the layer's id and the stroke's index, so a drawing renders the same
 * on every machine and in every export.
 */

import type { Stroke, StretchBrush, ScatterBrush, Vec, VectorNetwork } from '../model/types.ts';
import { strokeChains } from './network.ts';
import { starPoints } from './shapes.ts';

/** What a brushed stroke draws: a filled shape, or a line to stroke as usual */
export interface BrushedStroke {
  kind: 'fill' | 'line';
  d: string;
}

const n = (v: number) => String(Math.round(v * 100) / 100);

/** A deterministic random sequence (mulberry32) */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Smooth 1-D value noise in -1..1, cosine-interpolated between seeded values at whole numbers */
function noise1(seed: number): (x: number) => number {
  const cache = new Map<number, number>();
  const at = (i: number) => {
    let v = cache.get(i);
    if (v === undefined) { v = rng(seed ^ Math.imul(i, 0x9e3779b1))() * 2 - 1; cache.set(i, v); }
    return v;
  };
  return x => {
    const i = Math.floor(x);
    const f = x - i;
    const k = (1 - Math.cos(f * Math.PI)) / 2;
    return at(i) * (1 - k) + at(i + 1) * k;
  };
}

interface Polyline {
  pts: Vec[];
  /** Running length at each point */
  len: number[];
  closed: boolean;
}

function withLengths(pts: Vec[], closed: boolean): Polyline {
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y));
  return { pts, len, closed };
}

/** The stroke chains of a path as polylines, curves sampled every `step` units or so */
export function strokePolylines(net: VectorNetwork, step = 2): Polyline[] {
  const out: Polyline[] = [];
  for (const chain of strokeChains(net)) {
    const pts = chain.points;
    if (pts.length < 2 && !chain.closed) continue;
    const res: Vec[] = [{ x: pts[0]!.x, y: pts[0]!.y }];
    const seg = (a: (typeof pts)[number], b: (typeof pts)[number]) => {
      if (!a.out && !b.in) { res.push({ x: b.x, y: b.y }); return; }
      const c1 = { x: a.x + (a.out?.x ?? 0), y: a.y + (a.out?.y ?? 0) };
      const c2 = { x: b.x + (b.in?.x ?? 0), y: b.y + (b.in?.y ?? 0) };
      const approx = Math.hypot(c1.x - a.x, c1.y - a.y) + Math.hypot(c2.x - c1.x, c2.y - c1.y) + Math.hypot(b.x - c2.x, b.y - c2.y);
      const k = Math.max(2, Math.min(200, Math.ceil(approx / step)));
      for (let i = 1; i <= k; i++) {
        const t = i / k;
        const u = 1 - t;
        res.push({
          x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
          y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y,
        });
      }
    };
    for (let i = 1; i < pts.length; i++) seg(pts[i - 1]!, pts[i]!);
    if (chain.closed && pts.length > 1) seg(pts[pts.length - 1]!, pts[0]!);
    // A long straight segment still needs points along it, so brushes can vary across it
    const dense: Vec[] = [res[0]!];
    for (let i = 1; i < res.length; i++) {
      const a = res[i - 1]!;
      const b = res[i]!;
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      const k = Math.max(1, Math.min(400, Math.ceil(d / step)));
      for (let j = 1; j <= k; j++) dense.push({ x: a.x + ((b.x - a.x) * j) / k, y: a.y + ((b.y - a.y) * j) / k });
    }
    if (chain.closed) dense.pop();
    out.push(withLengths(dense, chain.closed));
  }
  return out;
}

/** Unit tangent at point i */
function tangent(pl: Polyline, i: number): Vec {
  const { pts, closed } = pl;
  const m = pts.length;
  const a = pts[closed ? (i - 1 + m) % m : Math.max(0, i - 1)]!;
  const b = pts[closed ? (i + 1) % m : Math.min(m - 1, i + 1)]!;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
}

/** Pushes each point sideways by smooth noise of its distance along the line */
function wobble(pl: Polyline, wiggle: number, frequency: number, seed: number): Polyline {
  if (wiggle <= 0) return pl;
  const noise = noise1(seed);
  const total = pl.len[pl.len.length - 1] ?? 0;
  const pts = pl.pts.map((p, i) => {
    const t = tangent(pl, i);
    let off = noise((pl.len[i]! * frequency) / 100) * wiggle;
    // Open lines keep their ends where they were drawn
    if (!pl.closed && total > 0) off *= Math.min(1, pl.len[i]! / (wiggle * 2 + 1e-6), (total - pl.len[i]!) / (wiggle * 2 + 1e-6));
    return { x: p.x - t.y * off, y: p.y + t.x * off };
  });
  return withLengths(pts, pl.closed);
}

/** A stretch brush's width at distance `s` along a line `total` long, as a fraction of the stroke width */
function profile(preset: StretchBrush, s: number, total: number, width: number, dir: Vec, noise: (x: number) => number, edge: 1 | -1): number {
  const t = total > 0 ? s / total : 0.5;
  const taper = Math.pow(Math.max(0.06, Math.sin(Math.PI * Math.min(1, Math.max(0, t)))), 0.7);
  const cap = (d: number) => { const c = Math.min(1, d / Math.max(width / 2, 1e-6)); return Math.sqrt(Math.max(0, 1 - (1 - c) * (1 - c))); };
  switch (preset) {
    case 'taper':
      return taper;
    case 'ink':
      return taper * (0.72 + 0.28 * noise(s / Math.max(width * 3, 1)));
    case 'marker':
      return Math.max(0.05, Math.min(cap(s), cap(total - s)));
    case 'calligraphy': {
      // A flat nib held at 45°: broad across the nib, thin along it
      const across = Math.abs(dir.x * Math.SQRT1_2 - dir.y * Math.SQRT1_2);
      const ends = Math.min(1, s / Math.max(width, 1e-6), (total - s) / Math.max(width, 1e-6));
      return Math.max(0.08, (0.15 + 0.85 * across) * Math.max(0.3, ends));
    }
    case 'charcoal':
      // Rough on each edge separately
      return Math.max(0.1, taper * (0.6 + 0.4 * noise(s / Math.max(width * 0.6, 0.5) + (edge > 0 ? 0 : 1000))));
  }
}

function ringData(pts: Vec[]): string {
  if (!pts.length) return '';
  return `M${n(pts[0]!.x)} ${n(pts[0]!.y)}${pts.slice(1).map(p => `L${n(p.x)} ${n(p.y)}`).join('')}Z`;
}

function stretch(pl: Polyline, preset: StretchBrush, width: number, seed: number): string {
  const total = pl.len[pl.len.length - 1] ?? 0;
  const noise = noise1(seed);
  const left: Vec[] = [];
  const right: Vec[] = [];
  pl.pts.forEach((p, i) => {
    const t = tangent(pl, i);
    const s = pl.len[i]!;
    // A closed loop has no ends, so it doesn't taper
    const span = pl.closed ? total * 4 : total;
    const offset = pl.closed ? total * 1.5 : 0;
    const wl = (width / 2) * profile(preset, s + offset, span, width, t, noise, 1);
    const wr = (width / 2) * profile(preset, s + offset, span, width, t, noise, -1);
    left.push({ x: p.x - t.y * wl, y: p.y + t.x * wl });
    right.push({ x: p.x + t.y * wr, y: p.y - t.x * wr });
  });
  // Open: one outline, out along one side and back along the other. Closed: two rings wound opposite ways, so the middle stays empty.
  return pl.closed ? ringData(left) + ringData(right.reverse()) : ringData([...left, ...right.reverse()]);
}

/** Stamp outlines in a unit box centred on 0,0 */
function stampShape(preset: ScatterBrush): Vec[] {
  switch (preset) {
    case 'dots':
      return Array.from({ length: 14 }, (_, i) => ({ x: Math.cos((i / 14) * Math.PI * 2) / 2, y: Math.sin((i / 14) * Math.PI * 2) / 2 }));
    case 'stars':
      return starPoints(1, 1, 5).map(p => ({ x: p.x - 0.5, y: p.y - 0.5 }));
    case 'sparkles':
      return starPoints(1, 1, 4, 0.22).map(p => ({ x: p.x - 0.5, y: p.y - 0.5 }));
    case 'confetti':
      return [{ x: -0.5, y: -0.2 }, { x: 0.5, y: -0.2 }, { x: 0.5, y: 0.2 }, { x: -0.5, y: 0.2 }];
    case 'leaves': {
      // Two arcs meeting at points: a leaf along the x axis
      const pts: Vec[] = [];
      for (let i = 0; i <= 8; i++) { const a = Math.PI * (i / 8); pts.push({ x: -Math.cos(a) / 2, y: -Math.sin(a) * 0.22 }); }
      for (let i = 1; i < 8; i++) { const a = Math.PI * (i / 8); pts.push({ x: Math.cos(a) / 2, y: Math.sin(a) * 0.22 }); }
      return pts;
    }
  }
}

function scatter(pl: Polyline, brush: Extract<NonNullable<Stroke['brush']>, { type: 'scatter' }>, width: number, seed: number): string {
  const total = pl.len[pl.len.length - 1] ?? 0;
  const gap = Math.max(0.5, width * brush.spacing);
  const shape = stampShape(brush.preset);
  const rand = rng(seed);
  const out: string[] = [];
  let i = 0;
  for (let s = 0; s <= total + 1e-6 && out.length < 5000; s += gap) {
    while (i < pl.len.length - 1 && pl.len[i + 1]! < s) i++;
    const a = pl.pts[i]!;
    const b = pl.pts[Math.min(i + 1, pl.pts.length - 1)]!;
    const segLen = (pl.len[i + 1] ?? pl.len[i]!) - pl.len[i]!;
    const f = segLen > 0 ? (s - pl.len[i]!) / segLen : 0;
    const p = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    const t = tangent(pl, i);
    const size = width * (1 - brush.sizeJitter * rand());
    const angle = Math.atan2(t.y, t.x) + brush.rotationJitter * (rand() * 2 - 1) * Math.PI;
    const cos = Math.cos(angle) * size;
    const sin = Math.sin(angle) * size;
    out.push(ringData(shape.map(q => ({ x: p.x + q.x * cos - q.y * sin, y: p.y + q.x * sin + q.y * cos }))));
  }
  return out.join('');
}

/**
 * The geometry of one of a path's strokes when it has a brush or a dynamic wobble, or null when it
 * has neither (draw it as a plain stroke). `seedKey` is usually the layer's id.
 */
export function brushedStroke(net: VectorNetwork, stroke: Stroke, seedKey: string, index = 0): BrushedStroke | null {
  if (!stroke.brush && !stroke.dynamic) return null;
  const seed = hash(`${seedKey}:${index}`);
  const step = Math.max(0.5, Math.min(4, stroke.width / 3));
  let lines = strokePolylines(net, step);
  if (stroke.dynamic) lines = lines.map((pl, i) => wobble(pl, stroke.dynamic!.wiggle, stroke.dynamic!.frequency, seed + i * 7919));
  const b = stroke.brush;
  if (!b) {
    const d = lines.map(pl => `M${pl.pts.map(p => `${n(p.x)} ${n(p.y)}`).join('L')}${pl.closed ? 'Z' : ''}`).join('');
    return { kind: 'line', d };
  }
  if (stroke.width <= 0) return { kind: 'fill', d: '' };
  const d = lines.map((pl, i) => (b.type === 'stretch' ? stretch(pl, b.preset, stroke.width, seed + i) : scatter(pl, b, stroke.width, seed + i))).join('');
  return { kind: 'fill', d };
}
