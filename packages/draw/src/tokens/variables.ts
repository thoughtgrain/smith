/**
 * Variables, like Figma's: named values in collections, one value per mode, bound to layer
 * properties.
 *
 * The approach. A bound layer keeps both the binding (in `bindings`) and the resolved value in the
 * property itself. Whenever something that feeds a value changes (a variable, an alias, a frame's or
 * page's mode, the binding itself, or the layer moving to another frame), `syncVariables` works
 * out the new values and returns ordinary `set` ops for the properties that differ. Those ops go
 * into the same commit as the change, so it's one undo step, and the canvas, auto layout and both
 * exports keep working on plain values without knowing variables exist.
 *
 * Modes: a layer uses the mode its nearest ancestor (or the layer itself) picks for that
 * collection, else the page's, else the collection's first mode. An alias resolves in the target
 * collection's mode for the same layer, so a semantic token in one collection can point at a
 * palette in another and both follow their own modes.
 */

import { getNode, getPage } from '../model/tree.ts';
import type {
  DrawNode, Drawing, Effect, Hex, Paint, Stroke, TextNode, Variable, VariableCollection, VariableScope, VariableType, VariableValue,
} from '../model/types.ts';
import type { Op } from '../ops/ops.ts';

/** How a property is bound: the variable type it takes and the scope that offers variables for it */
export interface BindingSpec {
  type: VariableType;
  scope: VariableScope;
}

/** A layer's bindable properties right now, by binding path (indexes follow its fills, strokes and effects) */
export function bindablePaths(node: DrawNode): Record<string, BindingSpec> {
  const out: Record<string, BindingSpec> = {};
  const text = node.type === 'text';
  node.fills.forEach((f, i) => { if (f.type === 'solid') out[`fills.${i}`] = { type: 'color', scope: text ? 'text-fill' : 'fill' }; });
  if (!text) {
    node.strokes.forEach((_, i) => {
      out[`strokes.${i}`] = { type: 'color', scope: 'stroke' };
      out[`strokes.${i}.width`] = { type: 'number', scope: 'stroke-width' };
    });
  }
  (node.effects ?? []).forEach((e, i) => {
    if (e.type === 'drop-shadow' || e.type === 'inner-shadow') {
      out[`effects.${i}.color`] = { type: 'color', scope: 'effect-color' };
      out[`effects.${i}.blur`] = { type: 'number', scope: 'effect' };
      out[`effects.${i}.spread`] = { type: 'number', scope: 'effect' };
    } else if (e.type === 'layer-blur' || e.type === 'background-blur') {
      out[`effects.${i}.blur`] = { type: 'number', scope: 'effect' };
    }
  });
  out.opacity = { type: 'number', scope: 'opacity' };
  out.visible = { type: 'boolean', scope: 'visibility' };
  out.width = { type: 'number', scope: 'width-height' };
  out.height = { type: 'number', scope: 'width-height' };
  if (node.type === 'frame' || node.type === 'rect') out.radius = { type: 'number', scope: 'corner-radius' };
  if (node.type === 'frame' && node.layout) {
    out['layout.gap'] = { type: 'number', scope: 'gap' };
    for (const side of ['top', 'right', 'bottom', 'left']) out[`layout.padding.${side}`] = { type: 'number', scope: 'padding' };
  }
  if (text) {
    out.fontFamily = { type: 'string', scope: 'font-family' };
    out.fontWeight = { type: 'number', scope: 'font-weight' };
    out.fontSize = { type: 'number', scope: 'font-size' };
    out.lineHeight = { type: 'number', scope: 'line-height' };
    out.letterSpacing = { type: 'number', scope: 'letter-spacing' };
    out.text = { type: 'string', scope: 'text-content' };
  }
  return out;
}

/** Whether a variable is offered for a property: same type, and in its scopes (or it has none) */
export function variableFits(v: Variable, spec: BindingSpec): boolean {
  return v.type === spec.type && (!v.scopes || v.scopes.length === 0 || v.scopes.includes(spec.scope));
}

export function findVariable(doc: Drawing, id: string): { collection: VariableCollection; variable: Variable } | undefined {
  for (const collection of doc.variables ?? []) {
    const variable = collection.variables.find(v => v.id === id);
    if (variable) return { collection, variable };
  }
  return undefined;
}

/** The mode a collection is in for a layer (or for a page, when `nodeId` is a page id) */
export function modeFor(doc: Drawing, nodeId: string, collection: VariableCollection): string {
  let id: string | undefined = nodeId;
  for (let guard = 0; id && guard < 1000; guard++) {
    const node = getNode(doc, id);
    if (node) {
      const m = node.modes?.[collection.id];
      if (m && collection.modes.some(x => x.id === m)) return m;
      id = node.parent;
      continue;
    }
    const page = getPage(doc, id);
    const m = page?.modes?.[collection.id];
    if (m && collection.modes.some(x => x.id === m)) return m;
    break;
  }
  return collection.modes[0]!.id;
}

