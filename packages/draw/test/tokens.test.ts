import { describe, expect, test } from 'bun:test';
import {
  aliasWouldLoop, bindOps, bindablePaths, resolveVariable, setModeOps, setVariablesOps, syncVariables, variableFits,
} from '../src/tokens/variables.ts';
import { applyStyleOps, setStylesOps, styleFromLayer } from '../src/tokens/styles.ts';
import { exportTokens, importTokens } from '../src/tokens/dtcg.ts';
import { variablesCss } from '../src/tokens/css.ts';
import { exportHtml } from '../src/export/html.ts';
import { applyOps } from '../src/ops/ops.ts';
import { parseDrawing } from '../src/model/validate.ts';
import type { Drawing, VariableCollection } from '../src/model/types.ts';
import { add, apply, fixture, make } from './helpers.ts';

/** Binds one property after another, each against the drawing the last one left */
function bindAll(d: Drawing, id: string, pairs: [string, string][]): Drawing {
  for (const [path, v] of pairs) d = apply(d, ...bindOps(d, [id], path, v));
  return d;
}

const palette: VariableCollection = {
  id: 'cPal', name: 'Palette', modes: [{ id: 'mBase', name: 'Base' }],
  variables: [
    { id: 'vGreen', name: 'green/600', type: 'color', values: { mBase: '#2f6b4f' } },
    { id: 'vSand', name: 'sand/100', type: 'color', values: { mBase: '#f3ead8' } },
    { id: 'vInk', name: 'ink/900', type: 'color', values: { mBase: '#1d2b24' } },
  ],
};
const theme: VariableCollection = {
  id: 'cTheme', name: 'Theme', modes: [{ id: 'mLight', name: 'Light' }, { id: 'mDark', name: 'Dark' }],
  variables: [
    { id: 'vSurface', name: 'color/surface', type: 'color', values: { mLight: { alias: 'vSand' }, mDark: { alias: 'vInk' } } },
    { id: 'vGap', name: 'space/gap', type: 'number', values: { mLight: 12, mDark: 16 }, scopes: ['gap'] },
    { id: 'vRadius', name: 'radius/card', type: 'number', values: { mLight: 12, mDark: 12 }, codeSyntax: { web: '--card-radius' } },
  ],
};

function scene() {
  const { doc, page, id } = fixture();
  const card = make.frame(page, { width: 300, height: 200, name: 'Card' }, id);
  card.layout = { direction: 'column', gap: 4, padding: [8, 8, 8, 8], justify: 'start', align: 'start', wrap: false };
  let d: Drawing = add(doc, card);
  d = apply(d, ...setVariablesOps(d, [palette, theme]));
  return { d, card, page };
}

