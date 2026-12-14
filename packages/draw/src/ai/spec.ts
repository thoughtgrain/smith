/**
 * Drawings for models: a compact outline to read, and a forgiving spec to build from.
 *
 * A model writes layers as nested JSON, close to how it would write HTML with flexbox:
 *
 *   { "type": "frame", "name": "Card", "layout": { "direction": "column", "gap": 12, "padding": 16 },
 *     "fill": "#ffffff", "radius": 12, "children": [
 *       { "type": "text", "text": "Ridge Loop", "fontSize": 20, "fontWeight": 700 },
 *       { "type": "rect", "width": 200, "height": 4, "fill": "#2f6b4f", "sizing": { "h": "fill" } } ] }
 *
 * `buildFromSpec` turns that into ordinary create ops (one per top-level spec), so whatever a model
 * makes is the same kind of edit as one made by hand: it undoes in a step, saves through
 * `parseDrawing`, and auto layout places it. Anything a spec gets wrong is corrected or left out
 * rather than refused (an unknown type becomes a rectangle, a bad colour falls back, numbers are
 * clamped), and every correction comes back as a note, so the model can be told what happened.
 *
 * `outline` is the reverse: the tree as short lines a model can read cheaply (ids, types, names,
 * boxes, the properties that matter), so it can say which layer to change.
 */

import { make, randomId, type IdGen } from '../model/create.ts';
import { getNode, getPage } from '../model/tree.ts';
import {
  isContainer, FRAME_TAGS, TEXT_TAGS,
  BLEND_MODES, SCATTER_BRUSHES, STRETCH_BRUSHES, type ScatterBrush, type StretchBrush, type AutoLayout, type BlendMode, type Effect, type LayoutGrid, type Drawing, type DrawNode, type FrameTag, type Paint, type Sizing, type SolidPaint, type Stroke, type TextTag,
  TEXT_CASES, TEXT_DECORATIONS, VERTICAL_ALIGNS, type TextCase, type TextDecoration, type VerticalAlign,
  H_CONSTRAINTS, V_CONSTRAINTS, type Constraints, type HConstraint, type SizeLimits, type VConstraint,
  type GridCell, type GridTrack,
} from '../model/types.ts';
import type { Op } from '../ops/ops.ts';
import { parseSvgPath } from '../geometry/svg-path.ts';
import { clampTo, DEFAULT_CONSTRAINTS } from '../geometry/constraints.ts';
import { casedText } from '../model/text.ts';
import { networkFromSubpaths, normalizePath } from '../geometry/network.ts';

export interface NodeSpec {
  type?: string;
  name?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rotation?: number;
  opacity?: number;
  /** A colour (#rrggbb, #rgb, or "none"), or a full Paint list */
  fill?: string | Paint[];
  /** A colour; with strokeWidth */
  stroke?: string;
  strokeWidth?: number;
  /** Where the stroke sits on a closed outline (Figma's default for frames and shapes is inside) */
  strokeAlign?: 'inside' | 'center' | 'outside';
  /** A brush for a path's stroke: taper, ink, marker, calligraphy, charcoal (stretch) or dots, stars, leaves, confetti, sparkles (scatter) */
  brush?: string;
  /** A hand-drawn wobble on a path's stroke, in units */
  wobble?: number;
  /** Path layers: an SVG path's d attribute (M, L, C, Z), drawn in the layer's box */
  d?: string;
  /** A preset elevation ("sm", "md", "lg") or "none"; shorthand for one or two drop shadows */
  shadow?: 'none' | 'sm' | 'md' | 'lg';
  /** Shadows and blurs in full: { type: drop-shadow | inner-shadow | layer-blur | background-blur, … } */
  effects?: Partial<Effect>[];
  /** A CSS blend mode name (multiply, screen, overlay…) */
  blend?: string;
  /** How it follows its frame when the frame resizes; give one axis or both */
  constraints?: { h?: HConstraint; v?: VConstraint };
  /** Min and max sizes; null clears one */
  limits?: { minWidth?: number | null; maxWidth?: number | null; minHeight?: number | null; maxHeight?: number | null };
  /** Layout grids on a frame: { kind: columns | rows | grid, count, gutter, margin, size, color, opacity } */
  grids?: Partial<LayoutGrid>[];
  radius?: number | [number, number, number, number];
  layout?: Partial<Omit<AutoLayout, 'padding' | 'grid' | 'direction'>> & {
    direction?: 'row' | 'column' | 'grid';
    padding?: number | [number, number] | [number, number, number, number];
    /** Grid: a count of equal fill tracks, or each track (px, "fill" or "hug") */
    columns?: number | GridTrack[];
    rows?: number | GridTrack[];
    columnGap?: number;
    rowGap?: number;
  };
  /** Inside a grid: the cell (1-based); spans default to 1 */
  cell?: { column?: number; row?: number; columnSpan?: number; rowSpan?: number } | null;
  /** Inside an auto-layout parent: hug, fill or fixed on each axis */
  sizing?: { h?: Sizing; v?: Sizing };
  clip?: boolean;
  text?: string;
  /** Text colour (same as fill on a text layer) */
  color?: string;
  fontSize?: number;
  fontWeight?: number;
  fontFamily?: string;
  italic?: boolean;
  lineHeight?: number;
  letterSpacing?: number;
  align?: 'left' | 'center' | 'right';
  /** Shown in another case (none to clear) */
  textCase?: TextCase | 'none';
  decoration?: TextDecoration | 'none';
  /** Where the lines sit in a fixed-size text box */
  verticalAlign?: VerticalAlign;
  /** The HTML element this becomes on export (button, nav, h1…) */
  tag?: string;
  href?: string;
  /** What a screen reader says for it; or decorative: true */
  label?: string;
  description?: string;
  decorative?: boolean;
  children?: NodeSpec[];
}

