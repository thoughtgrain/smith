// node --test scripts/test
// The fixtures are hand-written stand-ins for quince.com markup. When the real
// site changes, save a page with `npm run sync -- --save-html .sync-html`,
// drop it in scripts/test/fixtures/ and add a case here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readProduct, readListing, productKey } from '../lib/quince.mjs';
import { guessColor, guessSlot, guessFormality, guessBare, titleCase } from '../lib/guess.mjs';
import { validateProduct, productId, missingPieces } from '../lib/store.mjs';

const URL1 = 'https://www.quince.com/men/mongolian-cashmere-polo-sweater?color=true-navy&gender=men';
const page = (html, extra = {}) => ({ status: 200, finalUrl: URL1, html, ...extra });

test('reads the sale price, not the original', () => {
  const html = `<html><head><meta property="og:title" content="True Navy Mongolian Cashmere Polo Sweater | Quince"></head>
  <body><h1>Mongolian Cashmere Polo Sweater</h1><p>$99.90</p><p>You save 40%</p><p>Originally $168.00</p><button>Add to bag</button></body></html>`;
  const r = readProduct(page(html), URL1);
  assert.equal(r.state, 'ok');
  assert.equal(r.price, 99.9);
  assert.equal(r.title, 'True Navy Mongolian Cashmere Polo Sweater');
  assert.equal(r.soldOut, false);
});

test('skips a price labelled as the old one even when it comes first', () => {
  const html = `<h1>Cashmere Polo Sweater</h1><s>Originally $168.00</s> <b>$99.90</b>`;
  assert.equal(readProduct(page(html), URL1).price, 99.9);
});

test('falls back to embedded state when no price is visible', () => {
  const html = `<h1>Polo</h1><script>window.__s={"price":168,"salePrice":"99.90"}</script>`;
  const r = readProduct(page(html), URL1);
  assert.equal(r.state, 'ok');
  assert.equal(r.price, 99.9);
  assert.equal(r.priceFrom, 'embedded');
});

test('404 and redirects away count as gone', () => {
  assert.equal(readProduct({ status: 404, finalUrl: URL1, html: '' }, URL1).state, 'gone');
  assert.equal(readProduct(page('<p>$10</p>', { finalUrl: 'https://www.quince.com/men' }), URL1).state, 'gone');
});

test('a page with no price is unreadable, never a guess', () => {
  const r = readProduct(page('<h1>Something</h1><p>Loading…</p>'), URL1);
  assert.equal(r.state, 'unreadable');
});

test('flags sold out only when nothing can be added to the bag', () => {
  assert.equal(readProduct(page('<p>$50.00</p><p>Sold out</p>'), URL1).soldOut, true);
  assert.equal(readProduct(page('<p>$50.00</p><p>XL Sold out</p><button>Add to bag</button>'), URL1).soldOut, false);
});

test('listing links become one entry per product and color', () => {
  const html = `
    <a href="/men/protech-golf-pants?color=sand-dune&amp;gender=men"><img alt=""></a>
    <a href="/men/protech-golf-pants?color=sand-dune&amp;gender=men">Sand Dune ProTech Golf Pants</a>
    <a href="https://www.quince.com/men/protech-golf-pants?color=steel-grey&gender=men">Steel Grey ProTech Golf Pants</a>
    <a href="/men/collections/new">New</a>
    <a href="/beauty/serum?color=no-color">Serum</a>`;
  const items = readListing(html);
  assert.equal(items.length, 2);
  assert.equal(items[0].label, 'Sand Dune ProTech Golf Pants');
  assert.equal(items[0].color, 'sand-dune');
});

test('product keys ignore extra parameters and trailing slashes', () => {
  assert.equal(
    productKey('https://www.quince.com/men/performance-lounge-trouser/?color=Black&gender=men&mensBottomsFit=slim'),
    productKey('https://www.quince.com/men/performance-lounge-trouser?gender=men&color=black'),
  );
});

test('guesses', () => {
  assert.equal(guessColor('Heather Charcoal').hex, '#46474a');
  assert.equal(guessColor('Coulis Red').fam, 'r');
  assert.equal(guessColor('Mystery').matched, null);
  assert.equal(guessSlot('Italian Leather Penny Loafer', 'shirt'), 'shoes');
  assert.equal(guessSlot('Organic Herringbone Twill Shirt Jacket', 'shirt'), 'jacket');
  assert.equal(guessSlot('Brushed Chamois Overshirt', 'shirt'), 'layer');
  assert.equal(guessSlot('Mongolian Cashmere Crewneck Sweater', 'shirt'), 'layer');
  assert.equal(guessSlot('Stretch Wool Dress Pants, Slim', 'shirt'), 'pants');
  assert.equal(guessFormality('Everyday Fleece Joggers'), 1);
  assert.equal(guessFormality('Supima Cotton Herringbone Dress Shirt'), 5);
  assert.equal(guessBare('Italian Leather Handwoven Square Toe Ballet Flat', 'shoes'), true);
  assert.equal(titleCase('heather-charcoal'), 'Heather Charcoal');
});

test('validation and ids', () => {
  const p = { g: 'm', slot: 'shoes', color: 'White', name: 'Everyday Sneaker', hex: '#ffffff', price: 100, url: 'https://www.quince.com/x', f: 2, sea: 'wmc', fam: 'n', status: 'active' };
  assert.deepEqual(validateProduct(p), []);
  assert.ok(validateProduct({ ...p, url: 'https://example.com' }).length);
  assert.equal(productId(p), 'm-shoes-white-everyday-sneaker');
  const products = new Map([['a', { ...p, status: 'active' }], ['b', { ...p, status: 'unavailable' }]]);
  const miss = missingPieces({ ids: { shoes: 'a', pants: 'b', shirt: 'gone' } }, products);
  assert.deepEqual(miss.map((m) => m.slot).sort(), ['pants', 'shirt']);
});

test('picks the largest photo from srcset and skips placeholders', async () => {
  const { pickImage, readOgImage, readListing } = await import('../lib/quince.mjs');
  assert.equal(pickImage('<img src="data:image/gif;base64,x" data-srcset="https://cdn.q/a-400.jpg 400w, https://cdn.q/a-1200.jpg 1200w">'), 'https://cdn.q/a-1200.jpg');
  assert.equal(pickImage('<img src="/icons/heart.svg"><img data-src="https://cdn.q/b.jpg">'), 'https://cdn.q/b.jpg');
  assert.equal(readOgImage('<meta property="og:image" content="https://cdn.q/og.jpg">'), 'https://cdn.q/og.jpg');
  const items = readListing('<a href="/men/x?color=red"><img src="https://cdn.q/red.jpg"></a><a href="/men/x?color=red">Red X</a>');
  assert.equal(items[0].image, 'https://cdn.q/red.jpg');
  assert.equal(items[0].label, 'Red X');
});
