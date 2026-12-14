#!/usr/bin/env node
// Add products from a hand-collected list: node scripts/import-list.mjs <file> [--write]
// Lines: g | slot hint | color | name | price | url   (# starts a comment)
// Products already in the catalog are skipped. Swatch, family, dressiness and
// weather are guessed the same way the sync guesses them; review the dry run first.
import { readFile } from 'node:fs/promises';
import { readProducts, writeProduct, productId, today } from './lib/store.mjs';
import { guessColor, guessSlot, guessFormality, guessSeasons, guessBare } from './lib/guess.mjs';
import { productKey } from './lib/quince.mjs';

const [file] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const WRITE = process.argv.includes('--write');
if (!file) { console.error('Usage: node scripts/import-list.mjs <file> [--write]'); process.exit(1); }

// Swatches for color names the generic guesser doesn't know.
const HEX = {
  'hickory': ['#7a4a2a', 'e'], 'moonstone blue': ['#a9bccb', 'b'], 'mink': ['#8a7563', 'e'], 'taupe': ['#9a8a78', 'e'], 'black croco': ['#1b1b1b', 'n'],
  'taupe brown': ['#7d6a58', 'e'], 'garnet red': ['#6b1a24', 'r'], 'heathered mink taupe': ['#9b8b7c', 'e'], 'moss shadow green': ['#5e6449', 'g'],
  'lugano teal': ['#2f6a6e', 'b'], 'riviera navy': ['#24345a', 'n'], 'twilight blue marl': ['#55688a', 'b'], 'heathered mica teal': ['#4f7a7c', 'b'],
  'smoked charcoal': ['#3f3e3d', 'n'], 'mocha heather / heather charcoal rugby stripe': ['#7b6655', 'e'], 'tobacco brown': ['#6b4325', 'e'],
  'heather brown': ['#7a6352', 'e'], 'atlas navy': ['#22304d', 'n'], 'mocha heather': ['#7b6655', 'e'], 'chocolate plum brown': ['#4a3030', 'e'],
  'linen white': ['#efe9dc', 'n'], 'soft white': ['#f3f1ea', 'n'], 'olive twist': ['#6a6a45', 'g'], 'wine tasting red': ['#6e1f2c', 'r'],
  'horizon blue': ['#9fb8d6', 'b'], 'blue pinstripe': ['#c9d6e6', 'b'], 'dark olive': ['#4d4f35', 'g'], 'heather storm blue': ['#56677a', 'b'],
  'stratus blue': ['#9fb3c8', 'b'], 'classic black': ['#1a1a1b', 'n'], 'fondant pink': ['#e9b8c0', 'r'], 'brown beige stripe': ['#b49a7c', 'e'],
  'redwood brown': ['#6e3f2c', 'e'], 'storm blue': ['#4a5d70', 'b'], 'true navy': ['#1f2a46', 'n'], 'rich burgundy marl': ['#5c2330', 'r'],
  'moss': ['#5f6b45', 'g'], 'starry night navy': ['#1e2742', 'n'], 'speckled beige': ['#d4c6aa', 'e'], 'warm heather grey': ['#a09a92', 'n'],
  'bayberry olive': ['#6b6b46', 'g'], 'fernwood olive': ['#5d5c3c', 'g'], 'olive': ['#5d5c3c', 'g'], 'coulis red': ['#9e2b2b', 'r'],
  'deep brick red': ['#8a3326', 'r'], 'dark brown': ['#4a3022', 'e'], 'deep navy': ['#1f2a44', 'n'],
};

const products = await readProducts();
const known = new Set([...products.values()].map((p) => productKey(p.url)));
const lines = (await readFile(file, 'utf8')).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
let added = 0, skipped = 0;
for (const l of lines) {
  const [g, hint, color, name, price, url] = l.split('|').map((x) => x.trim());
  if (known.has(productKey(url))) { skipped++; continue; }
  const slot = guessSlot(name, hint) === 'shirt' && hint === 'layer' ? 'layer' : hint || guessSlot(name);
  const own = HEX[color.toLowerCase()];
  const gc = guessColor(color);
  const p = {
    g, slot, color, name, hex: own ? own[0] : gc.hex, price: Math.round(parseFloat(price) * 100) / 100, url,
    f: slot === 'bag' ? (/Weekender|Duffle/.test(name) ? 2 : /Tote/.test(name) ? 3 : 4) : guessFormality(name),
    sea: guessSeasons(name), fam: own ? own[1] : gc.fam, bare: guessBare(name, slot), catLink: false,
    status: 'active', source: 'import', lastSeen: '2026-12-13', updated: today(),
  };
  const id = productId(p);
  if (products.has(id)) { skipped++; continue; }
  console.log(`${WRITE ? '+' : '·'} ${id}  ${p.hex}${own || gc.matched ? '' : '  (no swatch match)'}  f${p.f} ${p.sea}`);
  if (WRITE) await writeProduct(id, p);
  products.set(id, p); known.add(productKey(url)); added++;
}
console.log(`\n${added} new, ${skipped} already in the catalog.${WRITE ? '' : ' Dry run; add --write to save.'}`);