export interface BuildResult {
  ops: Op[];
  /** The top-level layers made, in order */
  ids: string[];
  /** What was corrected or left out, one line each */
  notes: string[];
}

const SPEC_TYPES = new Set(['frame', 'group', 'rect', 'ellipse', 'text', 'line', 'path']);
const MAX_NODES = 2_000;
const MAX_DEPTH = 24;

const num = (v: unknown, min: number, max: number, fallback?: number): number | undefined => {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

function hex(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{3}$/.test(s)) return `#${s.split('').map(c => c + c).join('')}`;
  if (/^[0-9a-f]{6}$/.test(s)) return `#${s}`;
  if (/^[0-9a-f]{8}$/.test(s)) return `#${s.slice(0, 6)}`;
  return null;
}

const solid = (color: string, opacity = 1): SolidPaint => ({ type: 'solid', color, opacity });

/** Elevation presets, close to the soft, layered shadows design systems use */
const SHADOWS: Record<'sm' | 'md' | 'lg', Effect[]> = {
  sm: [{ type: 'drop-shadow', color: '#000000', opacity: 0.08, x: 0, y: 1, blur: 3, spread: 0, visible: true }],
  md: [
    { type: 'drop-shadow', color: '#000000', opacity: 0.06, x: 0, y: 1, blur: 3, spread: 0, visible: true },
    { type: 'drop-shadow', color: '#000000', opacity: 0.1, x: 0, y: 6, blur: 16, spread: -2, visible: true },
  ],
  lg: [
    { type: 'drop-shadow', color: '#000000', opacity: 0.06, x: 0, y: 2, blur: 6, spread: 0, visible: true },
    { type: 'drop-shadow', color: '#000000', opacity: 0.14, x: 0, y: 16, blur: 40, spread: -8, visible: true },
  ],
};

/** Effects from loose input: anything unreadable is dropped with a note, numbers are clamped */
function effectsFrom(list: unknown, name: string, notes: string[]): Effect[] {
  if (!Array.isArray(list)) return [];
  const out: Effect[] = [];
  for (const raw of list.slice(0, 8)) {
    const e = (raw ?? {}) as Record<string, unknown>;
    const visible = e.visible !== false;
    if (e.type === 'layer-blur' || e.type === 'background-blur') {
      out.push({ type: e.type, radius: num(e.radius ?? e.blur, 0, 250, 8)!, visible });
    } else if (e.type === 'noise') {
      out.push({ type: 'noise', mode: e.mode === 'duo' ? 'duo' : 'mono', color: hex(e.color) ?? '#000000', secondColor: hex(e.secondColor) ?? '#ffffff', size: num(e.size, 0.1, 100, 1.5)!, density: num(e.density, 0, 1, 0.5)!, opacity: num(e.opacity, 0, 1, 0.25)!, visible });
    } else if (e.type === 'texture') {
      out.push({ type: 'texture', size: num(e.size, 0.1, 200, 4)!, radius: num(e.radius, 0, 200, 2)!, visible });
    } else if (e.type === 'drop-shadow' || e.type === 'inner-shadow' || e.type === undefined) {
      out.push({
        type: e.type ?? 'drop-shadow',
        color: hex(e.color) ?? '#000000',
        opacity: num(e.opacity, 0, 1, 0.25)!,
        x: num(e.x, -1000, 1000, 0)!,
        y: num(e.y, -1000, 1000, 4)!,
        blur: num(e.blur, 0, 250, 12)!,
        spread: num(e.spread, -250, 250, 0)!,
        visible,
      });
    } else {
      notes.push(`${name}: "${String(e.type)}" isn't an effect Draw has; left out`);
    }
  }
  return out;
}

