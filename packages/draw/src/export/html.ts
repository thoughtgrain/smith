/**
 * HTML and CSS export: a frame as real markup, so a drawing can become an interface.
 *
 * - Auto-layout frames become flexbox (direction, gap, padding, justify, align,
 *   wrap), and their children's fixed, hug and fill sizing become widths, auto
 *   sizes and `flex: 1` / `align-self: stretch`.
 * - Freely placed layers become absolutely positioned inside their frame.
 * - Each frame and text has an element (`tag`): section, nav, button, h1… so the
 *   markup has structure. Links take their `href`; buttons get type="button".
 * - Accessibility comes along: font sizes are rem (they follow the reader's text
 *   size), images get their label as alt text (empty when decorative), vector
 *   paths are inline SVG with role="img" and a label or aria-hidden, labelled
 *   landmarks get aria-label, decorative frames are aria-hidden, and the
 *   document declares its language.
 *
 * Every class name comes from the layer's name, made unique, so the CSS reads
 * like something written by hand.
 */

import { textDecorationValue } from '../model/text.ts';
import { constraintCss, limitsCss } from '../geometry/constraints.ts';
import { getNode } from '../model/tree.ts';
import { inFlow, type Drawing, type DrawNode, type FrameNode, type PatternPaint, type Radius, type TextNode } from '../model/types.ts';
import { patternMarkup } from '../geometry/pattern.ts';
import { pathData, strokeData, escapeXml, layerTile } from './svg.ts';
import { cssEffects, noiseBackground } from './effects.ts';
import { brushedStroke } from '../geometry/brush.ts';
import { boundDeclaration, cssSlug, modeAttribute, variablesCss } from '../tokens/css.ts';
import { sizingOf } from '../layout/autolayout.ts';
import { gridTemplate } from '../layout/grid.ts';
import { paintCss } from './paint-css.ts';

export interface HtmlExportOptions {
  /** URL or data URL for an image asset */
  assetHref?: (asset: string) => string | undefined;
  /** The document's language (BCP 47) */
  lang?: string;
  /** The <title>; defaults to the frame's label or name */
  title?: string;
}

export interface HtmlExport {
  /** A complete page: doctype, head with the styles, and the body */
  document: string;
  /** Just the frame's markup */
  html: string;
  /** Just the styles */
  css: string;
}

const TEXT_TRANSFORM = { upper: 'uppercase', lower: 'lowercase', title: 'capitalize' } as const;

const px = (n: number) => `${Math.round(n * 100) / 100}px`;
const rem = (n: number) => `${Math.round((n / 16) * 10000) / 10000}rem`;
const esc = escapeXml;

function slug(name: string): string {
  return (
    name
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .replace(/^(\d)/, 'l-$1')
      .slice(0, 40) || 'layer'
  );
}

function radius(r: Radius): string | undefined {
  const list = typeof r === 'number' ? [r] : r;
  if (list.every(v => v === 0)) return undefined;
  return list.map(px).join(' ');
}

function fontStack(family: string): string {
  const quoted = /^[\w -]+$/.test(family) ? `"${family}"` : '';
  return [quoted, 'system-ui', 'sans-serif'].filter(Boolean).join(', ');
}

const JUSTIFY = { start: 'flex-start', center: 'center', end: 'flex-end', 'space-between': 'space-between' } as const;
const ALIGN = { start: 'flex-start', center: 'center', end: 'flex-end' } as const;
const FIT = { fill: 'cover', fit: 'contain', stretch: 'fill' } as const;

class Writer {
  rules: string[] = [];
  used = new Map<string, number>();
  constructor(readonly doc: Drawing, readonly options: HtmlExportOptions) {}

  className(node: DrawNode): string {
    const base = slug(node.name);
    const n = (this.used.get(base) ?? 0) + 1;
    this.used.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  }

  rule(cls: string, decls: Record<string, string | undefined>) {
    const body = Object.entries(decls)
      .filter(([, v]) => v !== undefined && v !== '')
      .map(([k, v]) => `  ${k}: ${v};`)
      .join('\n');
    if (body) this.rules.push(`.${cls} {\n${body}\n}`);
  }

