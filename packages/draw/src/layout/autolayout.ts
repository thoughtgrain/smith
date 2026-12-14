/**
 * Auto layout: places the children of frames with `layout`, the way CSS flexbox
 * would, so the canvas and the HTML export agree.
 *
 * - The main axis is the row or column; `gap` sits between children, `padding`
 *   inside the frame, `justify` spreads them along it and `align` places them
 *   across it.
 * - A child's sizing per axis: `fixed` keeps its size, `fill` takes an equal
 *   share of the free space (or the whole cross axis), `hug` keeps the size its
 *   own content gives it (an auto-layout frame's, solved first).
 * - A frame that hugs an axis grows or shrinks to its content plus padding.
 * - Hidden layers and ones marked `layoutAbsolute` are left where they are.
 *
 * `reflow` is what the editor calls after every change: it solves every
 * auto-layout frame the change could affect, inner frames before outer ones (a
 * hugging child's size feeds its parent), then any frame its parent resized.
 * The result is ops, applied in the same commit as the change.
 */

import { getNode } from '../model/tree.ts';
import { inFlow, type DrawNode, type Drawing, type FrameNode, type Sizing, type Vec } from '../model/types.ts';
import { applyOps, type Op } from '../ops/ops.ts';
import { apply, invert } from '../geometry/matrix.ts';
import { worldMatrix } from '../geometry/transform.ts';
import { clampTo } from '../geometry/constraints.ts';
import { solveGridBoxes } from './grid.ts';

const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function sizingOf(node: DrawNode, axis: 'h' | 'v'): Sizing {
  return node.layoutSizing?.[axis] ?? 'fixed';
}

function isLayoutFrame(node: DrawNode | undefined): node is FrameNode & { layout: NonNullable<FrameNode['layout']> } {
  return node?.type === 'frame' && !!node.layout;
}

