/**
 * Angular and diamond gradients, which SVG has no paint server for.
 *
 * - Angular (conic) is drawn as thin wedges around the centre, each the
 *   gradient's colour at its middle angle. 240 wedges is a step of 1.5°,
 *   finer than a screen shows on a typical layer; CSS gets a real
 *   conic-gradient.
 * - Diamond is exact: inside each quadrant around the centre, the diamond's
 *   value |dx|/rx + |dy|/ry is linear, so each quadrant is an ordinary linear
 *   gradient clipped to that quadrant. SVG and CSS both draw it that way.
 *
 * Everything is in the layer's own coordinates (0,0 at its top-left).
 */

import type { AngularPaint, DiamondPaint, GradientStop, Hex, Vec } from '../model/types.ts';
import { sortedStops } from './mesh.ts';

const hexRgb = (h: Hex) => {
  const v = parseInt(h.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255] as const;
};
const rgbHex = (c: readonly number[]) => `#${c.map(n => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0')).join('')}`;

/** The colour and opacity at `t` (0 to 1) along stops, blending between neighbours as browsers do */
export function stopAt(stops: readonly GradientStop[], t: number): { color: Hex; opacity: number } {
  const s = sortedStops(stops);
  if (!s.length) return { color: '#000000', opacity: 0 };
  if (t <= s[0]!.offset) return { color: s[0]!.color, opacity: s[0]!.opacity };
  const last = s[s.length - 1]!;
  if (t >= last.offset) return { color: last.color, opacity: last.opacity };
  for (let i = 1; i < s.length; i++) {
    const b = s[i]!;
    if (t > b.offset) continue;
    const a = s[i - 1]!;
    const k = b.offset === a.offset ? 1 : (t - a.offset) / (b.offset - a.offset);
    const ca = hexRgb(a.color);
    const cb = hexRgb(b.color);
    return { color: rgbHex(ca.map((v, j) => v + (cb[j]! - v) * k)), opacity: a.opacity + (b.opacity - a.opacity) * k };
  }
  return { color: last.color, opacity: last.opacity };
}

export interface Wedge {
  points: [Vec, Vec, Vec];
  color: Hex;
  opacity: number;
}

const direction = (degrees: number): Vec => {
  const r = (degrees * Math.PI) / 180;
  return { x: Math.sin(r), y: -Math.cos(r) };
};

export const ANGULAR_WEDGES = 240;

/** An angular gradient as wedges that reach past every corner of the box */
export function angularWedges(p: AngularPaint, width: number, height: number, count = ANGULAR_WEDGES): Wedge[] {
  const c = { x: p.center.x * width, y: p.center.y * height };
  const reach = Math.max(...[[0, 0], [width, 0], [0, height], [width, height]].map(([x, y]) => Math.hypot(x! - c.x, y! - c.y))) * 1.05 + 2;
  const step = 360 / count;
  // Each wedge reaches a quarter step into the next, so no hairline shows between them
  const overlap = step * 0.25;
  const out: Wedge[] = [];
  for (let i = 0; i < count; i++) {
    const a0 = p.angle + i * step;
    const a1 = a0 + step + (i === count - 1 ? 0 : overlap);
    const d0 = direction(a0);
    const d1 = direction(a1);
    const { color, opacity } = stopAt(p.stops, (i + 0.5) / count);
    out.push({
      points: [c, { x: c.x + d0.x * reach, y: c.y + d0.y * reach }, { x: c.x + d1.x * reach, y: c.y + d1.y * reach }],
      color,
      opacity: opacity * p.opacity,
    });
  }
  return out;
}

export interface DiamondQuadrant {
  /** The quadrant's box, from the centre out past the layer's edges */
  box: { x: number; y: number; width: number; height: number };
  /** The linear gradient's ends: 0 at the centre, 1 on the diamond's edge */
  from: Vec;
  to: Vec;
}

/** A diamond gradient as four linear gradients, one per quadrant */
export function diamondQuadrants(p: DiamondPaint, width: number, height: number): DiamondQuadrant[] {
  const c = { x: p.center.x * width, y: p.center.y * height };
  const rx = Math.max(1e-6, p.radius.x * width);
  const ry = Math.max(1e-6, p.radius.y * height);
  // Far enough to cover the box from a centre anywhere in or near it
  const far = (width + height) * 2 + 10;
  const out: DiamondQuadrant[] = [];
  for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const) {
    // t = sx·dx/rx + sy·dy/ry is linear here; its gradient is g, and t = 1 at c + g/|g|²
    const g = { x: sx / rx, y: sy / ry };
    const g2 = g.x * g.x + g.y * g.y;
    const to = { x: c.x + g.x / g2, y: c.y + g.y / g2 };
    // Half a pixel past the axes so neighbours overlap instead of leaving a seam
    const x0 = sx > 0 ? c.x - 0.5 : c.x - far;
    const y0 = sy > 0 ? c.y - 0.5 : c.y - far;
    out.push({ box: { x: x0, y: y0, width: far + 0.5, height: far + 0.5 }, from: c, to });
  }
  return out;
}

/**
 * Where an image fill draws the whole image, in the layer's coordinates.
 * Fill covers the box (cropping the overflow), fit sits inside it, crop is
 * where the paint says, tile is one tile at the top-left.
 */
export function imagePlacement(
  p: { mode: 'fill' | 'fit' | 'crop' | 'tile'; aspect: number; crop?: { x: number; y: number; width: number; height: number }; tile?: number },
  width: number,
  height: number,
): { x: number; y: number; width: number; height: number } {
  const aspect = p.aspect > 0 ? p.aspect : 1;
  if (p.mode === 'crop' && p.crop) {
    return { x: p.crop.x * width, y: p.crop.y * height, width: p.crop.width * width, height: p.crop.height * height };
  }
  if (p.mode === 'tile') {
    const w = p.tile && p.tile > 0 ? p.tile : Math.min(width, 128);
    return { x: 0, y: 0, width: w, height: w / aspect };
  }
  const box = width / Math.max(height, 1e-6);
  const cover = p.mode !== 'fit';
  // Cover: the image's tighter side matches the box; fit: its looser side does
  const byWidth = cover ? aspect < box : aspect >= box;
  const w = byWidth ? width : height * aspect;
  const h = byWidth ? width / aspect : height;
  return { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h };
}
