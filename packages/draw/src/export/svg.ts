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

import { getNode } from '../model/tree.ts';
import { isContainer, type Drawing, type DrawNode, type Paint, type PathNode, type Radius, type TextNode } from '../model/types.ts';
import { IDENTITY, toSvg, type Matrix } from '../geometry/matrix.ts';
import { localMatrix, worldBounds, worldMatrix } from '../geometry/transform.ts';

export interface SvgExportOptions {
  /** The URL or data URL for an image asset; images without one are left out */
  assetHref?: (asset: string) => string | undefined;
  /** Measured lines per text layer id, when the view has wrapped them */
  lines?: Record<string, string[]>;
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

/** SVG path data. Handles are offsets from their anchor point. */
export function pathData(node: Pick<PathNode, 'subpaths'>): string {
  const parts: string[] = [];
  for (const sub of node.subpaths) {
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
    if (sub.closed && pts.length > 1) {
      const last = pts[pts.length - 1]!;
      if (last.out || pts[0]!.in) segment(last, pts[0]!);
      parts.push('Z');
    }
  }
  return parts.join('');
}

function paintAttrs(p: Paint, kind: 'fill' | 'stroke'): Record<string, string | number | undefined> {
  return { [kind]: p.color, [`${kind}-opacity`]: p.opacity < 1 ? p.opacity : undefined };
}

/** One element per fill, then one per stroke, so stacked paints keep their order */
function paintedShape(node: DrawNode): string {
  const open = geometry(node);
  if (!open) return '';
  const out: string[] = [];
  for (const f of node.fills) out.push(`${open}${attrs(paintAttrs(f, 'fill'))}/>`);
  for (const s of node.strokes) {
    if (s.width <= 0) continue;
    out.push(
      `${open}${attrs({
        fill: 'none',
        ...paintAttrs(s.paint, 'stroke'),
        'stroke-width': s.width,
        'stroke-linecap': s.cap === 'butt' ? undefined : s.cap,
        'stroke-linejoin': s.join === 'miter' ? undefined : s.join,
        'stroke-dasharray': s.dash.length ? s.dash.map(n).join(' ') : undefined,
      })}/>`,
    );
  }
  return out.join('');
}

function textElement(node: TextNode, lines: string[] | undefined): string {
  const step = node.fontSize * node.lineHeight;
  const anchor = node.align === 'center' ? 'middle' : node.align === 'right' ? 'end' : undefined;
  const x = node.align === 'center' ? node.width / 2 : node.align === 'right' ? node.width : 0;
  const rows = lines ?? node.text.split('\n');
  const fill = node.fills[0];
  const tspans = rows
    .map((line, i) => `<tspan${attrs({ x, y: step / 2 + i * step })}>${escapeXml(line)}</tspan>`)
    .join('');
  return (
    `<text${attrs({
      'font-family': node.fontFamily,
      'font-size': node.fontSize,
      'font-weight': node.fontWeight === 400 ? undefined : node.fontWeight,
      'font-style': node.italic ? 'italic' : undefined,
      'letter-spacing': node.letterSpacing || undefined,
      'text-anchor': anchor,
      'dominant-baseline': 'central',
      'xml:space': 'preserve',
      ...(fill ? paintAttrs(fill, 'fill') : { fill: 'none' }),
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
      body = paintedShape(node) + clip + (clip ? `<g${attrs({ 'clip-path': `url(#${clipId})` })}>${kids}</g>` : kids);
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
      body = paintedShape(node);
  }
  if (!body) return '';
  const isIdentity = transform.every((v, i) => v === IDENTITY[i]);
  const wrap = !isIdentity || node.opacity < 1;
  return wrap
    ? `<g${attrs({ transform: isIdentity ? undefined : toSvg(transform), opacity: node.opacity < 1 ? node.opacity : undefined })}>${body}</g>`
    : body;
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
