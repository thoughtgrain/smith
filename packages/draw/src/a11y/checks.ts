/**
 * Accessibility checks on a drawing (docs/draw/plan.md, "Accessibility").
 *
 * - 1.1.1: a top-level frame (what gets exported) needs a label or the
 *   decorative mark, and so does an image, which keeps its label when a
 *   frame goes to code.
 * - 1.4.3: text needs 4.5:1 against what's behind it, 3:1 when large
 *   (24px, or 18.66px at weight 700 and up).
 *
 * Contrast is only reported when the background is certain: a solid, fully
 * opaque fill that covers the whole text box, or the page. Text over an
 * image, a partial overlap or a see-through layer is skipped, never guessed.
 */

import { ancestorsOf, getNode, paintOrder, pageOf } from '../model/tree.ts';
import type { Drawing, DrawNode, Hex, SolidPaint, TextNode } from '../model/types.ts';
import { contains, intersects, worldBounds } from '../geometry/transform.ts';

export interface A11yIssue {
  id: string;
  criterion: '1.1.1' | '1.4.3';
  message: string;
  /** For contrast issues: the ratio found and the one needed */
  ratio?: number;
  required?: number;
}

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

type Rgb = [number, number, number];

export function hexToRgb(hex: Hex): Rgb {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

export function luminance([r, g, b]: Rgb): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Paints `top` at `alpha` over `bottom` */
function blend(top: Rgb, bottom: Rgb, alpha: number): Rgb {
  return top.map((c, i) => c * alpha + bottom[i]! * (1 - alpha)) as Rgb;
}

/** The node's opacity times every container's around it */
function effectiveOpacity(doc: Drawing, node: DrawNode): number {
  return ancestorsOf(doc, node.id).reduce((o, id) => o * (getNode(doc, id)?.opacity ?? 1), node.opacity);
}

function isVisible(doc: Drawing, node: DrawNode): boolean {
  return node.visible && ancestorsOf(doc, node.id).every(id => getNode(doc, id)?.visible !== false);
}

export function isLargeText(node: Pick<TextNode, 'fontSize' | 'fontWeight'>): boolean {
  return node.fontSize >= 24 || (node.fontSize >= 18.66 && node.fontWeight >= 700);
}

/** The solid colour behind a text layer, or undefined when it isn't certain */
function backgroundOf(doc: Drawing, text: TextNode): Rgb | undefined {
  const page = pageOf(doc, text.id);
  if (!page) return undefined;
  const order = paintOrder(doc, page.id);
  const box = worldBounds(doc, text.id);
  const own = new Set([text.id]);
  for (let i = order.indexOf(text) - 1; i >= 0; i--) {
    const node = order[i]!;
    if (own.has(node.id) || node.type === 'group' || !isVisible(doc, node)) continue;
    const b = worldBounds(doc, node.id);
    if (!intersects(b, box)) continue;
    // Anything partly behind the text, or not a plain solid colour, makes the background unknown.
    if (node.type === 'image' || node.type === 'text') return undefined;
    if (node.fills.length === 0) continue;
    if (!contains(b, box) || node.rotation % 90 !== 0 || node.type === 'ellipse' || node.type === 'path') return undefined;
    const top = node.fills[node.fills.length - 1]!;
    // A gradient's color depends on where the text sits on it: uncertain, so not guessed
    if (top.type !== 'solid' || top.opacity < 1 || effectiveOpacity(doc, node) < 1) return undefined;
    return hexToRgb(top.color);
  }
  return hexToRgb(page.background);
}

export function checkDrawing(doc: Drawing): A11yIssue[] {
  const issues: A11yIssue[] = [];
  const labelled = (n: DrawNode) => n.a11y.decorative === true || (n.a11y.label?.trim() ?? '') !== '';

  for (const page of doc.pages) {
    for (const id of page.children) {
      const node = getNode(doc, id);
      if (node?.type === 'frame' && !labelled(node)) {
        issues.push({ id, criterion: '1.1.1', message: `${node.name} has no label, so its export has no text alternative. Add one, or mark it decorative.` });
      }
    }
  }

  for (const node of Object.values(doc.nodes)) {
    if (!isVisible(doc, node)) continue;
    if (node.type === 'image' && !labelled(node)) {
      issues.push({ id: node.id, criterion: '1.1.1', message: `${node.name} has no label. Describe what it shows, or mark it decorative.` });
    }
    if (node.type === 'text' && node.text.trim() && node.fills[0]?.type === 'solid') {
      const bg = backgroundOf(doc, node);
      if (!bg) continue;
      const fill = node.fills[0] as SolidPaint;
      const fg = blend(hexToRgb(fill.color), bg, fill.opacity * effectiveOpacity(doc, node));
      const ratio = contrastRatio(fg, bg);
      const required = isLargeText(node) ? 3 : 4.5;
      if (ratio < required) {
        const shown = Math.floor(ratio * 100) / 100;
        issues.push({
          id: node.id,
          criterion: '1.4.3',
          ratio: shown,
          required,
          message: `${node.name} is ${shown}:1 against its background; ${isLargeText(node) ? 'large ' : ''}text needs ${required}:1.`,
        });
      }
    }
  }
  return issues;
}
