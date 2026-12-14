/**
 * Paints as CSS: a color, or a background (stacked when a layer has several
 * fills, the last on top, as the canvas paints them).
 */

import type { Paint } from '../model/types.ts';

/** #rrggbb at an opacity, as the shortest CSS color that says it */
export function cssColor(hex: string, opacity: number): string {
  if (opacity >= 1) return hex;
  const v = parseInt(hex.slice(1), 16);
  const a = Math.round(opacity * 1000) / 1000;
  return `rgb(${(v >> 16) & 255} ${(v >> 8) & 255} ${v & 255} / ${a})`;
}

/** One paint as a CSS image, for stacking in `background` */
export function paintImage(p: Paint): string {
  const c = cssColor(p.color, p.opacity);
  return `linear-gradient(${c}, ${c})`;
}

export function paintCss(paints: readonly Paint[], as: 'background' | 'color'): Record<string, string | undefined> {
  const visible = paints.filter(p => p.opacity > 0);
  if (as === 'color') {
    const top = visible[visible.length - 1];
    return { color: top ? cssColor(top.color, top.opacity) : undefined };
  }
  if (visible.length === 0) return {};
  if (visible.length === 1) return { 'background-color': cssColor(visible[0]!.color, visible[0]!.opacity) };
  return { background: [...visible].reverse().map(paintImage).join(', ') };
}
