/**
 * Resizing and rotating with handles. Each function returns ops for the
 * caller to commit (with a merge key, so one drag is one undo step), and
 * works from the layers as they were when the drag began: pass the drawing
 * from the start of the gesture, not the one after the last pointer move.
 */

import { getNode, getPage, topmostOf } from '../model/tree.ts';
import { inFlow, isContainer, type Drawing, type DrawNode, type SizeLimits, type Vec } from '../model/types.ts';
import { clampTo, constrainedBox } from './constraints.ts';
import type { NodeProps, Op } from '../ops/ops.ts';
import { apply, invert, applyVector, type Matrix } from './matrix.ts';
import { localMatrix, parentMatrix, unionBounds, worldBounds, worldMatrix, type Box } from './transform.ts';

export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export interface ResizeOptions {
  /** Shift: keep the width-to-height ratio */
  keepRatio?: boolean;
  /** Option: resize about the centre instead of the opposite side */
  fromCenter?: boolean;
  /** The layer's min and max sizes; the box stops at them */
  limits?: SizeLimits;
}

/** Smallest size a handle can make, in page units; no flips through zero */
export const MIN_SIZE = 1;

const round = (n: number) => Math.round(n * 1000) / 1000;

function moves(handle: Handle) {
  return {
    left: handle.includes('w'),
    right: handle.includes('e'),
    top: handle.includes('n'),
    bottom: handle.includes('s'),
  };
}

/**
 * The new box for a handle drag, in the coordinates the box was measured in.
 * `p` is the pointer in those coordinates.
 */
export function resizeBox(box: Box, handle: Handle, p: Vec, options: ResizeOptions = {}): Box {
  const m = moves(handle);
  let x0 = box.x;
  let y0 = box.y;
  let x1 = box.x + box.width;
  let y1 = box.y + box.height;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  if (m.left) x0 = Math.min(p.x, x1 - MIN_SIZE);
  if (m.right) x1 = Math.max(p.x, x0 + MIN_SIZE);
  if (m.top) y0 = Math.min(p.y, y1 - MIN_SIZE);
  if (m.bottom) y1 = Math.max(p.y, y0 + MIN_SIZE);
  if (options.fromCenter) {
    if (m.left) x1 = cx + (cx - x0);
    if (m.right) x0 = cx - (x1 - cx);
    if (m.top) y1 = cy + (cy - y0);
    if (m.bottom) y0 = cy - (y1 - cy);
  }
  let w = Math.max(MIN_SIZE, x1 - x0);
  let h = Math.max(MIN_SIZE, y1 - y0);
  if (options.keepRatio && box.width > 0 && box.height > 0) {
    const ratio = box.width / box.height;
    const horizontal = m.left || m.right;
    const vertical = m.top || m.bottom;
    // A corner follows whichever side moved more; an edge drives the other side.
    const useWidth = horizontal && (!vertical || w / box.width >= h / box.height);
    if (useWidth) h = w / ratio;
    else w = h * ratio;
    if (options.fromCenter) {
      x0 = cx - w / 2;
      y0 = cy - h / 2;
    } else {
      if (m.left) x0 = x1 - w;
      else if (!m.right) x0 = cx - w / 2;
      if (m.top) y0 = y1 - h;
      else if (!m.bottom) y0 = cy - h / 2;
    }
  }
  if (options.limits) {
    // Stopped by a limit: the side that isn't moving stays put (or the centre, from the centre)
    const cw = clampTo(options.limits, 'width', w);
    const ch = clampTo(options.limits, 'height', h);
    if (cw !== w) {
      w = cw;
      x0 = options.fromCenter || !(m.left || m.right) ? cx - w / 2 : m.left ? x1 - w : x0;
    }
    if (ch !== h) {
      h = ch;
      y0 = options.fromCenter || !(m.top || m.bottom) ? cy - h / 2 : m.top ? y1 - h : y0;
    }
  }
  if (!options.fromCenter && !options.keepRatio) {
    if (m.left) x0 = x1 - w;
    if (m.top) y0 = y1 - h;
  }
  return { x: x0, y: y0, width: w, height: h };
}

