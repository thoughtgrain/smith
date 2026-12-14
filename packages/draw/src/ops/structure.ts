/**
 * Structural edits as ops: moving between parents without jumping, grouping,
 * layer order, duplicating, deleting and pasting. Like arrange.ts, each
 * returns ops for one commit.
 */

import { childrenOf, getNode, getPage, subtree, topmostOf } from '../model/tree.ts';
import { randomId, type IdGen } from '../model/create.ts';
import { isContainer, type ContainerNode, type Drawing, type DrawNode } from '../model/types.ts';
import { placementUnder } from '../geometry/resize.ts';
import { unionBounds } from '../geometry/transform.ts';
import type { Op } from './ops.ts';

/** The ops to move layers under a new parent (appended on top), keeping them where they are on the page */
export function reparent(doc: Drawing, ids: readonly string[], parentId: string, index?: number): Op[] {
  const list = childrenOf(doc, parentId);
  if (!list) return [];
  const ops: Op[] = [];
  let at = index ?? list.length;
  for (const id of topmostOf(doc, ids)) {
    const node = getNode(doc, id);
    if (!node || node.parent === parentId || id === parentId) continue;
    // Never into itself or anything inside it.
    let p: string | undefined = parentId;
    let loops = false;
    while (p && !getPage(doc, p)) {
      if (p === id) loops = true;
      p = getNode(doc, p)?.parent;
    }
    if (loops) continue;
    const place = placementUnder(doc, id, parentId);
    ops.push({ type: 'move', id, parent: parentId, index: at++ }, { type: 'set', id, props: place });
  }
  return ops;
}

/**
 * The ops to put layers at an exact spot under a parent: before the child now at `index` in its
 * children (back to front), or on top when `index` is the length. Layers from other parents keep
 * their place on the page, as `reparent` does; their order among themselves is kept.
 *
 * It walks the final child list front to back and moves each item into its slot, which is right
 * however the moving layers were spread before: each move only touches positions not yet settled.
 */
export function moveLayers(doc: Drawing, ids: readonly string[], parentId: string, index: number): Op[] {
  const list = childrenOf(doc, parentId);
  if (!list) return [];
  const inside = (id: string) => {
    let p: string | undefined = parentId;
    while (p && !getPage(doc, p)) {
      if (p === id) return true;
      p = getNode(doc, p)?.parent;
    }
    return false;
  };
  const moving = topmostOf(doc, ids).filter(id => getNode(doc, id) && id !== parentId && !inside(id) && !getNode(doc, id)!.locked);
  if (!moving.length) return [];
  const set = new Set(moving);
  const at = list.slice(0, Math.max(0, Math.min(index, list.length))).filter(id => !set.has(id)).length;
  const rest = list.filter(id => !set.has(id));
  const final = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
  const ops: Op[] = [];
  const current = [...list];
  final.forEach((id, i) => {
    const node = getNode(doc, id)!;
    if (node.parent === parentId && current[i] === id) return;
    ops.push({ type: 'move', id, parent: parentId, index: i });
    const from = current.indexOf(id);
    if (from >= 0) current.splice(from, 1);
    current.splice(i, 0, id);
    if (node.parent !== parentId) ops.push({ type: 'set', id, props: placementUnder(doc, id, parentId) });
  });
  return ops;
}

/** Layer order within a parent */
export type Order = 'forward' | 'backward' | 'front' | 'back';

export function reorder(doc: Drawing, ids: readonly string[], order: Order): Op[] {
  const ops: Op[] = [];
  const byParent = new Map<string, string[]>();
  for (const id of topmostOf(doc, ids)) {
    const node = getNode(doc, id);
    if (node) byParent.set(node.parent, [...(byParent.get(node.parent) ?? []), id]);
  }
  for (const [parent, moving] of byParent) {
    const list = [...(childrenOf(doc, parent) ?? [])];
    const set = new Set(moving);
    let next: string[];
    if (order === 'front') next = [...list.filter(id => !set.has(id)), ...list.filter(id => set.has(id))];
    else if (order === 'back') next = [...list.filter(id => set.has(id)), ...list.filter(id => !set.has(id))];
    else {
      next = [...list];
      // Step each selected layer one place past its nearest unselected neighbour.
      const indices = next.map((id, i) => (set.has(id) ? i : -1)).filter(i => i >= 0);
      const walk = order === 'forward' ? indices.reverse() : indices;
      for (const i of walk) {
        const j = order === 'forward' ? i + 1 : i - 1;
        if (j < 0 || j >= next.length || set.has(next[j]!)) continue;
        [next[i], next[j]] = [next[j]!, next[i]!];
      }
    }
    next.forEach((id, i) => {
      if (set.has(id) && list[i] !== id) ops.push({ type: 'move', id, parent, index: i });
    });
  }
  return ops;
}