function gridsFrom(list: unknown): LayoutGrid[] {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 8).map(raw => {
    const g = (raw ?? {}) as Record<string, unknown>;
    const kind = g.kind === 'rows' || g.kind === 'grid' ? g.kind : 'columns';
    return {
      kind,
      count: Math.round(num(g.count, 1, 100, kind === 'grid' ? 1 : 12)!),
      gutter: num(g.gutter, 0, 1000, 16)!,
      margin: num(g.margin, 0, 1000, 16)!,
      size: num(g.size, 0, 10000, kind === 'grid' ? 8 : 0)!,
      color: hex(g.color) ?? '#ff4d4d',
      opacity: num(g.opacity, 0, 1, 0.1)!,
      visible: g.visible !== false,
    };
  });
}

/** Rough text size without measuring: the editor refits text it shows, this is only a first guess */
export function estimateTextSize(text: string, fontSize: number, lineHeight: number): { width: number; height: number } {
  const lines = text.split('\n');
  const longest = Math.max(1, ...lines.map(l => l.length));
  return { width: Math.ceil(longest * fontSize * 0.56), height: Math.ceil(lines.length * fontSize * lineHeight) };
}

/**
 * Create ops for `specs` under `parent` (a page or a container), starting at `index` (the end when
 * absent). Ids come from `id`, so tests can make them predictable.
 */
