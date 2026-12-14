/**
 * Edit operations (docs/draw/plan.md, "Edits and undo").
 *
 * Every change to a drawing is an Op. `applyOps` never mutates: it returns a
 * new Drawing that shares everything it didn't touch, plus the inverse ops
 * that undo it. Untouched nodes keep their identity, so the canvas can redraw
 * by comparing references.
 *
 * An op that can't apply (a missing id, a move into its own child, a property
 * a node doesn't have) throws `OpError` and the whole batch is refused: a
 * batch is all or nothing.
 */

import { getNode } from '../model/tree.ts';
import { isContainer, type ContainerNode, type Drawing, type DrawNode, type Page, type Style, type VariableCollection } from '../model/types.ts';

/** Properties no `set` may change: identity and structure go through their own ops */
const STRUCTURAL = new Set(['id', 'type', 'parent', 'children']);

/** Optional properties a `set` may add to a layer that doesn't have them yet */
const COMMON_OPTIONAL = new Set(['a11y', 'layoutSizing', 'layoutAbsolute', 'effects', 'blendMode', 'bindings', 'styleRefs', 'modes', 'constraints', 'limits', 'gridCell']);
const OPTIONAL_KEYS: Record<string, Set<string>> = {
  frame: new Set([...COMMON_OPTIONAL, 'layout', 'tag', 'href', 'grids']),
  text: new Set([...COMMON_OPTIONAL, 'tag', 'href', 'textCase', 'decoration', 'verticalAlign']),
};

/** What a doc.set op can change: the drawing's name, its variables, its styles */
export interface DocProps {
  name?: string;
  variables?: VariableCollection[];
  styles?: Style[];
}

export type NodeProps = Partial<Omit<DrawNode, 'id' | 'type' | 'parent' | 'children'>> & Record<string, unknown>;
export type PageProps = Partial<Pick<Page, 'name' | 'background' | 'modes'>>;

export type Op =
  /** Add `nodes` (a subtree, root first, containers' children included) under `parent` at `index` */
  | { type: 'create'; nodes: DrawNode[]; parent: string; index: number }
  /** Remove a node and everything inside it */
  | { type: 'delete'; id: string }
  /** Change properties; `undefined` removes an optional property */
  | { type: 'set'; id: string; props: NodeProps }
  /** Reparent or reorder; `index` is the position in the new parent after removal from the old */
  | { type: 'move'; id: string; parent: string; index: number }
  | { type: 'page.create'; page: Page; index: number }
  | { type: 'page.delete'; id: string }
  | { type: 'page.set'; id: string; props: PageProps }
  | { type: 'page.move'; id: string; index: number }
  | { type: 'doc.set'; props: DocProps };

export class OpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OpError';
  }
}

export interface Applied {
  doc: Drawing;
  /** Apply these, in order, to get back the drawing before */
  inverse: Op[];
}

/** A mutable working copy that copies each object the first time it changes */
class Draft {
  doc: Drawing;
  private ownNodes = false;
  private ownPages = false;
  private copied = new Set<string>();

  constructor(doc: Drawing) {
    this.doc = { ...doc };
  }

  node(id: string): DrawNode {
    const node = getNode(this.doc, id);
    if (!node) throw new OpError(`No layer ${id}`);
    return node;
  }

  /** A writable copy of a node, made once per batch */
  writable(id: string): DrawNode {
    const node = this.node(id);
    if (this.copied.has(id)) return node;
    this.nodes()[id] = { ...node, ...(isContainer(node) ? { children: [...node.children] } : {}) } as DrawNode;
    this.copied.add(id);
    return this.doc.nodes[id]!;
  }

  /** A node created later in the batch under a removed id must be copied before it's changed */
  forget(id: string): void {
    this.copied.delete(id);
  }

  nodes(): Record<string, DrawNode> {
    if (!this.ownNodes) {
      this.doc.nodes = { ...this.doc.nodes };
      this.ownNodes = true;
    }
    return this.doc.nodes;
  }

