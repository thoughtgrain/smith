/**
 * Draw's storage (docs/draw/plan.md): one folder per drawing in the workspace.
 *
 *   {workspace}/drawings/{slug}/drawing.json   the document (@craft-agent/draw's format)
 *   {workspace}/drawings/{slug}/assets/         images it uses, named by content hash
 *   {workspace}/drawings/.trash/                deleted drawings, recoverable by hand
 *
 * Every read goes through `parseDrawing`, so a damaged or hand-edited file is
 * refused with a reason instead of reaching the canvas half-valid. Every write
 * is validated the same way and written atomically. Saves carry the version
 * the editor loaded; a save against a file that changed since (another window,
 * a sync, a hand edit) is refused with `DrawingConflictError` instead of
 * overwriting it.
 */

import { createHash } from 'crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'fs';
import { join } from 'path';
import { applyOps, createDrawing as newDrawing, parseDrawing, reflow, syncVariables, type Drawing } from '@craft-agent/draw';
import { atomicWriteFileSync } from '../utils/files.ts';
import { generateUniqueSlug } from '../utils/slug.ts';
import type { DrawingChange, DrawingSummary, LoadedDrawing } from './types.ts';

export type { DrawingSummary, LoadedDrawing };

export const DRAWINGS_DIR = 'drawings';
const DRAWING_FILE = 'drawing.json';
const ASSETS_DIR = 'assets';
const TRASH_DIR = '.trash';

/** Folder names: what generateUniqueSlug makes */
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** Asset names: a sha256 prefix and a known image extension */
const ASSET = /^[0-9a-f]{16}\.(png|jpg|gif|webp)$/;

/** Largest image a drawing takes, in bytes (the RPC sends it base64, a third bigger) */
export const DRAWING_ASSET_MAX_BYTES = 20 * 1024 * 1024;
/** Largest drawing.json, in bytes */
export const DRAWING_FILE_MAX_BYTES = 50 * 1024 * 1024;

export class DrawingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DrawingError';
  }
}

export class DrawingConflictError extends DrawingError {
  constructor() {
    super('This drawing changed on disk since it was opened. Reload it to see the newer version.');
    this.name = 'DrawingConflictError';
  }
}

export function isDrawingSlug(slug: string): boolean {
  return SLUG.test(slug);
}

export function isDrawingAsset(name: string): boolean {
  return ASSET.test(name);
}

function drawingsRoot(workspaceRoot: string): string {
  return join(workspaceRoot, DRAWINGS_DIR);
}

function folderOf(workspaceRoot: string, slug: string): string {
  if (!isDrawingSlug(slug)) throw new DrawingError(`Not a drawing: ${slug}`);
  return join(drawingsRoot(workspaceRoot), slug);
}

function fileOf(workspaceRoot: string, slug: string): string {
  return join(folderOf(workspaceRoot, slug), DRAWING_FILE);
}

/** Changes whenever the file's bytes do; cheap enough for files up to the size limit */
function versionOf(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

function readText(workspaceRoot: string, slug: string): string {
  const path = fileOf(workspaceRoot, slug);
  if (!existsSync(path)) throw new DrawingError(`There's no drawing called ${slug}.`);
  if (statSync(path).size > DRAWING_FILE_MAX_BYTES) throw new DrawingError(`${slug} is larger than Draw opens (50 MB).`);
  return readFileSync(path, 'utf8');
}

function parseText(slug: string, text: string): Drawing {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new DrawingError(`${slug}/drawing.json isn't valid JSON.`);
  }
  const result = parseDrawing(json);
  if (!result.ok) throw new DrawingError(`${slug}/drawing.json can't be opened: ${result.errors[0]}`);
  return result.drawing;
}

function serialize(drawing: Drawing): string {
  return `${JSON.stringify(drawing, null, 1)}\n`;
}

