// Read and write the repo's data files. Every script goes through here so the
// file format and validation stay in one place. The rules mirror the zod
// schemas in src/content.config.ts; the Astro build is the final gate.
import { readdir, readFile, writeFile, unlink, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const PRODUCTS = join(ROOT, 'src/data/products');
export const LOOKS = join(ROOT, 'src/data/looks');
export const REPORT = join(ROOT, 'src/data/sync-report.json');

export const SLOTS = ['jacket', 'layer', 'shirt', 'pants', 'socks', 'shoes', 'bag'];
export const SLOT_NAME = { jacket: 'Outer layer', layer: 'Mid layer', shirt: 'Top', pants: 'Pants', socks: 'Socks', shoes: 'Shoes', bag: 'Bag' };
export const FAMS = ['n', 'e', 'b', 'r', 'g'];
export const STATUSES = ['active', 'unavailable', 'draft'];

export const slug = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/%/g, 'pct').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 110);
export const productId = (p) => `${p.g}-${p.slot}-${slug(`${p.color} ${p.name}`)}`;
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Field order for written files, so diffs stay readable.
const ORDER = ['g', 'slot', 'color', 'name', 'hex', 'price', 'url', 'image', 'f', 'sea', 'fam', 'bare', 'catLink', 'status', 'source', 'lastSeen', 'updated'];
const ordered = (p) => Object.fromEntries(ORDER.filter((k) => k in p).map((k) => [k, p[k]]));

/** Returns a list of problems; empty means valid. */
export function validateProduct(p) {
  const e = [];
  if (!['m', 'w', 'u'].includes(p.g)) e.push('g must be m, w or u (both)');
  if (!SLOTS.includes(p.slot)) e.push(`slot must be one of ${SLOTS.join(', ')}`);
  if (!p.color || typeof p.color !== 'string') e.push('color is required');
  if (!p.name || typeof p.name !== 'string') e.push('name is required');
  if (!/^#[0-9a-fA-F]{6}$/.test(p.hex || '')) e.push('hex must look like #a1b2c3');
  if (typeof p.price !== 'number' || !(p.price >= 0)) e.push('price must be a number ≥ 0');
  if (!/^https:\/\/(www\.)?quince\.com\//.test(p.url || '')) e.push('url must start with https://www.quince.com/');
  if (!Number.isInteger(p.f) || p.f < 1 || p.f > 5) e.push('f (dressiness) must be 1–5');
  if (!/^[wmc]{1,3}$/.test(p.sea || '')) e.push('sea uses the letters w, m, c');
  if (!FAMS.includes(p.fam)) e.push(`fam must be one of ${FAMS.join(', ')}`);
  if (!STATUSES.includes(p.status)) e.push(`status must be one of ${STATUSES.join(', ')}`);
  if (p.image !== undefined && !/^(https:\/\/|images\/)/.test(p.image)) e.push('image must be an https URL or a path under public/images/');
  return e;
}

export async function readProducts() {
  const files = (await readdir(PRODUCTS)).filter((f) => f.endsWith('.json')).sort();
  const out = new Map();
  for (const f of files) {
    const id = f.slice(0, -5);
    try { out.set(id, JSON.parse(await readFile(join(PRODUCTS, f), 'utf8'))); }
    catch (err) { throw new Error(`src/data/products/${f} is not valid JSON: ${err.message}`); }
  }
  return out;
}

export async function writeProduct(id, p) {
  const problems = validateProduct(p);
  if (problems.length) throw new Error(`${id}: ${problems.join('; ')}`);
  await writeFile(join(PRODUCTS, `${id}.json`), JSON.stringify(ordered(p), null, 2) + '\n');
}

export async function deleteProduct(id) {
  const f = join(PRODUCTS, `${id}.json`);
  if (!existsSync(f)) throw new Error(`No product with id ${id}`);
  await unlink(f);
}

export async function readLooks() {
  await mkdir(LOOKS, { recursive: true });
  const files = (await readdir(LOOKS)).filter((f) => f.endsWith('.json')).sort();
  const out = [];
  for (const f of files) {
    try { out.push({ id: f.slice(0, -5), ...JSON.parse(await readFile(join(LOOKS, f), 'utf8')) }); }
    catch (err) { throw new Error(`src/data/looks/${f} is not valid JSON: ${err.message}`); }
  }
  return out;
}

/** Slots of a look whose piece is missing from the catalog or not in stock. */
export function missingPieces(look, products) {
  const out = [];
  for (const s of SLOTS) {
    const id = look.ids?.[s];
    if (!id) continue;
    const p = products.get(id);
    if (!p || p.status !== 'active') out.push({ slot: s, id, product: p || null });
  }
  return out;
}

export async function readReport() {
  try { return JSON.parse(await readFile(REPORT, 'utf8')); } catch { return {}; }
}
export async function writeReport(r) {
  await writeFile(REPORT, JSON.stringify(r, null, 2) + '\n');
}
