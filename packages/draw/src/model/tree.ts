/**
 * Read-only helpers over the flat node map.
 */

import { isContainer, type DrawNode, type Drawing, type Page } from './types.ts';

/** A node by id, never a property of Object.prototype */
export function getNode(doc: Drawing, id: string): DrawNode | undefined {
  return Object.hasOwn(doc.nodes, id) ? doc.nodes[id] : undefined;
}

export function getPage(doc: Drawing, pageId: string): Page | undefined {
  return doc.pages.find(p => p.id === pageId);
}

/** The ordered children of a page or a container, or undefined for anything else */
export function childrenOf(doc: Drawing, parentId: string): string[] | undefined {
  const page = getPage(doc, parentId);
  if (page) return page.children;
  const node = getNode(doc, parentId);
  return node && isContainer(node) ? node.children : undefined;
}

/** The page a node sits on, following parents up */
export function pageOf(doc: Drawing, id: string): Page | undefined {
  let current = getNode(doc, id);
  const seen = new Set<string>();
  while (current) {
    if (seen.has(current.id)) return undefined;
    seen.add(current.id);
    const page = getPage(doc, current.parent);
    if (page) return page;
    current = getNode(doc, current.parent);
  }
  return undefined;
}

/** Container ids from the node's parent up to (not including) its page */
export function ancestorsOf(doc: Drawing, id: string): string[] {
  const out: string[] = [];
  let parent = getNode(doc, id)?.parent;
  while (parent && getNode(doc, parent)) {
    if (out.includes(parent)) break;
    out.push(parent);
    parent = getNode(doc, parent)!.parent;
  }
  return out;
}

/** True when `id` is `ancestorId` or sits somewhere inside it */
export function isInside(doc: Drawing, id: string, ancestorId: string): boolean {
  return id === ancestorId || ancestorsOf(doc, id).includes(ancestorId);
}

/** The node and everything inside it, parents before children, in paint order */
export function subtree(doc: Drawing, id: string): DrawNode[] {
  const out: DrawNode[] = [];
  const visit = (nodeId: string) => {
    const node = getNode(doc, nodeId);
    if (!node) return;
    out.push(node);
    if (isContainer(node)) node.children.forEach(visit);
  };
  visit(id);
  return out;
}

/** Every node on a page in paint order (back to front), parents before children */
export function paintOrder(doc: Drawing, pageId: string): DrawNode[] {
  const page = getPage(doc, pageId);
  if (!page) return [];
  return page.children.flatMap(id => subtree(doc, id));
}

/**
 * Of a set of ids, keep only those not inside another one in the set. Moving
 * or deleting a frame and a layer inside it should act on the frame once.
 */
export function topmostOf(doc: Drawing, ids: readonly string[]): string[] {
  const set = new Set(ids);
  return ids.filter(id => !ancestorsOf(doc, id).some(a => set.has(a)));
}

/** Every asset file the drawing draws: image layers and image fills */
export function usedAssets(doc: Drawing): Set<string> {
  const out = new Set<string>();
  for (const node of Object.values(doc.nodes)) {
    if (node.type === 'image') out.add(node.asset);
    for (const f of node.fills) if (f.type === 'image') out.add(f.asset);
  }
  for (const style of doc.styles ?? []) if (style.type === 'paint') for (const f of style.paints) if (f.type === 'image') out.add(f.asset);
  return out;
}
