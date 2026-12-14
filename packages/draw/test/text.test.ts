import { describe, expect, test } from 'bun:test';
import { exportSvg } from '../src/export/svg.ts';
import { exportHtml } from '../src/export/html.ts';
import { casedText, textOffsetY } from '../src/model/text.ts';
import { parseDrawing } from '../src/model/validate.ts';
import { buildFromSpec, propsFromSpec } from '../src/ai/spec.ts';
import { applyStyleOps, setStylesOps, styleFromLayer } from '../src/tokens/styles.ts';
import { applyOps } from '../src/ops/ops.ts';
import type { TextNode } from '../src/model/types.ts';
import { add, apply, fixture, make } from './helpers.ts';

function sign(over: Partial<TextNode> = {}) {
  const { doc, page, id } = fixture();
  const frame = make.frame(page, { x: 0, y: 0, width: 300, height: 200, name: 'Card' }, id);
  let d = add(doc, frame);
  const text = make.text(frame.id, { x: 10, y: 10, width: 200, height: 100, text: 'ridge loop trail', name: 'Title' }, id);
  Object.assign(text, { fontSize: 20, lineHeight: 1.5, sizing: 'fixed' }, over);
  d = add(d, text);
  return { doc: d, frame, text };
}

describe('text case', () => {
  test('upper, lower and title change what is drawn; small caps leaves the letters alone', () => {
    expect(casedText('Ridge loop', 'upper')).toBe('RIDGE LOOP');
    expect(casedText('Ridge LOOP', 'lower')).toBe('ridge loop');
    expect(casedText('ridge loop-trail (north)', 'title')).toBe('Ridge Loop-Trail (North)');
    expect(casedText('ridge loop', 'small-caps')).toBe('ridge loop');
    expect(casedText('ridge', undefined)).toBe('ridge');
  });

  test('title case is idempotent and keeps letters already typed in capitals', () => {
    expect(casedText(casedText('mcDonald trail', 'title'), 'title')).toBe('McDonald Trail');
  });
});

describe('vertical alignment', () => {
  test('only a fixed box moves its lines; middle splits the room, bottom takes all of it', () => {
    const base = { sizing: 'fixed' as const, height: 100 };
    expect(textOffsetY({ ...base }, 30)).toBe(0);
    expect(textOffsetY({ ...base, verticalAlign: 'middle' }, 30)).toBe(35);
    expect(textOffsetY({ ...base, verticalAlign: 'bottom' }, 30)).toBe(70);
    expect(textOffsetY({ ...base, sizing: 'auto-height', verticalAlign: 'bottom' }, 30)).toBe(0);
  });
});

describe('exports', () => {
  test('SVG draws the cased text, small caps and the decoration, and moves lines down', () => {
    const s = sign({ textCase: 'upper', decoration: 'underline', verticalAlign: 'bottom' });
    const svg = exportSvg(s.doc, s.frame.id);
    expect(svg).toContain('RIDGE LOOP TRAIL');
    expect(svg).toContain('text-decoration="underline"');
    // one line of 30px in a 100px box: the line's middle sits at 70 + 15
    expect(svg).toContain('y="85"');
    const caps = exportSvg(sign({ textCase: 'small-caps', decoration: 'strike' }).doc, s.frame.id);
    expect(caps).toContain('font-variant="small-caps"');
    expect(caps).toContain('text-decoration="line-through"');
  });

  test('HTML keeps the typed text and uses CSS for case, decoration and vertical alignment', () => {
    const s = sign({ textCase: 'title', decoration: 'strike', verticalAlign: 'middle' });
    const out = exportHtml(s.doc, s.frame.id);
    expect(out.html).toContain('<span>ridge loop trail</span>');
    expect(out.css).toContain('text-transform: capitalize');
    expect(out.css).toContain('text-decoration: line-through');
    expect(out.css).toContain('justify-content: center');
    const caps = exportHtml(sign({ textCase: 'small-caps' }).doc, s.frame.id);
    expect(caps.css).toContain('font-variant-caps: small-caps');
    expect(caps.html).not.toContain('<span>');
  });
});

