/**
 * `parseDrawing` turns untrusted JSON into a Drawing, or says why it can't.
 *
 * It builds a clean copy field by field rather than trusting the input's
 * shape: unknown keys are dropped, unknown node types, broken links, cycles,
 * bad colours, non-finite numbers and oversized files are refused. Nothing is
 * guessed or repaired, so a file that loads is a file the canvas can draw.
 */

import {
  DRAWING_FORMAT,
  DRAWING_VERSION,
  isContainer,
  type Drawing,
  type DrawNode,
  type NodeA11y,
  type Page,
  type Paint,
  type SolidPaint,
  type PathPoint,
  type Radius,
  type Stroke,
  type SubPath,
  type Edge,
  type Region,
  type VectorNetwork,
  type Effect,
  type LayoutGrid,
  BLEND_MODES,
  PATTERNS,
  STRETCH_BRUSHES,
  SCATTER_BRUSHES,
  type StrokeBrush,
  type DynamicStroke,
  VARIABLE_TYPES,
  VARIABLE_SCOPES,
  type Variable,
  type VariableCollection,
  type Style,
  type StyleRefs,
  type Swatch,
  type Vec,
  type AutoLayout,
  type Sizing,
  FRAME_TAGS,
  TEXT_TAGS,
  TEXT_CASES,
  PAINT_TYPES,
  IMAGE_FILL_MODES,
  type ImagePaint,
  H_CONSTRAINTS,
  V_CONSTRAINTS,
  type Constraints,
  type SizeLimits,
  type GridCell,
  type GridLayout,
  type GridTrack,
  TEXT_DECORATIONS,
  VERTICAL_ALIGNS,
  type TextCase,
  type TextDecoration,
} from './types.ts';
import { loopSteps, networkFromSubpaths } from '../geometry/network.ts';

export const DRAWING_LIMITS = {
  pages: 200,
  nodes: 50_000,
  /** Points across every path in the drawing */
  points: 500_000,
  name: 500,
  text: 100_000,
  a11y: 2_000,
  paints: 16,
  dash: 16,
  swatches: 500,
  /** Coordinates and sizes stay inside ±10 million */
  coordinate: 10_000_000,
} as const;

export type ParseResult = { ok: true; drawing: Drawing } | { ok: false; errors: string[] };

const HEX = /^#[0-9a-f]{6}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
/** A plain file name in `assets/`: no folders, no leading dot */
const ASSET = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/;

class Invalid extends Error {}

class Reader {
  errors: string[] = [];
  points = 0;

  fail(path: string, message: string): never {
    this.errors.push(`${path}: ${message}`);
    throw new Invalid();
  }

