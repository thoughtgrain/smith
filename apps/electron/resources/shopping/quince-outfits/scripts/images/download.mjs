#!/usr/bin/env node
// Download the generated product shots and link them to their products.
//
//   npm run images              download anything not downloaded yet
//   npm run images -- --force   download everything again
//   npm run images -- --unlink  remove every product's image link (back to illustrations)
//
// scripts/images/manifest.tsv lists one product id and one Figma asset id per
// line. Figma's asset links expire 7 days after the image is generated, so run
// this soon after a batch is made. The originals also stay in the Figma file
// "Outfit Builder product shots", where they can be exported by hand later.
//
// Each image is resized to 800px wide WebP (about 60 KB) and saved to
// public/images/products/<id>.webp, then the product file gets
// "image": "images/products/<id>.webp". Commit both to publish them.
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { readProducts, writeProduct, ROOT, today } from '../lib/store.mjs';

const MANIFEST = join(ROOT, 'scripts/images/manifest.tsv');
const OUT = join(ROOT, 'public/images/products');
const FORCE = process.argv.includes('--force');
const ASSET = (uuid) => `https://www.figma.com/api/mcp/asset/${uuid}.png`;

const products = await readProducts();

if (process.argv.includes('--unlink')) {
  let n = 0;
  for (const [id, p] of products) if (p.image?.startsWith('images/products/')) { delete p.image; p.updated = today(); await writeProduct(id, p); n++; }
  console.log(`✓ Removed the image link from ${n} product(s). Image files in public/images/products/ were left in place.`);
  process.exit(0);
}

const rows = (await readFile(MANIFEST, 'utf8')).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t'));
await mkdir(OUT, { recursive: true });

const results = { saved: 0, skipped: 0, expired: [], failed: [], unknown: [] };
const queue = [...rows];
async function worker() {
  for (let row; (row = queue.shift()); ) {
    const [id, uuid] = row;
    const p = products.get(id);
    if (!p) { results.unknown.push(id); continue; }
    const file = join(OUT, `${id}.webp`);
    const rel = `images/products/${id}.webp`;
    if (!FORCE && existsSync(file) && (await stat(file)).size > 1000) {
      if (p.image !== rel) { p.image = rel; await writeProduct(id, p); }
      results.skipped++; continue;
    }
    try {
      const res = await fetch(ASSET(uuid), { signal: AbortSignal.timeout(30000) });
      if (res.status === 403 || res.status === 404 || res.status === 410) { results.expired.push(id); continue; }
      if (!res.ok) { results.failed.push(`${id} (HTTP ${res.status})`); continue; }
      const buf = Buffer.from(await res.arrayBuffer());
      await sharp(buf).resize({ width: 800, withoutEnlargement: true }).webp({ quality: 80 }).toFile(file);
      p.image = rel; p.updated = today();
      await writeProduct(id, p);
      results.saved++;
      process.stdout.write(`\r  ${results.saved + results.skipped}/${rows.length}   `);
    } catch (err) {
      results.failed.push(`${id} (${err.name === 'TimeoutError' ? 'timed out' : err.message})`);
    }
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
process.stdout.write('\n');

console.log(`✓ ${results.saved} downloaded, ${results.skipped} already here.`);
if (results.expired.length) console.log(`! ${results.expired.length} link(s) expired or were refused. Export those from the Figma file "Outfit Builder product shots" as public/images/products/<id>.png and run: npm run catalog -- edit <id> --image images/products/<id>.png:\n  ${results.expired.join('\n  ')}`);
if (results.failed.length) console.log(`! ${results.failed.length} failed, try again:\n  ${results.failed.join('\n  ')}`);
if (results.unknown.length) console.log(`· ${results.unknown.length} manifest line(s) name products no longer in the catalog: ${results.unknown.join(', ')}`);
const missing = [...products].filter(([, p]) => !p.image).length;
console.log(`${products.size - missing} of ${products.size} products now have a photo; the rest use their illustration.`);
console.log('Next: git add public/images src/data/products && git commit -m "Add product photos"');
