import { counterIds, createDrawing, make, type IdGen } from '../src/model/create.ts';
import { applyOps, type Op } from '../src/ops/ops.ts';
import type { Drawing, DrawNode } from '../src/model/types.ts';

/** A drawing with one page (`n2`) and deterministic ids after that */
export function fixture(): { doc: Drawing; page: string; id: IdGen } {
  const id = counterIds();
  const doc = createDrawing('Test', id);
  return { doc, page: doc.pages[0]!.id, id };
}

/** Adds a node (with no children) under a parent at the end */
export function add(doc: Drawing, node: DrawNode, parent = node.parent): Drawing {
  const list = doc.pages.find(p => p.id === parent)?.children ?? (doc.nodes[parent] as { children: string[] }).children;
  return applyOps(doc, [{ type: 'create', nodes: [node], parent, index: list.length }]).doc;
}

export function apply(doc: Drawing, ...ops: Op[]): Drawing {
  return applyOps(doc, ops).doc;
}

export { make };
