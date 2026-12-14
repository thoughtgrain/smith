/**
 * Styles, like Figma's: a named paint, text style, effect stack or set of layout grids that layers
 * use by reference. As with variables, the layer keeps the style's values in its own properties, so
 * drawing and exporting don't need to know about styles; `syncStyles` rewrites the users whenever a
 * style changes, in the same batch as the change.
 *
 * Variables win over styles: a property that's both styled and bound shows the variable, because
 * the binding is the more specific choice (it's what Figma does with a variable inside a layer that
 * also has a style). The caller runs styles first, then variables.
 */

import { getNode } from '../model/tree.ts';
import type { DrawNode, Drawing, Style, StyleKind, StyleRefs } from '../model/types.ts';
import type { Op } from '../ops/ops.ts';
import { syncVariables } from './variables.ts';

/** The style kind each slot takes */
export const SLOT_KIND: Record<keyof StyleRefs, StyleKind> = { fill: 'paint', stroke: 'paint', text: 'text', effect: 'effect', grid: 'grid' };

/** Which slots a layer has: text takes a text style and its fill; only frames take grid styles */
export function styleSlots(node: DrawNode): (keyof StyleRefs)[] {
  const slots: (keyof StyleRefs)[] = ['fill'];
  if (node.type !== 'text') slots.push('stroke');
  if (node.type === 'text') slots.push('text');
  slots.push('effect');
  if (node.type === 'frame') slots.push('grid');
  return slots;
}

export function findStyle(doc: Drawing, id: string): Style | undefined {
  return (doc.styles ?? []).find(s => s.id === id);
}

/** The properties a style gives a layer in one slot */
export function styleProps(node: DrawNode, slot: keyof StyleRefs, style: Style): Record<string, unknown> {
  switch (slot) {
    case 'fill':
      if (style.type !== 'paint') return {};
      // Text takes one colour: the style's top paint
      return { fills: node.type === 'text' ? style.paints.slice(-1) : style.paints.map(p => ({ ...p })) };
    case 'stroke': {
      if (style.type !== 'paint') return {};
      const top = [...style.paints].reverse().find(p => p.type === 'solid');
      if (!top || top.type !== 'solid') return {};
      const strokes = node.strokes.length
        ? node.strokes.map((s, i) => (i === 0 ? { ...s, paint: { ...top } } : s))
        : [{ paint: { ...top }, width: 1, cap: 'round' as const, join: 'round' as const, dash: [] }];
      return { strokes };
    }
    case 'text':
      if (style.type !== 'text' || node.type !== 'text') return {};
      return { fontFamily: style.fontFamily, fontWeight: style.fontWeight, fontSize: style.fontSize, lineHeight: style.lineHeight, letterSpacing: style.letterSpacing, italic: style.italic, textCase: style.textCase, decoration: style.decoration };
    case 'effect':
      return style.type === 'effect' ? { effects: style.effects.length ? style.effects.map(e => ({ ...e })) : undefined } : {};
    case 'grid':
      return style.type === 'grid' && node.type === 'frame' ? { grids: style.grids.length ? style.grids.map(g => ({ ...g })) : undefined } : {};
  }
}

function differs(node: DrawNode, props: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) {
    if (JSON.stringify((node as unknown as Record<string, unknown>)[k]) !== JSON.stringify(v)) out[k] = v;
  }
  return out;
}

/** What a layer's styles give it right now (only what differs from what it has) */
export function styledProps(doc: Drawing, node: DrawNode): Record<string, unknown> {
  if (!node.styleRefs) return {};
  const props: Record<string, unknown> = {};
  for (const [slot, id] of Object.entries(node.styleRefs) as [keyof StyleRefs, string][]) {
    const style = findStyle(doc, id);
    if (style) Object.assign(props, styleProps({ ...node, ...props } as DrawNode, slot, style));
  }
  return differs(node, props);
}

/** `set` ops that bring every styled layer up to date */
export function syncStyles(doc: Drawing): Op[] {
  const ops: Op[] = [];
  for (const node of Object.values(doc.nodes)) {
    if (!node.styleRefs) continue;
    const props = styledProps(doc, node);
    if (Object.keys(props).length) ops.push({ type: 'set', id: node.id, props });
  }
  return ops;
}

/**
 * Applies a style to layers in one slot, or with null detaches it (the layer keeps the look, and
 * loses the link). Bindings on the same properties are re-applied after, so variables still win.
 */
export function applyStyleOps(doc: Drawing, ids: readonly string[], slot: keyof StyleRefs, styleId: string | null): Op[] {
  const style = styleId ? findStyle(doc, styleId) : undefined;
  if (styleId && !style) return [];
  const ops: Op[] = [];
  let next = doc;
  for (const id of ids) {
    const node = getNode(doc, id);
    if (!node || node.locked || !styleSlots(node).includes(slot)) continue;
    const refs = { ...(node.styleRefs ?? {}) };
    if (styleId) refs[slot] = styleId;
    else delete refs[slot];
    const styleRefs = Object.keys(refs).length ? refs : undefined;
    const props = { styleRefs, ...(style ? styleProps(node, slot, style) : {}) };
    ops.push({ type: 'set', id, props });
    next = { ...next, nodes: { ...next.nodes, [id]: { ...node, ...props } as DrawNode } };
  }
  return [...ops, ...syncVariables(next, ids)];
}

/** Replaces the drawing's styles and brings every user up to date (then variables, which win), in one batch */
export function setStylesOps(doc: Drawing, styles: Style[]): Op[] {
  const next: Drawing = { ...doc, styles };
  const restyle = syncStyles(next);
  let after = next;
  for (const op of restyle) {
    if (op.type !== 'set') continue;
    after = { ...after, nodes: { ...after.nodes, [op.id]: { ...after.nodes[op.id]!, ...op.props } as DrawNode } };
  }
  return [{ type: 'doc.set', props: { styles } }, ...restyle, ...syncVariables(after, restyle.map(o => (o as { id: string }).id))];
}

/** A new style that captures a layer's current look in one slot */
export function styleFromLayer(node: DrawNode, slot: keyof StyleRefs, id: string, name: string): Style | undefined {
  switch (slot) {
    case 'fill': return { id, name, type: 'paint', paints: node.fills.map(p => ({ ...p })) };
    case 'stroke': return node.strokes[0] ? { id, name, type: 'paint', paints: [{ ...node.strokes[0].paint }] } : undefined;
    case 'text': return node.type === 'text' ? { id, name, type: 'text', fontFamily: node.fontFamily, fontWeight: node.fontWeight, fontSize: node.fontSize, lineHeight: node.lineHeight, letterSpacing: node.letterSpacing, italic: node.italic, ...(node.textCase ? { textCase: node.textCase } : {}), ...(node.decoration ? { decoration: node.decoration } : {}) } : undefined;
    case 'effect': return { id, name, type: 'effect', effects: (node.effects ?? []).map(e => ({ ...e })) };
    case 'grid': return node.type === 'frame' ? { id, name, type: 'grid', grids: (node.grids ?? []).map(g => ({ ...g })) } : undefined;
  }
}

/** Every layer using a style */
export function layersUsingStyle(doc: Drawing, styleId: string): string[] {
  return Object.values(doc.nodes).filter(n => n.styleRefs && Object.values(n.styleRefs).includes(styleId)).map(n => n.id);
}
