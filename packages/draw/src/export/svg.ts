/**
 * SVG export (docs/draw/plan.md, "Exports carry accessibility").
 *
 * A frame exports upright in its own coordinates; any other layer exports
 * inside the box around it on the page. The root `<svg>` carries the layer's
 * accessibility: `role="img"` with a `<title>` and `<desc>` from its label
 * and description, or `aria-hidden="true"` when it's decorative. Without
 * either, the SVG gets no role and `checkDrawing` reports the missing label.
 *
 * Text lines break only where the text has new lines; the view measures
 * wrapping and passes `lines` per text layer when it has them.
 */

import { casedText, textDecorationValue, textOffsetY } from '../model/text.ts';
import { getNode } from '../model/tree.ts';
import { isContainer, type Drawing, type DrawNode, type GradientStop, type LinearPaint, type MeshPaint, type RadialPaint, type SubPath, type VectorNetwork, type Radius, type SolidPaint, type TextNode } from '../model/types.ts';
import { meshQuads, representativeColor, sortedStops } from '../geometry/mesh.ts';
import { loopRings, strokeChains } from '../geometry/network.ts';
import { IDENTITY, toSvg, type Matrix } from '../geometry/matrix.ts';
import { localMatrix, worldBounds, worldMatrix } from '../geometry/transform.ts';
import { svgFilter } from './effects.ts';
import { patternMarkup, type LayerTile } from '../geometry/pattern.ts';
import { brushedStroke } from '../geometry/brush.ts';

export interface SvgExportOptions {
  /** The URL or data URL for an image asset; images without one are left out */
  assetHref?: (asset: string) => string | undefined;
  /** Measured lines per text layer id, when the view has wrapped them */
  lines?: Record<string, string[]>;
  /** Layers being drawn as pattern tiles right now, so a pattern can't draw itself inside itself */
  tileStack?: readonly string[];
}

const n = (v: number) => String(Math.round(v * 1000) / 1000 + 0);

export function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function attrs(a: Record<string, string | number | undefined>): string {
  return Object.entries(a)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => ` ${k}="${escapeXml(typeof v === 'number' ? n(v) : v!)}"`)
    .join('');
}

function cornerRadii(radius: Radius, w: number, h: number): [number, number, number, number] {
  const max = Math.min(w, h) / 2;
  const list = typeof radius === 'number' ? [radius, radius, radius, radius] : radius;
  return list.map(r => Math.max(0, Math.min(r, max))) as [number, number, number, number];
}

/** The shape's outline as an element name and its geometry attributes */
function geometry(node: DrawNode): string | undefined {
  const { width: w, height: h } = node;
  switch (node.type) {
    case 'frame':
    case 'rect': {
      const [tl, tr, br, bl] = cornerRadii(node.radius, w, h);
      if (tl === tr && tr === br && br === bl) return `<rect${attrs({ width: w, height: h, rx: tl || undefined })}`;
      const d =
        `M${n(tl)} 0H${n(w - tr)}A${n(tr)} ${n(tr)} 0 0 1 ${n(w)} ${n(tr)}` +
        `V${n(h - br)}A${n(br)} ${n(br)} 0 0 1 ${n(w - br)} ${n(h)}` +
        `H${n(bl)}A${n(bl)} ${n(bl)} 0 0 1 0 ${n(h - bl)}` +
        `V${n(tl)}A${n(tl)} ${n(tl)} 0 0 1 ${n(tl)} 0Z`;
      return `<path${attrs({ d })}`;
    }
    case 'ellipse':
      return `<ellipse${attrs({ cx: w / 2, cy: h / 2, rx: w / 2, ry: h / 2 })}`;
    case 'path': {
      const d = pathData(node);
      return d ? `<path${attrs({ d, 'fill-rule': node.fillRule === 'evenodd' ? 'evenodd' : undefined })}` : undefined;
    }
    default:
      return undefined;
  }
}

/** SVG path data for chains of points. Handles are offsets from their anchor point. */
export function chainData(chains: readonly SubPath[]): string {
  const parts: string[] = [];
  for (const sub of chains) {
    const pts = sub.points;
    if (pts.length === 0) continue;
    parts.push(`M${n(pts[0]!.x)} ${n(pts[0]!.y)}`);
    const segment = (a: (typeof pts)[number], b: (typeof pts)[number]) => {
      if (a.out || b.in) {
        const c1 = { x: a.x + (a.out?.x ?? 0), y: a.y + (a.out?.y ?? 0) };
        const c2 = { x: b.x + (b.in?.x ?? 0), y: b.y + (b.in?.y ?? 0) };
        parts.push(`C${n(c1.x)} ${n(c1.y)} ${n(c2.x)} ${n(c2.y)} ${n(b.x)} ${n(b.y)}`);
      } else {
        parts.push(`L${n(b.x)} ${n(b.y)}`);
      }
    };
    for (let i = 1; i < pts.length; i++) segment(pts[i - 1]!, pts[i]!);
    if (sub.closed && pts.length > 0) {
      const last = pts[pts.length - 1]!;
      if (last.out || pts[0]!.in) segment(last, pts[0]!);
      parts.push('Z');
    }
  }
  return parts.join('');
}