  pages(): Page[] {
    if (!this.ownPages) {
      this.doc.pages = [...this.doc.pages];
      this.ownPages = true;
    }
    return this.doc.pages;
  }

  pageIndex(id: string): number {
    return this.doc.pages.findIndex(p => p.id === id);
  }

  /** The writable children list of a page or container */
  childList(parentId: string): string[] {
    const pi = this.pageIndex(parentId);
    if (pi >= 0) {
      const pages = this.pages();
      if (!this.copied.has(`page:${parentId}`)) {
        pages[pi] = { ...pages[pi]!, children: [...pages[pi]!.children] };
        this.copied.add(`page:${parentId}`);
      }
      return pages[pi]!.children;
    }
    const node = getNode(this.doc, parentId);
    if (!node) throw new OpError(`No page or layer ${parentId}`);
    if (!isContainer(node)) throw new OpError(`${node.name} can't hold layers`);
    return (this.writable(parentId) as ContainerNode).children;
  }

  isInside(id: string, ancestorId: string): boolean {
    let current: string | undefined = id;
    const seen = new Set<string>();
    while (current && !seen.has(current)) {
      if (current === ancestorId) return true;
      seen.add(current);
      current = getNode(this.doc, current)?.parent;
    }
    return false;
  }
}

function clampIndex(index: number, length: number): number {
  if (!Number.isInteger(index)) throw new OpError(`Index ${index} isn't a whole number`);
  return Math.max(0, Math.min(index, length));
}

