import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { applyOps, make } from '@craft-agent/draw';
import { createDrawing, loadDrawing, saveDrawing } from '../storage.ts';
import { drawingThumbnail } from '../thumbnail.ts';

let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'drawing-thumbs-')); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

describe('drawing thumbnails', () => {
  test('an empty drawing has none, with the file version', () => {
    const made = createDrawing(root, 'Blank');
    expect(drawingThumbnail(root, made.slug)).toEqual({ version: made.version, svg: null });
  });

  test('a drawing with layers gets its first page as SVG, and a new version after a save', () => {
    const made = createDrawing(root, 'Card');
    const page = made.drawing.pages[0]!.id;
    const rect = make.rect(page, { x: 0, y: 0, width: 300, height: 200 });
    rect.fills = [{ type: 'solid', color: '#2f6b4f', opacity: 1 }];
    const doc = applyOps(made.drawing, [{ type: 'create', nodes: [rect], parent: page, index: 0 }]).doc;
    saveDrawing(root, made.slug, doc, made.version);
    const thumb = drawingThumbnail(root, made.slug);
    expect(thumb.version).toBe(loadDrawing(root, made.slug).version);
    expect(thumb.version).not.toBe(made.version);
    expect(thumb.svg).toStartWith('<svg');
    expect(thumb.svg).toContain('#2f6b4f');
  });
});
