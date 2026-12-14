#!/usr/bin/env node
// Compare the catalog with quince.com. Dry run by default: prints what would
// change and writes nothing. Add --write to apply.
//
//   npm run sync                          check everything, change nothing
//   npm run sync -- --write               apply the changes
//   npm run sync -- --only shoes          only ids/listings containing "shoes"
//   npm run sync -- --skip-new            don't look for new products
//   npm run sync -- --skip-existing       only look for new products
//   npm run sync -- --max-new 20          cap new drafts per run (default 40)
//   npm run sync -- --save-html .sync-html  keep fetched pages to debug the parser
//
// What --write does:
//   price differs on the product page     → price updated
//   page 404s or redirects away           → status "unavailable"
//   unavailable item has a live page again → status "active"
//   new product + color on a listing      → added with status "draft" (guessed swatch,
//                                           family and dressiness; review before publishing)
//   page loads but price can't be read    → left alone, listed as unreadable
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readProducts, writeProduct, readLooks, missingPieces, writeReport, productId, today, ROOT } from './lib/store.mjs';
import { BASE, fetchPage, throttle, readProduct, readListing, productKey } from './lib/quince.mjs';
import { guessColor, guessSlot, guessFormality, guessSeasons, guessBare, titleCase } from './lib/guess.mjs';

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const arg = (f, d) => { const i = argv.indexOf(f); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const WRITE = has('--write');
const ONLY = arg('--only', '');
const MAX_NEW = parseInt(arg('--max-new', '40'), 10);
const SAVE = arg('--save-html', '');
const DELAY = parseInt(arg('--delay', '700'), 10);

const config = JSON.parse(await readFile(join(ROOT, 'scripts/sync.config.json'), 'utf8'));
const products = await readProducts();
const looksBefore = await readLooks();
const day = today();
const progress = (label) => (n, total) => process.stdout.write(`\r${label} ${n}/${total}   `);
const save = async (name, html) => { if (SAVE && html) { await mkdir(SAVE, { recursive: true }); await writeFile(join(SAVE, name.replace(/[^a-z0-9.-]+/gi, '_') + '.html'), html); } };

const changes = { price: [], gone: [], back: [], unreadable: [], soldOutHint: [], added: [], skipped: [] };
const updated = new Map(); // id -> new product body

console.log(`Quince sync ${WRITE ? '(writing changes)' : '(dry run: add --write to apply)'}\n`);

// ---------- 1. existing products ----------
if (!has('--skip-existing')) {
  const targets = [...products].filter(([id, p]) => !p.catLink && (!ONLY || id.includes(ONLY)));
  const skippedSocks = [...products].filter(([, p]) => p.catLink).length;
  const results = await throttle(targets, async ([id, p]) => {
    const page = await fetchPage(p.url);
    await save(id, page.html);
    return [id, p, readProduct(page, p.url)];
  }, { concurrency: 2, delayMs: DELAY, onProgress: progress('Checking product pages') });
  process.stdout.write('\n');

  for (const [id, p, r] of results) {
    const next = { ...p };
    if (r.state === 'gone') {
      if (p.status === 'active') { next.status = 'unavailable'; changes.gone.push([id, p, r.reason]); }
    } else if (r.state === 'unreadable') {
      changes.unreadable.push([id, p, r.reason]);
      continue;
    } else {
      next.lastSeen = day;
      if (p.status === 'unavailable') { next.status = 'active'; changes.back.push([id, p]); }
      if (Math.abs(r.price - p.price) >= 0.01) { changes.price.push([id, p, p.price, r.price]); next.price = r.price; }
      if (r.soldOut) changes.soldOutHint.push([id, p]);
    }
    if (JSON.stringify(next) !== JSON.stringify(p)) { next.updated = day; updated.set(id, next); }
  }
  if (skippedSocks) console.log(`(${skippedSocks} socks skipped: Quince doesn't link them individually, so check those by hand.)`);
}

// ---------- 2. new products from listings ----------
if (!has('--skip-new')) {
  const known = new Set([...products.values()].map((p) => productKey(p.url)));
  const listings = config.listings.filter((l) => !ONLY || l.path.includes(ONLY));
  const found = [];
  for (const l of listings) {
    const page = await fetchPage(BASE + l.path);
    await save('listing-' + l.path, page.html);
    if (page.status !== 200) { console.log(`! Listing ${l.path}: HTTP ${page.status || page.error}${l.verified ? '' : ' (unverified path, update scripts/sync.config.json)'}`); continue; }
    const items = readListing(page.html);
    if (!items.length) console.log(`! Listing ${l.path}: no product links found. The page layout may have changed; run with --save-html to inspect.`);
    for (const it of items) if (!known.has(it.key)) { known.add(it.key); found.push({ ...it, listing: l }); }
  }
  const skip = new RegExp(`\\b(?:${config.skipNames.join('|')})s?\\b`, 'i');
  const candidates = found.slice(0, MAX_NEW);
  if (found.length > MAX_NEW) console.log(`(${found.length} new links found; reading the first ${MAX_NEW}. Raise --max-new for more.)`);

  const read = await throttle(candidates, async (c) => {
    const page = await fetchPage(c.url);
    await save('new-' + c.path + '-' + c.color, page.html);
    return [c, readProduct(page, c.url)];
  }, { concurrency: 2, delayMs: DELAY, onProgress: progress('Reading new products') });
  if (candidates.length) process.stdout.write('\n');

  for (const [c, r] of read) {
    if (r.state !== 'ok') { changes.skipped.push([c.url, r.reason || r.state]); continue; }
    const color = titleCase(c.color);
    // Titles read "<Color> <Product name>"; strip the color to get the product name.
    let name = (r.title || c.label || '').trim();
    if (name.toLowerCase().startsWith(color.toLowerCase() + ' ')) name = name.slice(color.length + 1);
    if (!name) { changes.skipped.push([c.url, 'no product name']); continue; }
    if (skip.test(name)) { changes.skipped.push([c.url, `not clothing for the builder (${name})`]); continue; }
    const slot = guessSlot(name, c.listing.slot);
    if (!slot) { changes.skipped.push([c.url, `couldn't place "${name}" in a slot`]); continue; }
    const g = c.listing.g;
    const guess = guessColor(color);
    const p = {
      g, slot, color, name, hex: guess.hex, price: r.price, url: c.url, f: guessFormality(name), sea: guessSeasons(name), fam: guess.fam,
      bare: guessBare(name, slot), catLink: false, status: 'draft', source: 'sync', lastSeen: day, updated: day,
    };
    const id = productId(p);
    if (products.has(id) || updated.has(id)) continue;
    updated.set(id, p);
    changes.added.push([id, p]);
  }
}

// ---------- report ----------
const money = (n) => '$' + Number(n).toFixed(2).replace(/\.00$/, '');
const section = (title, rows, fmt) => { if (rows.length) { console.log(`\n${title} (${rows.length})`); for (const r of rows) console.log('  ' + fmt(r)); } };
section('Price changes', changes.price, ([id, , a, b]) => `${id}: ${money(a)} → ${money(b)}`);
section('No longer on quince.com → unavailable', changes.gone, ([id, , why]) => `${id} (${why})`);
section('Back on quince.com → in stock', changes.back, ([id]) => id);
section('New drafts', changes.added, ([id, p]) => `${id}  ${money(p.price)}  swatch ${p.hex}${guessColor(p.color).matched ? '' : ' (guess: no color match)'}`);
section('Shows "sold out" with no add-to-bag (left in stock; check by hand)', changes.soldOutHint, ([id]) => id);
section("Couldn't read (left unchanged)", changes.unreadable, ([id, , why]) => `${id}: ${why}`);
section('New links skipped', changes.skipped, ([u, why]) => `${u}: ${why}`);

// Looks that would break
const after = new Map(products);
for (const [id, p] of updated) after.set(id, p);
const newlyBroken = looksBefore.filter((l) => missingPieces(l, after).length && !missingPieces(l, products).length);
if (newlyBroken.length) console.log(`\n${newlyBroken.length} saved look(s) will need a swap: ${newlyBroken.map((l) => l.name).join(', ')}`);

const checked = has('--skip-existing') ? 0 : [...products.values()].filter((p) => !p.catLink).length;
const summary = {
  lastRun: day, checked, priceChanges: changes.price.length, flagged: changes.gone.length, restocked: changes.back.length,
  added: changes.added.length, unreadable: changes.unreadable.length,
  note: changes.unreadable.length > checked / 2 && checked
    ? 'Most product pages could not be read, so nothing was marked unavailable on price grounds. The page layout may have changed.'
    : '',
};
console.log(`\nSummary: ${summary.priceChanges} price changes, ${summary.flagged} unavailable, ${summary.restocked} back in stock, ${summary.added} new drafts, ${summary.unreadable} unreadable.`);

if (!WRITE) { console.log('\nDry run: nothing written. Run npm run sync -- --write to apply.'); process.exit(0); }

// Safety valve: if most pages vanished at once, it's far more likely the site
// blocked us or changed than that Quince dropped half its catalog.
if (changes.gone.length > Math.max(10, checked * 0.4) && !has('--force')) {
  console.error(`\n✗ ${changes.gone.length} of ${checked} products look gone. That smells like a block or a site change, so nothing was written. Re-run with --force if it's real.`);
  process.exit(1);
}
for (const [id, p] of updated) await writeProduct(id, p);
await writeReport(summary);
console.log(`\n✓ Wrote ${updated.size} product file(s) and src/data/sync-report.json. Review with git diff, then commit.`);
