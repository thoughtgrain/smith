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

export interface GradientStop {
  /** 0 to 1 along the gradient */
  offset: number;
  color: Hex;
  opacity: number;
}

/**
 * Gradient geometry is in the layer's own box, as fractions (0,0 top-left,
 * 1,1 bottom-right), so it follows the layer when it moves or resizes.
 */
export interface LinearPaint {
  type: 'linear';
  from: Vec;
  to: Vec;
  stops: GradientStop[];
  /** The whole paint's opacity, on top of each stop's */
  opacity: number;
}

export interface RadialPaint {
  type: 'radial';
  center: Vec;
  /** Horizontal and vertical radius, as fractions of the box's width and height */
  radius: Vec;
  stops: GradientStop[];
  opacity: number;
}

export interface MeshPoint {
  /** Position, as a fraction of the box */
  x: number;
  y: number;
  color: Hex;
  opacity: number;
}

/**
 * A mesh gradient: a grid of `rows` × `cols` points (row by row), each with a
 * color; colors blend smoothly across each cell, and the points can move to
 * bend the grid. Browsers don't draw SVG mesh gradients, so it's drawn as a
 * fine tessellation (geometry/mesh.ts).
 */
export interface MeshPaint {
  type: 'mesh';
  rows: number;
  cols: number;
  points: MeshPoint[];
  opacity: number;
}

/** The built-in tiles a pattern fill repeats */
export const PATTERNS = ['dots', 'lines', 'grid', 'checks', 'crosshatch', 'waves', 'triangles', 'stars'] as const;
export type PatternKind = (typeof PATTERNS)[number];

/**
 * A pattern fill, like Figma Draw's: a tile of `pattern` in `color` over `background` (or
 * transparent), `scale` units across, turned by `angle` degrees. It's anchored to the layer's
 * top-left corner, so moving the layer moves the pattern with it.
 */
export interface PatternPaint {
  type: 'pattern';
  /** The built-in tile; also what shows when `source` is missing or would loop */
  pattern: PatternKind;
  /**
   * A layer on the canvas to use as the tile instead (Figma Draw's "use layer as pattern"). The
   * fill points at it, so editing the layer changes every fill that uses it. `scale` is then the
   * tile's width; its height follows the layer's proportions.
   */
  source?: string;
  color: Hex;
  background: Hex | null;
  scale: number;
  angle: number;
  opacity: number;
}

/**
 * A conic gradient: the stops run clockwise around `center`, starting at
 * `angle` degrees from straight up (CSS conic-gradient's "from").
 */
export interface AngularPaint {
  type: 'angular';
  center: Vec;
  angle: number;
  stops: GradientStop[];
  opacity: number;
}

/**
 * Concentric diamonds: 0 at `center`, 1 at the diamond whose tips are
 * `radius` away along each axis (fractions of the box, like radial's).
 */
export interface DiamondPaint {
  type: 'diamond';
  center: Vec;
  radius: Vec;
  stops: GradientStop[];
  opacity: number;
}

export const IMAGE_FILL_MODES = ['fill', 'fit', 'crop', 'tile'] as const;
export type ImageFillMode = (typeof IMAGE_FILL_MODES)[number];

/**
 * An image as a fill, Figma's four ways: cover the box, fit inside it, a
 * chosen crop, or tiled. `aspect` is the image's own width over height, kept
 * when it's added so the core can lay it out without reading the file.
 */
export interface ImagePaint {
  type: 'image';
  /** A file name in the drawing's `assets/` folder */
  asset: string;
  mode: ImageFillMode;
  aspect: number;
  /** Crop: where the whole image sits, as fractions of the box (it can overhang; the box clips it) */
  crop?: { x: number; y: number; width: number; height: number };
  /** Tile: one tile's width in pixels */
  tile?: number;
  opacity: number;
}

export type Paint = (SolidPaint | LinearPaint | RadialPaint | AngularPaint | DiamondPaint | MeshPaint | PatternPaint | ImagePaint) & {
  /** How this fill mixes with the fills under it and what's behind the layer (normal when absent) */
  blendMode?: BlendMode;
};
export type GradientPaint = LinearPaint | RadialPaint | AngularPaint | DiamondPaint;
export const PAINT_TYPES = ['solid', 'linear', 'radial', 'angular', 'diamond', 'mesh', 'pattern', 'image'] as const;

export type StrokeCap = 'butt' | 'round' | 'square';
export type StrokeJoin = 'miter' | 'round' | 'bevel';