export function buildFromSpec(doc: Drawing, parent: string, specs: NodeSpec | NodeSpec[], options: { index?: number; id?: IdGen } = {}): BuildResult {
  const id = options.id ?? randomId;
  const notes: string[] = [];
  const list = getPage(doc, parent)?.children ?? (getNode(doc, parent) as { children?: string[] } | undefined)?.children;
  if (!list) throw new Error(`There's no page or container with id ${parent}`);
  const parentNode = getNode(doc, parent);
  if (parentNode && !isContainer(parentNode)) throw new Error(`${parentNode.name} isn't a frame or group, so it can't hold layers`);
  let count = 0;

  const one = (spec: NodeSpec, parentId: string, depth: number, out: DrawNode[]): DrawNode | null => {
    if (!spec || typeof spec !== 'object') return null;
    if (++count > MAX_NODES) {
      if (count === MAX_NODES + 1) notes.push(`Stopped at ${MAX_NODES} layers`);
      return null;
    }
    let type = typeof spec.type === 'string' ? spec.type.toLowerCase() : spec.text !== undefined ? 'text' : spec.d !== undefined ? 'path' : spec.children ? 'frame' : 'rect';
    if (type === 'vector') type = 'path';
    if (type === 'rectangle') type = 'rect';
    if (type === 'circle' || type === 'oval') type = 'ellipse';
    if (!SPEC_TYPES.has(type)) {
      notes.push(`"${spec.type}" isn't a layer type Draw makes from a spec; made a rectangle`);
      type = 'rect';
    }
    const geometry = {
      x: num(spec.x, -1e6, 1e6, 0),
      y: num(spec.y, -1e6, 1e6, 0),
      width: num(spec.width, 0, 1e5),
      height: num(spec.height, 0, 1e5),
      rotation: num(spec.rotation, -360, 360, 0),
      ...(typeof spec.name === 'string' && spec.name.trim() ? { name: spec.name.trim().slice(0, 200) } : {}),
    };
    let node: DrawNode;
    switch (type) {
      case 'frame': {
        const f = make.frame(parentId, { ...geometry, width: geometry.width ?? 100, height: geometry.height ?? 100 }, id);
        if (spec.layout && typeof spec.layout === 'object') {
          const l = spec.layout;
          const p = l.padding;
          const padding: AutoLayout['padding'] = Array.isArray(p)
            ? (p.length === 2 ? [num(p[0], 0, 1e4, 0)!, num(p[1], 0, 1e4, 0)!, num(p[0], 0, 1e4, 0)!, num(p[1], 0, 1e4, 0)!] : [0, 1, 2, 3].map(i => num(p[i], 0, 1e4, 0)!) as AutoLayout['padding'])
            : [num(p, 0, 1e4, 0)!, num(p, 0, 1e4, 0)!, num(p, 0, 1e4, 0)!, num(p, 0, 1e4, 0)!];
          f.layout = {
            direction: l.direction === 'row' ? 'row' : 'column',
            gap: num(l.gap, 0, 1e4, 0)!,
            padding,
            justify: (['start', 'center', 'end', 'space-between'] as const).find(j => j === l.justify) ?? 'start',
            align: (['start', 'center', 'end'] as const).find(a => a === l.align) ?? 'start',
            wrap: l.wrap === true && l.direction === 'row',
          };
          if (l.direction === 'grid' || l.columns !== undefined) {
            const tracks = (v: unknown, fallback: number): GridTrack[] => {
              if (typeof v === 'number') return Array.from({ length: Math.max(1, Math.min(64, Math.round(v))) }, () => 'fill' as const);
              if (Array.isArray(v) && v.length) return v.slice(0, 64).map(t => (t === 'fill' || t === 'hug' ? t : num(t, 1, 1e4, 100)!));
              return Array.from({ length: fallback }, () => 'hug' as const);
            };
            f.layout.grid = {
              columns: tracks(l.columns, 2),
              rows: tracks(l.rows, 1),
              columnGap: num(l.columnGap ?? l.gap, 0, 1e4, 0)!,
              rowGap: num(l.rowGap ?? l.gap, 0, 1e4, 0)!,
            };
            f.layout.direction = 'row';
          }
          // A layout frame given no size hugs its content on that axis
          f.layoutSizing = { h: geometry.width === undefined ? 'hug' : 'fixed', v: geometry.height === undefined ? 'hug' : 'fixed' };
        }
        if (typeof spec.clip === 'boolean') f.clip = spec.clip;
        node = f;
        break;
      }
      case 'group':
        node = make.group(parentId, { ...geometry, width: geometry.width ?? 0, height: geometry.height ?? 0 }, id);
        break;
      case 'ellipse':
        node = make.ellipse(parentId, { ...geometry, width: geometry.width ?? 100, height: geometry.height ?? 100 }, id);
        break;
      case 'line': {
        const w = geometry.width ?? 100;
        node = make.rect(parentId, { ...geometry, width: w, height: Math.max(1, geometry.height ?? 1) }, id);
        node.fills = [solid(hex(spec.stroke) ?? '#1f1e1b')];
        node.name = geometry.name ?? 'Line';
        break;
      }
      case 'path': {
        // Drawn from SVG path data, in the layer's own box starting at its x and y
        let parsed: ReturnType<typeof parseSvgPath> = { subpaths: [], notes: [] };
        try { parsed = parseSvgPath(typeof spec.d === 'string' ? spec.d.slice(0, 200_000) : ''); } catch (err) { notes.push(`${geometry.name ?? 'Path'}: ${err instanceof Error ? err.message : String(err)}`); }
        notes.push(...parsed.notes.map(n => `${geometry.name ?? 'Path'}: ${n}`));
        const p = make.path(parentId, { ...geometry, width: 0, height: 0, name: geometry.name ?? 'Vector' }, id);
        Object.assign(p, normalizePath(geometry.x ?? 0, geometry.y ?? 0, networkFromSubpaths(parsed.subpaths)));
        // A filled shape with no stroke asked for has none, like an SVG path
        if (spec.fill !== undefined && spec.stroke === undefined) p.strokes = [];
        if (!parsed.subpaths.length) notes.push(`${p.name}: no path data ("d"), so it's empty`);
        node = p;
        break;
      }
      case 'text': {
        const text = typeof spec.text === 'string' ? spec.text.slice(0, 20_000) : '';
        const t = make.text(parentId, { ...geometry, text, width: geometry.width ?? 1, height: geometry.height ?? 1 }, id);
        t.fontSize = num(spec.fontSize, 1, 1000, 16)!;
        t.fontWeight = Math.round(num(spec.fontWeight, 100, 900, 400)! / 100) * 100;
        if (typeof spec.fontFamily === 'string' && spec.fontFamily.trim()) t.fontFamily = spec.fontFamily.trim().slice(0, 100);
        t.italic = spec.italic === true;
        t.lineHeight = num(spec.lineHeight, 0.5, 4, 1.4)!;
        t.letterSpacing = num(spec.letterSpacing, -100, 100, 0)!;
        t.align = spec.align === 'center' || spec.align === 'right' ? spec.align : 'left';
        if ((TEXT_CASES as readonly string[]).includes(spec.textCase as string)) t.textCase = spec.textCase as TextCase;
        if ((TEXT_DECORATIONS as readonly string[]).includes(spec.decoration as string)) t.decoration = spec.decoration as TextDecoration;
        if ((VERTICAL_ALIGNS as readonly string[]).includes(spec.verticalAlign as string) && spec.verticalAlign !== 'top') t.verticalAlign = spec.verticalAlign;
        const color = hex(spec.color ?? spec.fill);
        if (color) t.fills = [solid(color)];
        // A width given means wrap at it; otherwise the text sets its own width
        const est = estimateTextSize(casedText(text, t.textCase), t.fontSize, t.lineHeight);
        // A box given both sizes with its lines placed in the middle or at the bottom keeps that size
        const boxed = geometry.width !== undefined && geometry.height !== undefined && !!t.verticalAlign;
        t.sizing = boxed ? 'fixed' : geometry.width !== undefined ? 'auto-height' : 'auto-width';
        t.width = geometry.width ?? est.width;
        t.height = est.height;
        if (geometry.width !== undefined) {
          const perLine = Math.max(1, Math.floor(geometry.width / (t.fontSize * 0.56)));
          const lines = text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0);
          t.height = Math.ceil(lines * t.fontSize * t.lineHeight);
        }
        if (boxed) t.height = geometry.height!;
        if (typeof spec.tag === 'string') {
          if ((TEXT_TAGS as readonly string[]).includes(spec.tag)) t.tag = spec.tag as TextTag;
          else notes.push(`"${spec.tag}" isn't a text element Draw exports; left as a paragraph`);
        }
        node = t;
        break;
      }
      default:
        node = make.rect(parentId, { ...geometry, width: geometry.width ?? 100, height: geometry.height ?? 100 }, id);
    }

    // Shared properties
    if (type !== 'text' && type !== 'line' && spec.fill !== undefined) {
      if (Array.isArray(spec.fill)) node.fills = spec.fill as Paint[];
      else if (typeof spec.fill === 'string' && spec.fill.trim().toLowerCase() === 'none') node.fills = [];
      else {
        const c = hex(spec.fill);
        if (c) node.fills = [solid(c)];
        else notes.push(`${node.name}: "${String(spec.fill)}" isn't a colour Draw reads (use #rrggbb); kept the default`);
      }
    } else if (type === 'frame' && spec.fill === undefined && spec.layout) {
      // A layout frame inside another one is usually just structure: no fill unless asked
      if (parentNode || depth > 0) node.fills = [];
    }
    if (spec.stroke !== undefined && type !== 'line') {
      const c = hex(spec.stroke);
      if (c) {
        const align = spec.strokeAlign === 'inside' || spec.strokeAlign === 'outside' ? spec.strokeAlign : undefined;
        const round = node.type === 'path';
        node.strokes = [{ paint: solid(c), width: num(spec.strokeWidth, 0, 1000, 1)!, cap: round ? 'round' : 'butt', join: round ? 'round' : 'miter', dash: [], ...(align ? { align } : {}) } satisfies Stroke];
      } else if (typeof spec.stroke === 'string' && spec.stroke.trim().toLowerCase() === 'none') {
        node.strokes = [];
      }
    }
    if (node.type === 'path' && node.strokes[0] && (spec.brush !== undefined || spec.wobble !== undefined)) {
      const first = node.strokes[0];
      const b = typeof spec.brush === 'string' ? spec.brush.toLowerCase() : '';
      if ((STRETCH_BRUSHES as readonly string[]).includes(b)) first.brush = { type: 'stretch', preset: b as StretchBrush };
      else if ((SCATTER_BRUSHES as readonly string[]).includes(b)) first.brush = { type: 'scatter', preset: b as ScatterBrush, spacing: 1.8, sizeJitter: 0.35, rotationJitter: b === 'confetti' || b === 'stars' ? 1 : 0.15 };
      else if (b && b !== 'none') notes.push(`${node.name}: "${spec.brush}" isn't a brush Draw has; left a plain line`);
      const w = num(spec.wobble, 0, 500);
      if (w) first.dynamic = { wiggle: w, frequency: 4 };
    }
    if (spec.shadow !== undefined || spec.effects !== undefined) {
      const preset = spec.shadow === 'sm' || spec.shadow === 'md' || spec.shadow === 'lg' ? SHADOWS[spec.shadow] : [];
      if (spec.shadow !== undefined && spec.shadow !== 'none' && !preset.length) notes.push(`${node.name}: shadow "${String(spec.shadow)}" isn't sm, md, lg or none; left out`);
      const effects = [...preset.map(e => ({ ...e })), ...effectsFrom(spec.effects, node.name, notes)];
      if (effects.length) node.effects = effects;
    }
    if (typeof spec.blend === 'string' && spec.blend !== 'normal') {
      if ((BLEND_MODES as readonly string[]).includes(spec.blend)) node.blendMode = spec.blend as BlendMode;
      else notes.push(`${node.name}: "${spec.blend}" isn't a blend mode; left normal`);
    }
    if (spec.cell && typeof spec.cell === 'object') node.gridCell = cellFrom(spec.cell);
    if (spec.constraints && typeof spec.constraints === 'object') {
      const c = constraintsFrom(spec.constraints, DEFAULT_CONSTRAINTS);
      if (c) node.constraints = c;
    }
    if (spec.limits && typeof spec.limits === 'object') {
      const l = limitsFrom(spec.limits, undefined, node.name, notes);
      if (l) {
        node.limits = l;
        node.width = clampTo(l, 'width', node.width);
        node.height = clampTo(l, 'height', node.height);
      }
    }
    if (node.type === 'frame' && spec.grids !== undefined) {
      const grids = gridsFrom(spec.grids);
      if (grids.length) node.grids = grids;
    }
    if (spec.opacity !== undefined) node.opacity = num(spec.opacity, 0, 1, 1)!;
    if ((node.type === 'frame' || node.type === 'rect') && spec.radius !== undefined) {
      node.radius = Array.isArray(spec.radius) ? spec.radius.map(r => num(r, 0, 1e4, 0)!) as [number, number, number, number] : num(spec.radius, 0, 1e4, 0)!;
    }
    if (spec.sizing && typeof spec.sizing === 'object') {
      const ok = (s: unknown): s is Sizing => s === 'hug' || s === 'fill' || s === 'fixed';
      node.layoutSizing = { h: ok(spec.sizing.h) ? spec.sizing.h : node.layoutSizing?.h ?? 'fixed', v: ok(spec.sizing.v) ? spec.sizing.v : node.layoutSizing?.v ?? 'fixed' };
    }
    if (node.type === 'frame' && typeof spec.tag === 'string') {
      if ((FRAME_TAGS as readonly string[]).includes(spec.tag)) node.tag = spec.tag as FrameTag;
      else notes.push(`"${spec.tag}" isn't an element Draw exports a frame as; left as a div`);
    }
    if ((node.type === 'frame' || node.type === 'text') && typeof spec.href === 'string' && /^(https?:|mailto:|tel:|\/|#)/.test(spec.href)) {
      node.href = spec.href.slice(0, 2000);
    }
    if (spec.decorative === true) node.a11y = { decorative: true };
    else if (typeof spec.label === 'string' || typeof spec.description === 'string') {
      node.a11y = {
        ...(typeof spec.label === 'string' && spec.label.trim() ? { label: spec.label.trim().slice(0, 500) } : {}),
        ...(typeof spec.description === 'string' && spec.description.trim() ? { description: spec.description.trim().slice(0, 2000) } : {}),
      };
    }

    out.push(node);
    if (Array.isArray(spec.children) && spec.children.length) {
      if (!isContainer(node)) {
        notes.push(`${node.name}: a ${node.type} can't hold layers; its children were left out`);
      } else if (depth >= MAX_DEPTH) {
        notes.push(`${node.name}: nested deeper than ${MAX_DEPTH}; its children were left out`);
      } else {
        for (const child of spec.children) {
          const c = one(child, node.id, depth + 1, out);
          if (c) node.children.push(c.id);
        }
      }
    }
    return node;
  };

  const ops: Op[] = [];
  const ids: string[] = [];
  let index = options.index ?? list.length;
  for (const spec of Array.isArray(specs) ? specs : [specs]) {
    const nodes: DrawNode[] = [];
    const root = one(spec, parent, 0, nodes);
    if (!root) continue;
    ops.push({ type: 'create', nodes, parent, index: index++ });
    ids.push(root.id);
  }
  return { ops, ids, notes };
}

