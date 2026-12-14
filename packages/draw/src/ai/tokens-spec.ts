/**
 * Variables and styles written the way a chat thinks about them: by name, not by id. One call can
 * create or update collections (with modes and values keyed by mode name, aliases as "{group/name}"),
 * create or update styles, bind layer properties, apply styles and pick modes. It all becomes one
 * batch of ops, so the chat's change is one undo step in the open editor.
 *
 * Anything that can't be read is left out with a note rather than failing the whole call.
 */

import { getNode, getPage } from '../model/tree.ts';
import type { Drawing, DrawNode, Effect, LayoutGrid, Paint, Style, StyleRefs, Variable, VariableCollection, VariableScope, VariableType, VariableValue } from '../model/types.ts';
import { TEXT_CASES, TEXT_DECORATIONS, VARIABLE_SCOPES, VARIABLE_TYPES, type TextCase, type TextDecoration } from '../model/types.ts';
import { applyOps, type Op } from '../ops/ops.ts';
import { bindOps, bindablePaths, setModeOps, setVariablesOps, variableFits } from '../tokens/variables.ts';
import { applyStyleOps, setStylesOps } from '../tokens/styles.ts';

export interface TokensSpec {
  collections?: {
    name: string;
    modes?: string[];
    variables?: { name: string; type: string; values: Record<string, unknown>; scopes?: string[]; web?: string; description?: string }[];
  }[];
  styles?: {
    name: string;
    type: string;
    paints?: unknown[];
    color?: string;
    fontFamily?: string; fontWeight?: number; fontSize?: number; lineHeight?: number; letterSpacing?: number; italic?: boolean; textCase?: string; decoration?: string;
    effects?: unknown[];
    grids?: unknown[];
    description?: string;
  }[];
  bind?: { layer: string; property: string; variable: string | null }[];
  applyStyle?: { layer: string; slot: string; style: string | null }[];
  modes?: { target: string; collection: string; mode: string | null }[];
}

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/;

