/**
 * New drawings and new nodes with Draw's defaults.
 */

import {
  DRAWING_FORMAT,
  DRAWING_VERSION,
  type Drawing,
  type DrawNode,
  type EllipseNode,
  type FrameNode,
  type GroupNode,
  type ImageNode,
  type Page,
  type PathNode,
  type RectNode,
  type TextNode,
} from './types.ts';

export type IdGen = () => string;

const ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/** Short random ids (10 base-36 characters, about 51 bits) */
export const randomId: IdGen = () => {
  const bytes = new Uint8Array(10);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += ID_ALPHABET[b % 36];
  return out;
};

/** Deterministic ids for tests: `n1`, `n2`, … */
export function counterIds(prefix = 'n'): IdGen {
  let n = 0;
  return () => `${prefix}${++n}`;
}

export const DEFAULT_PAGE_BACKGROUND = '#f5f4f0';
export const DEFAULT_FONT = 'Helvetica Neue';

export function createPage(name: string, id: IdGen = randomId): Page {
  return { id: id(), name, background: DEFAULT_PAGE_BACKGROUND, children: [] };
}

export function createDrawing(name: string, id: IdGen = randomId): Drawing {
  return {
    format: DRAWING_FORMAT,
    version: DRAWING_VERSION,
    id: id(),
    name,
    pages: [createPage('Page 1', id)],
    nodes: {},
    swatches: [],
  };
}

type Geometry = { x?: number; y?: number; width?: number; height?: number };

function base(id: string, parent: string, name: string, g: Geometry) {
  return {
    id,
    name,
    parent,
    x: g.x ?? 0,
    y: g.y ?? 0,
    width: g.width ?? 100,
    height: g.height ?? 100,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fills: [] as DrawNode['fills'],
    strokes: [] as DrawNode['strokes'],
    a11y: {},
  };
}

const solid = (color: string) => ({ type: 'solid' as const, color, opacity: 1 });

/**
 * Factories. Each returns a node that isn't attached yet: a `create` op adds
 * it to its parent's children.
 */
export const make = {
  frame(parent: string, g: Geometry & { name?: string } = {}, id: IdGen = randomId): FrameNode {
    return {
      ...base(id(), parent, g.name ?? 'Frame', { width: 390, height: 844, ...g }),
      type: 'frame',
      fills: [solid('#ffffff')],
      children: [],
      clip: true,
      radius: 0,
    };
  },
  group(parent: string, g: Geometry & { name?: string } = {}, id: IdGen = randomId): GroupNode {
    return { ...base(id(), parent, g.name ?? 'Group', g), type: 'group', children: [] };
  },
  rect(parent: string, g: Geometry & { name?: string } = {}, id: IdGen = randomId): RectNode {
    return { ...base(id(), parent, g.name ?? 'Rectangle', g), type: 'rect', fills: [solid('#d9d6cc')], radius: 0 };
  },
  ellipse(parent: string, g: Geometry & { name?: string } = {}, id: IdGen = randomId): EllipseNode {
    return { ...base(id(), parent, g.name ?? 'Ellipse', g), type: 'ellipse', fills: [solid('#d9d6cc')] };
  },
  path(parent: string, g: Geometry & { name?: string } = {}, id: IdGen = randomId): PathNode {
    return {
      ...base(id(), parent, g.name ?? 'Path', g),
      type: 'path',
      strokes: [{ paint: solid('#1f1e1b'), width: 1, cap: 'round', join: 'round', dash: [] }],
      vertices: [],
      edges: [],
      regions: [],
      fillRule: 'nonzero',
    };
  },
  text(parent: string, g: Geometry & { name?: string; text?: string } = {}, id: IdGen = randomId): TextNode {
    const text = g.text ?? 'Text';
    return {
      ...base(id(), parent, g.name ?? text.split('\n')[0]!.slice(0, 40), { width: 120, height: 24, ...g }),
      type: 'text',
      fills: [solid('#1f1e1b')],
      text,
      fontFamily: DEFAULT_FONT,
      fontSize: 16,
      fontWeight: 400,
      italic: false,
      lineHeight: 1.4,
      letterSpacing: 0,
      align: 'left',
      sizing: 'auto-width',
    };
  },
  image(parent: string, asset: string, g: Geometry & { name?: string } = {}, id: IdGen = randomId): ImageNode {
    return { ...base(id(), parent, g.name ?? 'Image', g), type: 'image', asset, fit: 'fill' };
  },
};