/** A grid cell from a chat; spans default to 1, positions to the first cell */
function cellFrom(c: { column?: unknown; row?: unknown; columnSpan?: unknown; rowSpan?: unknown }): GridCell {
  const whole = (v: unknown, max: number) => Math.round(num(v, 1, max, 1)!);
  return { column: whole(c.column, 64), row: whole(c.row, 1000), columnSpan: whole(c.columnSpan, 64), rowSpan: whole(c.rowSpan, 1000) };
}

/** Constraints from a chat, over a base; undefined when that's the default (left and top) */
function constraintsFrom(spec: { h?: unknown; v?: unknown }, base: Constraints): Constraints | undefined {
  const h = (H_CONSTRAINTS as readonly unknown[]).includes(spec.h) ? (spec.h as HConstraint) : base.h;
  const v = (V_CONSTRAINTS as readonly unknown[]).includes(spec.v) ? (spec.v as VConstraint) : base.v;
  return h === 'left' && v === 'top' ? undefined : { h, v };
}

/** Limits from a chat, over what the layer has; null clears one, a min above its max is dropped */
function limitsFrom(spec: Record<string, unknown>, base: SizeLimits | undefined, name: string, notes: string[]): SizeLimits | undefined {
  const out: SizeLimits = { ...base };
  for (const k of ['minWidth', 'maxWidth', 'minHeight', 'maxHeight'] as const) {
    if (spec[k] === null) delete out[k];
    else if (typeof spec[k] === 'number' && Number.isFinite(spec[k])) out[k] = num(spec[k], 0, 100_000, 0)!;
  }
  for (const [lo, hi] of [['minWidth', 'maxWidth'], ['minHeight', 'maxHeight']] as const) {
    if (out[lo] !== undefined && out[hi] !== undefined && out[lo]! > out[hi]!) {
      notes.push(`${name}: ${lo} ${out[lo]} is above ${hi} ${out[hi]}; left ${lo} out`);
      delete out[lo];
    }
  }
  return Object.keys(out).length ? out : undefined;
}