  /** Bound properties read from their variables, so the CSS follows modes and token changes */
  bound(node: DrawNode, decls: Record<string, string | undefined>): Record<string, string | undefined> {
    if (!node.bindings || !this.doc.variables?.length) return decls;
    const out = { ...decls };
    for (const [path, id] of Object.entries(node.bindings)) {
      const d = boundDeclaration(this.doc, path, id, node.type === 'text');
      if (!d) continue;
      const [prop, value] = d;
      // Only where the export already sets that property (a hugging width has no width to replace)
      if (prop === 'width' || prop === 'height') { if (out[prop] !== undefined) out[prop] = value; continue; }
      if (prop === 'background-color' && out.background !== undefined) continue;
      out[prop] = value;
    }
    return out;
  }

  /** Data attributes that pick a frame's variable modes (tokens/css.ts) */
  modeAttrs(node: DrawNode): string {
    if (!node.modes) return '';
    return Object.entries(node.modes).map(([cid, mid]) => {
      const c = (this.doc.variables ?? []).find(x => x.id === cid);
      const m = c?.modes.find(x => x.id === mid);
      return c && m ? ` ${modeAttribute(c)}="${cssSlug(m.name)}"` : '';
    }).join('');
  }

  /** Where the layer sits and how big it is, from its parent's point of view */
  placement(node: DrawNode, parent: DrawNode | undefined, root: boolean): Record<string, string | undefined> {
    const d: Record<string, string | undefined> = {};
    const autoW = node.type === 'text' && node.sizing === 'auto-width';
    const autoH = node.type === 'text' && node.sizing !== 'fixed';
    const hugW = (node.type === 'frame' && !!node.layout && sizingOf(node, 'h') === 'hug') || autoW;
    const hugH = (node.type === 'frame' && !!node.layout && sizingOf(node, 'v') === 'hug') || autoH;
    if (root) {
      d.position = 'relative';
      if (!hugW) d.width = px(node.width);
      if (!hugH) d['min-height'] = px(node.height);
    } else if (parent && inFlow(parent, node) && (parent as FrameNode).layout?.grid) {
      // A grid cell: placed by its cell when it has one, stretched on the axes it fills
      if (node.gridCell) {
        d['grid-column'] = `${node.gridCell.column} / span ${node.gridCell.columnSpan}`;
        d['grid-row'] = `${node.gridCell.row} / span ${node.gridCell.rowSpan}`;
      }
      if (sizingOf(node, 'h') === 'fill') { d['justify-self'] = 'stretch'; d['min-width'] = '0'; } else if (!hugW) d.width = px(node.width);
      if (sizingOf(node, 'v') === 'fill') d['align-self'] = 'stretch';
      else if (!hugH) d.height = px(node.height);
      if (node.type === 'frame' || node.type === 'group') d.position = 'relative';
    } else if (parent && inFlow(parent, node)) {
      const L = (parent as FrameNode).layout!;
      const row = L.direction === 'row';
      const [mainAxis, crossAxis] = row ? (['h', 'v'] as const) : (['v', 'h'] as const);
      const mainProp = row ? 'width' : 'height';
      const crossProp = row ? 'height' : 'width';
      const mainSize = row ? node.width : node.height;
      const crossSize = row ? node.height : node.width;
      const mainHug = row ? hugW : hugH;
      const crossHug = row ? hugH : hugW;
      if (sizingOf(node, mainAxis) === 'fill') {
        d.flex = '1 1 0';
        d[row ? 'min-width' : 'min-height'] = '0';
      } else {
        d['flex-shrink'] = '0';
        if (!mainHug) d[mainProp] = px(mainSize);
      }
      if (sizingOf(node, crossAxis) === 'fill') d['align-self'] = 'stretch';
      else if (!crossHug) d[crossProp] = px(crossSize);
      if (node.type === 'frame' || node.type === 'group') d.position = 'relative';
    } else if (node.constraints && parent?.type === 'frame') {
      // Pinned to the right, stretched, centred or scaled: CSS that follows the frame the same way
      d.position = 'absolute';
      Object.assign(d, constraintCss(node, parent, { w: hugW, h: hugH }));
      if (hugW && !autoW && node.constraints.h !== 'left-right' && node.constraints.h !== 'scale') d.width = 'max-content';
    } else {
      d.position = 'absolute';
      d.left = px(node.x);
      d.top = px(node.y);
      d.width = hugW ? (autoW ? undefined : 'max-content') : px(node.width);
      d.height = hugH ? undefined : px(node.height);
    }
    for (const [k, v] of Object.entries(limitsCss(node.limits))) if (v !== undefined) d[k] = v;
    if (node.rotation) {
      d.transform = `rotate(${Math.round(node.rotation * 100) / 100}deg)`;
      d['transform-origin'] = 'center';
    }
    if (node.opacity < 1) d.opacity = String(Math.round(node.opacity * 1000) / 1000);
    return d;
  }