describe('variables', () => {
  test('binding a fill and the gap sets them from the light mode, through the alias', () => {
    const { d, card } = scene();
    const after = bindAll(d, card.id, [['fills.0', 'vSurface'], ['layout.gap', 'vGap']]);
    const n = after.nodes[card.id]!;
    expect(n.fills[0]).toMatchObject({ type: 'solid', color: '#f3ead8' });
    expect(n.type === 'frame' && n.layout!.gap).toBe(12);
    expect(n.bindings).toEqual({ 'fills.0': 'vSurface', 'layout.gap': 'vGap' });
  });

  test('switching the frame to dark mode updates everything inside it in one batch', () => {
    const { d, card } = scene();
    const bound = bindAll(d, card.id, [['fills.0', 'vSurface'], ['layout.gap', 'vGap']]);
    const dark = apply(bound, ...setModeOps(bound, card.id, 'cTheme', 'mDark'));
    const n = dark.nodes[card.id]!;
    expect(n.fills[0]).toMatchObject({ color: '#1d2b24' });
    expect(n.type === 'frame' && n.layout!.gap).toBe(16);
    // And back, by undoing
    const { inverse } = applyOps(bound, setModeOps(bound, card.id, 'cTheme', 'mDark'));
    expect(applyOps(dark, inverse).doc.nodes[card.id]!.fills[0]).toMatchObject({ color: '#f3ead8' });
  });

  test('editing a palette colour flows through aliases to bound layers', () => {
    const { d, card } = scene();
    const bound = apply(d, ...bindOps(d, [card.id], 'fills.0', 'vSurface'));
    const next = [{ ...palette, variables: palette.variables.map(v => (v.id === 'vSand' ? { ...v, values: { mBase: '#fffaf0' } } : v)) }, theme];
    const after = apply(bound, ...setVariablesOps(bound, next));
    expect(after.nodes[card.id]!.fills[0]).toMatchObject({ color: '#fffaf0' });
    expect(syncVariables(after)).toEqual([]);
  });

  test('a page picks a mode for what has none; a layer can pick another', () => {
    const { d, card, page } = scene();
    const bound = apply(d, ...bindOps(d, [card.id], 'layout.gap', 'vGap'));
    const pageDark = apply(bound, ...setModeOps(bound, page, 'cTheme', 'mDark'));
    expect(resolveVariable(pageDark, 'vGap', card.id)).toBe(16);
    const back = apply(pageDark, ...setModeOps(pageDark, card.id, 'cTheme', 'mLight'));
    expect(resolveVariable(back, 'vGap', card.id)).toBe(12);
  });

  test('scopes and types decide what is offered', () => {
    const { d, card } = scene();
    const paths = bindablePaths(d.nodes[card.id]!);
    expect(variableFits(theme.variables[1]!, paths['layout.gap']!)).toBe(true);
    expect(variableFits(theme.variables[1]!, paths.radius!)).toBe(false);
    expect(variableFits(theme.variables[0]!, paths['fills.0']!)).toBe(true);
  });

  test('alias loops are caught, both by the editor check and when loading', () => {
    const { d } = scene();
    expect(aliasWouldLoop(d, 'vSand', 'vSurface')).toBe(true);
    const looped = { ...d, variables: [{ ...palette, variables: palette.variables.map(v => (v.id === 'vSand' ? { ...v, values: { mBase: { alias: 'vSurface' } } } : v)) }, theme] };
    const parsed = parseDrawing(JSON.parse(JSON.stringify(looped)));
    expect(parsed.ok).toBe(false);
  });

  test('variables, bindings and modes survive a save', () => {
    const { d, card } = scene();
    let bound = bindAll(d, card.id, [['fills.0', 'vSurface']]);
    bound = apply(bound, ...setModeOps(bound, card.id, 'cTheme', 'mDark'));
    const parsed = parseDrawing(JSON.parse(JSON.stringify(bound)));
    if (!parsed.ok) throw new Error(parsed.errors.join('; '));
    expect(parsed.drawing.variables).toHaveLength(2);
    expect(parsed.drawing.nodes[card.id]).toMatchObject({ bindings: { 'fills.0': 'vSurface' }, modes: { cTheme: 'mDark' } });
  });
});

describe('styles', () => {
  test('a colour style applies, and editing it restyles every user', () => {
    const { doc, page, id } = fixture();
    const a = make.rect(page, { width: 10, height: 10 }, id);
    const b = make.rect(page, { width: 10, height: 10 }, id);
    let d = add(add(doc, a), b);
    d = apply(d, ...setStylesOps(d, [{ id: 'sBrand', name: 'Brand/Primary', type: 'paint', paints: [{ type: 'solid', color: '#2f6b4f', opacity: 1 }] }]));
    d = apply(d, ...applyStyleOps(d, [a.id, b.id], 'fill', 'sBrand'));
    expect(d.nodes[b.id]!.fills[0]).toMatchObject({ color: '#2f6b4f' });
    d = apply(d, ...setStylesOps(d, [{ id: 'sBrand', name: 'Brand/Primary', type: 'paint', paints: [{ type: 'solid', color: '#c4185a', opacity: 1 }] }]));
    expect(d.nodes[a.id]!.fills[0]).toMatchObject({ color: '#c4185a' });
    expect(d.nodes[b.id]!.fills[0]).toMatchObject({ color: '#c4185a' });
  });

  test('detaching keeps the look and drops the link', () => {
    const { doc, page, id } = fixture();
    const a = make.rect(page, { width: 10, height: 10 }, id);
    let d = add(doc, a);
    d = apply(d, ...setStylesOps(d, [{ id: 's1', name: 'Shadow/Card', type: 'effect', effects: [{ type: 'drop-shadow', color: '#000000', opacity: 0.2, x: 0, y: 4, blur: 12, spread: 0, visible: true }] }]));
    d = apply(d, ...applyStyleOps(d, [a.id], 'effect', 's1'));
    d = apply(d, ...applyStyleOps(d, [a.id], 'effect', null));
    expect(d.nodes[a.id]!.styleRefs).toBeUndefined();
    expect(d.nodes[a.id]!.effects).toHaveLength(1);
  });

  test('a text style captured from a layer applies its type', () => {
    const { doc, page, id } = fixture();
    const t = make.text(page, { width: 100, height: 20, text: 'Hi' }, id);
    t.fontSize = 28; t.fontWeight = 700;
    const u = make.text(page, { width: 100, height: 20, text: 'Yo' }, id);
    let d = add(add(doc, t), u);
    const style = styleFromLayer(d.nodes[t.id]!, 'text', 'sH1', 'Heading/1')!;
    d = apply(d, ...setStylesOps(d, [style]), );
    d = apply(d, ...applyStyleOps(d, [u.id], 'text', 'sH1'));
    expect(d.nodes[u.id]).toMatchObject({ fontSize: 28, fontWeight: 700 });
    expect(parseDrawing(JSON.parse(JSON.stringify(d))).ok).toBe(true);
  });
});

