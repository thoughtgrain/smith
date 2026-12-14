/**
 * Variables as CSS custom properties, for the HTML export and Dev Mode.
 *
 * Each collection's first mode goes on `:root`; every other mode gets a block keyed by a data
 * attribute named after the collection (`[data-theme="dark"]`), which the HTML export puts on any
 * frame that picks that mode. Aliases stay aliases (`var(--color-blue-500)`), so the cascade does
 * the same work the modes do on the canvas. A variable's web code syntax, when set, is its name.
 *
 * Numbers are unitless in the custom property and get their unit where they're used
 * (`calc(var(--space-4) * 1px)`), because one number variable can feed a size, an opacity or a
 * font weight.
 */

import type { Drawing, Variable, VariableCollection } from '../model/types.ts';
import { findVariable } from './variables.ts';

export function cssSlug(name: string): string {
  return name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'x';
}

/** The custom property name for a variable: `--` and its web code syntax, or its slash name slugged */
export function cssVarName(v: Variable): string {
  const web = v.codeSyntax?.web?.trim();
  if (web) return web.startsWith('--') ? web : `--${cssSlug(web.replace(/^var\(|\)$/g, ''))}`;
  return `--${cssSlug(v.name)}`;
}

/** The attribute a frame carries to pick one of a collection's modes */
export function modeAttribute(c: VariableCollection): string {
  return `data-${cssSlug(c.name)}`;
}

function cssValue(doc: Drawing, v: Variable, mode: string): string | undefined {
  const value = v.values[mode];
  if (value === undefined) return undefined;
  if (typeof value === 'object') {
    const target = findVariable(doc, value.alias)?.variable;
    return target ? `var(${cssVarName(target)})` : undefined;
  }
  if (typeof value === 'string') return v.type === 'string' ? JSON.stringify(value) : value;
  if (typeof value === 'boolean') return value ? '1' : '0';
  return String(Math.round(value * 10000) / 10000);
}

/** The custom properties for every collection: defaults on :root, other modes in attribute blocks */
export function variablesCss(doc: Drawing): string {
  const collections = doc.variables ?? [];
  if (!collections.length) return '';
  const blocks: string[] = [];
  const root: string[] = [];
  for (const c of collections) {
    const first = c.modes[0]!.id;
    for (const v of c.variables) {
      const val = cssValue(doc, v, first);
      if (val !== undefined) root.push(`  ${cssVarName(v)}: ${val};`);
    }
  }
  if (root.length) blocks.push(`:root {\n${root.join('\n')}\n}`);
  for (const c of collections) {
    for (const m of c.modes.slice(1)) {
      const lines = c.variables.flatMap(v => {
        const val = cssValue(doc, v, m.id);
        return val === undefined ? [] : [`  ${cssVarName(v)}: ${val};`];
      });
      if (lines.length) blocks.push(`[${modeAttribute(c)}="${cssSlug(m.name)}"] {\n${lines.join('\n')}\n}`);
    }
  }
  return blocks.join('\n\n');
}

/**
 * How a bound property reads in CSS, keyed by the CSS property it replaces. Returns undefined
 * for bindings that don't map to one declaration (a second fill, an effect inside a stack).
 */
export function boundDeclaration(doc: Drawing, path: string, variableId: string, isText: boolean): [string, string] | undefined {
  const v = findVariable(doc, variableId)?.variable;
  if (!v) return undefined;
  const ref = `var(${cssVarName(v)})`;
  const px = `calc(${ref} * 1px)`;
  switch (path) {
    case 'fills.0': return [isText ? 'color' : 'background-color', ref];
    case 'opacity': return ['opacity', `calc(${ref} / 100)`];
    case 'width': return ['width', px];
    case 'height': return ['height', px];
    case 'radius': return ['border-radius', px];
    case 'layout.gap': return ['gap', px];
    case 'layout.padding.top': return ['padding-top', px];
    case 'layout.padding.right': return ['padding-right', px];
    case 'layout.padding.bottom': return ['padding-bottom', px];
    case 'layout.padding.left': return ['padding-left', px];
    case 'fontSize': return ['font-size', px];
    case 'fontWeight': return ['font-weight', ref];
    case 'fontFamily': return ['font-family', ref];
    case 'lineHeight': return ['line-height', px];
    case 'letterSpacing': return ['letter-spacing', px];
    default: return undefined;
  }
}
