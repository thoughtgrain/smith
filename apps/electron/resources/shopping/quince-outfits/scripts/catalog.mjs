#!/usr/bin/env node
// Catalog CLI: npm run catalog -- <command> [args]
// Every change is a file edit under src/data/products/. Commit and push to deploy.
import {
  readProducts, writeProduct, deleteProduct, readLooks, missingPieces, validateProduct,
  productId, today, SLOTS, FAMS,
} from './lib/store.mjs';
import { guessColor, guessFormality, guessSeasons, guessBare } from './lib/guess.mjs';

const HELP = `Catalog commands (run with npm run catalog -- …):

  list [--g m|w] [--slot <slot>] [--status active|unavailable|draft] [--q text]
  show <id>
  add --g m|w|u --slot <slot> --color "Navy" --name "Product name" --url <quince url> --price 49.9
      [--hex "#1f2a44"] [--fam n|e|b|r|g] [--f 1-5] [--sea wmc] [--bare] [--draft]
      [--image https://… | images/file.jpg]   (a photo you have rights to; --no-image on edit removes it)
      (hex, fam, f, sea and bare are guessed from the names when left out)
  edit <id> [any add flag]      change fields; changing color/name/g/slot keeps the id
  stock <id> in|out             mark in stock or unavailable
  publish <id>…                 drafts → in stock (also: publish --all-drafts)
  remove <id>                   delete the product file (warns about looks that use it)

Slots: ${SLOTS.join(', ')}   Families: ${FAMS.join(', ')} (neutral, earth, blue, red, green)`;

function parseArgs(argv) {
  const pos = [], flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) flags[k] = true;
      else { flags[k] = next; i++; }
    } else pos.push(a);
  }
  return { pos, flags };
}

const fail = (msg) => { console.error(`✗ ${msg}`); process.exit(1); };
const ok = (msg) => console.log(`✓ ${msg}`);
const money = (n) => '$' + Number(n).toFixed(2).replace(/\.00$/, '');

function applyFlags(p, f) {
  for (const k of ['g', 'slot', 'color', 'name', 'url', 'hex', 'fam', 'sea', 'status', 'image']) if (typeof f[k] === 'string') p[k] = f[k].trim();
  if (f.price !== undefined) p.price = Math.round(parseFloat(f.price) * 100) / 100;
  if (f.f !== undefined) p.f = parseInt(f.f, 10);
  if (f.bare !== undefined) p.bare = f.bare === true || f.bare === 'true';
  if (f['no-bare']) p.bare = false;
  if (f['no-image']) delete p.image;
  return p;
}

async function lookUsers(id) {
  return (await readLooks()).filter((l) => Object.values(l.ids || {}).includes(id));
}

const { pos: [cmd, ...rest], flags } = parseArgs(process.argv.slice(2));
const products = await readProducts();
const need = (id) => { if (!id) fail('Give a product id. Find ids with: npm run catalog -- list'); const p = products.get(id); if (!p) fail(`No product with id ${id}`); return p; };

switch (cmd) {
  case 'list': {
    const q = typeof flags.q === 'string' ? flags.q.toLowerCase() : '';
    const rows = [...products].filter(([id, p]) =>
      (!flags.g || p.g === flags.g) && (!flags.slot || p.slot === flags.slot) && (!flags.status || p.status === flags.status) &&
      (!q || `${id} ${p.color} ${p.name}`.toLowerCase().includes(q)));
    for (const [id, p] of rows) console.log(`${p.status === 'active' ? ' ' : p.status === 'draft' ? 'D' : 'x'} ${id.padEnd(70)} ${money(p.price).padStart(8)}`);
    console.log(`\n${rows.length} of ${products.size} products  (x unavailable, D draft)`);
    break;
  }
  case 'show': {
    const id = rest[0]; const p = need(id);
    console.log(JSON.stringify(p, null, 2));
    const users = await lookUsers(id);
    if (users.length) console.log(`\nUsed by ${users.length} saved look(s): ${users.map((l) => l.name).join(', ')}`);
    break;
  }
  case 'add': {
    const p = applyFlags({}, flags);
    if (!p.color || !p.name || !p.g || !p.slot) fail('add needs --g, --slot, --color and --name (and --url, --price).\n\n' + HELP);
    const g = guessColor(p.color);
    p.hex ??= g.hex; p.fam ??= g.fam;
    p.f ??= guessFormality(p.name);
    p.sea ??= guessSeasons(p.name);
    p.bare ??= guessBare(p.name, p.slot);
    Object.assign(p, { catLink: false, status: flags.draft ? 'draft' : 'active', source: 'manual', lastSeen: '', updated: today() });
    const id = productId(p);
    if (products.has(id)) fail(`${id} already exists. Use: npm run catalog -- edit ${id} …`);
    const problems = validateProduct(p);
    if (problems.length) fail(problems.join('\n  '));
    await writeProduct(id, p);
    ok(`Added ${id}${g.matched || flags.hex ? '' : '  (no color match for the swatch: set --hex)'}`);
    break;
  }
  case 'edit': {
    const id = rest[0]; const p = { ...need(id) };
    applyFlags(p, flags);
    p.updated = today();
    await writeProduct(id, p);
    ok(`Updated ${id}`);
    break;
  }
  case 'stock': {
    const [id, state] = rest; const p = need(id);
    if (!['in', 'out'].includes(state)) fail('Use: stock <id> in   or   stock <id> out');
    p.status = state === 'in' ? 'active' : 'unavailable';
    p.updated = today();
    await writeProduct(id, p);
    ok(`${id} is now ${state === 'in' ? 'in stock' : 'unavailable'}`);
    if (state === 'out') {
      const users = await lookUsers(id);
      if (users.length) console.log(`  ${users.length} saved look(s) will be flagged: ${users.map((l) => l.name).join(', ')}`);
    }
    break;
  }
  case 'publish': {
    const ids = flags['all-drafts'] ? [...products].filter(([, p]) => p.status === 'draft').map(([id]) => id) : rest;
    if (!ids.length) fail('Give draft ids, or --all-drafts');
    for (const id of ids) {
      const p = need(id);
      if (p.status !== 'draft') { console.log(`- ${id} is not a draft, skipped`); continue; }
      p.status = 'active'; p.updated = today();
      await writeProduct(id, p);
      ok(`Published ${id}`);
    }
    break;
  }
  case 'remove': {
    const id = rest[0]; need(id);
    const users = await lookUsers(id);
    await deleteProduct(id);
    ok(`Removed ${id}`);
    if (users.length) console.log(`  ${users.length} saved look(s) used it and will be flagged: ${users.map((l) => l.name).join(', ')}\n  Tip: "stock ${id} out" keeps the record instead, so the looks still show what was there.`);
    break;
  }
  default:
    console.log(HELP);
    if (cmd && cmd !== 'help') process.exit(1);
}

// Keep the looks check honest after every change.
if (['stock', 'remove', 'edit'].includes(cmd)) {
  const after = await readProducts();
  const bad = (await readLooks()).filter((l) => missingPieces(l, after).length);
  if (bad.length) console.log(`\n${bad.length} saved look(s) now need a swap. Run npm run check for details.`);
}