  obj(v: unknown, path: string): Record<string, unknown> {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) this.fail(path, 'expected an object');
    return v as Record<string, unknown>;
  }

  arr(v: unknown, path: string, max: number): unknown[] {
    if (!Array.isArray(v)) this.fail(path, 'expected a list');
    if (v.length > max) this.fail(path, `more than ${max} entries`);
    return v;
  }

  str(v: unknown, path: string, max: number): string {
    if (typeof v !== 'string') this.fail(path, 'expected text');
    if (v.length > max) this.fail(path, `longer than ${max} characters`);
    return v;
  }

  optStr(v: unknown, path: string, max: number): string | undefined {
    return v === undefined ? undefined : this.str(v, path, max);
  }

  id(v: unknown, path: string): string {
    const s = this.str(v, path, 64);
    // `nodes` is a plain object, so an id like `constructor` would find the
    // prototype's function instead of a missing node.
    if (!ID.test(s) || s in Object.prototype) this.fail(path, 'not a valid id');
    return s;
  }

  num(v: unknown, path: string, min: number = -DRAWING_LIMITS.coordinate, max: number = DRAWING_LIMITS.coordinate): number {
    if (typeof v !== 'number' || !Number.isFinite(v)) this.fail(path, 'expected a finite number');
    if (v < min || v > max) this.fail(path, `outside ${min} to ${max}`);
    return v;
  }

  bool(v: unknown, path: string): boolean {
    if (typeof v !== 'boolean') this.fail(path, 'expected true or false');
    return v;
  }

  oneOf<T extends string>(v: unknown, path: string, options: readonly T[]): T {
    if (typeof v !== 'string' || !(options as readonly string[]).includes(v)) {
      this.fail(path, `expected one of ${options.join(', ')}`);
    }
    return v as T;
  }

  hex(v: unknown, path: string): string {
    const s = this.str(v, path, 7);
    if (!HEX.test(s)) this.fail(path, 'expected a lower-case #rrggbb colour');
    return s;
  }

  solid(v: unknown, path: string): SolidPaint {
    const o = this.obj(v, path);
    this.oneOf(o.type, `${path}.type`, ['solid'] as const);
    return { type: 'solid', color: this.hex(o.color, `${path}.color`), opacity: this.num(o.opacity, `${path}.opacity`, 0, 1) };
  }

  /** A point in the box, as fractions; generous room either side for gradients that start off the layer */
  frac(v: unknown, path: string): Vec {
    const o = this.obj(v, path);
    return { x: this.num(o.x, `${path}.x`, -10, 10), y: this.num(o.y, `${path}.y`, -10, 10) };
  }

  paint(v: unknown, path: string): Paint {
    const o = this.obj(v, path);
    const body = this.paintBody(o, v, path);
    return o.blendMode !== undefined ? { ...body, blendMode: this.oneOf(o.blendMode, `${path}.blendMode`, BLEND_MODES) } : body;
  }

  paintBody(o: Record<string, unknown>, v: unknown, path: string): Paint {
    const type = this.oneOf(o.type, `${path}.type`, PAINT_TYPES);
    if (type === 'solid') return this.solid(v, path);
    const opacity = this.num(o.opacity, `${path}.opacity`, 0, 1);
    if (type === 'image') {
      const asset = this.str(o.asset, `${path}.asset`, 128);
      if (!ASSET.test(asset)) this.fail(`${path}.asset`, 'expected a file name in assets/');
      const mode = this.oneOf(o.mode, `${path}.mode`, IMAGE_FILL_MODES);
      const out: ImagePaint = { type, asset, mode, aspect: this.num(o.aspect, `${path}.aspect`, 0.001, 1000), opacity };
      if (o.crop !== undefined) {
        const c = this.obj(o.crop, `${path}.crop`);
        out.crop = {
          x: this.num(c.x, `${path}.crop.x`, -100, 100),
          y: this.num(c.y, `${path}.crop.y`, -100, 100),
          width: this.num(c.width, `${path}.crop.width`, 0.001, 100),
          height: this.num(c.height, `${path}.crop.height`, 0.001, 100),
        };
      }
      if (o.tile !== undefined) out.tile = this.num(o.tile, `${path}.tile`, 1, 10_000);
      return out;
    }
    if (type === 'pattern') {
      return {
        type,
        pattern: this.oneOf(o.pattern, `${path}.pattern`, PATTERNS),
        ...(o.source !== undefined ? { source: this.str(o.source, `${path}.source`, 64) } : {}),
        color: this.hex(o.color, `${path}.color`),
        background: o.background === null ? null : this.hex(o.background, `${path}.background`),
        scale: this.num(o.scale, `${path}.scale`, 1, 2000),
        angle: this.num(o.angle, `${path}.angle`, -360, 360),
        opacity,
      };
    }
    if (type === 'mesh') {
      const rows = this.num(o.rows, `${path}.rows`, 2, 8);
      const cols = this.num(o.cols, `${path}.cols`, 2, 8);
      if (!Number.isInteger(rows) || !Number.isInteger(cols)) this.fail(path, 'rows and columns are whole numbers');
      const points = this.arr(o.points, `${path}.points`, 64).map((pt, i) => {
        const po = this.obj(pt, `${path}.points[${i}]`);
        return {
          x: this.num(po.x, `${path}.points[${i}].x`, -10, 10),
          y: this.num(po.y, `${path}.points[${i}].y`, -10, 10),
          color: this.hex(po.color, `${path}.points[${i}].color`),
          opacity: this.num(po.opacity, `${path}.points[${i}].opacity`, 0, 1),
        };
      });
      if (points.length !== rows * cols) this.fail(`${path}.points`, `expected ${rows * cols} points for ${rows} × ${cols}`);
      return { type, rows, cols, points, opacity };
    }
    const stops = this.arr(o.stops, `${path}.stops`, 32).map((st, i) => {
      const so = this.obj(st, `${path}.stops[${i}]`);
      return { offset: this.num(so.offset, `${path}.stops[${i}].offset`, 0, 1), color: this.hex(so.color, `${path}.stops[${i}].color`), opacity: this.num(so.opacity, `${path}.stops[${i}].opacity`, 0, 1) };
    });
    if (stops.length < 2) this.fail(`${path}.stops`, 'a gradient needs at least two stops');
    if (type === 'linear') return { type, from: this.frac(o.from, `${path}.from`), to: this.frac(o.to, `${path}.to`), stops, opacity };
    if (type === 'angular') return { type, center: this.frac(o.center, `${path}.center`), angle: this.num(o.angle, `${path}.angle`, -360, 360), stops, opacity };
    const radius = this.frac(o.radius, `${path}.radius`);
    if (radius.x <= 0 || radius.y <= 0) this.fail(`${path}.radius`, 'a radius is more than zero');
    return { type, center: this.frac(o.center, `${path}.center`), radius, stops, opacity };
  }

  stroke(v: unknown, path: string): Stroke {
    const o = this.obj(v, path);
    return {
      paint: this.solid(o.paint, `${path}.paint`),
      width: this.num(o.width, `${path}.width`, 0, 10_000),
      cap: this.oneOf(o.cap, `${path}.cap`, ['butt', 'round', 'square'] as const),
      join: this.oneOf(o.join, `${path}.join`, ['miter', 'round', 'bevel'] as const),
      dash: this.arr(o.dash, `${path}.dash`, DRAWING_LIMITS.dash).map((d, i) => this.num(d, `${path}.dash[${i}]`, 0, 10_000)),
      ...(o.align !== undefined ? { align: this.oneOf(o.align, `${path}.align`, ['center', 'inside', 'outside'] as const) } : {}),
      ...(o.brush !== undefined ? { brush: this.brush(o.brush, `${path}.brush`) } : {}),
      ...(o.dynamic !== undefined ? { dynamic: this.dynamic(o.dynamic, `${path}.dynamic`) } : {}),
    };
  }

  brush(v: unknown, path: string): StrokeBrush {
    const o = this.obj(v, path);
    const type = this.oneOf(o.type, `${path}.type`, ['stretch', 'scatter'] as const);
    if (type === 'stretch') return { type, preset: this.oneOf(o.preset, `${path}.preset`, STRETCH_BRUSHES) };
    return {
      type,
      preset: this.oneOf(o.preset, `${path}.preset`, SCATTER_BRUSHES),
      spacing: this.num(o.spacing, `${path}.spacing`, 0.2, 20),
      sizeJitter: this.num(o.sizeJitter, `${path}.sizeJitter`, 0, 1),
      rotationJitter: this.num(o.rotationJitter, `${path}.rotationJitter`, 0, 1),
    };
  }

  dynamic(v: unknown, path: string): DynamicStroke {
    const o = this.obj(v, path);
    return { wiggle: this.num(o.wiggle, `${path}.wiggle`, 0, 500), frequency: this.num(o.frequency, `${path}.frequency`, 0.1, 50) };
  }

  effect(v: unknown, path: string): Effect {
    const o = this.obj(v, path);
    const type = this.oneOf(o.type, `${path}.type`, ['drop-shadow', 'inner-shadow', 'layer-blur', 'background-blur', 'noise', 'texture'] as const);
    const visible = this.bool(o.visible, `${path}.visible`);
    if (type === 'noise') {
      return {
        type,
        mode: this.oneOf(o.mode, `${path}.mode`, ['mono', 'duo'] as const),
        color: this.hex(o.color, `${path}.color`),
        secondColor: this.hex(o.secondColor, `${path}.secondColor`),
        size: this.num(o.size, `${path}.size`, 0.1, 100),
        density: this.num(o.density, `${path}.density`, 0, 1),
        opacity: this.num(o.opacity, `${path}.opacity`, 0, 1),
        visible,
      };
    }
    if (type === 'texture') return { type, size: this.num(o.size, `${path}.size`, 0.1, 200), radius: this.num(o.radius, `${path}.radius`, 0, 200), visible };
    if (type === 'layer-blur' || type === 'background-blur') return { type, radius: this.num(o.radius, `${path}.radius`, 0, 1000), visible };
    return {
      type,
      color: this.hex(o.color, `${path}.color`),
      opacity: this.num(o.opacity, `${path}.opacity`, 0, 1),
      x: this.num(o.x, `${path}.x`, -10_000, 10_000),
      y: this.num(o.y, `${path}.y`, -10_000, 10_000),
      blur: this.num(o.blur, `${path}.blur`, 0, 1000),
      spread: this.num(o.spread, `${path}.spread`, -1000, 1000),
      visible,
    };
  }

  /** A small map of keys to ids (bindings, modes) */
  idMap(v: unknown, path: string, max: number): Record<string, string> {
    const o = this.obj(v, path);
    const entries = Object.entries(o);
    if (entries.length > max) this.fail(path, `more than ${max} entries`);
    const out: Record<string, string> = {};
    for (const [k, val] of entries) {
      if (k.length > 64 || !/^[A-Za-z0-9_.:-]+$/.test(k)) this.fail(`${path}.${k}`, 'is not a key Draw uses');
      out[k] = this.id(val, `${path}.${k}`);
    }
    return out;
  }

  styleRefs(v: unknown, path: string): StyleRefs {
    const o = this.obj(v, path);
    const out: StyleRefs = {};
    for (const k of ['fill', 'stroke', 'text', 'effect', 'grid'] as const) if (o[k] !== undefined) out[k] = this.id(o[k], `${path}.${k}`);
    return out;
  }

  collection(v: unknown, path: string): VariableCollection {
    const o = this.obj(v, path);
    const modes = this.arr(o.modes, `${path}.modes`, 50).map((m, i) => {
      const mo = this.obj(m, `${path}.modes[${i}]`);
      return { id: this.id(mo.id, `${path}.modes[${i}].id`), name: this.str(mo.name, `${path}.modes[${i}].name`, DRAWING_LIMITS.name) };
    });
    if (modes.length === 0) this.fail(`${path}.modes`, 'a collection needs at least one mode');
    const variables = this.arr(o.variables, `${path}.variables`, 5000).map((x, i) => this.variable(x, `${path}.variables[${i}]`, modes.map(m => m.id)));
    return { id: this.id(o.id, `${path}.id`), name: this.str(o.name, `${path}.name`, DRAWING_LIMITS.name), modes, variables };
  }

  variable(v: unknown, path: string, modeIds: string[]): Variable {
    const o = this.obj(v, path);
    const type = this.oneOf(o.type, `${path}.type`, VARIABLE_TYPES);
    const raw = this.obj(o.values, `${path}.values`);
    const values: Variable['values'] = {};
    for (const m of modeIds) {
      const val = raw[m];
      const at = `${path}.values.${m}`;
      if (val && typeof val === 'object') { values[m] = { alias: this.id((val as Record<string, unknown>).alias, `${at}.alias`) }; continue; }
      if (type === 'color') {
        const c = this.str(val, at, 9);
        if (!/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(c)) this.fail(at, 'expected #rrggbb or #rrggbbaa in lower case');
        values[m] = c;
      } else if (type === 'number') values[m] = this.num(val, at);
      else if (type === 'string') values[m] = this.str(val, at, 2000);
      else values[m] = this.bool(val, at);
    }
    const out: Variable = { id: this.id(o.id, `${path}.id`), name: this.str(o.name, `${path}.name`, DRAWING_LIMITS.name), type, values };
    const description = this.optStr(o.description, `${path}.description`, DRAWING_LIMITS.a11y);
    if (description !== undefined) out.description = description;
    if (o.scopes !== undefined) out.scopes = this.arr(o.scopes, `${path}.scopes`, VARIABLE_SCOPES.length).map((x, i) => this.oneOf(x, `${path}.scopes[${i}]`, VARIABLE_SCOPES));
    if (o.codeSyntax !== undefined) {
      const co = this.obj(o.codeSyntax, `${path}.codeSyntax`);
      out.codeSyntax = {};
      for (const k of ['web', 'ios', 'android'] as const) {
        const val = this.optStr(co[k], `${path}.codeSyntax.${k}`, 200);
        if (val !== undefined) out.codeSyntax[k] = val;
      }
    }
    return out;
  }

  style(v: unknown, path: string): Style {
    const o = this.obj(v, path);
    const type = this.oneOf(o.type, `${path}.type`, ['paint', 'text', 'effect', 'grid'] as const);
    const base = { id: this.id(o.id, `${path}.id`), name: this.str(o.name, `${path}.name`, DRAWING_LIMITS.name) };
    const description = this.optStr(o.description, `${path}.description`, DRAWING_LIMITS.a11y);
    const desc = description !== undefined ? { description } : {};
    switch (type) {
      case 'paint':
        return { ...base, ...desc, type, paints: this.arr(o.paints, `${path}.paints`, DRAWING_LIMITS.paints).map((p, i) => this.paint(p, `${path}.paints[${i}]`)) };
      case 'effect':
        return { ...base, ...desc, type, effects: this.arr(o.effects, `${path}.effects`, 16).map((e, i) => this.effect(e, `${path}.effects[${i}]`)) };
      case 'grid':
        return { ...base, ...desc, type, grids: this.arr(o.grids, `${path}.grids`, 16).map((g, i) => this.grid(g, `${path}.grids[${i}]`)) };
      case 'text':
        return {
          ...base, ...desc, type,
          fontFamily: this.str(o.fontFamily, `${path}.fontFamily`, 200),
          fontWeight: this.num(o.fontWeight, `${path}.fontWeight`, 1, 1000),
          fontSize: this.num(o.fontSize, `${path}.fontSize`, 1, 2000),
          lineHeight: this.num(o.lineHeight, `${path}.lineHeight`, 0.1, 10),
          letterSpacing: this.num(o.letterSpacing, `${path}.letterSpacing`, -500, 500),
          italic: this.bool(o.italic, `${path}.italic`),
          ...this.textLook(o, path),
        };
    }
  }

  constraints(v: unknown, path: string): Constraints {
    const o = this.obj(v, path);
    return { h: this.oneOf(o.h, `${path}.h`, H_CONSTRAINTS), v: this.oneOf(o.v, `${path}.v`, V_CONSTRAINTS) };
  }

  /** Each limit is optional; a minimum above its maximum is refused */
  limits(v: unknown, path: string): SizeLimits {
    const o = this.obj(v, path);
    const out: SizeLimits = {};
    for (const k of ['minWidth', 'maxWidth', 'minHeight', 'maxHeight'] as const) {
      if (o[k] !== undefined) out[k] = this.num(o[k], `${path}.${k}`, 0, 100_000);
    }
    if (out.minWidth !== undefined && out.maxWidth !== undefined && out.minWidth > out.maxWidth) this.fail(`${path}.minWidth`, 'is above maxWidth');
    if (out.minHeight !== undefined && out.maxHeight !== undefined && out.minHeight > out.maxHeight) this.fail(`${path}.minHeight`, 'is above maxHeight');
    return out;
  }

  /** Case and decoration, shared by text layers and text styles */
  textLook(o: Record<string, unknown>, path: string): { textCase?: TextCase; decoration?: TextDecoration } {
    return {
      ...(o.textCase !== undefined ? { textCase: this.oneOf(o.textCase, `${path}.textCase`, TEXT_CASES) } : {}),
      ...(o.decoration !== undefined ? { decoration: this.oneOf(o.decoration, `${path}.decoration`, TEXT_DECORATIONS) } : {}),
    };
  }

  grid(v: unknown, path: string): LayoutGrid {
    const o = this.obj(v, path);
    return {
      kind: this.oneOf(o.kind, `${path}.kind`, ['columns', 'rows', 'grid'] as const),
      count: Math.round(this.num(o.count, `${path}.count`, 1, 100)),
      gutter: this.num(o.gutter, `${path}.gutter`, 0, 10_000),
      margin: this.num(o.margin, `${path}.margin`, 0, 10_000),
      size: this.num(o.size, `${path}.size`, 0, 10_000),
      color: this.hex(o.color, `${path}.color`),
      opacity: this.num(o.opacity, `${path}.opacity`, 0, 1),
      visible: this.bool(o.visible, `${path}.visible`),
    };
  }

  radius(v: unknown, path: string): Radius {
    if (Array.isArray(v)) {
      if (v.length !== 4) this.fail(path, 'expected one radius or four');
      return v.map((r, i) => this.num(r, `${path}[${i}]`, 0)) as [number, number, number, number];
    }
    return this.num(v, path, 0);
  }

  a11y(v: unknown, path: string): NodeA11y {
    const o = this.obj(v, path);
    const out: NodeA11y = {};
    const label = this.optStr(o.label, `${path}.label`, DRAWING_LIMITS.a11y);
    const description = this.optStr(o.description, `${path}.description`, DRAWING_LIMITS.a11y);
    if (label !== undefined) out.label = label;
    if (description !== undefined) out.description = description;
    if (o.decorative !== undefined) out.decorative = this.bool(o.decorative, `${path}.decorative`);
    return out;
  }

  vec(v: unknown, path: string): Vec {
    const o = this.obj(v, path);
    return { x: this.num(o.x, `${path}.x`), y: this.num(o.y, `${path}.y`) };
  }

  subpath(v: unknown, path: string): SubPath {
    const o = this.obj(v, path);
    const raw = this.arr(o.points, `${path}.points`, DRAWING_LIMITS.points);
    this.points += raw.length;
    if (this.points > DRAWING_LIMITS.points) this.fail(path, `more than ${DRAWING_LIMITS.points} points in the drawing`);
    const points = raw.map((p, i): PathPoint => {
      const po = this.obj(p, `${path}.points[${i}]`);
      const point: PathPoint = { x: this.num(po.x, `${path}.points[${i}].x`), y: this.num(po.y, `${path}.points[${i}].y`) };
      if (po.in !== undefined) point.in = this.vec(po.in, `${path}.points[${i}].in`);
      if (po.out !== undefined) point.out = this.vec(po.out, `${path}.points[${i}].out`);
      return point;
    });
    return { closed: this.bool(o.closed, `${path}.closed`), points };
  }

  /** A vector network, with every index checked against what it points at */
  network(o: Record<string, unknown>, path: string): VectorNetwork {
    const rawV = this.arr(o.vertices, `${path}.vertices`, DRAWING_LIMITS.points);
    this.points += rawV.length;
    if (this.points > DRAWING_LIMITS.points) this.fail(path, `more than ${DRAWING_LIMITS.points} points in the drawing`);
    const vertices = rawV.map((v, i) => this.vec(v, `${path}.vertices[${i}]`));
    const index = (v: unknown, at: string, count: number) => {
      const n = this.num(v, at, 0, Math.max(0, count - 1));
      if (!Number.isInteger(n) || count === 0) this.fail(at, 'not an index into the list it points at');
      return n;
    };
    const edges = this.arr(o.edges, `${path}.edges`, DRAWING_LIMITS.points * 2).map((e, i): Edge => {
      const at = `${path}.edges[${i}]`;
      const eo = this.obj(e, at);
      const edge: Edge = { a: index(eo.a, `${at}.a`, vertices.length), b: index(eo.b, `${at}.b`, vertices.length) };
      if (eo.ta !== undefined) edge.ta = this.vec(eo.ta, `${at}.ta`);
      if (eo.tb !== undefined) edge.tb = this.vec(eo.tb, `${at}.tb`);
      return edge;
    });
    const regions = this.arr(o.regions, `${path}.regions`, 10_000).map((r, i): Region => {
      const at = `${path}.regions[${i}]`;
      const ro = this.obj(r, at);
      const loops = this.arr(ro.loops, `${at}.loops`, 10_000).map((l, j) =>
        this.arr(l, `${at}.loops[${j}]`, edges.length || 1).map((x, k) => index(x, `${at}.loops[${j}][${k}]`, edges.length)),
      );
      if (loops.length === 0 || loops.some(l => l.length === 0)) this.fail(at, 'a region needs at least one loop of edges');
      return { loops };
    });
    const net = { vertices, edges, regions };
    regions.forEach((r, i) => {
      r.loops.forEach((l, j) => {
        if (!loopSteps(net, l)) this.fail(`${path}.regions[${i}].loops[${j}]`, 'these edges don’t join into a closed loop');
      });
    });
    return net;
  }

  sizing(v: unknown, path: string): Sizing {
    return this.oneOf(v, path, ['fixed', 'hug', 'fill'] as const);
  }

  autoLayout(v: unknown, path: string): AutoLayout {
    const o = this.obj(v, path);
    const pad = this.arr(o.padding, `${path}.padding`, 4);
    if (pad.length !== 4) this.fail(`${path}.padding`, 'expected four numbers');
    return {
      direction: this.oneOf(o.direction, `${path}.direction`, ['row', 'column'] as const),
      gap: this.num(o.gap, `${path}.gap`, -10_000, 10_000),
      padding: pad.map((n, i) => this.num(n, `${path}.padding[${i}]`, 0, 10_000)) as [number, number, number, number],
      justify: this.oneOf(o.justify, `${path}.justify`, ['start', 'center', 'end', 'space-between'] as const),
      align: this.oneOf(o.align, `${path}.align`, ['start', 'center', 'end'] as const),
      wrap: this.bool(o.wrap, `${path}.wrap`),
      ...(o.grid !== undefined ? { grid: this.gridLayout(o.grid, `${path}.grid`) } : {}),
    };
  }

  gridTrack(v: unknown, path: string): GridTrack {
    if (v === 'fill' || v === 'hug') return v;
    return this.num(v, path, 1, 10_000);
  }

  gridLayout(v: unknown, path: string): GridLayout {
    const o = this.obj(v, path);
    const tracks = (key: 'columns' | 'rows') => {
      const list = this.arr(o[key], `${path}.${key}`, 64).map((t, i) => this.gridTrack(t, `${path}.${key}[${i}]`));
      if (!list.length) this.fail(`${path}.${key}`, 'a grid needs at least one');
      return list;
    };
    return {
      columns: tracks('columns'),
      rows: tracks('rows'),
      columnGap: this.num(o.columnGap, `${path}.columnGap`, 0, 10_000),
      rowGap: this.num(o.rowGap, `${path}.rowGap`, 0, 10_000),
    };
  }

  gridCell(v: unknown, path: string): GridCell {
    const o = this.obj(v, path);
    const whole = (k: string, max: number) => {
      const n = this.num(o[k], `${path}.${k}`, 1, max);
      if (!Number.isInteger(n)) this.fail(`${path}.${k}`, 'expected a whole number');
      return n;
    };
    return { column: whole('column', 64), row: whole('row', 1000), columnSpan: whole('columnSpan', 64), rowSpan: whole('rowSpan', 1000) };
  }

  /** A link: http(s), mailto, a fragment or a relative path; never javascript: or data: */
  href(v: unknown, path: string): string {
    const s = this.str(v, path, 2000).trim();
    if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^(https?|mailto|tel):/i.test(s)) this.fail(path, 'links may be http, https, mailto, tel or relative');
    return s;
  }

  node(v: unknown, path: string): DrawNode {
    const o = this.obj(v, path);
    const type = this.oneOf(o.type, `${path}.type`, ['frame', 'group', 'rect', 'ellipse', 'path', 'text', 'image'] as const);
    const base = {
      id: this.id(o.id, `${path}.id`),
      name: this.str(o.name, `${path}.name`, DRAWING_LIMITS.name),
      parent: this.id(o.parent, `${path}.parent`),
      x: this.num(o.x, `${path}.x`),
      y: this.num(o.y, `${path}.y`),
      width: this.num(o.width, `${path}.width`, 0),
      height: this.num(o.height, `${path}.height`, 0),
      rotation: this.num(o.rotation, `${path}.rotation`, -360, 360),
      opacity: this.num(o.opacity, `${path}.opacity`, 0, 1),
      visible: this.bool(o.visible, `${path}.visible`),
      locked: this.bool(o.locked, `${path}.locked`),
      fills: this.arr(o.fills, `${path}.fills`, DRAWING_LIMITS.paints).map((p, i) => this.paint(p, `${path}.fills[${i}]`)),
      strokes: this.arr(o.strokes, `${path}.strokes`, DRAWING_LIMITS.paints).map((s, i) => this.stroke(s, `${path}.strokes[${i}]`)),
      a11y: this.a11y(o.a11y, `${path}.a11y`),
      ...(o.layoutSizing !== undefined
        ? { layoutSizing: { h: this.sizing(this.obj(o.layoutSizing, `${path}.layoutSizing`).h, `${path}.layoutSizing.h`), v: this.sizing((o.layoutSizing as Record<string, unknown>).v, `${path}.layoutSizing.v`) } }
        : {}),
      ...(o.layoutAbsolute !== undefined ? { layoutAbsolute: this.bool(o.layoutAbsolute, `${path}.layoutAbsolute`) } : {}),
      ...(o.effects !== undefined ? { effects: this.arr(o.effects, `${path}.effects`, 16).map((e, i) => this.effect(e, `${path}.effects[${i}]`)) } : {}),
      ...(o.blendMode !== undefined ? { blendMode: this.oneOf(o.blendMode, `${path}.blendMode`, BLEND_MODES) } : {}),
      ...(o.bindings !== undefined ? { bindings: this.idMap(o.bindings, `${path}.bindings`, 200) } : {}),
      ...(o.modes !== undefined ? { modes: this.idMap(o.modes, `${path}.modes`, 50) } : {}),
      ...(o.styleRefs !== undefined ? { styleRefs: this.styleRefs(o.styleRefs, `${path}.styleRefs`) } : {}),
      ...(o.constraints !== undefined ? { constraints: this.constraints(o.constraints, `${path}.constraints`) } : {}),
      ...(o.limits !== undefined ? { limits: this.limits(o.limits, `${path}.limits`) } : {}),
      ...(o.gridCell !== undefined ? { gridCell: this.gridCell(o.gridCell, `${path}.gridCell`) } : {}),
    };
    const extra = <T extends string>(tags: readonly T[]): { tag?: T; href?: string } => ({
      ...(o.tag !== undefined ? { tag: this.oneOf(o.tag, `${path}.tag`, tags) } : {}),
      ...(o.href !== undefined ? { href: this.href(o.href, `${path}.href`) } : {}),
    });
    const ids = (key: string) =>
      this.arr(o[key], `${path}.${key}`, DRAWING_LIMITS.nodes).map((c, i) => this.id(c, `${path}.${key}[${i}]`));
    switch (type) {
      case 'frame':
        return {
          ...base,
          type,
          children: ids('children'),
          clip: this.bool(o.clip, `${path}.clip`),
          radius: this.radius(o.radius, `${path}.radius`),
          ...(o.layout !== undefined ? { layout: this.autoLayout(o.layout, `${path}.layout`) } : {}),
          ...(o.grids !== undefined ? { grids: this.arr(o.grids, `${path}.grids`, 8).map((g, i) => this.grid(g, `${path}.grids[${i}]`)) } : {}),
          ...extra(FRAME_TAGS),
        };
      case 'group':
        return { ...base, type, children: ids('children') };
      case 'rect':
        return { ...base, type, radius: this.radius(o.radius, `${path}.radius`) };
      case 'ellipse':
        return { ...base, type };
      case 'path':
        return {
          ...base,
          type,
          // Files from before vector networks stored chains of points; they convert on load
          ...(o.subpaths !== undefined && o.vertices === undefined
            ? networkFromSubpaths(this.arr(o.subpaths, `${path}.subpaths`, 10_000).map((s, i) => this.subpath(s, `${path}.subpaths[${i}]`)))
            : this.network(o, path)),
          fillRule: this.oneOf(o.fillRule, `${path}.fillRule`, ['nonzero', 'evenodd'] as const),
        };
      case 'text':
        return {
          ...base,
          type,
          text: this.str(o.text, `${path}.text`, DRAWING_LIMITS.text),
          fontFamily: this.str(o.fontFamily, `${path}.fontFamily`, 200),
          fontSize: this.num(o.fontSize, `${path}.fontSize`, 1, 10_000),
          fontWeight: this.num(o.fontWeight, `${path}.fontWeight`, 1, 1000),
          italic: this.bool(o.italic, `${path}.italic`),
          lineHeight: this.num(o.lineHeight, `${path}.lineHeight`, 0.1, 10),
          letterSpacing: this.num(o.letterSpacing, `${path}.letterSpacing`, -1000, 1000),
          align: this.oneOf(o.align, `${path}.align`, ['left', 'center', 'right'] as const),
          sizing: this.oneOf(o.sizing, `${path}.sizing`, ['auto-width', 'auto-height', 'fixed'] as const),
          ...extra(TEXT_TAGS),
          ...this.textLook(o, path),
          ...(o.verticalAlign !== undefined ? { verticalAlign: this.oneOf(o.verticalAlign, `${path}.verticalAlign`, VERTICAL_ALIGNS) } : {}),
        };
      case 'image': {
        const asset = this.str(o.asset, `${path}.asset`, 128);
        if (!ASSET.test(asset)) this.fail(`${path}.asset`, 'expected a file name in assets/');
        return { ...base, type, asset, fit: this.oneOf(o.fit, `${path}.fit`, ['fill', 'fit', 'stretch'] as const) };
      }
    }
  }
}

