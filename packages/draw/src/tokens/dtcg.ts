/**
 * Design tokens in the W3C Design Tokens Community Group format (DTCG 1.0), the format Figma has
 * imported and exported since November 2025: one JSON file per mode, tokens nested by the slash
 * groups of their names, `$type` and `$value` on each, aliases written as `{group.name}`.
 *
 * Draw's types map to DTCG's: color to color, number to number (a `dimension` on import becomes its
 * number of px or rem×16), string and boolean to Figma's own `string` and `boolean` extensions, which
 * DTCG tools pass through.
 */

import type { Variable, VariableCollection, VariableType, VariableValue } from '../model/types.ts';

type TokenTree = { [key: string]: TokenTree | Token };
interface Token {
  $type: string;
  $value: unknown;
  $description?: string;
}

const isToken = (x: unknown): x is Token => !!x && typeof x === 'object' && '$value' in (x as object);
const pathOf = (name: string) => name.split('/').map(s => s.trim()).filter(Boolean);

/** One mode of a collection as a DTCG token tree */
export function exportTokens(collection: VariableCollection, modeId: string, all: readonly VariableCollection[] = [collection]): TokenTree {
  const byId = new Map(all.flatMap(c => c.variables.map(v => [v.id, v] as const)));
  const tree: TokenTree = {};
  for (const v of collection.variables) {
    const value = v.values[modeId];
    if (value === undefined) continue;
    const path = pathOf(v.name);
    if (!path.length) continue;
    let at = tree;
    for (const part of path.slice(0, -1)) {
      const next = at[part];
      if (!next || isToken(next)) at[part] = {};
      at = at[part] as TokenTree;
    }
    const $value = typeof value === 'object'
      ? `{${pathOf(byId.get(value.alias)?.name ?? value.alias).join('.')}}`
      : value;
    at[path[path.length - 1]!] = { $type: v.type, $value, ...(v.description ? { $description: v.description } : {}) };
  }
  return tree;
}

export interface ImportResult {
  variables: Variable[];
  notes: string[];
}

/**
 * A DTCG tree as values for one mode of a collection. Existing variables (matched by name) get the
 * mode's value; new ones are made with `newId`. Aliases resolve against the collection's names after
 * the import; ones that don't resolve are left out and noted.
 */
export function importTokens(tree: unknown, collection: VariableCollection, modeId: string, newId: () => string): ImportResult {
  const notes: string[] = [];
  const found: { name: string; type: VariableType; value: unknown; description?: string }[] = [];
  const walk = (node: unknown, path: string[], inherited?: string) => {
    if (!node || typeof node !== 'object' || found.length > 5000) return;
    const groupType = typeof (node as Record<string, unknown>).$type === 'string' ? (node as Record<string, string>).$type : inherited;
    if (isToken(node)) {
      const t = node.$type ?? groupType;
      const type: VariableType | undefined =
        t === 'color' ? 'color' : t === 'number' || t === 'dimension' || t === 'fontWeight' || t === 'duration' ? 'number'
          : t === 'string' || t === 'fontFamily' ? 'string' : t === 'boolean' ? 'boolean' : undefined;
      if (!type) { notes.push(`${path.join('/')}: "${t}" tokens aren't variables in Draw; skipped`); return; }
      found.push({ name: path.join('/'), type, value: node.$value, description: node.$description });
      return;
    }
    for (const [k, v] of Object.entries(node)) if (!k.startsWith('$')) walk(v, [...path, k], groupType);
  };
  walk(tree, []);

  const variables = collection.variables.map(v => ({ ...v, values: { ...v.values } }));
  const byName = new Map(variables.map(v => [v.name, v]));
  const pending: { v: Variable; alias: string }[] = [];
  for (const t of found) {
    let v = byName.get(t.name);
    if (v && v.type !== t.type) { notes.push(`${t.name}: is a ${v.type} here and a ${t.type} in the file; kept this one`); continue; }
    if (!v) {
      v = { id: newId(), name: t.name, type: t.type, values: {} };
      for (const m of collection.modes) v.values[m.id] = defaultValue(t.type);
      if (t.description) v.description = t.description;
      variables.push(v);
      byName.set(t.name, v);
    }
    if (typeof t.value === 'string' && /^\{[^}]+\}$/.test(t.value)) { pending.push({ v, alias: t.value.slice(1, -1).split('.').join('/') }); continue; }
    const value = coerce(t.type, t.value);
    if (value === undefined) { notes.push(`${t.name}: couldn't read ${JSON.stringify(t.value)} as a ${t.type}`); continue; }
    v.values[modeId] = value;
  }
  for (const { v, alias } of pending) {
    const target = byName.get(alias);
    if (!target || target.type !== v.type) { notes.push(`${v.name}: its alias {${alias.split('/').join('.')}} isn't a ${v.type} in this collection; left as it was`); continue; }
    v.values[modeId] = { alias: target.id };
  }
  return { variables, notes };
}

function defaultValue(type: VariableType): VariableValue {
  return type === 'color' ? '#000000' : type === 'number' ? 0 : type === 'string' ? '' : false;
}

function coerce(type: VariableType, raw: unknown): VariableValue | undefined {
  if (type === 'color') {
    // DTCG 1.0 allows an object form; Figma and most tools write hex
    const hex = typeof raw === 'string' ? raw : raw && typeof raw === 'object' && typeof (raw as Record<string, unknown>).hex === 'string' ? (raw as Record<string, string>).hex : undefined;
    if (!hex) return undefined;
    const h = hex.trim().toLowerCase();
    if (/^#[0-9a-f]{3}$/.test(h)) return `#${h.slice(1).split('').map(c => c + c).join('')}`;
    return /^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(h) ? h : undefined;
  }
  if (type === 'number') {
    if (typeof raw === 'number') return raw;
    if (raw && typeof raw === 'object' && typeof (raw as Record<string, unknown>).value === 'number') {
      const o = raw as { value: number; unit?: string };
      return o.unit === 'rem' ? o.value * 16 : o.value;
    }
    if (typeof raw === 'string') {
      const m = /^(-?[\d.]+)(px|rem)?$/.exec(raw.trim());
      if (m) return Number(m[1]) * (m[2] === 'rem' ? 16 : 1);
    }
    return undefined;
  }
  if (type === 'string') return Array.isArray(raw) ? raw.map(String).join(', ') : typeof raw === 'string' ? raw : undefined;
  return typeof raw === 'boolean' ? raw : undefined;
}
