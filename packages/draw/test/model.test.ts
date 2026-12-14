import { networkFromSubpaths } from '../src/geometry/network.ts';
import { describe, expect, test } from 'bun:test';
import { parseDrawing } from '../src/model/validate.ts';
import { ancestorsOf, pageOf, paintOrder, topmostOf } from '../src/model/tree.ts';
import { add, fixture, make } from './helpers.ts';

function sample() {
  const { doc, page, id } = fixture();
  const frame = make.frame(page, { x: 0, y: 0 }, id);
  let d = add(doc, frame);
  const rect = make.rect(frame.id, { x: 10, y: 10 }, id);
  d = add(d, rect);
  const path = make.path(frame.id, {}, id);
  Object.assign(path, networkFromSubpaths([{ closed: true, points: [{ x: 0, y: 0, out: { x: 5, y: 0 } }, { x: 10, y: 10 }] }]));
  d = add(d, path);
  const text = make.text(page, { text: 'Hello' }, id);
  d = add(d, text);
  return { doc: d, page, frame, rect, path, text };
}

describe('parseDrawing', () => {
  test('a drawing survives JSON and back', () => {
    const { doc } = sample();
    const result = parseDrawing(JSON.parse(JSON.stringify(doc)));
    expect(result).toEqual({ ok: true, drawing: doc });
  });

  test('drops keys it does not know', () => {
    const { doc, rect } = sample();
    const raw = JSON.parse(JSON.stringify(doc));
    raw.extra = 1;
    raw.nodes[rect.id].script = 'alert(1)';
    const result = parseDrawing(raw);
    if (!result.ok) throw new Error(result.errors.join('\n'));
    expect('extra' in result.drawing).toBe(false);
    expect('script' in result.drawing.nodes[rect.id]!).toBe(false);
  });

  const broken: [string, (raw: any, s: ReturnType<typeof sample>) => void, RegExp][] = [
    ['another format', raw => (raw.format = 'figma'), /format/],
    ['a newer version', raw => (raw.version = 2), /version/],
    ['an unknown layer type', (raw, s) => (raw.nodes[s.rect.id].type = 'star'), /expected one of/],
    ['a colour that is not hex', (raw, s) => (raw.nodes[s.rect.id].fills[0].color = 'red'), /#rrggbb/],
    ['an upper-case colour', (raw, s) => (raw.nodes[s.rect.id].fills[0].color = '#FFFFFF'), /lower-case/],
    ['a number that is not finite', (raw, s) => (raw.nodes[s.rect.id].x = null), /finite/],
    ['a child its parent does not list', (raw, s) => (raw.nodes[s.frame.id].children = []), /doesn't list it/],
    ['a listed child that does not exist', (raw, s) => raw.nodes[s.frame.id].children.push('ghost'), /doesn't exist/],
    ['a child listed twice', (raw, s) => raw.pages[0].children.push(s.text.id), /listed twice/],
    ['a parent that disagrees', (raw, s) => (raw.nodes[s.rect.id].parent = s.page), /lists it/],
    ['an asset path', (raw, s) => {
      raw.nodes[s.rect.id] = { ...raw.nodes[s.rect.id], type: 'image', asset: '../secret.png', fit: 'fill' };
    }, /assets/],
    ['an id from Object.prototype', (raw, s) => (raw.nodes[s.rect.id].parent = 'constructor'), /valid id/],
    ['no pages', raw => (raw.pages = []), /at least one page/],
  ];
  for (const [what, breakIt, error] of broken) {
    test(`refuses ${what}`, () => {
      const s = sample();
      const raw = JSON.parse(JSON.stringify(s.doc));
      breakIt(raw, s);
      const result = parseDrawing(raw);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errors.join('\n')).toMatch(error);
    });
  }

  test('refuses parents that loop', () => {
    const s = sample();
    const raw = JSON.parse(JSON.stringify(s.doc));
    const group = { ...raw.nodes[s.rect.id], id: 'g1', type: 'group', parent: 'g2', children: ['g2'] };
    const group2 = { ...raw.nodes[s.rect.id], id: 'g2', type: 'group', parent: 'g1', children: ['g1'] };
    delete group.radius;
    delete group2.radius;
    raw.nodes.g1 = group;
    raw.nodes.g2 = group2;
    const result = parseDrawing(raw);
    expect(result.ok).toBe(false);
  });
});

describe('tree helpers', () => {
  test('pages, ancestors and paint order', () => {
    const { doc, page, frame, rect, path, text } = sample();
    expect(pageOf(doc, rect.id)?.id).toBe(page);
    expect(ancestorsOf(doc, rect.id)).toEqual([frame.id]);
    expect(paintOrder(doc, page).map(n => n.id)).toEqual([frame.id, rect.id, path.id, text.id]);
    expect(topmostOf(doc, [rect.id, frame.id, text.id])).toEqual([frame.id, text.id]);
  });
});