describe('model', () => {
  test('the fields survive a save and load, and a bad value is refused', () => {
    const s = sign({ textCase: 'upper', decoration: 'underline', verticalAlign: 'middle' });
    const parsed = parseDrawing(JSON.parse(JSON.stringify(s.doc)));
    if (!parsed.ok) throw new Error(parsed.errors.join('; '));
    const t = parsed.drawing.nodes[s.text.id] as TextNode;
    expect([t.textCase, t.decoration, t.verticalAlign]).toEqual(['upper', 'underline', 'middle']);
    const bad = JSON.parse(JSON.stringify(s.doc));
    bad.nodes[s.text.id].textCase = 'shouting';
    expect(parseDrawing(bad).ok).toBe(false);
  });

  test('a set adds and removes them, and undo puts things back', () => {
    const s = sign();
    const r = applyOps(s.doc, [{ type: 'set', id: s.text.id, props: { textCase: 'lower', decoration: 'strike' } }]);
    expect((r.doc.nodes[s.text.id] as TextNode).textCase).toBe('lower');
    const cleared = apply(r.doc, { type: 'set', id: s.text.id, props: { textCase: undefined } });
    expect('textCase' in cleared.nodes[s.text.id]!).toBe(false);
    const undone = applyOps(r.doc, r.inverse).doc;
    expect('decoration' in undone.nodes[s.text.id]!).toBe(false);
  });

  test('a text style carries case and decoration to the layers that use it', () => {
    const s = sign({ textCase: 'upper', decoration: 'underline' });
    const style = styleFromLayer(s.doc.nodes[s.text.id]!, 'text', 'st1', 'Label')!;
    expect(style).toMatchObject({ textCase: 'upper', decoration: 'underline' });
    let d = apply(s.doc, ...setStylesOps(s.doc, [style]));
    const plain = make.text(s.frame.id, { x: 0, y: 150, text: 'other' });
    d = add(d, plain);
    d = apply(d, ...applyStyleOps(d, [plain.id], 'text', 'st1'));
    expect(d.nodes[plain.id]).toMatchObject({ textCase: 'upper', decoration: 'underline' });
  });
});

describe('chat spec', () => {
  test('a chat sets case, decoration and alignment, and none clears them', () => {
    const s = sign();
    const set = (d: typeof s.doc, spec: Record<string, unknown>) => apply(d, { type: 'set', id: s.text.id, props: propsFromSpec(d, s.text.id, spec).props });
    let d = set(s.doc, { textCase: 'upper', decoration: 'underline', verticalAlign: 'middle' });
    expect(d.nodes[s.text.id]).toMatchObject({ textCase: 'upper', decoration: 'underline', verticalAlign: 'middle' });
    d = set(d, { textCase: 'none', decoration: 'none' });
    expect('textCase' in d.nodes[s.text.id]!).toBe(false);
    expect('decoration' in d.nodes[s.text.id]!).toBe(false);
  });
});

test('a chat text box with both sizes and middle or bottom alignment stays that size', () => {
  const s = sign();
  const made = buildFromSpec(s.doc, s.frame.id, { type: 'text', text: 'hi', x: 0, y: 0, width: 200, height: 120, verticalAlign: 'bottom' });
  const t = (made.ops[0] as { nodes: TextNode[] }).nodes[0]!;
  expect([t.sizing, t.height, t.verticalAlign]).toEqual(['fixed', 120, 'bottom']);
  const plain = (buildFromSpec(s.doc, s.frame.id, { type: 'text', text: 'hi', width: 200, height: 120 }).ops[0] as { nodes: TextNode[] }).nodes[0]!;
  expect(plain.sizing).toBe('auto-height');
});