/** One layer's line in an outline */
function line(node: DrawNode, indent: string): string {
  const r = (n: number) => Math.round(n * 10) / 10;
  const parts = [`${indent}${node.id} ${node.type} "${node.name}" ${r(node.x)},${r(node.y)} ${r(node.width)}×${r(node.height)}`];
  const fill = node.fills[0];
  if (fill) parts.push(fill.type === 'solid' ? `fill ${fill.color}` : `fill ${fill.type}`);
  if (node.strokes[0]) parts.push(`stroke ${node.strokes[0].paint.color} ${node.strokes[0].width}`);
  if (node.opacity < 1) parts.push(`opacity ${node.opacity}`);
  if (node.effects?.length) parts.push(`effects ${node.effects.map(e => e.type).join(',')}`);
  if (node.blendMode && node.blendMode !== 'normal') parts.push(`blend ${node.blendMode}`);
  if (node.type === 'frame' && node.grids?.length) parts.push(`grids ${node.grids.map(g => (g.kind === 'grid' ? `grid ${g.size}` : `${g.count} ${g.kind}`)).join(',')}`);
  if (!node.visible) parts.push('hidden');
  if (node.locked) parts.push('locked');
  if (node.layoutSizing) parts.push(`sizing ${node.layoutSizing.h}/${node.layoutSizing.v}`);
  if (node.gridCell) parts.push(`cell ${node.gridCell.column},${node.gridCell.row}${node.gridCell.columnSpan > 1 || node.gridCell.rowSpan > 1 ? ` span ${node.gridCell.columnSpan}x${node.gridCell.rowSpan}` : ''}`);
  if (node.constraints) parts.push(`pin ${node.constraints.h}/${node.constraints.v}`);
  if (node.limits) parts.push(`limits ${Object.entries(node.limits).map(([k, v]) => `${k} ${v}`).join(',')}`);
  if (node.type === 'frame') {
    if (node.layout?.grid) parts.push(`grid ${node.layout.grid.columns.join(',')} x ${node.layout.grid.rows.join(',')} gaps ${node.layout.grid.columnGap}/${node.layout.grid.rowGap} pad ${node.layout.padding.join(',')}`);
    else if (node.layout) parts.push(`layout ${node.layout.direction} gap ${node.layout.gap} pad ${node.layout.padding.join(',')} ${node.layout.justify}/${node.layout.align}${node.layout.wrap ? ' wrap' : ''}`);
    if (node.radius) parts.push(`radius ${Array.isArray(node.radius) ? node.radius.join(',') : node.radius}`);
    if (node.tag) parts.push(`<${node.tag}>`);
  }
  if (node.type === 'rect' && node.radius) parts.push(`radius ${Array.isArray(node.radius) ? node.radius.join(',') : node.radius}`);
  if (node.type === 'text') {
    parts.push(`${node.fontSize}px ${node.fontWeight}${node.textCase ? ` ${node.textCase}` : ''}${node.decoration ? ` ${node.decoration}` : ''}${node.verticalAlign ? ` v-${node.verticalAlign}` : ''}${node.tag ? ` <${node.tag}>` : ''}`);
    parts.push(JSON.stringify(node.text.length > 120 ? `${node.text.slice(0, 117)}…` : node.text));
  }
  if (node.bindings) parts.push(`vars ${Object.keys(node.bindings).join(',')}`);
  if (node.styleRefs) parts.push(`styles ${Object.keys(node.styleRefs).join(',')}`);
  if (node.modes) parts.push(`modes ${Object.keys(node.modes).length}`);
  if (node.a11y.label) parts.push(`label ${JSON.stringify(node.a11y.label)}`);
  if (node.a11y.decorative) parts.push('decorative');
  return parts.join(' · ');
}