/** A path layer's fill: its regions' loops */
export function pathData(node: VectorNetwork): string {
  return chainData(loopRings(node));
}

/** A path layer's strokes: every edge, chained so joins stay joined */
export function strokeData(node: VectorNetwork): string {
  return chainData(strokeChains(node).filter(c => c.points.length > 1 || c.closed));
}

function paintAttrs(p: SolidPaint, kind: 'fill' | 'stroke'): Record<string, string | number | undefined> {
  return { [kind]: p.color, [`${kind}-opacity`]: p.opacity < 1 ? p.opacity : undefined };
}

function stopsMarkup(stops: readonly GradientStop[], opacity: number): string {
  return sortedStops(stops)
    .map(st => `<stop${attrs({ offset: st.offset, 'stop-color': st.color, 'stop-opacity': st.opacity * opacity < 1 ? st.opacity * opacity : undefined })}/>`)
    .join('');
}

/** A gradient paint server in the layer's own coordinates */
export function gradientMarkup(id: string, p: LinearPaint | RadialPaint, width: number, height: number): string {
  if (p.type === 'linear') {
    return `<linearGradient${attrs({ id, gradientUnits: 'userSpaceOnUse', x1: p.from.x * width, y1: p.from.y * height, x2: p.to.x * width, y2: p.to.y * height })}>${stopsMarkup(p.stops, p.opacity)}</linearGradient>`;
  }
  const transform = `translate(${n(p.center.x * width)} ${n(p.center.y * height)}) scale(${n(p.radius.x * width)} ${n(p.radius.y * height)})`;
  return `<radialGradient${attrs({ id, gradientUnits: 'userSpaceOnUse', cx: 0, cy: 0, r: 1, gradientTransform: transform })}>${stopsMarkup(p.stops, p.opacity)}</radialGradient>`;
}

/** A mesh as quads; a hairline of the same color closes the seams between them */
export function meshMarkup(p: MeshPaint, width: number, height: number): string {
  return meshQuads(p, width, height)
    .map(q => {
      const pts = q.points.map(v => `${n(v.x)},${n(v.y)}`).join(' ');
      const o = q.opacity < 1 ? q.opacity : undefined;
      return `<polygon${attrs({ points: pts, fill: q.color, 'fill-opacity': o, stroke: q.color, 'stroke-opacity': o, 'stroke-width': 0.6 })}/>`;
    })
    .join('');
}