describe('design tokens and CSS', () => {
  test('a mode exports as DTCG with nested groups and aliases, and imports back', () => {
    const light = exportTokens(theme, 'mLight', [palette, theme]);
    expect(light).toMatchObject({ color: { surface: { $type: 'color', $value: '{sand.100}' } }, space: { gap: { $type: 'number', $value: 12 } } });
    let n = 0;
    const back = importTokens(exportTokens(palette, 'mBase'), { ...palette, variables: [] }, 'mBase', () => `new${n++}`);
    expect(back.notes).toEqual([]);
    expect(back.variables.map(v => [v.name, v.values.mBase])).toEqual([['green/600', '#2f6b4f'], ['sand/100', '#f3ead8'], ['ink/900', '#1d2b24']]);
  });

  test('dimensions in rem and px import as numbers; unknown types are noted', () => {
    const r = importTokens({ space: { $type: 'dimension', s: { $value: '0.5rem' }, m: { $value: { value: 12, unit: 'px' } } }, shadow: { $type: 'shadow', $value: {} } }, { ...theme, variables: [] }, 'mLight', () => 'x' + Math.random());
    expect(r.variables.map(v => v.values.mLight)).toEqual([8, 12]);
    expect(r.notes).toHaveLength(1);
  });

  test('CSS gets :root defaults, a block per extra mode, and bound properties as var()', () => {
    const { d, card } = scene();
    let bound = bindAll(d, card.id, [['fills.0', 'vSurface'], ['layout.gap', 'vGap'], ['radius', 'vRadius']]);
    bound = apply(bound, ...setModeOps(bound, card.id, 'cTheme', 'mDark'));
    const css = variablesCss(bound);
    expect(css).toContain('--color-surface: var(--sand-100);');
    expect(css).toContain('[data-theme="dark"] {');
    expect(css).toContain('--card-radius: 12;');
    const out = exportHtml(bound, card.id);
    expect(out.css).toContain('background-color: var(--color-surface);');
    expect(out.css).toContain('gap: calc(var(--space-gap) * 1px);');
    expect(out.html).toContain('data-theme="dark"');
  });
});

describe('tokens from a chat', () => {
  test('a theme with light and dark modes, aliases, a style, bindings and a dark frame, by name', async () => {
    const { applyTokensSpec, tokensOutline } = await import('../src/ai/tokens-spec.ts');
    const { doc, page, id } = fixture();
    const card = make.frame(page, { width: 200, height: 100, name: 'Card' }, id);
    const title = make.text(card.id, { width: 100, height: 20, text: 'Hi', name: 'Title' }, id);
    let d = add(add(doc, card), title);
    let n = 0;
    const out = applyTokensSpec(d, {
      collections: [
        { name: 'Palette', variables: [{ name: 'ink', type: 'color', values: { Default: '#1d2b24' } }, { name: 'paper', type: 'color', values: { Default: '#f3ead8' } }] },
        { name: 'Theme', modes: ['Light', 'Dark'], variables: [
          { name: 'surface', type: 'color', values: { Light: '{paper}', Dark: '{ink}' } },
          { name: 'on-surface', type: 'color', values: { Light: '{ink}', Dark: '{paper}' } },
        ] },
      ],
      styles: [{ name: 'Heading/1', type: 'text', fontFamily: 'Georgia', fontSize: 32, fontWeight: 700 }],
      bind: [{ layer: card.id, property: 'fills.0', variable: 'Theme/surface' }, { layer: title.id, property: 'fills.0', variable: 'on-surface' }],
      applyStyle: [{ layer: title.id, slot: 'text', style: 'Heading/1' }],
      modes: [{ target: card.id, collection: 'Theme', mode: 'Dark' }],
    }, () => `t${n++}`);
    expect(out.notes).toEqual([]);
    d = applyOps(d, out.ops).doc;
    expect(d.nodes[card.id]!.fills[0]).toMatchObject({ color: '#1d2b24' });
    expect(d.nodes[title.id]).toMatchObject({ fontSize: 32, fontFamily: 'Georgia' });
    expect(d.nodes[title.id]!.fills[0]).toMatchObject({ color: '#f3ead8' });
    expect(tokensOutline(d)).toContain('color surface Light={paper} Dark={ink}');
    expect(parseDrawing(JSON.parse(JSON.stringify(d))).ok).toBe(true);
  });
});
