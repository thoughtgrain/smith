/**
 * Paints as CSS: a color, or a background (stacked when a layer has several
 * fills, the last on top, as the canvas paints them).
 *
 * Linear and radial gradients map exactly: the stop positions are worked out
 * on CSS's own gradient line, which runs corner to corner for the angle. CSS
 * has no mesh gradient, so a mesh becomes one soft radial gradient per point
 * over the average color: close, not exact, and the export says so.
 */

import type { Paint, PatternPaint } from '../model/types.ts';
import type { LayerTile } from '../geometry/pattern.ts';

/** Looks up a pattern fill's layer tile, when the caller has the drawing */
export type TileResolver = (p: PatternPaint) => LayerTile | undefined;
import { linearAngle, meshPoint, sortedStops } from '../geometry/mesh.ts';
import { patternSvg } from '../geometry/pattern.ts';

/** #rrggbb at an opacity, as the shortest CSS color that says it */
export function cssColor(hex: string, opacity: number): string {
  if (opacity >= 1) return hex;
  const v = parseInt(hex.slice(1), 16);
  const a = Math.round(opacity * 1000) / 1000;
  return `rgb(${(v >> 16) & 255} ${(v >> 8) & 255} ${v & 255} / ${a})`;
}

const pct = (n: number) => `${Math.round(n * 10000) / 100}%`;

/** One paint as a CSS image, for `background`. `width` and `height` are the layer's. */
export function paintImage(p: Paint, width = 100, height = 100, tiles?: TileResolver): string {
  if (p.type === 'solid') {
    const c = cssColor(p.color, p.opacity);
    return `linear-gradient(${c}, ${c})`;
  }
  if (p.type === 'linear') {
    const angle = linearAngle(p, width, height);
    const r = (angle * Math.PI) / 180;
    const dir = { x: Math.sin(r), y: -Math.cos(r) };
    const length = Math.abs(width * dir.x) + Math.abs(height * dir.y) || 1;
    // Where a point in the box falls on CSS's gradient line, 0 to 1
    const along = (pt: { x: number; y: number }) => ((pt.x - 0.5) * width * dir.x + (pt.y - 0.5) * height * dir.y) / length + 0.5;
    const a = along(p.from);
    const b = along(p.to);
    const stops = sortedStops(p.stops).map(s => `${cssColor(s.color, s.opacity * p.opacity)} ${pct(a + s.offset * (b - a))}`);
    return `linear-gradient(${Math.round(angle * 100) / 100}deg, ${stops.join(', ')})`;
  }
  if (p.type === 'radial') {
    const stops = sortedStops(p.stops).map(s => `${cssColor(s.color, s.opacity * p.opacity)} ${pct(s.offset)}`);
    return `radial-gradient(${pct(p.radius.x)} ${pct(p.radius.y)} at ${pct(p.center.x)} ${pct(p.center.y)}, ${stops.join(', ')})`;
  }
  if (p.type === 'pattern') {
    // The pattern over the whole box, as an SVG image stretched to it (exact, rotation included)
    const svg = patternSvg(p, width, height, tiles?.(p));
    return `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27')}") 0 0 / 100% 100% no-repeat`;
  }
  // Mesh: a soft glow of each point's color over the average
  const glows: string[] = [];
  const spreadX = 1 / (p.cols - 1);
  const spreadY = 1 / (p.rows - 1);
  for (let r = 0; r < p.rows; r++) {
    for (let c = 0; c < p.cols; c++) {
      const pt = meshPoint(p, r, c);
      glows.push(`radial-gradient(${pct(spreadX * 1.2)} ${pct(spreadY * 1.2)} at ${pct(pt.x)} ${pct(pt.y)}, ${cssColor(pt.color, pt.opacity * p.opacity)}, transparent)`);
    }
  }
  const avg = p.points.reduce((acc, pt) => {
    const v = parseInt(pt.color.slice(1), 16);
    return [acc[0]! + ((v >> 16) & 255), acc[1]! + ((v >> 8) & 255), acc[2]! + (v & 255)];
  }, [0, 0, 0]).map(n => Math.round(n / p.points.length));
  const base = `#${avg.map(n => n.toString(16).padStart(2, '0')).join('')}`;
  glows.push(`linear-gradient(${cssColor(base, p.opacity)}, ${cssColor(base, p.opacity)})`);
  return glows.join(', ');
}

export function paintCss(paints: readonly Paint[], as: 'background' | 'color', width = 100, height = 100, tiles?: TileResolver): Record<string, string | undefined> {
  const visible = paints.filter(p => p.opacity > 0);
  if (as === 'color') {
    // Text and strokes take one color: the top paint's, or its first stop's
    const top = visible[visible.length - 1];
    if (!top) return { color: undefined };
    if (top.type === 'solid') return { color: cssColor(top.color, top.opacity) };
    if (top.type === 'pattern') return { color: cssColor(top.color, top.opacity) };
    const first = top.type === 'mesh' ? top.points[0]! : sortedStops(top.stops)[0]!;
    return { color: cssColor(first.color, first.opacity * top.opacity) };
  }
  if (visible.length === 0) return {};
  if (visible.length === 1 && visible[0]!.type === 'solid') return { 'background-color': cssColor(visible[0]!.color, visible[0]!.opacity) };
  return { background: [...visible].reverse().map(p => paintImage(p, width, height, tiles)).join(', ') };
}
