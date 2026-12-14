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
import { diamondQuadrants, imagePlacement } from '../geometry/gradients.ts';

/** #rrggbb at an opacity, as the shortest CSS color that says it */
export function cssColor(hex: string, opacity: number): string {
  if (opacity >= 1) return hex;
  const v = parseInt(hex.slice(1), 16);
  const a = Math.round(opacity * 1000) / 1000;
  return `rgb(${(v >> 16) & 255} ${(v >> 8) & 255} ${v & 255} / ${a})`;
}

const pct = (n: number) => `${Math.round(n * 10000) / 100}%`;

/** Where a fill's image file is, for an image paint in CSS */
export type AssetResolver = (asset: string) => string | undefined;

const px = (n: number) => `${Math.round(n * 100) / 100}px`;

/** One paint as a CSS image, for `background`. `width` and `height` are the layer's. */
export function paintImage(p: Paint, width = 100, height = 100, tiles?: TileResolver, assets?: AssetResolver): string {
  return paintLayers(p, width, height, tiles, assets).join(', ');
}

/**
 * One paint as one or more background layers. Most paints are one layer; a
 * diamond is four (one per quadrant, see gradients.ts).
 */
export function paintLayers(p: Paint, width = 100, height = 100, tiles?: TileResolver, assets?: AssetResolver): string[] {
  if (p.type === 'angular') {
    const stops = sortedStops(p.stops).map(s => `${cssColor(s.color, s.opacity * p.opacity)} ${pct(s.offset)}`);
    return [`conic-gradient(from ${Math.round(p.angle * 100) / 100}deg at ${pct(p.center.x)} ${pct(p.center.y)}, ${stops.join(', ')})`];
  }
  if (p.type === 'diamond') {
    // Each quadrant is a linear gradient sized to the part of the box it covers
    return diamondQuadrants(p, width, height).flatMap(q => {
      const x0 = Math.max(0, q.box.x);
      const y0 = Math.max(0, q.box.y);
      const x1 = Math.min(width, q.box.x + q.box.width);
      const y1 = Math.min(height, q.box.y + q.box.height);
      if (x1 - x0 <= 0.01 || y1 - y0 <= 0.01) return [];
      const w = x1 - x0;
      const h = y1 - y0;
      const local = { type: 'linear' as const, from: { x: (q.from.x - x0) / w, y: (q.from.y - y0) / h }, to: { x: (q.to.x - x0) / w, y: (q.to.y - y0) / h }, stops: p.stops, opacity: p.opacity };
      return [`${paintLayers(local, w, h)[0]} ${px(x0)} ${px(y0)} / ${px(w)} ${px(h)} no-repeat`];
    });
  }
  if (p.type === 'image') {
    // CSS has no per-layer opacity for an image; the export notes it when it's below 100%
    const url = `url("${(assets?.(p.asset) ?? `assets/${p.asset}`).replace(/"/g, '%22')}")`;
    if (p.mode === 'fill') return [`${url} center / cover no-repeat`];
    if (p.mode === 'fit') return [`${url} center / contain no-repeat`];
    const at = imagePlacement(p, width, height);
    if (p.mode === 'tile') return [`${url} 0 0 / ${px(at.width)} ${px(at.height)} repeat`];
    return [`${url} ${px(at.x)} ${px(at.y)} / ${px(at.width)} ${px(at.height)} no-repeat`];
  }
  return [paintOne(p, width, height, tiles)];
}

function paintOne(p: Exclude<Paint, { type: 'angular' | 'diamond' | 'image' }>, width: number, height: number, tiles?: TileResolver): string {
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

export function paintCss(paints: readonly Paint[], as: 'background' | 'color', width = 100, height = 100, tiles?: TileResolver, assets?: AssetResolver): Record<string, string | undefined> {
  const visible = paints.filter(p => p.opacity > 0);
  if (as === 'color') {
    // Text and strokes take one color: the top paint's, or its first stop's
    const top = visible[visible.length - 1];
    if (!top) return { color: undefined };
    if (top.type === 'solid') return { color: cssColor(top.color, top.opacity) };
    if (top.type === 'pattern') return { color: cssColor(top.color, top.opacity) };
    if (top.type === 'image') return { color: undefined };
    const first = top.type === 'mesh' ? top.points[0]! : sortedStops(top.stops)[0]!;
    return { color: cssColor(first.color, first.opacity * top.opacity) };
  }
  if (visible.length === 0) return {};
  const blended = visible.some(p => p.blendMode && p.blendMode !== 'normal');
  if (visible.length === 1 && visible[0]!.type === 'solid' && !blended) return { 'background-color': cssColor(visible[0]!.color, visible[0]!.opacity) };
  // The last fill is on top in Draw and first in CSS; each fill's blend mode repeats for each of its layers
  const top = [...visible].reverse();
  const layers = top.map(p => paintLayers(p, width, height, tiles, assets));
  return {
    background: layers.flat().join(', '),
    'background-blend-mode': blended ? top.flatMap((p, i) => layers[i]!.map(() => p.blendMode ?? 'normal')).join(', ') : undefined,
  };
}