/** Every drawing in the workspace, newest first. Unreadable ones are left out, not thrown. */
export function listDrawings(workspaceRoot: string): DrawingSummary[] {
  const root = drawingsRoot(workspaceRoot);
  if (!existsSync(root)) return [];
  const out: DrawingSummary[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !isDrawingSlug(entry.name)) continue;
    try {
      const text = readText(workspaceRoot, entry.name);
      const drawing = parseText(entry.name, text);
      out.push({
        slug: entry.name,
        name: drawing.name,
        pages: drawing.pages.length,
        layers: Object.keys(drawing.nodes).length,
        updatedAt: statSync(fileOf(workspaceRoot, entry.name)).mtime.toISOString(),
        ...(drawing.sessionId ? { sessionId: drawing.sessionId } : {}),
      });
    } catch {
      // A broken drawing shows up when it's opened, with its reason; the list stays usable.
    }
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function loadDrawing(workspaceRoot: string, slug: string): LoadedDrawing {
  const text = readText(workspaceRoot, slug);
  return { slug, drawing: parseText(slug, text), version: versionOf(text) };
}

function existingSlugs(workspaceRoot: string): Set<string> {
  const root = drawingsRoot(workspaceRoot);
  if (!existsSync(root)) return new Set();
  return new Set(readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name));
}

function writeNew(workspaceRoot: string, drawing: Drawing): LoadedDrawing {
  const slug = generateUniqueSlug(drawing.name, existingSlugs(workspaceRoot), 'drawing');
  const folder = folderOf(workspaceRoot, slug);
  mkdirSync(join(folder, ASSETS_DIR), { recursive: true });
  const text = serialize(drawing);
  atomicWriteFileSync(join(folder, DRAWING_FILE), text);
  return { slug, drawing, version: versionOf(text) };
}

/** `sessionId` names the chat that made it (a chat's draw_create); drawings made by hand have none. */
export function createDrawing(workspaceRoot: string, name: string, options: { sessionId?: string } = {}): LoadedDrawing {
  const clean = name.trim().slice(0, 200) || 'Untitled drawing';
  const drawing = newDrawing(clean);
  return writeNew(workspaceRoot, options.sessionId ? { ...drawing, sessionId: options.sessionId } : drawing);
}

/**
 * Saves the whole document. `expectedVersion` is the version this editor last
 * loaded or saved; a different version on disk means someone else wrote it.
 */
export function saveDrawing(workspaceRoot: string, slug: string, drawing: unknown, expectedVersion: string): LoadedDrawing {
  const current = readText(workspaceRoot, slug);
  if (versionOf(current) !== expectedVersion) throw new DrawingConflictError();
  const result = parseDrawing(drawing);
  if (!result.ok) throw new DrawingError(`Draw refused to save an invalid drawing: ${result.errors[0]}`);
  const text = serialize(result.drawing);
  if (text.length > DRAWING_FILE_MAX_BYTES) throw new DrawingError('This drawing is larger than Draw saves (50 MB).');
  atomicWriteFileSync(fileOf(workspaceRoot, slug), text);
  return { slug, drawing: result.drawing, version: versionOf(text) };
}

/** A copy with a new id and name, assets included */
export function duplicateDrawing(workspaceRoot: string, slug: string): LoadedDrawing {
  const { drawing } = loadDrawing(workspaceRoot, slug);
  // A copy is made by hand, so it doesn't keep the original's chat
  const { sessionId: _sessionId, ...rest } = drawing;
  const copy = writeNew(workspaceRoot, { ...rest, id: newDrawing('x').id, name: `${drawing.name} copy`.slice(0, 200) });
  const from = join(folderOf(workspaceRoot, slug), ASSETS_DIR);
  if (existsSync(from)) {
    for (const asset of readdirSync(from)) {
      if (isDrawingAsset(asset)) writeFileSync(join(folderOf(workspaceRoot, copy.slug), ASSETS_DIR, asset), readFileSync(join(from, asset)));
    }
  }
  return copy;
}

/**
 * Moves the drawing to `drawings/.trash/` (with the time, so names never
 * clash) rather than deleting it: a slip is recoverable from Finder.
 */
export function trashDrawing(workspaceRoot: string, slug: string): void {
  const folder = folderOf(workspaceRoot, slug);
  if (!existsSync(folder)) return;
  const trash = join(drawingsRoot(workspaceRoot), TRASH_DIR);
  mkdirSync(trash, { recursive: true });
  renameSync(folder, join(trash, `${slug}-${new Date().toISOString().replace(/[:.]/g, '-')}`));
}