/** Checks that parents and children agree, ids are unique and nothing loops. */
function checkLinks(doc: Drawing, r: Reader): void {
  const pageIds = new Set<string>();
  for (const page of doc.pages) {
    if (pageIds.has(page.id) || doc.nodes[page.id]) r.fail(`pages.${page.id}`, 'id used twice');
    pageIds.add(page.id);
  }
  // Every listed child points back at its parent, and is listed exactly once.
  const listed = new Map<string, string>();
  const list = (parentId: string, children: string[]) => {
    for (const child of children) {
      const node = doc.nodes[child];
      if (!node) r.fail(`${parentId}.children`, `lists ${child}, which doesn't exist`);
      if (listed.has(child)) r.fail(`${parentId}.children`, `${child} is listed twice`);
      if (node.parent !== parentId) r.fail(`nodes.${child}.parent`, `is ${node.parent}, but ${parentId} lists it`);
      listed.set(child, parentId);
    }
  };
  for (const page of doc.pages) list(page.id, page.children);
  for (const node of Object.values(doc.nodes)) if (isContainer(node)) list(node.id, node.children);
  for (const node of Object.values(doc.nodes)) {
    if (!listed.has(node.id)) r.fail(`nodes.${node.id}`, `its parent ${node.parent} doesn't list it`);
  }
  // Every node reaches a page.
  for (const node of Object.values(doc.nodes)) {
    const seen = new Set<string>();
    let parent = node.parent;
    while (!pageIds.has(parent)) {
      if (seen.has(parent)) r.fail(`nodes.${node.id}`, 'its parents loop');
      seen.add(parent);
      const next = doc.nodes[parent];
      if (!next) r.fail(`nodes.${node.id}`, `parent ${parent} doesn't exist`);
      parent = next.parent;
    }
  }
}

