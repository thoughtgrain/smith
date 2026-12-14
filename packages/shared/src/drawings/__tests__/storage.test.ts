import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { applyOps, make } from '@craft-agent/draw';
import {
  addDrawingAsset,
  createDrawing,
  DrawingConflictError,
  DrawingError,
  duplicateDrawing,
  listDrawings,
  loadDrawing,
  readDrawingAsset,
  saveDrawing,
  trashDrawing,
} from '../storage.ts';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'drawings-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4a30000000049454e44ae426082', 'hex');

describe('drawings storage', () => {
  test('create, list, load', () => {
    const a = createDrawing(root, 'Checkout flow');
    const b = createDrawing(root, 'Checkout flow');
    expect(a.slug).toBe('checkout-flow');
    expect(b.slug).toBe('checkout-flow-2');
    expect(listDrawings(root).map(d => d.slug).sort()).toEqual(['checkout-flow', 'checkout-flow-2']);
    const loaded = loadDrawing(root, a.slug);
    expect(loaded.drawing).toEqual(a.drawing);
    expect(loaded.version).toBe(a.version);
  });

  test('save writes a valid drawing and returns the new version', () => {
    const { slug, drawing, version } = createDrawing(root, 'Card');
    const page = drawing.pages[0]!.id;
    const next = applyOps(drawing, [{ type: 'create', nodes: [make.rect(page)], parent: page, index: 0 }]).doc;
    const saved = saveDrawing(root, slug, next, version);
    expect(saved.version).not.toBe(version);
    expect(Object.keys(loadDrawing(root, slug).drawing.nodes)).toHaveLength(1);
  });

  test('a save against a changed file is refused, not overwritten', () => {
    const { slug, drawing, version } = createDrawing(root, 'Card');
    saveDrawing(root, slug, { ...drawing, name: 'From another window' }, version);
    expect(() => saveDrawing(root, slug, { ...drawing, name: 'Mine' }, version)).toThrow(DrawingConflictError);
    expect(loadDrawing(root, slug).drawing.name).toBe('From another window');
  });

  test('an invalid drawing is never written', () => {
    const { slug, drawing, version } = createDrawing(root, 'Card');
    expect(() => saveDrawing(root, slug, { ...drawing, pages: [] }, version)).toThrow(/invalid drawing/);
    expect(loadDrawing(root, slug).drawing.pages).toHaveLength(1);
  });

  test('a damaged file is refused with a reason, and left out of the list', () => {
    const { slug } = createDrawing(root, 'Card');
    writeFileSync(join(root, 'drawings', slug, 'drawing.json'), '{"format":"smith-drawing"');
    expect(() => loadDrawing(root, slug)).toThrow(/isn't valid JSON/);
    expect(listDrawings(root)).toEqual([]);
  });

  test('slugs and asset names cannot leave the drawings folder', () => {
    expect(() => loadDrawing(root, '../etc')).toThrow(DrawingError);
    const { slug } = createDrawing(root, 'Card');
    expect(() => readDrawingAsset(root, slug, '../drawing.json')).toThrow(/Not an asset/);
  });

  test('images are typed by their bytes and stored once', () => {
    const { slug } = createDrawing(root, 'Card');
    const name = addDrawingAsset(root, slug, PNG.toString('base64'));
    expect(name).toMatch(/^[0-9a-f]{16}\.png$/);
    expect(addDrawingAsset(root, slug, PNG.toString('base64'))).toBe(name);
    expect(readDrawingAsset(root, slug, name)).toStartWith('data:image/png;base64,');
    expect(() => addDrawingAsset(root, slug, Buffer.from('<svg onload="x()"/>').toString('base64'))).toThrow(/PNG, JPEG/);
  });

  test('duplicate copies the document and its images', () => {
    const { slug } = createDrawing(root, 'Card');
    const asset = addDrawingAsset(root, slug, PNG.toString('base64'));
    const copy = duplicateDrawing(root, slug);
    expect(copy.slug).toBe('card-copy');
    expect(copy.drawing.name).toBe('Card copy');
    expect(copy.drawing.id).not.toBe(loadDrawing(root, slug).drawing.id);
    expect(readDrawingAsset(root, copy.slug, asset)).toStartWith('data:image/png');
  });

  test('trash moves the folder aside instead of deleting it', () => {
    const { slug } = createDrawing(root, 'Card');
    trashDrawing(root, slug);
    expect(existsSync(join(root, 'drawings', slug))).toBe(false);
    expect(readdirSync(join(root, 'drawings', '.trash'))[0]).toStartWith('card-');
    expect(listDrawings(root)).toEqual([]);
  });
});
