/**
 * Pattern fills: each built-in tile as SVG markup on a 1 × 1 tile, plus the `<pattern>` that
 * repeats it. The canvas, the SVG export and the CSS export (as a data-URI SVG image) all use
 * this one markup, so a pattern looks the same in all three.
 *
 * Tiles are drawn so they meet seamlessly: lines and waves run edge to edge, diagonals are
 * repeated a tile over on each side so the corners join up.
 */

import type { PatternPaint } from '../model/types.ts';
import { starPoints } from './shapes.ts';

const n = (v: number) => String(Math.round(v * 10000) / 10000);

/** The tile's shapes in a unit square, filled (or stroked, for waves) with `color` */
export function patternTileMarkup(p: Pick<PatternPaint, 'pattern' | 'color'>): string {
  const c = p.color;
  switch (p.pattern) {
    case 'dots':
      return `<circle cx="0.5" cy="0.5" r="0.18" fill="${c}"/>`;
    case 'lines':
      return `<rect x="0" y="0.4" width="1" height="0.2" fill="${c}"/>`;
    case 'grid':
      return `<rect x="0" y="0" width="1" height="0.08" fill="${c}"/><rect x="0" y="0" width="0.08" height="1" fill="${c}"/>`;
    case 'checks':
      return `<rect x="0" y="0" width="0.5" height="0.5" fill="${c}"/><rect x="0.5" y="0.5" width="0.5" height="0.5" fill="${c}"/>`;
    case 'crosshatch': {
      // Both diagonals, each drawn three times (a tile left and right) so they cross tile edges cleanly
      const band = (dx: number, flip: boolean) => {
        const w = 0.06;
        const pts = flip
          ? [[dx - w, 1], [dx + w, 1], [dx + 1 + w, 0], [dx + 1 - w, 0]]
          : [[dx - w, 0], [dx + w, 0], [dx + 1 + w, 1], [dx + 1 - w, 1]];
        return `<polygon points="${pts.map(([x, y]) => `${n(x!)},${n(y!)}`).join(' ')}" fill="${c}"/>`;
      };
      return [-1, 0, 1].flatMap(dx => [band(dx, false), band(dx, true)]).join('');
    }
    case 'waves':
      return `<path d="M0 0.5C0.25 0.2 0.25 0.2 0.5 0.5S0.75 0.8 1 0.5" fill="none" stroke="${c}" stroke-width="0.12" stroke-linecap="butt"/>`;
    case 'triangles':
      return `<polygon points="0.5,0.18 0.84,0.78 0.16,0.78" fill="${c}"/>`;
    case 'stars': {
      const pts = starPoints(0.7, 0.7, 5).map(q => `${n(q.x + 0.15)},${n(q.y + 0.15)}`).join(' ');
      return `<polygon points="${pts}" fill="${c}"/>`;
    }
  }
}

/** A layer drawn as SVG at its own top-left, ready to be a pattern's tile */
export interface LayerTile {
  markup: string;
  width: number;
  height: number;
}

/**
 * A `<pattern>` paint server in user space: one tile `scale` across, turned by `angle`. With a
 * layer tile the tile is that layer, scaled to `scale` wide and as tall as its proportions make it.
 */
export function patternMarkup(id: string, p: PatternPaint, tile?: LayerTile): string {
  const s = Math.max(1, p.scale);
  const turn = p.angle ? ` patternTransform="rotate(${n(p.angle)})"` : '';
  if (tile && tile.width > 0 && tile.height > 0) {
    const k = s / tile.width;
    const h = Math.max(1, tile.height * k);
    const bg = p.background ? `<rect width="${n(s)}" height="${n(h)}" fill="${p.background}"/>` : '';
    return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${n(s)}" height="${n(h)}"${turn}>${bg}<g transform="scale(${n(k)})">${tile.markup}</g></pattern>`;
  }
  const bg = p.background ? `<rect width="${n(s)}" height="${n(s)}" fill="${p.background}"/>` : '';
  return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${n(s)}" height="${n(s)}"${turn}>${bg}<g transform="scale(${n(s)})">${patternTileMarkup(p)}</g></pattern>`;
}

/**
 * The pattern over a whole `width` × `height` box as a standalone SVG, for CSS's background-image.
 * A rotated tiling only repeats in its own turned axes, so CSS gets the box itself, not a tile.
 */
export function patternSvg(p: PatternPaint, width: number, height: number, tile?: LayerTile): string {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(w)}" height="${n(h)}" viewBox="0 0 ${n(w)} ${n(h)}"><defs>${patternMarkup('p', p, tile)}</defs><rect width="100%" height="100%" fill="url(#p)"${p.opacity < 1 ? ` opacity="${n(p.opacity)}"` : ''}/></svg>`;
}