/** Every variable id is unique, aliases point at a variable of the same type, and no alias chain loops */
function checkVariables(doc: Drawing, r: Reader) {
  const all = new Map<string, Variable>();
  for (const c of doc.variables ?? []) {
    for (const v of c.variables) {
      if (all.has(v.id)) r.fail(`variables.${v.id}`, 'two variables share this id');
      all.set(v.id, v);
    }
  }
  for (const v of all.values()) {
    for (const val of Object.values(v.values)) {
      if (!val || typeof val !== 'object') continue;
      const target = all.get(val.alias);
      if (target && target.type !== v.type) r.fail(`variables.${v.id}`, `aliases ${target.name}, a ${target.type}, but it's a ${v.type}`);
      // Follow the chain; seeing the start again is a loop
      const seen = new Set([v.id]);
      let next: string | undefined = val.alias;
      while (next) {
        if (seen.has(next)) r.fail(`variables.${v.id}`, 'its aliases loop back to it');
        seen.add(next);
        const nv = all.get(next);
        const first = nv ? Object.values(nv.values).find(x => x && typeof x === 'object') as { alias: string } | undefined : undefined;
        next = first?.alias;
      }
    }
  }
}

export function parseDrawing(input: unknown): ParseResult {
  const r = new Reader();
  try {
    const o = r.obj(input, 'drawing');
    if (o.format !== DRAWING_FORMAT) r.fail('format', `expected "${DRAWING_FORMAT}"`);
    if (o.version !== DRAWING_VERSION) r.fail('version', `this version of Draw reads version ${DRAWING_VERSION}`);
    const pages = r.arr(o.pages, 'pages', DRAWING_LIMITS.pages).map((p, i): Page => {
      const po = r.obj(p, `pages[${i}]`);
      return {
        id: r.id(po.id, `pages[${i}].id`),
        name: r.str(po.name, `pages[${i}].name`, DRAWING_LIMITS.name),
        background: r.hex(po.background, `pages[${i}].background`),
        children: r.arr(po.children, `pages[${i}].children`, DRAWING_LIMITS.nodes).map((c, j) => r.id(c, `pages[${i}].children[${j}]`)),
        ...(po.modes !== undefined ? { modes: r.idMap(po.modes, `pages[${i}].modes`, 50) } : {}),
      };
    });
    if (pages.length === 0) r.fail('pages', 'a drawing needs at least one page');
    const rawNodes = r.obj(o.nodes, 'nodes');
    const entries = Object.entries(rawNodes);
    if (entries.length > DRAWING_LIMITS.nodes) r.fail('nodes', `more than ${DRAWING_LIMITS.nodes} layers`);
    const nodes: Record<string, DrawNode> = {};
    for (const [key, value] of entries) {
      const node = r.node(value, `nodes.${key}`);
      if (node.id !== key) r.fail(`nodes.${key}.id`, `is ${node.id}, but it's stored under ${key}`);
      nodes[key] = node;
    }
    const swatches = r.arr(o.swatches, 'swatches', DRAWING_LIMITS.swatches).map((s, i): Swatch => {
      const so = r.obj(s, `swatches[${i}]`);
      return { name: r.str(so.name, `swatches[${i}].name`, DRAWING_LIMITS.name), color: r.hex(so.color, `swatches[${i}].color`) };
    });
    const drawing: Drawing = {
      format: DRAWING_FORMAT,
      version: DRAWING_VERSION,
      id: r.id(o.id, 'id'),
      name: r.str(o.name, 'name', DRAWING_LIMITS.name),
      pages,
      nodes,
      swatches,
      ...(o.variables !== undefined ? { variables: r.arr(o.variables, 'variables', 100).map((c, i) => r.collection(c, `variables[${i}]`)) } : {}),
      ...(o.styles !== undefined ? { styles: r.arr(o.styles, 'styles', 2000).map((st, i) => r.style(st, `styles[${i}]`)) } : {}),
      ...(o.sessionId !== undefined ? { sessionId: r.str(o.sessionId, 'sessionId', DRAWING_LIMITS.name) } : {}),
    };
    checkLinks(drawing, r);
    checkVariables(drawing, r);
    return { ok: true, drawing };
  } catch (err) {
    if (err instanceof Invalid) return { ok: false, errors: r.errors };
    throw err;
  }
}