  box(node: DrawNode): Record<string, string | undefined> {
    const d: Record<string, string | undefined> = {};
    // A pattern with a layer tile needs the drawing to draw that layer (svg.ts layerTile)
    const tiles = (p: PatternPaint) => (p.source ? layerTile(this.doc, p.source, { assetHref: this.options.assetHref }) : undefined);
    if (node.type !== 'text' && node.type !== 'image' && node.type !== 'path') Object.assign(d, paintCss(node.fills, 'background', node.width, node.height, tiles, a => this.options.assetHref?.(a)));
    const stroke = node.type !== 'path' && node.type !== 'text' ? node.strokes.find(s => s.width > 0) : undefined;
    if (stroke) {
      // An outline sits outside the box, so pulling it in by the full width makes an inside stroke,
      // by half makes a centred one, and leaving it be makes an outside one
      const color = paintCss([stroke.paint], 'color').color;
      const align = stroke.align ?? 'center';
      d.outline = `${px(stroke.width)} ${stroke.dash.length ? 'dashed' : 'solid'} ${color}`;
      d['outline-offset'] = align === 'outside' ? '0' : px(align === 'inside' ? -stroke.width : -stroke.width / 2);
    }
    if (node.type === 'frame' || node.type === 'rect') d['border-radius'] = radius(node.radius);
    if (node.type === 'ellipse') d['border-radius'] = '50%';
    if (node.type === 'frame' && node.clip) d.overflow = 'hidden';
    Object.assign(d, cssEffects(node).decls);
    // Noise rides on top of the fills as one more background layer
    const grain = noiseBackground(node);
    if (grain) {
      const under = d.background ?? (d['background-color'] ? `linear-gradient(${d['background-color']}, ${d['background-color']})` : undefined);
      d.background = under ? `${grain}, ${under}` : grain;
      delete d['background-color'];
    }
    return d;
  }