/** One element per fill, then one per stroke, so stacked paints keep their order */
function paintedShape(node: DrawNode, doc: Drawing, options: SvgExportOptions): string {
  const open = geometry(node);
  // A path's strokes follow every edge, filled or not
  const lines = node.type === 'path' ? strokeData(node) : '';
  const strokeOpen = node.type === 'path' ? (lines ? `<path${attrs({ d: lines })}` : undefined) : open;
  if (!open && !strokeOpen) return '';
  const out: string[] = [];
  if (open) node.fills.forEach((f, i) => {
    const id = `paint-${node.id}-${i}`;
    if (f.type === 'solid') out.push(`${open}${attrs(paintAttrs(f, 'fill'))}/>`);
    else if (f.type === 'pattern') {
      const tile = f.source ? layerTile(doc, f.source, options) : undefined;
      out.push(`${patternMarkup(id, f, tile)}${open}${attrs({ fill: `url(#${id})`, 'fill-opacity': f.opacity < 1 ? f.opacity : undefined })}/>`);
    } else if (f.type === 'mesh') {
      out.push(`<clipPath${attrs({ id })}>${open}/></clipPath><g${attrs({ 'clip-path': `url(#${id})` })}>${meshMarkup(f, node.width, node.height)}</g>`);
    } else {
      out.push(`${gradientMarkup(id, f, node.width, node.height)}${open}${attrs({ fill: `url(#${id})` })}/>`);
    }
  });
  node.strokes.forEach((s, i) => {
    if (s.width <= 0 || !strokeOpen) return;
    // A brush or a wobble replaces the plain line on a path (brush.ts has the geometry)
    const brushed = node.type === 'path' ? brushedStroke(node, s, node.id, i) : null;
    if (brushed) {
      if (!brushed.d) return;
      out.push(brushed.kind === 'fill'
        ? `<path${attrs({ d: brushed.d, ...paintAttrs(s.paint, 'fill') })}/>`
        : `<path${attrs({ d: brushed.d, fill: 'none', ...paintAttrs(s.paint, 'stroke'), 'stroke-width': s.width, 'stroke-linecap': s.cap === 'butt' ? undefined : s.cap, 'stroke-linejoin': s.join === 'miter' ? undefined : s.join, 'stroke-dasharray': s.dash.length ? s.dash.map(n).join(' ') : undefined })}/>`);
      return;
    }
    // Inside and outside strokes: twice as wide, then the half on the wrong side of the outline is cut away.
    // Only a closed outline has sides, so open paths always stroke on centre.
    const align = open && s.align && s.align !== 'center' ? s.align : 'center';
    const element = `${strokeOpen}${attrs({
      fill: 'none',
      ...paintAttrs(s.paint, 'stroke'),
      'stroke-width': align === 'center' ? s.width : s.width * 2,
      'stroke-linecap': s.cap === 'butt' ? undefined : s.cap,
      'stroke-linejoin': s.join === 'miter' ? undefined : s.join,
      'stroke-dasharray': s.dash.length ? s.dash.map(n).join(' ') : undefined,
    })}/>`;
    if (align === 'inside') {
      const id = `stroke-${node.id}-${i}`;
      out.push(`<clipPath${attrs({ id })}>${open}/></clipPath><g${attrs({ 'clip-path': `url(#${id})` })}>${element}</g>`);
    } else if (align === 'outside') {
      const id = `stroke-${node.id}-${i}`;
      const pad = s.width * 2;
      out.push(
        `<mask${attrs({ id, maskUnits: 'userSpaceOnUse', x: -pad, y: -pad, width: node.width + pad * 2, height: node.height + pad * 2 })}>` +
          `<rect${attrs({ x: -pad, y: -pad, width: node.width + pad * 2, height: node.height + pad * 2, fill: '#fff' })}/>${open}${attrs({ fill: '#000' })}/></mask>` +
          `<g${attrs({ mask: `url(#${id})` })}>${element}</g>`,
      );
    } else {
      out.push(element);
    }
  });
  return out.join('');
}

function textElement(node: TextNode, lines: string[] | undefined): string {
  const step = node.fontSize * node.lineHeight;
  const anchor = node.align === 'center' ? 'middle' : node.align === 'right' ? 'end' : undefined;
  const x = node.align === 'center' ? node.width / 2 : node.align === 'right' ? node.width : 0;
  const rows = (lines ?? node.text.split('\n')).map(line => casedText(line, node.textCase));
  const top = textOffsetY(node, rows.length * step);
  const fill = node.fills[0];
  const gradient = fill && (fill.type === 'linear' || fill.type === 'radial') ? fill : undefined;
  const gradientId = `paint-${node.id}-0`;
  const tspans = rows
    .map((line, i) => `<tspan${attrs({ x, y: top + step / 2 + i * step })}>${escapeXml(line)}</tspan>`)
    .join('');
  return (
    (gradient ? gradientMarkup(gradientId, gradient, node.width, node.height) : '') +
    `<text${attrs({
      'font-family': node.fontFamily,
      'font-size': node.fontSize,
      'font-weight': node.fontWeight === 400 ? undefined : node.fontWeight,
      'font-style': node.italic ? 'italic' : undefined,
      'letter-spacing': node.letterSpacing || undefined,
      'font-variant': node.textCase === 'small-caps' ? 'small-caps' : undefined,
      'text-decoration': textDecorationValue(node),
      'text-anchor': anchor,
      'dominant-baseline': 'central',
      'xml:space': 'preserve',
      ...(gradient ? { fill: `url(#${gradientId})` } : fill ? paintAttrs({ type: 'solid', color: representativeColor(fill), opacity: fill.opacity }, 'fill') : { fill: 'none' }),
    })}>${tspans}</text>`
  );
}

const FIT = { fill: 'xMidYMid slice', fit: 'xMidYMid meet', stretch: 'none' } as const;

function nodeElement(doc: Drawing, node: DrawNode, transform: Matrix, options: SvgExportOptions): string {
  if (!node.visible) return '';
  let body = '';
  switch (node.type) {
    case 'frame': {
      const kids = node.children.map(c => child(doc, c, options)).join('');
      const clipId = `clip-${node.id}`;
      const clip = node.clip && kids ? `<clipPath${attrs({ id: clipId })}>${geometry(node)}/></clipPath>` : '';
      body = paintedShape(node, doc, options) + clip + (clip ? `<g${attrs({ 'clip-path': `url(#${clipId})` })}>${kids}</g>` : kids);
      break;
    }
    case 'group':
      body = node.children.map(c => child(doc, c, options)).join('');
      break;
    case 'text':
      body = textElement(node, options.lines?.[node.id]);
      break;
    case 'image': {
      const href = options.assetHref?.(node.asset);
      body = href ? `<image${attrs({ href, width: node.width, height: node.height, preserveAspectRatio: FIT[node.fit] })}/>` : '';
      break;
    }
    default:
      body = paintedShape(node, doc, options);
  }
  if (!body) return '';
  const filterId = `fx-${node.id}`;
  // Groups have no box of their own, so their filter region is relative to what they hold
  const filter = svgFilter(filterId, node, node.type === 'group' ? undefined : node);
  const blend = node.blendMode && node.blendMode !== 'normal' ? `mix-blend-mode:${node.blendMode}` : undefined;
  const isIdentity = transform.every((v, i) => v === IDENTITY[i]);
  const wrap = !isIdentity || node.opacity < 1 || !!filter || !!blend;
  if (filter) body = `<g${attrs({ filter: `url(#${filterId})` })}>${body}</g>`;
  return wrap
    ? `<g${attrs({ transform: isIdentity ? undefined : toSvg(transform), opacity: node.opacity < 1 ? node.opacity : undefined, style: blend })}>${filter}${body}</g>`
    : body;
}

/**
 * A layer drawn at its own top-left corner, to repeat as a pattern's tile. Undefined when the
 * layer is gone, or when it's already being drawn as a tile further up (a pattern inside its own
 * tile), so the caller falls back to the built-in tile instead of recursing forever.
 */
export function layerTile(doc: Drawing, id: string, options: SvgExportOptions = {}): LayerTile | undefined {
  const stack = options.tileStack ?? [];
  if (stack.includes(id) || stack.length >= 4) return undefined;
  const node = getNode(doc, id);
  if (!node) return undefined;
  const inner = { ...options, tileStack: [...stack, id] };
  if (node.type === 'frame') {
    return { markup: nodeElement(doc, { ...node, visible: true }, IDENTITY, inner), width: node.width, height: node.height };
  }
  const b = worldBounds(doc, id);
  const markup = `<g${attrs({ transform: `translate(${n(-b.x)} ${n(-b.y)})` })}>${nodeElement(doc, { ...node, visible: true }, worldMatrix(doc, id), inner)}</g>`;
  return { markup, width: b.width, height: b.height };
}

function child(doc: Drawing, id: string, options: SvgExportOptions): string {
  const node = getNode(doc, id);
  return node ? nodeElement(doc, node, localMatrix(node), options) : '';
}

/** Exports a layer and everything inside it as a standalone SVG document */
export function exportSvg(doc: Drawing, id: string, options: SvgExportOptions = {}): string {
  const node = getNode(doc, id);
  if (!node) throw new Error(`No layer ${id}`);

  let viewBox: { x: number; y: number; width: number; height: number };
  let content: string;
  if (node.type === 'frame') {
    viewBox = { x: 0, y: 0, width: node.width, height: node.height };
    content = nodeElement(doc, { ...node, visible: true, opacity: 1 }, IDENTITY, options);
  } else {
    viewBox = worldBounds(doc, id);
    content = nodeElement(doc, { ...node, visible: true }, worldMatrix(doc, id), options);
  }

  const { label, description, decorative } = node.a11y;
  let a11y: Record<string, string | undefined> = {};
  let head = '';
  if (decorative) {
    a11y = { 'aria-hidden': 'true' };
  } else if (label?.trim()) {
    const titleId = `title-${node.id}`;
    const descId = description?.trim() ? `desc-${node.id}` : undefined;
    a11y = { role: 'img', 'aria-labelledby': descId ? `${titleId} ${descId}` : titleId };
    head = `<title${attrs({ id: titleId })}>${escapeXml(label.trim())}</title>`;
    if (descId) head += `<desc${attrs({ id: descId })}>${escapeXml(description!.trim())}</desc>`;
  }

  const open = `<svg${attrs({
    xmlns: 'http://www.w3.org/2000/svg',
    viewBox: `${n(viewBox.x)} ${n(viewBox.y)} ${n(viewBox.width)} ${n(viewBox.height)}`,
    width: viewBox.width,
    height: viewBox.height,
    ...a11y,
  })}>`;
  return `${open}${head}${content}</svg>`;
}