/** A variable's value for a layer, following aliases (each in its own collection's mode), or undefined */
export function resolveVariable(doc: Drawing, variableId: string, nodeId: string): VariableValue | undefined {
  const seen = new Set<string>();
  let id = variableId;
  while (!seen.has(id) && seen.size < 50) {
    seen.add(id);
    const found = findVariable(doc, id);
    if (!found) return undefined;
    const value = found.variable.values[modeFor(doc, nodeId, found.collection)];
    if (value === undefined) return undefined;
    if (typeof value === 'object') { id = value.alias; continue; }
    return value;
  }
  return undefined;
}

/** #rrggbb or #rrggbbaa as a colour and an opacity */
export function splitColor(value: string): { color: Hex; opacity: number } {
  const hex = value.toLowerCase();
  const color = hex.slice(0, 7);
  const alpha = hex.length === 9 ? parseInt(hex.slice(7, 9), 16) / 255 : 1;
  return { color, opacity: Math.round(alpha * 1000) / 1000 };
}

const SIDES = { top: 0, right: 1, bottom: 2, left: 3 } as const;

/**
 * The props that put `value` into one bound property of `node`, merged into `props` (which may
 * already hold changes for the same layer, so several bindings on one array combine). Values of the
 * wrong type are ignored.
 */
function applyValue(node: DrawNode, props: Record<string, unknown>, path: string, value: VariableValue): void {
  const parts = path.split('.');
  const head = parts[0]!;
  const num = typeof value === 'number' ? value : undefined;
  const cur = <K extends string>(key: K) => (props[key] ?? (node as unknown as Record<string, unknown>)[key]) as unknown;

  if (head === 'fills' && typeof value === 'string') {
    const i = Number(parts[1]);
    const fills = [...(cur('fills') as Paint[])];
    if (fills[i]?.type !== 'solid') return;
    const c = splitColor(value);
    fills[i] = { ...fills[i]!, color: c.color, opacity: c.opacity };
    props.fills = fills;
  } else if (head === 'strokes') {
    const i = Number(parts[1]);
    const strokes = [...(cur('strokes') as Stroke[])];
    const s = strokes[i];
    if (!s) return;
    if (parts[2] === 'width' && num !== undefined) strokes[i] = { ...s, width: Math.max(0, num) };
    else if (!parts[2] && typeof value === 'string') strokes[i] = { ...s, paint: { ...s.paint, ...splitColor(value) } };
    else return;
    props.strokes = strokes;
  } else if (head === 'effects') {
    const i = Number(parts[1]);
    const effects = [...((cur('effects') as Effect[] | undefined) ?? [])];
    const e = effects[i];
    if (!e) return;
    if (parts[2] === 'color' && typeof value === 'string' && (e.type === 'drop-shadow' || e.type === 'inner-shadow')) effects[i] = { ...e, ...splitColor(value) };
    else if (parts[2] === 'blur' && num !== undefined) {
      if (e.type === 'drop-shadow' || e.type === 'inner-shadow') effects[i] = { ...e, blur: Math.max(0, num) };
      else if (e.type === 'layer-blur' || e.type === 'background-blur') effects[i] = { ...e, radius: Math.max(0, num) };
      else return;
    } else if (parts[2] === 'spread' && num !== undefined && (e.type === 'drop-shadow' || e.type === 'inner-shadow')) effects[i] = { ...e, spread: num };
    else return;
    props.effects = effects;
  } else if (head === 'layout' && node.type === 'frame' && num !== undefined) {
    const raw = cur('layout') as typeof node.layout;
    if (!raw) return;
    const layout = { ...raw };
    if (parts[1] === 'gap') layout.gap = Math.max(0, num);
    else if (parts[1] === 'padding' && parts[2] && parts[2] in SIDES) {
      const padding = [...layout.padding] as typeof layout.padding;
      padding[SIDES[parts[2] as keyof typeof SIDES]] = Math.max(0, num);
      layout.padding = padding;
    } else return;
    props.layout = layout;
  } else if (head === 'opacity' && num !== undefined) {
    // Opacity variables are percentages, as in Figma
    props.opacity = Math.max(0, Math.min(1, num / 100));
  } else if (head === 'visible' && typeof value === 'boolean') {
    props.visible = value;
  } else if ((head === 'width' || head === 'height') && num !== undefined) {
    props[head] = Math.max(0, num);
  } else if (head === 'radius' && num !== undefined) {
    props.radius = Math.max(0, num);
  } else if (node.type === 'text') {
    const t = node as TextNode;
    if (head === 'fontFamily' && typeof value === 'string' && value.trim()) props.fontFamily = value.trim().slice(0, 200);
    else if (head === 'fontWeight' && num !== undefined) props.fontWeight = Math.max(1, Math.min(1000, Math.round(num)));
    else if (head === 'fontSize' && num !== undefined) props.fontSize = Math.max(1, num);
    // Line height variables are pixels, as in Figma; Draw keeps a multiple of the size
    else if (head === 'lineHeight' && num !== undefined) props.lineHeight = Math.max(0.1, num / ((props.fontSize as number | undefined) ?? t.fontSize));
    else if (head === 'letterSpacing' && num !== undefined) props.letterSpacing = num;
    else if (head === 'text' && typeof value === 'string') props.text = value;
  }
}