/** Strokes are centred on the outline (inside and outside come with step 4). */
export interface Stroke {
  /** Strokes are solid colors */
  paint: SolidPaint;
  width: number;
  cap: StrokeCap;
  join: StrokeJoin;
  /** Dash and gap lengths; empty for a solid line */
  dash: number[];
  /** Where the stroke sits on the outline (centre when absent); open paths are always centred */
  align?: StrokeAlign;
  /** A brush draws the stroke instead of a plain line: a shaped ribbon, or shapes scattered along it */
  brush?: StrokeBrush;
  /** A hand-drawn wobble along the line (Figma Draw's dynamic stroke) */
  dynamic?: DynamicStroke;
}

/** Stretch brushes: the stroke becomes a filled ribbon whose width changes along its length */
export const STRETCH_BRUSHES = ['taper', 'ink', 'marker', 'calligraphy', 'charcoal'] as const;
export type StretchBrush = (typeof STRETCH_BRUSHES)[number];
/** Scatter brushes: copies of a small shape stamped along the stroke */
export const SCATTER_BRUSHES = ['dots', 'stars', 'leaves', 'confetti', 'sparkles'] as const;
export type ScatterBrush = (typeof SCATTER_BRUSHES)[number];

export type StrokeBrush =
  | { type: 'stretch'; preset: StretchBrush }
  | {
      type: 'scatter';
      preset: ScatterBrush;
      /** Distance between stamps, as a multiple of their size (the stroke's width) */
      spacing: number;
      /** How much each stamp's size varies, 0 to 1 */
      sizeJitter: number;
      /** How much each stamp turns, 0 (all aligned to the line) to 1 (any angle) */
      rotationJitter: number;
    };

export interface DynamicStroke {
  /** How far the line strays, in the layer's units */
  wiggle: number;
  /** Waves per 100 units of length */
  frequency: number;
}

export type StrokeAlign = 'center' | 'inside' | 'outside';

/** A shadow, like Figma's drop and inner shadows and CSS's box-shadow */
export interface ShadowEffect {
  type: 'drop-shadow' | 'inner-shadow';
  color: Hex;
  opacity: number;
  x: number;
  y: number;
  blur: number;
  spread: number;
  visible: boolean;
}

/** A blur of the layer itself, or of what's behind it (frosted glass) */
export interface BlurEffect {
  type: 'layer-blur' | 'background-blur';
  radius: number;
  visible: boolean;
}

/** Grain over the layer, like Figma Draw's noise: one colour, or two mixed */
export interface NoiseEffect {
  type: 'noise';
  mode: 'mono' | 'duo';
  color: Hex;
  /** The second colour, for duo */
  secondColor: Hex;
  /** Grain size in units */
  size: number;
  /** How much of the layer the grain covers, 0 to 1 */
  density: number;
  opacity: number;
  visible: boolean;
}

/** A rough, gritty edge and surface: the layer pushed around by noise */
export interface TextureEffect {
  type: 'texture';
  /** Grain size in units */
  size: number;
  /** How far the grain pushes the layer, in units */
  radius: number;
  visible: boolean;
}

export type Effect = ShadowEffect | BlurEffect | NoiseEffect | TextureEffect;

export const BLEND_MODES = [
  'normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn',
  'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity',
] as const;
export type BlendMode = (typeof BLEND_MODES)[number];

/**
 * A layout grid on a frame, drawn over it and snapped to, like Figma's: columns or rows (a count,
 * the gutter between them and the margin at the edges; `size` 0 stretches them to fill, otherwise
 * each is that wide and the set is centred), or a square grid of `size`.
 */