/** Copies a subtree with fresh ids. The root keeps its parent field; callers place it. */
export function cloneSubtree(doc: Drawing, id: string, newId: IdGen = randomId): DrawNode[] {
  const nodes = subtree(doc, id);
  const ids = new Map(nodes.map(n => [n.id, newId()]));
  return nodes.map(n => {
    const copy = structuredClone(n) as DrawNode;
    copy.id = ids.get(n.id)!;
    if (ids.has(n.parent)) copy.parent = ids.get(n.parent)!;
    if (isContainer(copy)) (copy as ContainerNode).children = (n as ContainerNode).children.map(c => ids.get(c)!);
    return copy;
  });
}

/** Duplicates layers just above each original, offset so the copy is visible. Returns the ops and the new ids. */
export function duplicate(doc: Drawing, ids: readonly string[], offset = 10, newId: IdGen = randomId): { ops: Op[]; ids: string[] } {
  const ops: Op[] = [];
  const created: string[] = [];
  // Highest index first, so earlier inserts don't shift later ones.
  const targets = topmostOf(doc, ids)
    .map(id => ({ id, node: getNode(doc, id)! }))
    .filter(t => t.node)
    .map(t => ({ ...t, index: childrenOf(doc, t.node.parent)!.indexOf(t.id) }))
    .sort((a, b) => b.index - a.index);
  for (const t of targets) {
    const nodes = cloneSubtree(doc, t.id, newId);
    nodes[0] = { ...nodes[0]!, x: nodes[0]!.x + offset, y: nodes[0]!.y + offset };
    ops.push({ type: 'create', nodes, parent: t.node.parent, index: t.index + 1 });
    created.unshift(nodes[0]!.id);
  }
  return { ops, ids: created };
}

export function deleteLayers(doc: Drawing, ids: readonly string[]): Op[] {
  return topmostOf(doc, ids)
    .filter(id => getNode(doc, id))
    .map(id => ({ type: 'delete', id }) as Op);
}

/**
 * Wraps layers in a group sized to fit them, in the parent of the first one
 * (the others move there, keeping their place on the page). The group takes
 * the topmost layer's place in the order.
 */
export function group(doc: Drawing, ids: readonly string[], newId: IdGen = randomId): { ops: Op[]; id: string } | undefined {
  const targets = topmostOf(doc, ids).filter(id => getNode(doc, id));
  if (targets.length === 0) return undefined;
  const parent = getNode(doc, targets[0]!)!.parent;
  const siblings = childrenOf(doc, parent)!;
  const box = unionBounds(doc, targets)!;
  // A group's box is in its parent's coordinates; the page and unrotated frames share the page's axes.
  const parentNode = getNode(doc, parent);
  const origin = parentNode ? placementOrigin(doc, parent) : { x: 0, y: 0 };
  const id = newId();
  const node: DrawNode = {
    id,
    type: 'group',
    name: 'Group',
    parent,
    x: box.x - origin.x,
    y: box.y - origin.y,
    width: box.width,
    height: box.height,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fills: [],
    strokes: [],
    a11y: {},
    children: [],
  };
  const top = Math.max(...targets.filter(t => getNode(doc, t)!.parent === parent).map(t => siblings.indexOf(t)));
  const ops: Op[] = [{ type: 'create', nodes: [node], parent, index: top + 1 }];
  // Positions inside the group are worked out against the drawing with the group in it.
  const withGroup = { ...doc, nodes: { ...doc.nodes, [id]: node } } as Drawing;
  let i = 0;
  for (const t of targets) {
    const place = placementUnder(withGroup, t, id);
    ops.push({ type: 'move', id: t, parent: id, index: i++ }, { type: 'set', id: t, props: place });
  }
  return { ops, id };
}

