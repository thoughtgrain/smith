#!/usr/bin/env node
// Runs before every build (npm run build) and in the deploy workflow.
// 1. Catches product files that would fail the Astro schema, with friendlier messages.
// 2. Lists saved looks that point at unavailable or removed products.
// Broken looks are a warning by default, since the site shows them flagged.
// Pass --strict to fail the deploy instead.
import { readProducts, readLooks, missingPieces, validateProduct, productId, SLOT_NAME } from './lib/store.mjs';

const strict = process.argv.includes('--strict');
const products = await readProducts();
let errors = 0;

for (const [id, p] of products) {
  const problems = validateProduct(p);
  if (problems.length) { errors++; console.error(`✗ src/data/products/${id}.json\n    ${problems.join('\n    ')}`); }
  else if (p.catLink !== true && productId(p) !== id) {
    // Not an error: ids are stable on purpose when names change.
    if (process.argv.includes('--verbose')) console.log(`· ${id} would be named ${productId(p)} if created today`);
  }
}

const looks = await readLooks();
const bad = [];
for (const l of looks) {
  const miss = missingPieces(l, products);
  if (miss.length) bad.push([l, miss]);
}

const active = [...products.values()].filter((p) => p.status === 'active').length;
const drafts = [...products.values()].filter((p) => p.status === 'draft').length;
console.log(`Catalog: ${products.size} products, ${active} in stock, ${drafts} draft${drafts === 1 ? '' : 's'}. Looks: ${looks.length} shared.`);

if (bad.length) {
  const mark = process.env.GITHUB_ACTIONS ? '::warning::' : '! ';
  for (const [l, miss] of bad) {
    console.log(`${mark}Look "${l.name}" (src/data/looks/${l.id}.json) needs a swap: ` +
      miss.map((m) => `${SLOT_NAME[m.slot]} ${m.product ? `${m.product.color} ${m.product.name} is ${m.product.status}` : `${m.id} was removed`}`).join('; '));
  }
  console.log(`${bad.length} look(s) need a swap. Open Saved looks on the site and use "Fix with replacements".`);
}

if (errors) { console.error(`\n${errors} product file(s) have problems. Fix them before deploying.`); process.exit(1); }
if (strict && bad.length) process.exit(1);
