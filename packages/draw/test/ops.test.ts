import { describe, expect, test } from 'bun:test';
import { applyOps, OpError, type Op } from '../src/ops/ops.ts';
import { canRedo, canUndo, commit, createHistory, redo, seal, undo } from '../src/ops/history.ts';
import { add, fixture, make } from './helpers.ts';

function setup() {
  const { doc, page, id } = fixture();
  const frame = make.frame(page, {}, id);
  let d = add(doc, frame);
  const a = make.rect(frame.id, { x: 10 }, id);
  const b = make.ellipse(frame.id, { x: 20 }, id);
  d = add(add(d, a), b);
  const loose = make.text(page, {}, id);
  d = add(d, loose);
  return { doc: d, page, frame, a, b, loose, id };
}

/** Applying a batch and then its inverse gives back an equal drawing */
function roundTrips(doc: ReturnType<typeof setup>['doc'], ops: Op[]) {
  const forward = applyOps(doc, ops);
  const back = applyOps(forward.doc, forward.inverse);
  expect(back.doc).toEqual(doc);
  return forward.doc;
}

describe('applyOps', () => {
  test('set changes properties and leaves the original alone', () => {
    const s = setup();
    const next = roundTrips(s.doc, [{ type: 'set', id: s.a.id, props: { x: 99, name: 'Card' } }]);
    expect(next.nodes[s.a.id]!.x).toBe(99);
    expect(s.doc.nodes[s.a.id]!.x).toBe(10);
  });

  test('untouched layers keep their identity', () => {
    const s = setup();
    const next = applyOps(s.doc, [{ type: 'set', id: s.a.id, props: { x: 1 } }]).doc;
    expect(next.nodes[s.b.id]).toBe(s.doc.nodes[s.b.id]);
    expect(next.nodes[s.a.id]).not.toBe(s.doc.nodes[s.a.id]);
    expect(next.pages).toBe(s.doc.pages);
  });

  test('delete removes a container with everything in it, and undo puts it all back', () => {
    const s = setup();
    const next = roundTrips(s.doc, [{ type: 'delete', id: s.frame.id }]);
    expect(Object.keys(next.nodes)).toEqual([s.loose.id]);
    expect(next.pages[0]!.children).toEqual([s.loose.id]);
  });

  test('move reorders and reparents, and undo restores the place', () => {
    const s = setup();
    const reordered = roundTrips(s.doc, [{ type: 'move', id: s.b.id, parent: s.frame.id, index: 0 }]);
    expect((reordered.nodes[s.frame.id] as { children: string[] }).children).toEqual([s.b.id, s.a.id]);
    const out = roundTrips(s.doc, [{ type: 'move', id: s.a.id, parent: s.page, index: 0 }]);
    expect(out.pages[0]!.children).toEqual([s.a.id, s.frame.id, s.loose.id]);
    expect(out.nodes[s.a.id]!.parent).toBe(s.page);
  });

  test('a batch is all or nothing', () => {
    const s = setup();
    expect(() =>
      applyOps(s.doc, [
        { type: 'set', id: s.a.id, props: { x: 5 } },
        { type: 'set', id: 'missing', props: { x: 5 } },
      ]),
    ).toThrow(OpError);
    expect(s.doc.nodes[s.a.id]!.x).toBe(10);
  });

  const refused: [string, (s: ReturnType<typeof setup>) => Op][] = [
    ['moving a frame inside itself', s => ({ type: 'move', id: s.frame.id, parent: s.frame.id, index: 0 })],
    ['moving into a shape', s => ({ type: 'move', id: s.b.id, parent: s.a.id, index: 0 })],
    ['setting the parent directly', s => ({ type: 'set', id: s.a.id, props: { parent: s.page } })],
    ['setting a property the layer lacks', s => ({ type: 'set', id: s.b.id, props: { radius: 4 } })],
    ['reusing an id', s => ({ type: 'create', nodes: [make.rect(s.page, {}, () => s.a.id)], parent: s.page, index: 0 })],
    ['deleting the last page', s => ({ type: 'page.delete', id: s.page })],
  ];
  for (const [what, op] of refused) {
    test(`refuses ${what}`, () => {
      const s = setup();
      expect(() => applyOps(s.doc, [op(s)])).toThrow(OpError);
    });
  }

  test('pages are created, renamed, moved and deleted with inverses', () => {
    const s = setup();
    const created = roundTrips(s.doc, [{ type: 'page.create', page: { id: 'p2', name: 'Two', background: '#ffffff', children: [] }, index: 0 }]);
    expect(created.pages.map(p => p.id)).toEqual(['p2', s.page]);
    roundTrips(created, [{ type: 'page.set', id: 'p2', props: { name: 'Second' } }]);
    roundTrips(created, [{ type: 'page.move', id: 'p2', index: 1 }]);
    roundTrips(created, [{ type: 'page.delete', id: 'p2' }]);
  });

  test('a multi-op batch undoes in reverse', () => {
    const s = setup();
    roundTrips(s.doc, [
      { type: 'set', id: s.a.id, props: { x: 1 } },
      { type: 'move', id: s.a.id, parent: s.page, index: 0 },
      { type: 'set', id: s.a.id, props: { x: 2 } },
      { type: 'delete', id: s.b.id },
    ]);
  });
});

