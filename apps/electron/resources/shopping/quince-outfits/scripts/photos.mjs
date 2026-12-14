#!/usr/bin/env node
// Private product photos, for your own computer only.
//
//   npm run photos                 collect photo URLs for products that don't have one yet
//   npm run photos -- --refresh    collect them all again
//   npm run photos -- --only shoes only ids containing "shoes"
//   npm run photos -- --clear      delete the private file
//
// This saves photo *addresses* (not image files) to .private/photos.json, which
// is gitignored. `npm run dev` reads it, so your browser loads each photo
// straight from quince.com, the same as when you browse their site. The public
// GitHub Pages build never reads it: the file isn't in the repo, and the site
// ignores it whenever it builds on CI.
//
// Where the photos come from, best first:
//   1. the product's card on a department page (shows the right color)
//   2. the product page's og:image (sometimes the default color, not yours)
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readProducts, ROOT } from './lib/store.mjs';
import { BASE, fetchPage, throttle, readListing, readOgImage, productKey } from './lib/quince.mjs';

const FILE = join(ROOT, '.private/photos.json');
const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const arg = (f, d) => { const i = argv.indexOf(f); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const ONLY = arg('--only', '');
const DELAY = parseInt(arg('--delay', '700'), 10);

if (has('--clear')) { await rm(FILE, { force: true }); console.log('✓ Removed .private/photos.json. The site is back to illustrations.'); process.exit(0); }
if (process.env.CI) { console.error('✗ Private photos are for your own computer. Not running on CI.'); process.exit(1); }

const products = await readProducts();
const saved = existsSync(FILE) ? JSON.parse(await readFile(FILE, 'utf8')) : {};
const photos = has('--refresh') ? {} : { ...saved.photos };
const todo = [...products].filter(([id, p]) => !p.catLink && !p.image && (!ONLY || id.includes(ONLY)) && !photos[id]);
if (!todo.length) { console.log(`Nothing to do: ${Object.keys(photos).length} products already have a private photo. Use --refresh to collect again.`); process.exit(0); }
console.log(`Collecting photos for ${todo.length} product(s). Saved only to .private/photos.json on this computer.\n`);

// 1. Department pages: one request covers many products, in the right color.
const config = JSON.parse(await readFile(join(ROOT, 'scripts/sync.config.json'), 'utf8'));
const byKey = new Map();
for (const l of config.listings) {
  if (ONLY && !todo.some(([, p]) => p.url.includes(l.path.split('/')[1]) || l.path.includes(ONLY))) continue;
  const page = await fetchPage(BASE + l.path);
  if (page.status !== 200) { console.log(`  · ${l.path}: HTTP ${page.status || page.error}, skipped`); continue; }
  let n = 0;
  for (const it of readListing(page.html)) if (it.image) { byKey.set(it.key, it.image); n++; }
  console.log(`  · ${l.path}: ${n} card photos`);
  await new Promise((r) => setTimeout(r, DELAY));
}
let fromCards = 0;
for (const [id, p] of todo) { const img = byKey.get(productKey(p.url)); if (img) { photos[id] = img; fromCards++; } }

// 2. Product pages for whatever the cards didn't cover.
const rest = todo.filter(([id]) => !photos[id]);
let fromPages = 0;
if (rest.length) {
  await throttle(rest, async ([id, p]) => {
    const page = await fetchPage(p.url);
    const img = page.status === 200 ? readOgImage(page.html) : '';
    if (img) { photos[id] = img; fromPages++; }
  }, { concurrency: 2, delayMs: DELAY, onProgress: (n, t) => process.stdout.write(`\r  Reading product pages ${n}/${t}   `) });
  process.stdout.write('\n');
}

await mkdir(join(ROOT, '.private'), { recursive: true });
await writeFile(FILE, JSON.stringify({ note: 'Private: photo addresses for local viewing only. Gitignored; never deployed.', collected: new Date().toISOString().slice(0, 10), photos }, null, 2) + '\n');
const missing = todo.length - fromCards - fromPages;
console.log(`\n✓ ${fromCards} from department cards, ${fromPages} from product pages${missing ? `, ${missing} not found (they keep their illustration)` : ''}.`);
if (fromPages) console.log('  Photos from product pages can show the default color. Fix one by hand in .private/photos.json if it matters.');
console.log('  Run npm run dev to see them. The public site is unchanged.');