function asValue(type: VariableType, raw: unknown): VariableValue | undefined {
  if (type === 'color') {
    if (typeof raw !== 'string') return undefined;
    let h = raw.trim().toLowerCase();
    if (/^#[0-9a-f]{3}$/.test(h)) h = `#${h.slice(1).split('').map(c => c + c).join('')}`;
    return HEX.test(h) ? h : undefined;
  }
  if (type === 'number') { const n = typeof raw === 'string' ? Number(raw.replace(/px$/, '')) : raw; return typeof n === 'number' && Number.isFinite(n) ? n : undefined; }
  if (type === 'string') return typeof raw === 'string' ? raw.slice(0, 2000) : undefined;
  return typeof raw === 'boolean' ? raw : undefined;
}

/** Ops for a tokens spec, applied in order: collections, styles, then bindings, styles on layers and modes */
export function applyTokensSpec(doc: Drawing, spec: TokensSpec, newId: () => string): { ops: Op[]; notes: string[]; doc: Drawing } {
  const notes: string[] = [];
  const ops: Op[] = [];
  let d = doc;
  const run = (batch: Op[]) => { if (!batch.length) return; d = applyOps(d, batch).doc; ops.push(...batch); };

  // Collections and variables, upserted by name
  if (spec.collections?.length) {
    const collections: VariableCollection[] = (d.variables ?? []).map(c => ({ ...c, modes: [...c.modes], variables: c.variables.map(v => ({ ...v, values: { ...v.values } })) }));
    const pendingAliases: { c: VariableCollection; v: Variable; mode: string; target: string }[] = [];
    for (const cs of spec.collections.slice(0, 50)) {
      if (!cs?.name) continue;
      let c = collections.find(x => x.name === cs.name);
      if (!c) { c = { id: newId(), name: String(cs.name).slice(0, 200), modes: [], variables: [] }; collections.push(c); }
      for (const m of cs.modes ?? []) if (!c.modes.some(x => x.name === m)) {
        const id = newId();
        const first = c.modes[0]?.id;
        c.modes.push({ id, name: String(m).slice(0, 200) });
        if (first) for (const v of c.variables) v.values[id] = v.values[first]!;
      }
      if (!c.modes.length) c.modes.push({ id: newId(), name: 'Default' });
      const col = c;
      for (const vs of (cs.variables ?? []).slice(0, 2000)) {
        if (!vs?.name) continue;
        const type = (VARIABLE_TYPES as readonly string[]).includes(vs.type) ? vs.type as VariableType : undefined;
        if (!type) { notes.push(`${vs.name}: "${vs.type}" isn't a variable type (color, number, string, boolean)`); continue; }
        let v = col.variables.find(x => x.name === vs.name);
        if (v && v.type !== type) { notes.push(`${vs.name}: already a ${v.type}; left as it was`); continue; }
        if (!v) {
          v = { id: newId(), name: String(vs.name).slice(0, 200), type, values: {} };
          col.variables.push(v);
        }
        const variable = v;
        // Every mode gets a value; ones not given take the first mode's, then the type's zero
        for (const m of col.modes) {
          const raw = vs.values?.[m.name] ?? (col.modes.length === 1 ? Object.values(vs.values ?? {})[0] : undefined);
          if (raw === undefined) continue;
          if (typeof raw === 'string' && /^\{.+\}$/.test(raw.trim())) { pendingAliases.push({ c: col, v: variable, mode: m.id, target: raw.trim().slice(1, -1).replace(/\./g, '/') }); continue; }
          const value = asValue(type, raw);
          if (value === undefined) notes.push(`${vs.name} (${m.name}): couldn't read ${JSON.stringify(raw)} as a ${type}`);
          else variable.values[m.id] = value;
        }
        const fallback = type === 'color' ? '#000000' : type === 'number' ? 0 : type === 'string' ? '' : false;
        for (const m of col.modes) if (variable.values[m.id] === undefined) variable.values[m.id] = variable.values[col.modes[0]!.id] ?? fallback;
        if (vs.scopes) variable.scopes = vs.scopes.filter((s): s is VariableScope => (VARIABLE_SCOPES as readonly string[]).includes(s));
        if (vs.web) variable.codeSyntax = { ...(variable.codeSyntax ?? {}), web: String(vs.web).slice(0, 200) };
        if (vs.description) variable.description = String(vs.description).slice(0, 2000);
      }
    }
    const all = collections.flatMap(c => c.variables);
    for (const a of pendingAliases) {
      const target = all.find(x => x.name === a.target || `${collections.find(c => c.variables.includes(x))?.name}/${x.name}` === a.target);
      if (!target || target.type !== a.v.type || target.id === a.v.id) { notes.push(`${a.v.name}: alias {${a.target}} isn't a ${a.v.type} variable; left as it was`); continue; }
      a.v.values[a.mode] = { alias: target.id };
    }
    run(setVariablesOps(d, collections));
  }

  // Styles, upserted by name
  if (spec.styles?.length) {
    const styles: Style[] = [...(d.styles ?? [])];
    for (const ss of spec.styles.slice(0, 500)) {
      if (!ss?.name) continue;
      const existing = styles.findIndex(x => x.name === ss.name);
      const id = existing >= 0 ? styles[existing]!.id : newId();
      let style: Style | undefined;
      const name = String(ss.name).slice(0, 200);
      const desc = ss.description ? { description: String(ss.description).slice(0, 2000) } : {};
      if (ss.type === 'paint' || ss.type === 'color') {
        const paints = Array.isArray(ss.paints) ? ss.paints as Paint[] : typeof ss.color === 'string' && asValue('color', ss.color) ? [{ type: 'solid' as const, color: (asValue('color', ss.color) as string).slice(0, 7), opacity: 1 }] : undefined;
        if (paints) style = { id, name, type: 'paint', paints, ...desc };
      } else if (ss.type === 'text') {
        style = { id, name, type: 'text', fontFamily: ss.fontFamily ?? 'Helvetica Neue', fontWeight: ss.fontWeight ?? 400, fontSize: ss.fontSize ?? 16, lineHeight: ss.lineHeight ?? 1.4, letterSpacing: ss.letterSpacing ?? 0, italic: ss.italic === true, ...((TEXT_CASES as readonly string[]).includes(ss.textCase ?? '') ? { textCase: ss.textCase as TextCase } : {}), ...((TEXT_DECORATIONS as readonly string[]).includes(ss.decoration ?? '') ? { decoration: ss.decoration as TextDecoration } : {}), ...desc };
      } else if (ss.type === 'effect' && Array.isArray(ss.effects)) {
        style = { id, name, type: 'effect', effects: ss.effects as Effect[], ...desc };
      } else if (ss.type === 'grid' && Array.isArray(ss.grids)) {
        style = { id, name, type: 'grid', grids: ss.grids as LayoutGrid[], ...desc };
      }
      if (!style) { notes.push(`${ss.name}: couldn't make a ${ss.type} style from what was given`); continue; }
      if (existing >= 0) styles[existing] = style; else styles.push(style);
    }
    run(setStylesOps(d, styles));
  }

  const variableByName = (name: string) => {
    for (const c of d.variables ?? []) for (const v of c.variables) if (v.id === name || v.name === name || `${c.name}/${v.name}` === name) return v;
    return undefined;
  };
  for (const b of (spec.bind ?? []).slice(0, 2000)) {
    const node = getNode(d, b.layer);
    if (!node) { notes.push(`There's no layer ${b.layer}; skipped`); continue; }
    const path = b.property;
    const bindable = bindablePaths(node)[path];
    if (!bindable) { notes.push(`${node.name}: "${path}" can't take a variable (try fills.0, strokes.0, opacity, width, height, radius, layout.gap, layout.padding.top, fontSize…)`); continue; }
    if (b.variable === null) { run(bindOps(d, [node.id], path, null)); continue; }
    const v = variableByName(b.variable);
    if (!v) { notes.push(`${node.name}: there's no variable "${b.variable}"`); continue; }
    if (!variableFits(v, bindable)) { notes.push(`${node.name}: ${v.name} is a ${v.type} not scoped for ${path}`); continue; }
    run(bindOps(d, [node.id], path, v.id));
  }

  for (const a of (spec.applyStyle ?? []).slice(0, 2000)) {
    const node: DrawNode | undefined = getNode(d, a.layer);
    if (!node) { notes.push(`There's no layer ${a.layer}; skipped`); continue; }
    const slot = a.slot as keyof StyleRefs;
    if (!['fill', 'stroke', 'text', 'effect', 'grid'].includes(slot)) { notes.push(`${node.name}: "${a.slot}" isn't a style slot (fill, stroke, text, effect, grid)`); continue; }
    if (a.style === null) { run(applyStyleOps(d, [node.id], slot, null)); continue; }
    const style = (d.styles ?? []).find(s => s.id === a.style || s.name === a.style);
    if (!style) { notes.push(`${node.name}: there's no style "${a.style}"`); continue; }
    run(applyStyleOps(d, [node.id], slot, style.id));
  }

  for (const m of (spec.modes ?? []).slice(0, 500)) {
    if (!getNode(d, m.target) && !getPage(d, m.target)) { notes.push(`There's no layer or page ${m.target}; skipped`); continue; }
    const c = (d.variables ?? []).find(x => x.id === m.collection || x.name === m.collection);
    if (!c) { notes.push(`There's no collection "${m.collection}"`); continue; }
    const mode = m.mode === null ? null : c.modes.find(x => x.id === m.mode || x.name === m.mode);
    if (mode === undefined) { notes.push(`${c.name} has no mode "${m.mode}"`); continue; }
    run(setModeOps(d, m.target, c.id, mode ? mode.id : null));
  }

  return { ops, notes, doc: d };
}

/** The drawing's variables and styles as text for a chat: collections with modes and values, then styles */
export function tokensOutline(doc: Drawing): string {
  const out: string[] = [];
  for (const c of doc.variables ?? []) {
    out.push(`collection "${c.name}" (${c.id}) modes: ${c.modes.map(m => m.name).join(', ')}`);
    for (const v of c.variables) {
      const values = c.modes.map(m => {
        const val = v.values[m.id];
        if (val && typeof val === 'object') {
          const target = (doc.variables ?? []).flatMap(x => x.variables).find(x => x.id === val.alias);
          return `${m.name}={${target?.name ?? val.alias}}`;
        }
        return `${m.name}=${JSON.stringify(val)}`;
      });
      out.push(`  ${v.type} ${v.name} ${values.join(' ')}${v.scopes?.length ? ` scopes ${v.scopes.join(',')}` : ''}`);
    }
  }
  for (const s of doc.styles ?? []) out.push(`style ${s.type} "${s.name}" (${s.id})`);
  return out.length ? out.join('\n') : 'No variables or styles yet.';
}
