/**
 * What's under the pointer, and what a marquee touches.
 */

import { getNode, getPage } from '../model/tree.ts';
import { isContainer, type Drawing, type DrawNode, type Vec } from '../model/types.ts';
import { apply, invert } from './matrix.ts';
import { distanceToPath, insidePath } from './path.ts';
import { intersects, worldBounds, worldMatrix, type Box } from './transform.ts';

export interface HitOptions {
  /** Extra reach in page units around thin or tiny shapes (screen pixels ÷ zoom) */
  tolerance?: number;
}

function hitsShape(node: DrawNode, local: Vec, tolerance: number): boolean {
  const { width: w, height: h } = node;
  const inBox = (pad: number) => local.x >= -pad && local.y >= -pad && local.x <= w + pad && local.y <= h + pad;
  // A line-thin shape (no width or height) gets the tolerance, or it could never be clicked.
  const pad = w < tolerance * 2 || h < tolerance * 2 ? tolerance : 0;
  switch (node.type) {
    case 'ellipse': {
      if (pad) return inBox(pad);
      const rx = w / 2;
      const ry = h / 2;
      const dx = (local.x - rx) / rx;
      const dy = (local.y - ry) / ry;
      return dx * dx + dy * dy <= 1;
    }
    case 'path': {
      // The fill (when there is one) or within reach of the outline, as drawn.
      const reach = Math.max(tolerance, ...node.strokes.map(s => s.width / 2));
      if (node.fills.length > 0 && insidePath(node, local)) return true;
      return distanceToPath(node.subpaths, local) <= reach;
    }
    default:
      return inBox(pad);
  }
}

function localPoint(doc: Drawing, id: string, p: Vec): Vec | undefined {
  try {
    return apply(invert(worldMatrix(doc, id)), p);
  } catch {
    return undefined; // a zero-size box has no inverse; nothing to hit
  }
}

/**
 * The layers under a point, as a path from the top-level layer down to the
 * deepest one hit, or undefined for empty canvas. The view decides how deep
 * a click selects (top-level first, then inside on double-click).
 *
 * Hidden and locked layers are never hit. A frame that clips hides its
 * children outside its box; a group is hit only through its children.
 */
export function hitTest(doc: Drawing, pageId: string, p: Vec, options: HitOptions = {}): string[] | undefined {
  const tolerance = options.tolerance ?? 0;
  const page = getPage(doc, pageId);
  if (!page) return undefined;

  const visit = (id: string): string[] | undefined => {
    const node = getNode(doc, id);
    if (!node || !node.visible || node.locked) return undefined;
    const local = localPoint(doc, id, p);
    if (isContainer(node)) {
      const insideBox = local !== undefined && hitsShape(node, local, tolerance);
      if (!(node.type === 'frame' && node.clip && !insideBox)) {
        for (let i = node.children.length - 1; i >= 0; i--) {
          const hit = visit(node.children[i]!);
          if (hit) return [id, ...hit];
        }
      }
      return node.type === 'frame' && insideBox ? [id] : undefined;
    }
    return local !== undefined && hitsShape(node, local, tolerance) ? [id] : undefined;
  };

  for (let i = page.children.length - 1; i >= 0; i--) {
    const hit = visit(page.children[i]!);
    if (hit) return hit;
  }
  return undefined;
}

/**
 * The children of `parentId` (a page or container) whose box meets the
 * marquee, in paint order. Hidden and locked layers are left out.
 */
export function marqueeSelect(doc: Drawing, parentId: string, marquee: Box): string[] {
  const page = getPage(doc, parentId);
  const parent = page ? undefined : getNode(doc, parentId);
  const children = page?.children ?? (parent && isContainer(parent) ? parent.children : []);
  return children.filter(id => {
    const node = getNode(doc, id);
    return node && node.visible && !node.locked && intersects(worldBounds(doc, id), marquee);
  });
}
