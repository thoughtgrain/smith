import { describe, expect, test } from 'bun:test';
import { gridCells, gridTemplate } from '../src/layout/grid.ts';
import { reflow, flowIndexAt } from '../src/layout/autolayout.ts';
import { exportHtml } from '../src/export/html.ts';
import { buildFromSpec, propsFromSpec } from '../src/ai/spec.ts';
import { parseDrawing } from '../src/model/validate.ts';
import type { DrawNode, FrameNode, GridLayout } from '../src/model/types.ts';
import { add, apply, fixture, make } from './helpers.ts';

function board(grid: GridLayout, count = 5, hug = false) {
  const { doc, page, id } = fixture();
  const f = make.frame(page, { x: 0, y: 0, width: 340, height: 300, name: 'Board' }, id);
  f.layout = { direction: 'row', gap: 0, padding: [10, 10, 10, 10], justify: 'start', align: 'start', wrap: false, grid };
  if (hug) f.layoutSizing = { h: 'fixed', v: 'hug' };
  let d = add(doc, f);
  const kids: DrawNode[] = [];
  for (let i = 0; i < count; i++) {
    const k = make.rect(f.id, { width: 40, height: 30 + i * 5, name: `k${i}` }, id);
    kids.push(k);
    d = add(d, k);
  }
  return { d: apply(d, ...reflow(d, [f.id])), f, kids, id };
}

const box = (d: { nodes: Record<string, DrawNode> }, id: string) => {
  const n = d.nodes[id]!;
  return [n.x, n.y, n.width, n.height];
};

describe('placing cells', () => {
  test('explicit cells first, the rest in reading order around them; spans hold their cells', () => {
    const kids = [
      { id: 'a', gridCell: { column: 2, row: 1, columnSpan: 2, rowSpan: 1 } },
      { id: 'b' }, { id: 'c' }, { id: 'd' },
    ] as unknown as DrawNode[];
    const { placed, rows } = gridCells(3, kids);
    const at = Object.fromEntries(placed.map(p => [p.id, `${p.cell.column},${p.cell.row}`]));
    expect(at).toEqual({ a: '2,1', b: '1,1', c: '1,2', d: '2,2' });
    expect(rows).toBe(2);
  });

  test('a span wider than the grid is cut to fit', () => {
    const { placed } = gridCells(2, [{ id: 'a', gridCell: { column: 2, row: 1, columnSpan: 5, rowSpan: 1 } }] as unknown as DrawNode[]);
    expect(placed[0]!.cell).toMatchObject({ column: 1, columnSpan: 2 });
  });
});

describe('solving', () => {
  test('fill columns share the width; rows hug their tallest child; extra rows are added', () => {
    const s = board({ columns: ['fill', 'fill', 'fill'], rows: ['hug'], columnGap: 10, rowGap: 20 });
    // inner 320, two gaps of 10: three columns of 100
    expect(box(s.d, s.kids[0]!.id)).toEqual([10, 10, 40, 30]);
    expect(box(s.d, s.kids[1]!.id)).toEqual([120, 10, 40, 35]);
    expect(box(s.d, s.kids[2]!.id)).toEqual([230, 10, 40, 40]);
    // Row 1 is 40 tall (k2), so row 2 starts at 10 + 40 + 20
    expect(box(s.d, s.kids[3]!.id)).toEqual([10, 70, 40, 45]);
  });

  test('a fill child stretches to its cell, spans included; a hugging frame takes its rows', () => {
    const s = board({ columns: [100, 'fill'], rows: [50, 'hug'], columnGap: 0, rowGap: 0 }, 2, true);
    let d = apply(s.d, { type: 'set', id: s.kids[0]!.id, props: { layoutSizing: { h: 'fill', v: 'fill' }, gridCell: { column: 1, row: 1, columnSpan: 2, rowSpan: 1 } } });
    d = apply(d, ...reflow(d, [s.f.id]));
    expect(box(d, s.kids[0]!.id)).toEqual([10, 10, 320, 50]);
    expect(box(d, s.kids[1]!.id)).toEqual([10, 60, 40, 35]);
    expect(d.nodes[s.f.id]!.height).toBe(10 + 50 + 35 + 10);
  });

  test('justify and align place a child inside its cell', () => {
    const s = board({ columns: [100], rows: [100], columnGap: 0, rowGap: 0 }, 1);
    let d = apply(s.d, { type: 'set', id: s.f.id, props: { layout: { ...(s.d.nodes[s.f.id] as FrameNode).layout!, justify: 'center', align: 'end' } } });
    d = apply(d, ...reflow(d, [s.f.id]));
    expect(box(d, s.kids[0]!.id)).toEqual([40, 80, 40, 30]);
  });

  test('a drop lands in reading order', () => {
    const s = board({ columns: ['fill', 'fill', 'fill'], rows: ['hug'], columnGap: 10, rowGap: 20 });
    expect(flowIndexAt(s.d, s.f.id, { x: 115, y: 20 })).toBe(1);
    expect(flowIndexAt(s.d, s.f.id, { x: 5, y: 75 })).toBe(3);
  });
});