const SIGNATURES: [string, (b: Buffer) => boolean][] = [
  ['png', b => b.length > 8 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a],
  ['jpg', b => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['gif', b => b.length > 6 && b.subarray(0, 6).toString('latin1').match(/^GIF8[79]a$/) !== null],
  ['webp', b => b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'],
];

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

/**
 * Stores an image in the drawing's assets and returns its name. The type comes
 * from the file's own bytes, not its name: PNG, JPEG, GIF and WebP only (SVG
 * can carry scripts, so it waits for an importer that converts it to paths).
 * The same image added twice is stored once.
 */
export function addDrawingAsset(workspaceRoot: string, slug: string, base64: string): string {
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length === 0) throw new DrawingError('That image is empty.');
  if (bytes.length > DRAWING_ASSET_MAX_BYTES) throw new DrawingError('That image is larger than Draw takes (20 MB).');
  const kind = SIGNATURES.find(([, test]) => test(bytes))?.[0];
  if (!kind) throw new DrawingError('Draw takes PNG, JPEG, GIF and WebP images.');
  const name = `${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}.${kind}`;
  const dir = join(folderOf(workspaceRoot, slug), ASSETS_DIR);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, name);
  if (!existsSync(path)) writeFileSync(path, bytes);
  return name;
}

/** An asset as a data URL, for the canvas and exports */
/** Size and mtime of the drawing file: changes whenever it's saved (a cache key for thumbnails) */
export function drawingFileStamp(workspaceRoot: string, slug: string): string {
  const path = fileOf(workspaceRoot, slug);
  if (!existsSync(path)) throw new DrawingError(`There's no drawing called ${slug}.`);
  const info = statSync(path);
  return `${info.size}:${info.mtimeMs}`;
}

/** An asset's size in bytes, or null when it's missing (names are checked like readDrawingAsset) */
export function drawingAssetBytes(workspaceRoot: string, slug: string, asset: string): number | null {
  if (!isDrawingAsset(asset)) throw new DrawingError(`Not an asset name: ${asset}`);
  const path = join(folderOf(workspaceRoot, slug), ASSETS_DIR, asset);
  return existsSync(path) ? statSync(path).size : null;
}

export function readDrawingAsset(workspaceRoot: string, slug: string, asset: string): string {
  if (!isDrawingAsset(asset)) throw new DrawingError(`Not an asset name: ${asset}`);
  const path = join(folderOf(workspaceRoot, slug), ASSETS_DIR, asset);
  if (!existsSync(path)) throw new DrawingError(`${asset} is missing from ${slug}/assets.`);
  const ext = asset.split('.').pop()!;
  return `data:${MIME[ext]};base64,${readFileSync(path).toString('base64')}`;
}

export type { DrawingChange } from './types.ts';

/**
 * Applies ops to the drawing on disk (then reflows auto layout around what they touched), checks the
 * result and saves it in one go. Throws when an op doesn't apply, so a chat hears why.
 */
export function applyDrawingOps(workspaceRoot: string, slug: string, ops: import('@craft-agent/draw').Op[], label: string): { drawing: Drawing; change: DrawingChange } {
  const loaded = loadDrawing(workspaceRoot, slug);
  const first = applyOps(loaded.drawing, ops);
  const touched = new Set<string>();
  for (const op of ops) {
    if (op.type === 'set' || op.type === 'move') touched.add(op.id);
    if (op.type === 'create') { op.nodes.forEach(n => touched.add(n.id)); touched.add(op.parent); }
    if (op.type === 'delete') { const parent = loaded.drawing.nodes[op.id]?.parent; if (parent) touched.add(parent); }
    if (op.type === 'move') touched.add(op.parent);
  }
  // Layers that arrived somewhere take that place's variable modes, before layout sees their sizes
  const arrived = ops.flatMap(op => (op.type === 'move' ? [op.id] : op.type === 'create' ? op.nodes.map(n => n.id) : []));
  const varSync = arrived.length ? syncVariables(first.doc, arrived) : [];
  const synced = varSync.length ? applyOps(first.doc, varSync).doc : first.doc;
  const flow = reflow(synced, touched);
  const after = flow.length ? applyOps(synced, flow).doc : synced;
  const saved = saveDrawing(workspaceRoot, slug, after, loaded.version);
  return { drawing: saved.drawing, change: { fromVersion: loaded.version, toVersion: saved.version, ops: [...ops, ...varSync, ...flow], label } };
}