describe('history', () => {
  test('undo and redo', () => {
    const s = setup();
    let h = createHistory(s.doc);
    h = commit(h, [{ type: 'set', id: s.a.id, props: { x: 50 } }], { label: 'Move', now: 0 });
    expect(canUndo(h)).toBe(true);
    h = undo(h);
    expect(h.doc).toEqual(s.doc);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.doc.nodes[s.a.id]!.x).toBe(50);
  });

  test('one drag is one undo step', () => {
    const s = setup();
    let h = createHistory(s.doc);
    for (let x = 11; x <= 30; x++) {
      h = commit(h, [{ type: 'set', id: s.a.id, props: { x } }], { label: 'Move', merge: `move:${s.a.id}`, now: x * 10 });
    }
    expect(h.past).toHaveLength(1);
    h = undo(h);
    expect(h.doc.nodes[s.a.id]!.x).toBe(10);
  });

  test('seal and a pause both start a new step', () => {
    const s = setup();
    let h = createHistory(s.doc);
    const move = (x: number, now: number) =>
      (h = commit(h, [{ type: 'set', id: s.a.id, props: { x } }], { label: 'Move', merge: 'drag', now }));
    move(1, 0);
    h = seal(h);
    move(2, 10);
    move(3, 5_000);
    expect(h.past).toHaveLength(3);
  });

  test('a sticky merge spans pauses until sealed', () => {
    const s = setup();
    let h = createHistory(s.doc);
    h = commit(h, [{ type: 'set', id: s.a.id, props: { x: 1 } }], { label: 'Draw', merge: 'pen', sticky: true, now: 0 });
    h = commit(h, [{ type: 'set', id: s.a.id, props: { x: 2 } }], { label: 'Draw', merge: 'pen', sticky: true, now: 60_000 });
    expect(h.past).toHaveLength(1);
    h = seal(h);
    h = commit(h, [{ type: 'set', id: s.a.id, props: { x: 3 } }], { label: 'Draw', merge: 'pen', sticky: true, now: 60_001 });
    expect(h.past).toHaveLength(2);
  });

  test('a new change clears redo', () => {
    const s = setup();
    let h = createHistory(s.doc);
    h = commit(h, [{ type: 'set', id: s.a.id, props: { x: 1 } }], { label: 'Move', now: 0 });
    h = undo(h);
    h = commit(h, [{ type: 'set', id: s.a.id, props: { x: 2 } }], { label: 'Move', now: 1 });
    expect(canRedo(h)).toBe(false);
  });
});

describe('ops never change what they were given', () => {
  test('deleting and recreating in one batch leaves the passed-in node alone', () => {
    const s = setup();
    const copy = { ...s.doc.nodes[s.b.id]! };
    const given = { ...copy };
    const next = applyOps(s.doc, [
      { type: 'delete', id: s.b.id },
      { type: 'create', nodes: [given], parent: s.frame.id, index: 1 },
      { type: 'set', id: s.b.id, props: { x: 77 } },
    ]).doc;
    expect(next.nodes[s.b.id]!.x).toBe(77);
    expect(given).toEqual(copy);
  });
});