export interface LayoutGrid {
  kind: 'columns' | 'rows' | 'grid';
  count: number;
  gutter: number;
  margin: number;
  size: number;
  color: Hex;
  opacity: number;
  visible: boolean;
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

/**
 * How a layer is sized along one axis inside an auto-layout frame (and, for an
 * auto-layout frame itself, how it sizes to its content). `hug` fits the
 * content, `fill` takes the parent's free space, `fixed` keeps its size.
 */
export type Sizing = 'fixed' | 'hug' | 'fill';

/**
 * A frame that lays its children out in a row or column, like CSS flexbox:
 * the solver (layout/autolayout.ts) places them, and the HTML export writes
 * the same rules as flex properties.
 */
export interface AutoLayout {
  direction: 'row' | 'column';
  gap: number;
  /** Top, right, bottom, left */
  padding: [number, number, number, number];
  /** Along the main axis */
  justify: 'start' | 'center' | 'end' | 'space-between';
  /** Across it */
  align: 'start' | 'center' | 'end';
  /** Rows only: children past the width start a new line */
  wrap: boolean;
  /**
   * Grid auto layout (Figma's, like CSS grid): when present the frame lays its children out in
   * these tracks instead of a row or column, and `gap` is unused. `justify` places a child across
   * its cell, `align` down it.
   */
  grid?: GridLayout;
}

/** A grid track: a fixed size in pixels, a share of what's left (fill), or as big as its content (hug) */
export type GridTrack = number | 'fill' | 'hug';

export interface GridLayout {
  columns: GridTrack[];
  rows: GridTrack[];
  columnGap: number;
  rowGap: number;
}

/** A child's cell in a grid (1-based, like CSS); children without one fill the next free cells */
export interface GridCell {
  column: number;
  row: number;
  columnSpan: number;
  rowSpan: number;
}

/** The HTML element a frame becomes in an export, so the markup has structure, not just divs */
export type FrameTag = 'div' | 'section' | 'header' | 'nav' | 'main' | 'footer' | 'aside' | 'article' | 'form' | 'ul' | 'li' | 'button' | 'a';
/** The HTML element a text layer becomes */
export type TextTag = 'p' | 'span' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'label' | 'button' | 'a' | 'li';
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
  /** Sizing inside an auto-layout parent; absent means fixed on both axes */
  layoutSizing?: { h: Sizing; v: Sizing };
  /** Placed by its own x and y inside an auto-layout parent, out of the flow */
  layoutAbsolute?: boolean;
  /** Shadows and blurs, drawn in order */
  effects?: Effect[];
  /** How the layer mixes with what's behind it (normal when absent) */
  blendMode?: BlendMode;
  /**
   * Variables bound to this layer's properties: a binding path (BINDINGS in tokens/variables.ts,
   * such as "fills.0" or "layout.gap") to a variable's id. The property holds the resolved value too,
   * so everything that draws or exports the layer works without knowing about variables.
   */
  bindings?: Record<string, string>;
  /** Styles this layer uses, by kind; like bindings, the layer also holds the style's values */
  styleRefs?: StyleRefs;
  /** The mode this layer (and everything inside it) uses for a collection, by collection id */
  modes?: Record<string, string>;
  /** How it follows its frame when the frame resizes (left and top when absent) */
  constraints?: Constraints;
  /** Smallest and largest it may be, for auto layout, resizing and CSS */
  limits?: SizeLimits;
  /** Where it sits in a grid auto-layout parent */
  gridCell?: GridCell;
}

export const H_CONSTRAINTS = ['left', 'right', 'left-right', 'center', 'scale'] as const;
export type HConstraint = (typeof H_CONSTRAINTS)[number];
export const V_CONSTRAINTS = ['top', 'bottom', 'top-bottom', 'center', 'scale'] as const;
export type VConstraint = (typeof V_CONSTRAINTS)[number];
export interface Constraints {
  h: HConstraint;
  v: VConstraint;
}
export interface SizeLimits {
  minWidth?: number;
  maxWidth?: number;
  minHeight?: number;
  maxHeight?: number;
}

/** Corner radii, top-left, top-right, bottom-right, bottom-left */
export type Radius = number | [number, number, number, number];

export interface FrameNode extends NodeBase {
  type: 'frame';
  children: string[];
  /** Hide what reaches outside the frame */
  clip: boolean;
  radius: Radius;
  /** Lays its children out; absent means they're placed freely */
  layout?: AutoLayout;
  /** Layout grids drawn over the frame */
  grids?: LayoutGrid[];
  /** The element in an HTML export (div when absent) */
  tag?: FrameTag;
  /** The link, when the tag is a */
  href?: string;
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
 * An anchor with optional Bézier handles as offsets from it. Paths aren't
 * stored this way any more (see PathNode); it's the shape of a chain of
 * points, which outlines, booleans, export and older files still speak.
 */
export interface PathPoint {
  x: number;
  y: number;
  in?: Vec;
  out?: Vec;
}

/** A chain of points, open or closed: how outlines and older files describe a path */
export interface SubPath {
  closed: boolean;
  points: PathPoint[];
}

/** A point of a vector network, in the node's own coordinates */
export interface Vertex {
  x: number;
  y: number;
}

/**
 * A segment between two vertices (by index; `a` may equal `b` for a loop).
 * `ta` and `tb` are its handles at each end, as offsets from that end's
 * vertex; a segment without either is a straight line. Handles live on the
 * segment, not the vertex, so three or more segments can meet at one point
 * and each keep its own curve.
 */
export interface Edge {
  a: number;
  b: number;
  ta?: Vec;
  tb?: Vec;
}

/**
 * A filled area: one or more closed loops, each a cycle of edges (by index,
 * in order around the loop). A loop inside another, by the fill rule, is a
 * hole. Edges that no region uses are strokes only.
 */
export interface Region {
  loops: number[][];
}

/**
 * A vector network (like Figma's): vertices joined by edges in any shape,
 * branches included, and regions saying which closed areas are filled.
 */
export interface PathNode extends NodeBase {
  type: 'path';
  vertices: Vertex[];
  edges: Edge[];
  regions: Region[];
  fillRule: 'nonzero' | 'evenodd';
}

/** The geometry of a path layer, without the rest of the layer */
export type VectorNetwork = Pick<PathNode, 'vertices' | 'edges' | 'regions'>;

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
  /** The element in an HTML export (p when absent) */
  tag?: TextTag;
  /** The link, when the tag is a */
  href?: string;
  /** Shown in another case; the text itself keeps what was typed */
  textCase?: TextCase;
  decoration?: TextDecoration;
  /** Where the lines sit in a fixed box (top when absent) */
  verticalAlign?: VerticalAlign;
}