/**
 * The drawing (or one layer and what's inside it) as indented lines, at most `maxLines` of them.
 * Pages are headings; each layer line starts with its id.
 */
export function outline(doc: Drawing, options: { root?: string; depth?: number; maxLines?: number } = {}): string {
  const out: string[] = [];
  const max = options.maxLines ?? 600;
  const depth = options.depth ?? 12;
  const walk = (id: string, level: number) => {
    if (out.length >= max) return;
    const node = getNode(doc, id);
    if (!node) return;
    out.push(line(node, '  '.repeat(level)));
    if (isContainer(node)) {
      if (level + 1 > depth && node.children.length) out.push(`${'  '.repeat(level + 1)}… ${node.children.length} layers inside`);
      else for (const c of node.children) walk(c, level + 1);
    }
  };
  if (options.root) {
    const page = getPage(doc, options.root);
    if (page) {
      out.push(`page ${page.id} "${page.name}" background ${page.background}`);
      for (const c of page.children) walk(c, 1);
    } else {
      walk(options.root, 0);
    }
  } else {
    out.push(`drawing "${doc.name}"`);
    for (const page of doc.pages) {
      out.push(`page ${page.id} "${page.name}" background ${page.background}`);
      for (const c of page.children) walk(c, 1);
    }
  }
  if (out.length >= max) out.push(`… cut at ${max} lines; ask for one layer by id to see more`);
  return out.join('\n');
}