  node(id: string, parent: DrawNode | undefined, root = false, indent = ''): string {
    const node = getNode(this.doc, id);
    if (!node || !node.visible) return '';
    const cls = this.className(node);
    const decls = { ...this.placement(node, parent, root), ...this.box(node) };
    if (node.type !== 'text' && node.fills.some(f => f.type === 'mesh')) {
      this.rules.push(`/* ${cls}: CSS has no mesh gradient, so this one is approximated with soft radial gradients. */`);
    }
    for (const note of cssEffects(node).notes) this.rules.push(`/* ${cls}: ${note}. */`);
    if (node.type !== 'text' && node.fills.some(f => f.type === 'image' && f.opacity < 1)) this.rules.push(`/* ${cls}: CSS can't fade one background image, so the image fill is at full opacity. */`);
    const a11y = node.a11y;
    const hidden = a11y.decorative ? ' aria-hidden="true"' : '';

    switch (node.type) {
      case 'frame':
      case 'group': {
        const tag = node.type === 'frame' ? node.tag ?? 'div' : 'div';
        if (node.type === 'frame' && node.layout?.grid) {
          const L = node.layout;
          const G = node.layout.grid;
          Object.assign(decls, {
            display: 'grid',
            'grid-template-columns': gridTemplate(G.columns),
            'grid-template-rows': gridTemplate(G.rows),
            'grid-auto-rows': 'max-content',
            'column-gap': G.columnGap ? px(G.columnGap) : undefined,
            'row-gap': G.rowGap ? px(G.rowGap) : undefined,
            padding: L.padding.some(p => p) ? L.padding.map(px).join(' ') : undefined,
            'justify-items': L.justify === 'space-between' ? 'start' : L.justify,
            'align-items': L.align,
          });
        } else if (node.type === 'frame' && node.layout) {
          const L = node.layout;
          Object.assign(decls, {
            display: 'flex',
            'flex-direction': L.direction,
            'flex-wrap': L.wrap ? 'wrap' : undefined,
            gap: L.gap ? px(L.gap) : undefined,
            padding: L.padding.some(p => p) ? L.padding.map(px).join(' ') : undefined,
            'justify-content': L.justify === 'start' ? undefined : JUSTIFY[L.justify],
            'align-items': ALIGN[L.align],
          });
        } else if (!decls.position || decls.position === 'relative') {
          decls.position = 'relative';
        }
        this.rule(cls, this.bound(node, decls));
        const landmark = ['section', 'nav', 'aside', 'form', 'main', 'header', 'footer', 'article'].includes(tag);
        const label = !a11y.decorative && a11y.label && (landmark || tag === 'button' || tag === 'a') ? ` aria-label="${esc(a11y.label)}"` : '';
        const extra = tag === 'button' ? ' type="button"' : tag === 'a' ? ` href="${esc((node as FrameNode).href ?? '#')}"` : '';
        const kids = node.children.map(c => this.node(c, node, false, `${indent}  `)).filter(Boolean).join('\n');
        return `${indent}<${tag} class="${cls}"${this.modeAttrs(node)}${extra}${label}${hidden}>${kids ? `\n${kids}\n${indent}` : ''}</${tag}>`;
      }
      case 'text': {
        const t = node as TextNode;
        const tag = t.tag ?? 'p';
        const fill = t.fills[0];
        Object.assign(decls, {
          margin: '0',
          'font-family': fontStack(t.fontFamily),
          'font-size': rem(t.fontSize),
          'font-weight': t.fontWeight === 400 ? undefined : String(t.fontWeight),
          'font-style': t.italic ? 'italic' : undefined,
          'line-height': String(t.lineHeight),
          'letter-spacing': t.letterSpacing ? px(t.letterSpacing) : undefined,
          'text-align': t.align === 'left' ? undefined : t.align,
          'white-space': t.sizing === 'auto-width' ? 'pre' : 'pre-wrap',
          'text-transform': t.textCase && t.textCase !== 'small-caps' ? TEXT_TRANSFORM[t.textCase] : undefined,
          'font-variant-caps': t.textCase === 'small-caps' ? 'small-caps' : undefined,
          'text-decoration': textDecorationValue(t),
          color: fill ? paintCss([fill], 'color').color : undefined,
        });
        // A fixed box with its lines in the middle or at the bottom: a column flexbox around one span
        const valign = t.sizing === 'fixed' && t.verticalAlign && t.verticalAlign !== 'top' ? t.verticalAlign : undefined;
        if (valign) Object.assign(decls, { display: 'flex', 'flex-direction': 'column', 'justify-content': valign === 'middle' ? 'center' : 'flex-end' });
        this.rule(cls, this.bound(node, decls));
        const extra = tag === 'button' ? ' type="button"' : tag === 'a' ? ` href="${esc(t.href ?? '#')}"` : '';
        const text = t.text.split('\n').map(esc).join('<br>');
        return `${indent}<${tag} class="${cls}"${extra}${hidden}>${valign ? `<span>${text}</span>` : text}</${tag}>`;
      }
      case 'image': {
        decls['object-fit'] = FIT[node.fit];
        decls.display = 'block';
        this.rule(cls, this.bound(node, decls));
        const src = this.options.assetHref?.(node.asset) ?? `assets/${node.asset}`;
        const alt = a11y.decorative ? '' : a11y.label?.trim() || node.name;
        return `${indent}<img class="${cls}" src="${esc(src)}" alt="${esc(alt)}" width="${Math.round(node.width)}" height="${Math.round(node.height)}">`;
      }
      case 'path':
      case 'rect':
      case 'ellipse': {
        if (node.type !== 'path') {
          this.rule(cls, this.bound(node, decls));
          const name = !a11y.decorative && a11y.label ? ` role="img" aria-label="${esc(a11y.label)}"` : ' aria-hidden="true"';
          return `${indent}<div class="${cls}"${name}></div>`;
        }
        this.rule(cls, this.bound(node, decls));
        const d = pathData(node);
        const fill = node.fills[0] ? paintCss([node.fills[0]], 'color').color : 'none';
        const s = node.strokes.find(x => x.width > 0);
        const stroke = s ? ` stroke="${paintCss([s.paint], 'color').color}" stroke-width="${s.width}" stroke-linecap="${s.cap}" stroke-linejoin="${s.join}"` : '';
        const name = !a11y.decorative && a11y.label ? ` role="img" aria-label="${esc(a11y.label)}"` : ' aria-hidden="true" focusable="false"';
        const w = Math.max(node.width, 0.01);
        const h = Math.max(node.height, 0.01);
        // Fill and stroke are separate paths: a vector network's strokes follow every edge, its fill only the filled regions
        // A pattern fill on a vector stays a pattern: its <pattern> goes inside the inline SVG
        const top = node.fills[node.fills.length - 1];
        const patternId = `${cls}-pattern`;
        const patternDefs = top?.type === 'pattern'
          ? `<defs>${patternMarkup(patternId, top, top.source ? layerTile(this.doc, top.source, { assetHref: this.options.assetHref }) : undefined)}</defs>`
          : '';
        const fillPath = d && fill !== 'none'
          ? `${patternDefs}<path d="${d}" fill="${patternDefs ? `url(#${patternId})` : fill}"${patternDefs && top!.opacity < 1 ? ` fill-opacity="${top!.opacity}"` : ''} fill-rule="${node.fillRule}"/>`
          : '';
        // Brushes and wobbles draw their own geometry (geometry/brush.ts), the same as the canvas
        const brushed = s ? brushedStroke(node, s, node.id, node.strokes.indexOf(s)) : null;
        const lines = stroke && !brushed ? strokeData(node) : '';
        const strokePath = brushed
          ? (brushed.kind === 'fill'
            ? `<path d="${brushed.d}" fill="${paintCss([s!.paint], 'color').color}"/>`
            : `<path d="${brushed.d}" fill="none"${stroke}/>`)
          : lines ? `<path d="${lines}" fill="none"${stroke}/>` : '';
        return `${indent}<svg class="${cls}" viewBox="0 0 ${w} ${h}" overflow="visible"${name}>${fillPath}${strokePath}</svg>`;
      }
    }
  }
}

const RESET = `*, *::before, *::after {
  box-sizing: border-box;
}
body {
  margin: 0;
}
button {
  font: inherit;
  color: inherit;
  border: 0;
  background: none;
  padding: 0;
  cursor: pointer;
}
a {
  color: inherit;
}`;

export function exportHtml(doc: Drawing, frameId: string, options: HtmlExportOptions = {}): HtmlExport {
  const node = getNode(doc, frameId);
  if (!node) throw new Error(`No layer ${frameId}`);
  const w = new Writer(doc, options);
  const html = w.node(frameId, undefined, true);
  const tokens = variablesCss(doc);
  const css = [RESET, ...(tokens ? [tokens] : []), ...w.rules].join('\n\n');
  const title = options.title ?? (node.a11y.label?.trim() || node.name);
  const document = `<!doctype html>
<html lang="${esc(options.lang ?? 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
${css}
</style>
</head>
<body>
${html}
</body>
</html>
`;
  return { document, html, css };
}


/**
 * One layer's own CSS, as Dev Mode shows it: where it sits in its parent, its size, paint,
 * effects, and its own layout or type. Nothing from the layers inside it, and none of the reset.
 * The selector is the class the full export would give it.
 */
export function layerCss(doc: Drawing, id: string): { selector: string; css: string; notes: string[] } {
  const node = getNode(doc, id);
  if (!node) throw new Error(`No layer ${id}`);
  const parent = getNode(doc, node.parent);
  const w = new Writer(doc, {});
  w.node(id, parent, !parent);
  const selector = `.${slug(node.name)}`;
  const css = w.rules.find(r => r.startsWith(`${selector} {`)) ?? `${selector} {\n}`;
  const notes = w.rules.filter(r => r.startsWith(`/* ${selector.slice(1)}:`)).map(r => r.replace(/^\/\* [^:]+: /, '').replace(/ \*\/$/, ''));
  return { selector, css, notes };
}
