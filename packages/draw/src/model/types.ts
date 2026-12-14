/**
 * The drawing document (docs/draw/plan.md, "The document").
 *
 * One drawing is one JSON file. Nodes live in one flat map keyed by id; each
 * names its parent (a page or a container) and containers hold the paint
 * order in `children`, so the order lives in exactly one place.
 *
 * Coordinates: a node's `x`/`y` are relative to its parent's origin (a page's
 * origin is 0,0). Rotation is in degrees, clockwise, about the node's centre.
 */

export const DRAWING_FORMAT = 'smith-drawing';
export const DRAWING_VERSION = 1;

/** A colour as `#rrggbb`, lower case. Transparency lives in `opacity`. */
export type Hex = string;

export interface SolidPaint {
  type: 'solid';
  color: Hex;
  /** 0 to 1 */
  opacity: number;
}

/** Gradients and image fills come later; the union keeps room for them. */
export type Paint = SolidPaint;

export type StrokeCap = 'butt' | 'round' | 'square';
export type StrokeJoin = 'miter' | 'round' | 'bevel';

/** Strokes are centred on the outline (inside and outside come with step 4). */
export interface Stroke {
  paint: Paint;
  width: number;
  cap: StrokeCap;
  join: StrokeJoin;
  /** Dash and gap lengths; empty for a solid line */
  dash: number[];
}

/**
 * How the node is described when it leaves Draw. An exported frame or image
 * needs a label unless it's decorative (WCAG 1.1.1).
 */
export interface NodeA11y {
  label?: string;
  description?: string;
  decorative?: boolean;
}

export type NodeType = 'frame' | 'group' | 'rect' | 'ellipse' | 'path' | 'text' | 'image';
export type ContainerType = 'frame' | 'group';

interface NodeBase {
  id: string;
  type: NodeType;
  name: string;
  /** A page id or a container's id */
  parent: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Degrees, clockwise, about the centre */
  rotation: number;
  /** 0 to 1 */
  opacity: number;
  visible: boolean;
  locked: boolean;
  fills: Paint[];
  strokes: Stroke[];
  a11y: NodeA11y;
}

/** Corner radii, top-left, top-right, bottom-right, bottom-left */
export type Radius = number | [number, number, number, number];

export interface FrameNode extends NodeBase {
  type: 'frame';
  children: string[];
  /** Hide what reaches outside the frame */
  clip: boolean;
  radius: Radius;
}

export interface GroupNode extends NodeBase {
  type: 'group';
  children: string[];
}

export interface RectNode extends NodeBase {
  type: 'rect';
  radius: Radius;
}

export interface EllipseNode extends NodeBase {
  type: 'ellipse';
}

export interface Vec {
  x: number;
  y: number;
}

/**
 * An anchor in the node's own coordinates, with optional Bézier handles as
 * offsets from it (so moving a point moves its handles too). `in` shapes the
 * curve arriving at the point, `out` the one leaving it.
 */
export interface PathPoint {
  x: number;
  y: number;
  in?: Vec;
  out?: Vec;
}

export interface SubPath {
  closed: boolean;
  points: PathPoint[];
}

export interface PathNode extends NodeBase {
  type: 'path';
  subpaths: SubPath[];
  fillRule: 'nonzero' | 'evenodd';
}

export type TextAlign = 'left' | 'center' | 'right';
/** `auto-width` grows sideways, `auto-height` wraps at the width, `fixed` keeps both */
export type TextSizing = 'auto-width' | 'auto-height' | 'fixed';

export interface TextNode extends NodeBase {
  type: 'text';
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  /** A multiple of the font size */
  lineHeight: number;
  /** In pixels */
  letterSpacing: number;
  align: TextAlign;
  sizing: TextSizing;
}

export type ImageFit = 'fill' | 'fit' | 'stretch';

export interface ImageNode extends NodeBase {
  type: 'image';
  /** A file name in the drawing's `assets/` folder, never a URL */
  asset: string;
  fit: ImageFit;
}

export type DrawNode = FrameNode | GroupNode | RectNode | EllipseNode | PathNode | TextNode | ImageNode;
export type ContainerNode = FrameNode | GroupNode;

export interface Page {
  id: string;
  name: string;
  background: Hex;
  /** Top-level nodes in paint order (first is at the back) */
  children: string[];
}

export interface Swatch {
  name: string;
  color: Hex;
}

export interface Drawing {
  format: typeof DRAWING_FORMAT;
  version: typeof DRAWING_VERSION;
  id: string;
  name: string;
  pages: Page[];
  nodes: Record<string, DrawNode>;
  swatches: Swatch[];
}

export function isContainer(node: DrawNode): node is ContainerNode {
  return node.type === 'frame' || node.type === 'group';
}