/**
 * Changes to an existing layer, written the same way as a spec (only the fields given change).
 * Returns the `set` props and notes about anything left out.
 */
export function propsFromSpec(doc: Drawing, nodeId: string, spec: NodeSpec): { props: Record<string, unknown>; notes: string[] } {
  const node = getNode(doc, nodeId);
  if (!node) throw new Error(`There's no layer with id ${nodeId}`);
  // Build a throwaway layer of the same type from the spec, then keep only the fields the spec named
  // Paths are probed as paths (with throwaway data unless new data is given), so their brushes carry over
  const probeType = node.type === 'image' ? 'rect' : node.type;
  const probeSpec = node.type === 'path' ? { ...spec, d: spec.d ?? 'M0 0L1 0', fill: spec.fill, stroke: spec.stroke ?? (spec.brush !== undefined || spec.wobble !== undefined ? node.strokes[0]?.paint.color ?? '#1f1e1b' : undefined), strokeWidth: spec.strokeWidth ?? node.strokes[0]?.width } : spec;
  const probe = buildFromSpec(doc, node.parent, { ...probeSpec, type: probeType, children: undefined }, { id: () => '__probe__' });
  const made = (probe.ops[0] as { nodes: DrawNode[] } | undefined)?.nodes[0] as unknown as Record<string, unknown> | undefined;
  const notes = [...probe.notes];
  if (!made) return { props: {}, notes };
  const props: Record<string, unknown> = {};
  const take = (key: string, when: boolean) => { if (when && key in made) props[key] = made[key]; };
  take('name', spec.name !== undefined);
  for (const k of ['x', 'y', 'width', 'height', 'rotation', 'opacity'] as const) take(k, spec[k] !== undefined);
  take('fills', (spec.fill !== undefined && node.type !== 'text') || (node.type === 'text' && (spec.color !== undefined || spec.fill !== undefined)));
  take('strokes', spec.stroke !== undefined || spec.brush !== undefined || spec.wobble !== undefined);
  if (node.type === 'path' && spec.d !== undefined) for (const k of ['vertices', 'edges', 'regions', 'x', 'y', 'width', 'height'] as const) take(k, true);
  // Effects, blend and grids can be cleared: an empty list or "none"/"normal" sets them back to nothing
  if (spec.shadow !== undefined || spec.effects !== undefined) props.effects = made.effects;
  if (spec.blend !== undefined) props.blendMode = made.blendMode;
  if (spec.grids !== undefined && node.type === 'frame') props.grids = made.grids;
  take('radius', spec.radius !== undefined && (node.type === 'frame' || node.type === 'rect'));
  take('layoutSizing', spec.sizing !== undefined);
  // A cell can be cleared with null, putting the layer back in reading order
  if (spec.cell !== undefined) props.gridCell = spec.cell && typeof spec.cell === 'object' ? cellFrom(spec.cell) : undefined;
  // Constraints and limits merge with what the layer has, so a chat can change one axis or one limit
  if (spec.constraints && typeof spec.constraints === 'object') props.constraints = constraintsFrom(spec.constraints, node.constraints ?? DEFAULT_CONSTRAINTS);
  if (spec.limits && typeof spec.limits === 'object') {
    const l = limitsFrom(spec.limits, node.limits, node.name, notes);
    props.limits = l;
    const w = clampTo(l, 'width', (props.width as number | undefined) ?? node.width);
    const h = clampTo(l, 'height', (props.height as number | undefined) ?? node.height);
    if (w !== node.width) props.width = w;
    if (h !== node.height) props.height = h;
  }
  take('clip', spec.clip !== undefined && node.type === 'frame');
  take('tag', spec.tag !== undefined);
  take('href', spec.href !== undefined);
  take('a11y', spec.label !== undefined || spec.description !== undefined || spec.decorative !== undefined);
  if (spec.layout !== undefined && node.type === 'frame') props.layout = made.layout;
  if (node.type === 'text') {
    for (const k of ['text', 'fontSize', 'fontWeight', 'fontFamily', 'italic', 'lineHeight', 'letterSpacing', 'align'] as const) take(k, spec[k] !== undefined);
    if (spec.text !== undefined || spec.width !== undefined) take('sizing', true);
    // Each can be cleared, so it's set even when the made layer doesn't have it
    for (const k of ['textCase', 'decoration', 'verticalAlign'] as const) if (spec[k] !== undefined) props[k] = made[k];
  } else if (spec.text !== undefined) {
    notes.push(`${node.name} isn't a text layer; its text wasn't changed`);
  }
  if (node.type === 'image' || node.type === 'path') {
    for (const k of ['fills', 'radius']) if (k === 'radius') delete props[k];
  }
  return { props, notes };
}
