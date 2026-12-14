/**
 * Effects (shadows and blurs) and blend modes, for both exports.
 *
 * I keep the maths in one place so SVG and CSS agree with each other and with the canvas. Figma's
 * blur numbers are the visual radius; a Gaussian's standard deviation is about half of that, so
 * SVG's `stdDeviation` and CSS's `blur()` both get `blur / 2`. CSS `box-shadow` already takes the
 * radius, so shadows pass through as they are.
 */

import type { DrawNode, Effect, Hex, ShadowEffect } from '../model/types.ts';

const r3 = (v: number) => String(Math.round(v * 1000) / 1000 + 0);

/** `#rrggbb` plus an opacity as `rgba()`, for CSS and SVG flood colours */
export function rgba(hex: Hex, opacity: number): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h.slice(0, 6);
  const v = Number.parseInt(full, 16);
  if (Number.isNaN(v)) return `rgba(0, 0, 0, ${r3(opacity)})`;
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${r3(Math.max(0, Math.min(1, opacity)))})`;
}

/** The effects that draw: visible ones with something to show */
export function liveEffects(node: DrawNode): Effect[] {
  return (node.effects ?? []).filter(e => {
    if (!e.visible) return false;
    return 'radius' in e ? e.radius > 0 : e.opacity > 0;
  });
}

/** How far an effect reaches past the layer's edges, so a filter region doesn't crop it */
export function effectReach(effects: readonly Effect[]): number {
  let pad = 0;
  for (const e of effects) {
    if (e.type === 'drop-shadow') pad = Math.max(pad, e.blur * 1.5 + Math.max(0, e.spread) + Math.max(Math.abs(e.x), Math.abs(e.y)));
    else if (e.type === 'layer-blur') pad = Math.max(pad, e.radius * 1.5);
  }
  return Math.ceil(pad);
}

/**
 * An SVG `<filter>` for a layer's shadows and layer blur, or nothing when it has none.
 *
 * The stack matches Figma: drop shadows underneath, the layer, inner shadows on top of the layer,
 * and a layer blur over the lot. Background blur needs what's behind the layer, which SVG can't
 * reach from inside a filter, so it's left to the CSS export (`backdrop-filter`).
 */
export function svgFilter(id: string, node: DrawNode, bounds?: { width: number; height: number }): string {
  const effects = liveEffects(node).filter(e => e.type !== 'background-blur');
  if (!effects.length) return '';
  const steps: string[] = [];
  const under: string[] = [];
  const over: string[] = [];
  effects.forEach((e, i) => {
    if (e.type === 'drop-shadow') under.push(dropShadow(steps, e, `d${i}`));
    else if (e.type === 'inner-shadow') over.push(innerShadow(steps, e, `i${i}`));
  });
  const merged = [...under, 'SourceGraphic', ...over].map(r => `<feMergeNode in="${r}"/>`).join('');
  steps.push(`<feMerge result="stack">${merged}</feMerge>`);
  const blur = effects.find(e => e.type === 'layer-blur');
  if (blur && blur.type === 'layer-blur') steps.push(`<feGaussianBlur in="stack" stdDeviation="${r3(blur.radius / 2)}"/>`);

  const pad = effectReach(effects);
  const region = bounds
    ? `filterUnits="userSpaceOnUse" x="${-pad}" y="${-pad}" width="${r3(bounds.width + pad * 2)}" height="${r3(bounds.height + pad * 2)}"`
    : 'x="-50%" y="-50%" width="200%" height="200%"';
  return `<filter id="${id}" ${region} color-interpolation-filters="sRGB">${steps.join('')}</filter>`;
}

function dropShadow(steps: string[], e: ShadowEffect, key: string): string {
  let src = 'SourceAlpha';
  if (e.spread) {
    steps.push(`<feMorphology in="SourceAlpha" operator="${e.spread > 0 ? 'dilate' : 'erode'}" radius="${r3(Math.abs(e.spread))}" result="${key}s"/>`);
    src = `${key}s`;
  }
  steps.push(
    `<feOffset in="${src}" dx="${r3(e.x)}" dy="${r3(e.y)}" result="${key}o"/>`,
    `<feGaussianBlur in="${key}o" stdDeviation="${r3(e.blur / 2)}" result="${key}b"/>`,
    `<feFlood flood-color="${e.color}" flood-opacity="${r3(e.opacity)}" result="${key}c"/>`,
    `<feComposite in="${key}c" in2="${key}b" operator="in" result="${key}"/>`,
  );
  return key;
}

function innerShadow(steps: string[], e: ShadowEffect, key: string): string {
  // Everything outside the shape, nudged and softened, then kept only where it falls inside it
  steps.push(`<feComponentTransfer in="SourceAlpha" result="${key}n"><feFuncA type="table" tableValues="1 0"/></feComponentTransfer>`);
  let src = `${key}n`;
  if (e.spread) {
    steps.push(`<feMorphology in="${src}" operator="dilate" radius="${r3(Math.abs(e.spread))}" result="${key}s"/>`);
    src = `${key}s`;
  }
  steps.push(
    `<feOffset in="${src}" dx="${r3(e.x)}" dy="${r3(e.y)}" result="${key}o"/>`,
    `<feGaussianBlur in="${key}o" stdDeviation="${r3(e.blur / 2)}" result="${key}b"/>`,
    `<feComposite in="${key}b" in2="SourceAlpha" operator="in" result="${key}m"/>`,
    `<feFlood flood-color="${e.color}" flood-opacity="${r3(e.opacity)}" result="${key}c"/>`,
    `<feComposite in="${key}c" in2="${key}m" operator="in" result="${key}"/>`,
  );
  return key;
}

/**
 * CSS for a layer's effects and blend mode. Boxes take `box-shadow`; text takes `text-shadow`
 * (which has no spread or inset, so those are dropped and noted); vectors take
 * `filter: drop-shadow()`, which follows their outline.
 */
export function cssEffects(node: DrawNode): { decls: Record<string, string | undefined>; notes: string[] } {
  const decls: Record<string, string | undefined> = {};
  const notes: string[] = [];
  const effects = liveEffects(node);
  const shadows = effects.filter((e): e is ShadowEffect => e.type === 'drop-shadow' || e.type === 'inner-shadow');
  const filters: string[] = [];

  if (shadows.length) {
    if (node.type === 'text') {
      const drops = shadows.filter(s => s.type === 'drop-shadow');
      if (drops.length) decls['text-shadow'] = drops.map(s => `${px(s.x)} ${px(s.y)} ${px(s.blur)} ${rgba(s.color, s.opacity)}`).join(', ');
      if (drops.length < shadows.length || drops.some(s => s.spread)) notes.push('text-shadow has no inner shadows or spread, so those are left out');
    } else if (node.type === 'path') {
      for (const s of shadows) {
        if (s.type === 'drop-shadow') filters.push(`drop-shadow(${px(s.x)} ${px(s.y)} ${px(s.blur / 2)} ${rgba(s.color, s.opacity)})`);
      }
      if (shadows.some(s => s.type === 'inner-shadow')) notes.push('CSS can’t put an inner shadow on a vector outline, so it’s left out');
    } else {
      decls['box-shadow'] = shadows
        .map(s => `${s.type === 'inner-shadow' ? 'inset ' : ''}${px(s.x)} ${px(s.y)} ${px(s.blur)} ${px(s.spread)} ${rgba(s.color, s.opacity)}`)
        .join(', ');
    }
  }
  const blur = effects.find(e => e.type === 'layer-blur');
  if (blur && blur.type === 'layer-blur') filters.push(`blur(${px(blur.radius / 2)})`);
  if (filters.length) decls.filter = filters.join(' ');
  const glass = effects.find(e => e.type === 'background-blur');
  if (glass && glass.type === 'background-blur') {
    decls['backdrop-filter'] = `blur(${px(glass.radius / 2)})`;
    decls['-webkit-backdrop-filter'] = decls['backdrop-filter'];
  }
  if (node.blendMode && node.blendMode !== 'normal') decls['mix-blend-mode'] = node.blendMode;
  return { decls, notes };
}

function px(v: number): string {
  return v === 0 ? '0' : `${r3(v)}px`;
}