/** Props that scale a layer's own content by sx, sy (path points, children of a group) */
function scaledContent(doc: Drawing, node: DrawNode, sx: number, sy: number): { props: NodeProps; children: Op[] } {
  if (node.type === 'path') {
    const sv = (v: Vec) => ({ x: round(v.x * sx), y: round(v.y * sy) });
    const vertices = node.vertices.map(sv);
    const edges = node.edges.map(e => ({ ...e, ...(e.ta ? { ta: sv(e.ta) } : {}), ...(e.tb ? { tb: sv(e.tb) } : {}) }));
    return { props: { vertices, edges }, children: [] };
  }
  if (node.type === 'frame') {
    // A frame's children follow it by their constraints (left and top, so staying put, by default).
    // Auto-layout children in the flow are left to the layout, which runs after the resize.
    const before = { width: node.width, height: node.height };
    const after = { width: node.width * sx, height: node.height * sy };
    const children: Op[] = [];
    for (const id of node.children) {
      const child = getNode(doc, id);
      if (!child || (node.layout && inFlow(node, child))) continue;
      const box = constrainedBox(child, before, after);
      if (box.x === child.x && box.y === child.y && box.width === child.width && box.height === child.height) continue;
      const csx = child.width > 0 ? box.width / child.width : 1;
      const csy = child.height > 0 ? box.height / child.height : 1;
      const inner = csx !== 1 || csy !== 1 ? scaledContent(doc, child, csx, csy) : { props: {}, children: [] };
      children.push({ type: 'set', id, props: { ...box, ...inner.props } }, ...inner.children);
    }
    return { props: {}, children };
  }
  if (node.type === 'group') {
    // A group's children scale with it.
    const children: Op[] = [];
    for (const id of node.children) {
      const child = getNode(doc, id);
      if (!child) continue;
      const inner = scaledContent(doc, child, sx, sy);
      children.push(
        { type: 'set', id, props: { x: round(child.x * sx), y: round(child.y * sy), width: round(child.width * sx), height: round(child.height * sy), ...inner.props } },
        ...inner.children,
      );
    }
    return { props: {}, children };
  }
  if (node.type === 'text') {
    // Dragging a text box's width makes it wrap; dragging its height fixes both.
    return { props: { sizing: sy !== 1 ? 'fixed' : 'auto-height' }, children: [] };
  }
  return { props: {}, children: [] };
}

