/**
 * Paint geometry: mesh gradients as fine tessellations, and the small helpers
 * the inspector and exporters share for linear and radial gradients.
 */

import type { GradientStop, Hex, LinearPaint, MeshPaint, MeshPoint, Paint, Vec } from '../model/types.ts';

export interface MeshQuad {
  /** Corners in the layer's own coordinates, clockwise */
  points: [Vec, Vec, Vec, Vec];
  color: Hex;
  opacity: number;
}

function rgb(hex: Hex): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function hex([r, g, b]: [number, number, number]): Hex {
  return `#${[r, g, b].map(c => Math.round(Math.max(0, Math.min(255, c))).toString(16).padStart(2, '0')).join('')}`;
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function bilinear<T extends number[]>(p00: T, p01: T, p10: T, p11: T, u: number, v: number): number[] {
  return p00.map((_, i) => mix(mix(p00[i]!, p01[i]!, u), mix(p10[i]!, p11[i]!, u), v));
}

export function meshPoint(m: MeshPaint, row: number, col: number): MeshPoint {
  return m.points[row * m.cols + col]!;
}

/**
 * The mesh as small quads: each cell is split `steps` × `steps` times, and
 * each piece takes the color blended at its middle. Fine enough that the
 * steps don't show at any normal zoom.
 */
export function meshQuads(m: MeshPaint, width: number, height: number, steps = 12): MeshQuad[] {
  const quads: MeshQuad[] = [];
  for (let r = 0; r < m.rows - 1; r++) {
    for (let c = 0; c < m.cols - 1; c++) {
      const a = meshPoint(m, r, c);
      const b = meshPoint(m, r, c + 1);
      const d = meshPoint(m, r + 1, c);
      const e = meshPoint(m, r + 1, c + 1);
      const pos = (u: number, v: number): Vec => {
        const [x, y] = bilinear([a.x, a.y], [b.x, b.y], [d.x, d.y], [e.x, e.y], u, v);
        return { x: x! * width, y: y! * height };
      };
      const col = (u: number, v: number) => bilinear([...rgb(a.color), a.opacity], [...rgb(b.color), b.opacity], [...rgb(d.color), d.opacity], [...rgb(e.color), e.opacity], u, v);
      for (let i = 0; i < steps; i++) {
        for (let j = 0; j < steps; j++) {
          const u0 = j / steps;
          const u1 = (j + 1) / steps;
          const v0 = i / steps;
          const v1 = (i + 1) / steps;
          const [rr, gg, bb, oo] = col((u0 + u1) / 2, (v0 + v1) / 2);
          quads.push({ points: [pos(u0, v0), pos(u1, v0), pos(u1, v1), pos(u0, v1)], color: hex([rr!, gg!, bb!]), opacity: Math.round(oo! * m.opacity * 1000) / 1000 });
        }
      }
    }
  }
  return quads;
}

/** A mesh with evenly spread points, the corner colors clockwise from the top-left, and the inner points blended */
export function makeMesh(rows: number, cols: number, corners: [Hex, Hex, Hex, Hex]): MeshPaint {
  const points: MeshPoint[] = [];
  const cs = corners.map(rgb) as [number, number, number][];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u = c / (cols - 1);
      const v = r / (rows - 1);
      const [rr, gg, bb] = bilinear(cs[0]!, cs[1]!, cs[3]!, cs[2]!, u, v);
      points.push({ x: u, y: v, color: hex([rr!, gg!, bb!]), opacity: 1 });
    }
  }
  return { type: 'mesh', rows, cols, points, opacity: 1 };
}

/** A linear gradient across the box at an angle (degrees, 0 pointing up, clockwise like CSS) */
export function linearAtAngle(degrees: number): Pick<LinearPaint, 'from' | 'to'> {
  const r = (degrees * Math.PI) / 180;
  const dx = Math.sin(r) / 2;
  const dy = -Math.cos(r) / 2;
  const q = (n: number) => Math.round(n * 10000) / 10000;
  return { from: { x: q(0.5 - dx), y: q(0.5 - dy) }, to: { x: q(0.5 + dx), y: q(0.5 + dy) } };
}

/** The angle of a linear gradient, as CSS counts it (0 up, clockwise), for a layer of this size */
export function linearAngle(p: Pick<LinearPaint, 'from' | 'to'>, width = 1, height = 1): number {
  const dx = (p.to.x - p.from.x) * width;
  const dy = (p.to.y - p.from.y) * height;
  const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
  return Math.round(((deg % 360) + 360) % 360 * 100) / 100;
}

export function sortedStops(stops: readonly GradientStop[]): GradientStop[] {
  return [...stops].sort((a, b) => a.offset - b.offset);
}

/** The one color a paint is, or undefined for a gradient (its color depends on where you look) */
export function solidOf(p: Paint): { color: Hex; opacity: number } | undefined {
  return p.type === 'solid' ? { color: p.color, opacity: p.opacity } : undefined;
}

/** A color that stands for a paint where only one fits (a swatch, a stroke made from a fill) */
export function representativeColor(p: Paint): Hex {
  if (p.type === 'solid') return p.color;
  if (p.type === 'mesh') return p.points[0]!.color;
  if (p.type === 'pattern') return p.color;
  // An image has no one colour; a mid grey reads as "something's here" in a swatch
  if (p.type === 'image') return '#808080';
  return sortedStops(p.stops)[0]!.color;
}