export const TEXT_CASES = ['upper', 'lower', 'title', 'small-caps'] as const;
export type TextCase = (typeof TEXT_CASES)[number];
export const TEXT_DECORATIONS = ['underline', 'strike'] as const;
export type TextDecoration = (typeof TEXT_DECORATIONS)[number];
export const VERTICAL_ALIGNS = ['top', 'middle', 'bottom'] as const;
export type VerticalAlign = (typeof VERTICAL_ALIGNS)[number];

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
  /** The mode each collection uses on this page, unless a layer picks another */
  modes?: Record<string, string>;
}

// ---- Variables and styles ----

export const VARIABLE_TYPES = ['color', 'number', 'string', 'boolean'] as const;
export type VariableType = (typeof VARIABLE_TYPES)[number];

/** A colour is #rrggbb or #rrggbbaa; numbers are in the property's own units (px, %, weight) */
export type VariableValue = string | number | boolean;

/** A value that is another variable's (of the same type, in any collection) */
export interface VariableAlias {
  alias: string;
}

/** Where a variable is offered when binding, like Figma's scopes */
export const VARIABLE_SCOPES = [
  'fill', 'stroke', 'text-fill', 'effect-color',
  'corner-radius', 'width-height', 'gap', 'padding', 'stroke-width', 'opacity', 'effect',
  'font-family', 'font-weight', 'font-size', 'line-height', 'letter-spacing', 'text-content', 'visibility',
] as const;
export type VariableScope = (typeof VARIABLE_SCOPES)[number];

export interface Variable {
  id: string;
  /** Slashes group it: "color/text/primary" */
  name: string;
  type: VariableType;
  /** One value per mode of its collection, by mode id */
  values: Record<string, VariableValue | VariableAlias>;
  description?: string;
  /** Where it's offered; every fitting property when absent */
  scopes?: VariableScope[];
  /** Its name in code, per platform, for Dev Mode and the CSS export */
  codeSyntax?: { web?: string; ios?: string; android?: string };
}

export interface VariableMode {
  id: string;
  name: string;
}

export interface VariableCollection {
  id: string;
  name: string;
  /** The first mode is the default */
  modes: VariableMode[];
  variables: Variable[];
}

export type StyleKind = 'paint' | 'text' | 'effect' | 'grid';

interface StyleBase {
  id: string;
  /** Slashes group it, like variables */
  name: string;
  description?: string;
}

export interface PaintStyle extends StyleBase { type: 'paint'; paints: Paint[] }
export interface TextStyle extends StyleBase {
  type: 'text';
  fontFamily: string;
  fontWeight: number;
  fontSize: number;
  lineHeight: number;
  letterSpacing: number;
  italic: boolean;
  textCase?: TextCase;
  decoration?: TextDecoration;
}
export interface EffectStyle extends StyleBase { type: 'effect'; effects: Effect[] }
export interface GridStyle extends StyleBase { type: 'grid'; grids: LayoutGrid[] }
export type Style = PaintStyle | TextStyle | EffectStyle | GridStyle;

/** Which style a layer uses for each part of its look */
export interface StyleRefs {
  fill?: string;
  stroke?: string;
  text?: string;
  effect?: string;
  grid?: string;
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
  /** Variable collections, in the order the variables panel shows them */
  variables?: VariableCollection[];
  /** Colour, text, effect and grid styles */
  styles?: Style[];
  /** The chat that made this drawing, when a chat did (Smith session id). Set once, at creation. */
  sessionId?: string;
}

export function isContainer(node: DrawNode): node is ContainerNode {
  return node.type === 'frame' || node.type === 'group';
}

export const FRAME_TAGS: readonly FrameTag[] = ['div', 'section', 'header', 'nav', 'main', 'footer', 'aside', 'article', 'form', 'ul', 'li', 'button', 'a'];
export const TEXT_TAGS: readonly TextTag[] = ['p', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'label', 'button', 'a', 'li'];

/** True when the layer is placed by its parent's auto layout */
export function inFlow(parent: DrawNode | undefined, child: DrawNode): boolean {
  return !!parent && parent.type === 'frame' && !!parent.layout && child.visible && !child.layoutAbsolute;
}