/** Where a box (in the node's old local coordinates) puts the node in its parent */
function placeBox(oldLocal: Matrix, box: Box): { x: number; y: number } {
  const center = apply(oldLocal, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  return { x: center.x - box.width / 2, y: center.y - box.height / 2 };
}

/**
 * Resizes one layer so the dragged handle follows the pointer (page
 * coordinates). Works in the layer's own frame, so a rotated layer resizes
 * along its own sides.
 */
export function resizeNode(doc: Drawing, id: string, handle: Handle, pointer: Vec, options: ResizeOptions = {}): Op[] {
  const node = getNode(doc, id);
  if (!node || node.locked) return [];
  const local = apply(invert(worldMatrix(doc, id)), pointer);
  const box = resizeBox({ x: 0, y: 0, width: node.width, height: node.height }, handle, local, { ...options, limits: node.limits });
  const { x, y } = placeBox(localMatrix(node), box);
  const sx = node.width > 0 ? box.width / node.width : 1;
  const sy = node.height > 0 ? box.height / node.height : 1;
  const content = scaledContent(doc, node, sx, sy);
  return [
    { type: 'set', id, props: { x: round(x), y: round(y), width: round(box.width), height: round(box.height), ...content.props } },
    ...content.children,
  ];
}

/**
 * Resizes several layers as one box. Unrotated layers in unrotated parents
 * scale; anything rotated keeps its size and moves with the box, which keeps
 * it from shearing.
 */
export function resizeSelection(doc: Drawing, ids: readonly string[], handle: Handle, pointer: Vec, options: ResizeOptions = {}): Op[] {
  const targets = topmostOf(doc, ids).filter(id => !getNode(doc, id)?.locked);
  if (targets.length === 1) return resizeNode(doc, targets[0]!, handle, pointer, options);
  const box = unionBounds(doc, targets);
  if (!box) return [];
  const next = resizeBox(box, handle, pointer, options);
  const sx = box.width > 0 ? next.width / box.width : 1;
  const sy = box.height > 0 ? next.height / box.height : 1;
  const ops: Op[] = [];
  for (const id of targets) {
    const node = getNode(doc, id)!;
    const parent = parentMatrix(doc, id);
    const b = worldBounds(doc, id);
    const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    const moved = { x: next.x + (center.x - box.x) * sx, y: next.y + (center.y - box.y) * sy };
    const straight = node.rotation % 360 === 0 && Math.abs(parent[1]) < 1e-9 && Math.abs(parent[2]) < 1e-9;
    const width = straight ? node.width * sx : node.width;
    const height = straight ? node.height * sy : node.height;
    const localCenter = apply(invert(parent), moved);
    const content = straight ? scaledContent(doc, node, sx, sy) : { props: {}, children: [] };
    ops.push(
      { type: 'set', id, props: { x: round(localCenter.x - width / 2), y: round(localCenter.y - height / 2), width: round(width), height: round(height), ...content.props } },
      ...content.children,
    );
  }
  return ops;
}

/** Normalises degrees to (-180, 180] */
export function normalizeAngle(degrees: number): number {
  let a = degrees % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return Math.round(a * 1000) / 1000;
}

/** Rotates layers by an angle about a point on the page (the selection's centre by default) */
export function rotateBy(doc: Drawing, ids: readonly string[], degrees: number, pivot?: Vec): Op[] {
  const targets = topmostOf(doc, ids).filter(id => !getNode(doc, id)?.locked);
  const box = unionBounds(doc, targets);
  if (!box || degrees === 0) return [];
  const p = pivot ?? { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const r = (degrees * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return targets.map(id => {
    const node = getNode(doc, id)!;
    const c = apply(worldMatrix(doc, id), { x: node.width / 2, y: node.height / 2 });
    const turned = { x: p.x + (c.x - p.x) * cos - (c.y - p.y) * sin, y: p.y + (c.x - p.x) * sin + (c.y - p.y) * cos };
    const local = apply(invert(parentMatrix(doc, id)), turned);
    return {
      type: 'set',
      id,
      props: { x: round(local.x - node.width / 2), y: round(local.y - node.height / 2), rotation: normalizeAngle(node.rotation + degrees) },
    } as Op;
  });
}

/**
 * The props that keep a layer exactly where it is on the page when it moves
 * under a new parent: position and rotation in the new parent's coordinates.
 */
export function placementUnder(doc: Drawing, id: string, newParent: string): { x: number; y: number; rotation: number } {
  const node = getNode(doc, id);
  if (!node) throw new Error(`No layer ${id}`);
  const target = getPage(doc, newParent) ? ([1, 0, 0, 1, 0, 0] as Matrix) : worldMatrix(doc, newParent);
  const inParent = invert(target);
  const world = worldMatrix(doc, id);
  const center = apply(inParent, apply(world, { x: node.width / 2, y: node.height / 2 }));
  const axis = applyVector(inParent, applyVector(world, { x: 1, y: 0 }));
  return {
    x: round(center.x - node.width / 2),
    y: round(center.y - node.height / 2),
    rotation: normalizeAngle((Math.atan2(axis.y, axis.x) * 180) / Math.PI),
  };
}

/** The deepest unlocked, visible frame whose box holds the point, or the page */
export function frameAt(doc: Drawing, pageId: string, p: Vec, exclude: ReadonlySet<string> = new Set()): string {
  const page = getPage(doc, pageId);
  if (!page) return pageId;
  const inside = (id: string): string | undefined => {
    const node = getNode(doc, id);
    if (!node || node.type !== 'frame' || !node.visible || node.locked || exclude.has(id)) return undefined;
    const local = apply(invert(worldMatrix(doc, id)), p);
    if (local.x < 0 || local.y < 0 || local.x > node.width || local.y > node.height) return undefined;
    for (let i = node.children.length - 1; i >= 0; i--) {
      const deeper = inside(node.children[i]!);
      if (deeper) return deeper;
    }
    return id;
  };
  for (let i = page.children.length - 1; i >= 0; i--) {
    const hit = inside(page.children[i]!);
    if (hit) return hit;
  }
  return pageId;
}

/** The box on the page, in a parent's coordinates (its top-left), for placing a new layer */
export function boxUnder(doc: Drawing, parentId: string, box: Box): Box {
  if (getPage(doc, parentId) || !getNode(doc, parentId) || !isContainer(getNode(doc, parentId)!)) return box;
  const tl = apply(invert(worldMatrix(doc, parentId)), { x: box.x, y: box.y });
  return { x: round(tl.x), y: round(tl.y), width: box.width, height: box.height };
}