interface Placed {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The ops that lay out one frame's children, and its own size when it hugs */
export function solveFrame(doc: Drawing, frameId: string): Op[] {
  const frame = getNode(doc, frameId);
  if (!isLayoutFrame(frame)) return [];
  if (frame.layout.grid) return solveGrid(doc, frame);
  const L = frame.layout;
  const row = L.direction === 'row';
  const [pt, pr, pb, pl] = L.padding;
  const kids = frame.children.map(id => getNode(doc, id)!).filter(c => c && inFlow(frame, c));
  const mainAxis = row ? 'h' : 'v';
  const crossAxis = row ? 'v' : 'h';
  // Every size a child gets passes through its limits, as it would in CSS
  const main = (n: DrawNode) => clampTo(n.limits, row ? 'width' : 'height', row ? n.width : n.height);
  const cross = (n: DrawNode) => clampTo(n.limits, row ? 'height' : 'width', row ? n.height : n.width);
  const limitMain = (n: DrawNode, v: number) => clampTo(n.limits, row ? 'width' : 'height', v);
  const limitCross = (n: DrawNode, v: number) => clampTo(n.limits, row ? 'height' : 'width', v);
  const padMainStart = row ? pl : pt;
  const padMain = row ? pl + pr : pt + pb;
  const padCrossStart = row ? pt : pl;
  const padCross = row ? pt + pb : pl + pr;
  const hugMain = sizingOf(frame, mainAxis) === 'hug';
  const hugCross = sizingOf(frame, crossAxis) === 'hug';
  let frameMain = main(frame);
  let frameCross = cross(frame);
  const n = kids.length;

  // Main sizes: fixed and hug keep theirs; fills share what's left (or keep theirs when the frame hugs)
  const fills = hugMain ? [] : kids.filter(k => sizingOf(k, mainAxis) === 'fill');
  const set = kids.reduce((sum, k) => sum + (fills.includes(k) ? 0 : main(k)), 0);
  const gaps = Math.max(0, n - 1) * L.gap;
  const wraps = row && L.wrap && !hugMain;
  // Fills share the free space equally; one that hits a limit keeps that size and the rest share what's left
  const fillSizes = new Map<DrawNode, number>();
  if (fills.length && !wraps) {
    let free = frameMain - padMain - set - gaps;
    let open = [...fills];
    while (open.length) {
      const share = Math.max(1, free / open.length);
      const stopped = open.filter(k => limitMain(k, share) !== share);
      if (!stopped.length) {
        for (const k of open) fillSizes.set(k, share);
        break;
      }
      for (const k of stopped) {
        const v = limitMain(k, share);
        fillSizes.set(k, v);
        free -= v;
      }
      open = open.filter(k => !stopped.includes(k));
    }
  }
  const mainSize = (k: DrawNode) => fillSizes.get(k) ?? main(k);

  // Lines: one, unless a wrapping row runs out of width
  const lines: DrawNode[][] = [];
  if (wraps) {
    const inner = frameMain - padMain;
    let line: DrawNode[] = [];
    let used = 0;
    for (const k of kids) {
      const size = main(k);
      if (line.length && used + L.gap + size > inner) {
        lines.push(line);
        line = [];
        used = 0;
      }
      used += (line.length ? L.gap : 0) + size;
      line.push(k);
    }
    if (line.length) lines.push(line);
  } else {
    lines.push(kids);
  }

  const lineCross = lines.map(line => Math.max(0, ...line.map(k => (sizingOf(k, crossAxis) === 'fill' && !hugCross && !wraps ? 0 : cross(k)))));
  const contentCross = lineCross.reduce((a, b) => a + b, 0) + Math.max(0, lines.length - 1) * L.gap;
  if (hugMain) frameMain = limitMain(frame, Math.max(1, kids.reduce((s, k) => s + main(k), 0) + gaps + padMain));
  if (hugCross) frameCross = limitCross(frame, Math.max(1, contentCross + padCross));
  const innerMain = frameMain - padMain;
  const innerCross = frameCross - padCross;

  const placed: Placed[] = [];
  let crossCursor = padCrossStart;
  lines.forEach((line, li) => {
    const sizes = line.map(mainSize);
    const total = sizes.reduce((a, b) => a + b, 0);
    let gap = L.gap;
    let offset = padMainStart;
    const free = innerMain - total - Math.max(0, line.length - 1) * L.gap;
    if (!hugMain) {
      if (L.justify === 'center') offset += free / 2;
      else if (L.justify === 'end') offset += free;
      else if (L.justify === 'space-between' && line.length > 1) gap = (innerMain - total) / (line.length - 1);
    }
    const band = lines.length > 1 ? lineCross[li]! : innerCross;
    line.forEach((k, i) => {
      const crossSize = sizingOf(k, crossAxis) === 'fill' && !hugCross ? limitCross(k, band) : cross(k);
      let c = crossCursor;
      if (L.align === 'center') c += (band - crossSize) / 2;
      else if (L.align === 'end') c += band - crossSize;
      const m = offset;
      offset += sizes[i]! + gap;
      placed.push(row
        ? { id: k.id, x: m, y: c, width: sizes[i]!, height: crossSize }
        : { id: k.id, x: c, y: m, width: crossSize, height: sizes[i]! });
    });
    crossCursor += band + L.gap;
  });

  const ops: Op[] = [];
  const frameW = row ? frameMain : frameCross;
  const frameH = row ? frameCross : frameMain;
  if (r3(frameW) !== frame.width || r3(frameH) !== frame.height) {
    ops.push({ type: 'set', id: frame.id, props: { width: r3(frameW), height: r3(frameH) } });
  }
  for (const p of placed) {
    const k = getNode(doc, p.id)!;
    const props: Record<string, unknown> = {};
    if (r3(p.x) !== k.x) props.x = r3(p.x);
    if (r3(p.y) !== k.y) props.y = r3(p.y);
    if (r3(p.width) !== k.width) props.width = r3(Math.max(1, p.width));
    if (r3(p.height) !== k.height) props.height = r3(Math.max(1, p.height));
    if (k.rotation) props.rotation = 0;
    // A text that fills its width wraps at it
    if (k.type === 'text' && k.sizing === 'auto-width' && sizingOf(k, 'h') === 'fill') props.sizing = 'auto-height';
    if (Object.keys(props).length) ops.push({ type: 'set', id: k.id, props } as Op);
  }
  return ops;
}

/** A grid frame's ops: its children's boxes (grid.ts) and its own size when it hugs */
function solveGrid(doc: Drawing, frame: FrameNode): Op[] {
  const kids = frame.children.map(id => getNode(doc, id)!).filter(c => c && inFlow(frame, c));
  const solved = solveGridBoxes(frame, kids, sizingOf);
  const ops: Op[] = [];
  if (r3(solved.width) !== frame.width || r3(solved.height) !== frame.height) {
    ops.push({ type: 'set', id: frame.id, props: { width: r3(solved.width), height: r3(solved.height) } });
  }
  for (const b of solved.boxes) {
    const k = getNode(doc, b.id)!;
    const props: Record<string, unknown> = {};
    if (r3(b.x) !== k.x) props.x = r3(b.x);
    if (r3(b.y) !== k.y) props.y = r3(b.y);
    if (r3(b.width) !== k.width) props.width = r3(Math.max(1, b.width));
    if (r3(b.height) !== k.height) props.height = r3(Math.max(1, b.height));
    if (k.rotation) props.rotation = 0;
    if (k.type === 'text' && k.sizing === 'auto-width' && sizingOf(k, 'h') === 'fill') props.sizing = 'auto-height';
    if (Object.keys(props).length) ops.push({ type: 'set', id: k.id, props } as Op);
  }
  return ops;
}

function depth(doc: Drawing, id: string): number {
  let d = 0;
  let n = getNode(doc, id);
  while (n && getNode(doc, n.parent)) {
    d++;
    n = getNode(doc, n.parent);
  }
  return d;
}

/**
 * Solves the auto-layout frames affected by changes to `touched` layers and
 * returns the ops, without applying them to `doc`.
 */
export function reflow(doc: Drawing, touched: Iterable<string>): Op[] {
  const frames = new Set<string>();
  for (const id of touched) {
    let n = getNode(doc, id);
    if (isLayoutFrame(n)) frames.add(n.id);
    // Every auto-layout frame above it, while each one passes size changes up
    while (n) {
      const parent = getNode(doc, n.parent);
      if (!parent) break;
      if (isLayoutFrame(parent)) frames.add(parent.id);
      n = parent;
    }
  }
  if (frames.size === 0) return [];
  let working = doc;
  const ops: Op[] = [];
  const queue = [...frames].sort((a, b) => depth(doc, b) - depth(doc, a));
  const solved = new Map<string, number>();
  for (let guard = 0; queue.length && guard < 2000; guard++) {
    const id = queue.shift()!;
    const count = (solved.get(id) ?? 0) + 1;
    if (count > 4) continue;
    solved.set(id, count);
    const step = solveFrame(working, id);
    if (!step.length) continue;
    working = applyOps(working, step).doc;
    ops.push(...step);
    // Children whose size the parent set may need their own layout redone
    for (const op of step) {
      if (op.type !== 'set' || op.id === id) continue;
      if (('width' in op.props || 'height' in op.props) && isLayoutFrame(getNode(working, op.id))) queue.push(op.id);
    }
    // A frame that changed size may move things in its own auto-layout parent
    const parent = getNode(working, getNode(working, id)!.parent);
    if (step.some(op => op.type === 'set' && op.id === id) && isLayoutFrame(parent)) queue.push(parent.id);
  }
  return ops;
}

/**
 * Where a layer dropped at a point on the page goes among an auto-layout
 * frame's children: before the first flow child whose middle is past the point.
 * Returns an index into the frame's `children`.
 */
export function flowIndexAt(doc: Drawing, frameId: string, page: Vec, moving: ReadonlySet<string> = new Set()): number {
  const frame = getNode(doc, frameId);
  if (!isLayoutFrame(frame)) return 0;
  const local = apply(invert(worldMatrix(doc, frameId)), page);
  const row = frame.layout.direction === 'row';
  for (let i = 0; i < frame.children.length; i++) {
    const k = getNode(doc, frame.children[i]!);
    if (!k || moving.has(k.id) || !inFlow(frame, k)) continue;
    if (frame.layout.grid) {
      // Reading order: before a child in a lower row, or left of the middle of one in this row
      if (local.y < k.y || (local.y <= k.y + k.height && local.x < k.x + k.width / 2)) return i;
      continue;
    }
    const mid = row ? k.x + k.width / 2 : k.y + k.height / 2;
    if ((row ? local.x : local.y) < mid) return i;
  }
  return frame.children.length;
}

/** A frame turned into an auto-layout frame around its current children, ordered as they sit */
export function autoLayoutFor(doc: Drawing, frameId: string): Op[] {
  const frame = getNode(doc, frameId);
  if (frame?.type !== 'frame' || frame.layout) return [];
  const kids = frame.children.map(id => getNode(doc, id)!).filter(Boolean);
  // Lay them out in the direction they're spread most
  const spanX = Math.max(0, ...kids.map(k => k.x + k.width)) - Math.min(Infinity, ...kids.map(k => k.x));
  const spanY = Math.max(0, ...kids.map(k => k.y + k.height)) - Math.min(Infinity, ...kids.map(k => k.y));
  const direction = kids.length && spanX > spanY ? 'row' : 'column';
  const order = [...frame.children].sort((a, b) => {
    const na = getNode(doc, a)!;
    const nb = getNode(doc, b)!;
    return direction === 'row' ? na.x - nb.x : na.y - nb.y;
  });
  const ops: Op[] = order.flatMap((id, i) => (frame.children[i] === id ? [] : [{ type: 'move', id, parent: frameId, index: i } as Op]));
  ops.push({
    type: 'set',
    id: frameId,
    props: {
      layout: { direction, gap: 16, padding: [16, 16, 16, 16], justify: 'start', align: 'start', wrap: false },
      layoutSizing: { h: 'hug', v: 'hug' },
    },
  });
  return ops;
}