function applyOne(d: Draft, op: Op): Op {
  switch (op.type) {
    case 'create': {
      const [root, ...rest] = op.nodes;
      if (!root) throw new OpError('Nothing to create');
      const ids = new Set<string>();
      for (const n of op.nodes) {
        if (ids.has(n.id) || getNode(d.doc, n.id) || d.pageIndex(n.id) >= 0) throw new OpError(`Id ${n.id} is already used`);
        if (n.id in Object.prototype) throw new OpError(`Id ${n.id} isn't allowed`);
        ids.add(n.id);
      }
      // Each node inside the root must belong to a container in this batch, which lists it.
      for (const n of rest) {
        const parent = op.nodes.find(p => p.id === n.parent);
        if (!parent || !isContainer(parent) || !parent.children.includes(n.id)) {
          throw new OpError(`${n.name} isn't listed by a container being created with it`);
        }
      }
      for (const n of op.nodes) {
        if (isContainer(n) && n.children.some(c => !ids.has(c))) throw new OpError(`${n.name} lists a layer that isn't being created`);
      }
      const list = d.childList(op.parent);
      const index = clampIndex(op.index, list.length);
      const nodes = d.nodes();
      for (const n of op.nodes) {
        nodes[n.id] = n.id === root.id ? { ...n, parent: op.parent } as DrawNode : n;
      }
      list.splice(index, 0, root.id);
      return { type: 'delete', id: root.id };
    }

    case 'delete': {
      const node = d.node(op.id);
      const removed: DrawNode[] = [];
      const visit = (id: string) => {
        const n = getNode(d.doc, id);
        if (!n) return;
        removed.push(n);
        if (isContainer(n)) n.children.forEach(visit);
      };
      visit(op.id);
      const list = d.childList(node.parent);
      const index = list.indexOf(op.id);
      if (index >= 0) list.splice(index, 1);
      const nodes = d.nodes();
      for (const n of removed) {
        delete nodes[n.id];
        d.forget(n.id);
      }
      // `removed` holds the nodes as they were, so recreating them restores the subtree exactly.
      return { type: 'create', nodes: removed, parent: node.parent, index: Math.max(index, 0) };
    }

    case 'set': {
      const node = d.writable(op.id) as unknown as Record<string, unknown>;
      const before: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(op.props)) {
        if (STRUCTURAL.has(key)) throw new OpError(`${key} can't be set directly`);
        if (!(key in node) && value !== undefined && !(OPTIONAL_KEYS[node.type as string] ?? COMMON_OPTIONAL).has(key)) {
          throw new OpError(`A ${node.type} layer has no ${key}`);
        }
        before[key] = node[key];
        if (value === undefined) delete node[key];
        else node[key] = value;
      }
      return { type: 'set', id: op.id, props: before as NodeProps };
    }

    case 'move': {
      const node = d.node(op.id);
      // Read before the write below: if an earlier op in this batch already
      // copied the node, `node` is that copy and changes with it.
      const oldParent = node.parent;
      if (d.pageIndex(op.parent) < 0 && d.isInside(op.parent, op.id)) {
        throw new OpError(`${node.name} can't move inside itself`);
      }
      const from = d.childList(oldParent);
      const oldIndex = from.indexOf(op.id);
      if (oldIndex >= 0) from.splice(oldIndex, 1);
      const to = d.childList(op.parent);
      to.splice(clampIndex(op.index, to.length), 0, op.id);
      (d.writable(op.id) as { parent: string }).parent = op.parent;
      return { type: 'move', id: op.id, parent: oldParent, index: Math.max(oldIndex, 0) };
    }

    case 'page.create': {
      if (d.pageIndex(op.page.id) >= 0 || getNode(d.doc, op.page.id)) throw new OpError(`Id ${op.page.id} is already used`);
      if (op.page.children.length > 0) throw new OpError('A new page starts empty; add its layers with create');
      const pages = d.pages();
      pages.splice(clampIndex(op.index, pages.length), 0, { ...op.page, children: [] });
      return { type: 'page.delete', id: op.page.id };
    }

    case 'page.delete': {
      const index = d.pageIndex(op.id);
      if (index < 0) throw new OpError(`No page ${op.id}`);
      if (d.doc.pages.length === 1) throw new OpError('A drawing keeps at least one page');
      const page = d.doc.pages[index]!;
      if (page.children.length > 0) throw new OpError('Delete or move the page’s layers first');
      d.pages().splice(index, 1);
      return { type: 'page.create', page, index };
    }

    case 'page.set': {
      const index = d.pageIndex(op.id);
      if (index < 0) throw new OpError(`No page ${op.id}`);
      const pages = d.pages();
      const page = pages[index]!;
      const before: PageProps = {};
      if (op.props.name !== undefined) before.name = page.name;
      if (op.props.background !== undefined) before.background = page.background;
      if ('modes' in op.props) before.modes = page.modes;
      pages[index] = { ...page, ...op.props };
      return { type: 'page.set', id: op.id, props: before };
    }

    case 'page.move': {
      const index = d.pageIndex(op.id);
      if (index < 0) throw new OpError(`No page ${op.id}`);
      const pages = d.pages();
      const [page] = pages.splice(index, 1);
      pages.splice(clampIndex(op.index, pages.length), 0, page!);
      return { type: 'page.move', id: op.id, index };
    }

    case 'doc.set': {
      // Only what this op sets is remembered, so undo puts back exactly that
      const before: DocProps = {};
      if ('name' in op.props && op.props.name !== undefined) { before.name = d.doc.name; d.doc.name = op.props.name; }
      if ('variables' in op.props) { before.variables = d.doc.variables ?? []; d.doc.variables = op.props.variables; }
      if ('styles' in op.props) { before.styles = d.doc.styles ?? []; d.doc.styles = op.props.styles; }
      return { type: 'doc.set', props: before };
    }
  }
}

/**
 * Applies a batch. Ops apply in order, each seeing the ones before it. The
 * inverse is in the order that undoes them (last op's inverse first).
 * Deleting a container while also deleting a layer inside it is safe: delete
 * the inner one first or skip it (`topmostOf` in model/tree.ts).
 */
export function applyOps(doc: Drawing, ops: readonly Op[]): Applied {
  const d = new Draft(doc);
  const inverse: Op[] = [];
  for (const op of ops) inverse.unshift(applyOne(d, op));
  return { doc: d.doc, inverse };
}