/** The page position of a container's origin (for unrotated containers) */
function placementOrigin(doc: Drawing, containerId: string): { x: number; y: number } {
  let x = 0;
  let y = 0;
  let current = getNode(doc, containerId);
  while (current) {
    x += current.x;
    y += current.y;
    if (getPage(doc, current.parent)) break;
    current = getNode(doc, current.parent);
  }
  return { x, y };
}

/** Moves a group's (or frame's) children out to its parent, in its place, and removes it */
export function ungroup(doc: Drawing, ids: readonly string[]): { ops: Op[]; ids: string[] } {
  const ops: Op[] = [];
  const freed: string[] = [];
  for (const gid of topmostOf(doc, ids)) {
    const g = getNode(doc, gid);
    if (!g || !isContainer(g)) continue;
    const index = childrenOf(doc, g.parent)!.indexOf(gid);
    ops.push(...reparent(doc, g.children, g.parent, index), { type: 'delete', id: gid });
    freed.push(...g.children);
  }
  return { ops, ids: freed };
}

/** A clipboard payload: subtrees with their page positions, so a paste lands where the copy was */
export interface Clip {
  format: 'smith-drawing-clip';
  nodes: DrawNode[][];
}

export function copyLayers(doc: Drawing, ids: readonly string[]): Clip {
  return {
    format: 'smith-drawing-clip',
    nodes: topmostOf(doc, ids)
      .filter(id => getNode(doc, id))
      .map(id => {
        const nodes = structuredClone(subtree(doc, id));
        // The root's position goes on the clip in page coordinates.
        const place = placementUnder(doc, id, getPageIdOf(doc, id));
        nodes[0] = { ...nodes[0]!, ...place };
        return nodes;
      }),
  };
}

function getPageIdOf(doc: Drawing, id: string): string {
  let node = getNode(doc, id);
  while (node && !getPage(doc, node.parent)) node = getNode(doc, node.parent);
  return node?.parent ?? doc.pages[0]!.id;
}

/** Pastes a clip under a parent with fresh ids, at the copied page position (or nudged by `offset`) */
export function pasteClip(doc: Drawing, clip: Clip, parentId: string, offset = 0, newId: IdGen = randomId): { ops: Op[]; ids: string[] } {
  const list = childrenOf(doc, parentId);
  if (!list) return { ops: [], ids: [] };
  const origin = getNode(doc, parentId) ? placementOrigin(doc, parentId) : { x: 0, y: 0 };
  const ops: Op[] = [];
  const ids: string[] = [];
  let index = list.length;
  for (const group of clip.nodes) {
    const map = new Map(group.map(n => [n.id, newId()]));
    const nodes = group.map((n, i) => {
      const copy = structuredClone(n) as DrawNode;
      copy.id = map.get(n.id)!;
      copy.parent = i === 0 ? parentId : map.get(n.parent) ?? parentId;
      if (isContainer(copy)) (copy as ContainerNode).children = (n as ContainerNode).children.map(c => map.get(c)!);
      if (i === 0) {
        copy.x = n.x - origin.x + offset;
        copy.y = n.y - origin.y + offset;
      }
      return copy;
    });
    ops.push({ type: 'create', nodes, parent: parentId, index: index++ });
    ids.push(nodes[0]!.id);
  }
  return { ops, ids };
}

/**
 * Wraps layers in a new frame sized to fit them (like group, but a frame, so it
 * can take auto layout and become an element of its own in an export).
 */
export function frameAround(doc: Drawing, ids: readonly string[], name: string, newId: IdGen = randomId): { ops: Op[]; id: string } | undefined {
  const g = group(doc, ids, newId);
  if (!g) return undefined;
  const ops = g.ops.map(op => {
    if (op.type !== 'create' || op.nodes[0]!.id !== g.id) return op;
    const n = op.nodes[0]!;
    return { ...op, nodes: [{ ...n, type: 'frame', name, clip: false, radius: 0, fills: [] } as DrawNode] } as Op;
  });
  return { ops, id: g.id };
}