describe('HTML', () => {
  test('a grid frame is CSS grid; cells and fills carry over', () => {
    expect(gridTemplate([120, 'fill', 'hug'])).toBe('120px minmax(0, 1fr) max-content');
    const s = board({ columns: [100, 'fill'], rows: ['hug'], columnGap: 8, rowGap: 12 }, 2);
    const d = apply(s.d, { type: 'set', id: s.kids[1]!.id, props: { gridCell: { column: 1, row: 2, columnSpan: 2, rowSpan: 1 }, layoutSizing: { h: 'fill', v: 'fixed' } } });
    const css = exportHtml(d, s.f.id).css;
    expect(css).toContain('display: grid');
    expect(css).toContain('grid-template-columns: 100px minmax(0, 1fr)');
    expect(css).toContain('column-gap: 8px');
    expect(css).toContain('grid-column: 1 / span 2');
    expect(css).toContain('justify-self: stretch');
  });
});

describe('model and chats', () => {
  test('grids and cells survive a save; an empty track list is refused', () => {
    const s = board({ columns: ['fill', 120], rows: ['hug'], columnGap: 4, rowGap: 4 }, 1);
    const d = apply(s.d, { type: 'set', id: s.kids[0]!.id, props: { gridCell: { column: 2, row: 1, columnSpan: 1, rowSpan: 2 } } });
    expect(parseDrawing(JSON.parse(JSON.stringify(d))).ok).toBe(true);
    const bad = JSON.parse(JSON.stringify(d));
    bad.nodes[s.f.id].layout.grid.columns = [];
    expect(parseDrawing(bad).ok).toBe(false);
  });

  test('a chat makes a grid from a count, and places or frees a cell', () => {
    const { doc, page } = fixture();
    const built = buildFromSpec(doc, page, { type: 'frame', name: 'G', layout: { direction: 'grid', columns: 3, gap: 12 }, children: [{ type: 'rect', name: 'r', cell: { column: 2, row: 2 } }] });
    const nodes = (built.ops[0] as { nodes: DrawNode[] }).nodes;
    const f = nodes[0] as FrameNode;
    expect(f.layout!.grid).toEqual({ columns: ['fill', 'fill', 'fill'], rows: ['hug'], columnGap: 12, rowGap: 12 });
    expect(nodes[1]!.gridCell).toEqual({ column: 2, row: 2, columnSpan: 1, rowSpan: 1 });
    const d = apply(doc, ...built.ops);
    expect('gridCell' in apply(d, { type: 'set', id: nodes[1]!.id, props: propsFromSpec(d, nodes[1]!.id, { cell: null }).props }).nodes[nodes[1]!.id]!).toBe(false);
  });
});