function differs(node: DrawNode, props: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) {
    if (JSON.stringify((node as unknown as Record<string, unknown>)[k]) !== JSON.stringify(v)) out[k] = v;
  }
  return out;
}

/** The props a layer's bindings resolve to right now (only those that differ from what it has) */
export function boundProps(doc: Drawing, node: DrawNode): Record<string, unknown> {
  if (!node.bindings) return {};
  const props: Record<string, unknown> = {};
  // Font size before line height, since line height in pixels depends on it
  const order = Object.keys(node.bindings).sort((a, b) => (a === 'lineHeight' ? 1 : 0) - (b === 'lineHeight' ? 1 : 0));
  for (const path of order) {
    const value = resolveVariable(doc, node.bindings[path]!, node.id);
    if (value !== undefined) applyValue(node, props, path, value);
  }
  return differs(node, props);
}

/**
 * `set` ops that bring bound layers up to date: every bound layer, or only `ids` and the layers
 * inside them (a mode change on a frame affects its whole subtree).
 */
export function syncVariables(doc: Drawing, ids?: Iterable<string>): Op[] {
  const targets: DrawNode[] = [];
  if (ids) {
    const stack = [...ids];
    const seen = new Set<string>();
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      const node = getNode(doc, id);
      const page = node ? undefined : getPage(doc, id);
      if (node) {
        targets.push(node);
        if ('children' in node) stack.push(...node.children);
      } else if (page) stack.push(...page.children);
    }
  } else {
    targets.push(...Object.values(doc.nodes));
  }
  const ops: Op[] = [];
  for (const node of targets) {
    if (!node.bindings) continue;
    const props = boundProps(doc, node);
    if (Object.keys(props).length) ops.push({ type: 'set', id: node.id, props });
  }
  return ops;
}

/** Binds (or, with null, unbinds) a property on layers, and sets the value it resolves to */
export function bindOps(doc: Drawing, ids: readonly string[], path: string, variableId: string | null): Op[] {
  const ops: Op[] = [];
  for (const id of ids) {
    const node = getNode(doc, id);
    if (!node || node.locked) continue;
    const bindings = { ...(node.bindings ?? {}) };
    if (variableId) bindings[path] = variableId;
    else delete bindings[path];
    const next = Object.keys(bindings).length ? bindings : undefined;
    const withBinding = { ...node, bindings: next } as DrawNode;
    ops.push({ type: 'set', id, props: { bindings: next, ...(variableId ? boundProps(doc, withBinding) : {}) } });
  }
  return ops;
}

/** Whether pointing `variableId` at `targetId` would make an alias loop */
export function aliasWouldLoop(doc: Drawing, variableId: string, targetId: string): boolean {
  const seen = new Set<string>([variableId]);
  const stack = [targetId];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) return true;
    seen.add(id);
    const found = findVariable(doc, id);
    if (!found) continue;
    for (const v of Object.values(found.variable.values)) if (v && typeof v === 'object') stack.push(v.alias);
  }
  return false;
}

/**
 * Replaces the drawing's collections and brings every bound layer up to date, as one batch: the
 * edit to a variable, a mode, a name or an alias and its effect on the canvas undo together.
 */
export function setVariablesOps(doc: Drawing, collections: VariableCollection[]): Op[] {
  const next: Drawing = { ...doc, variables: collections };
  return [{ type: 'doc.set', props: { variables: collections } }, ...syncVariables(next)];
}

/** Picks a mode for a collection on a layer or a page (null goes back to inheriting), and syncs what's inside */
export function setModeOps(doc: Drawing, targetId: string, collectionId: string, modeId: string | null): Op[] {
  const node = getNode(doc, targetId);
  const page = node ? undefined : getPage(doc, targetId);
  const current = node?.modes ?? page?.modes ?? {};
  const modes = { ...current };
  if (modeId) modes[collectionId] = modeId;
  else delete modes[collectionId];
  const value = Object.keys(modes).length ? modes : undefined;
  const op: Op = node ? { type: 'set', id: targetId, props: { modes: value } } : { type: 'page.set', id: targetId, props: { modes: value } };
  const next: Drawing = node
    ? { ...doc, nodes: { ...doc.nodes, [targetId]: { ...node, modes: value } as DrawNode } }
    : { ...doc, pages: doc.pages.map(p => (p.id === targetId ? { ...p, modes: value } : p)) };
  return [op, ...syncVariables(next, [targetId])];
}

/** Every layer that uses a variable (directly; aliases count as the variable they point from) */
export function layersUsing(doc: Drawing, variableId: string): string[] {
  return Object.values(doc.nodes).filter(n => n.bindings && Object.values(n.bindings).includes(variableId)).map(n => n.id);
}

/** A display string for a value: a colour, a number, a quoted string, true or false, or the alias's name */
export function describeValue(doc: Drawing, value: VariableValue | { alias: string } | undefined): string {
  if (value === undefined) return '';
  if (typeof value === 'object') return `→ ${findVariable(doc, value.alias)?.variable.name ?? '?'}`;
  return typeof value === 'string' && !value.startsWith('#') ? `“${value}”` : String(value);
}
