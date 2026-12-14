// Fetching and reading quince.com pages for the sync.
//
// Quince doesn't publish a product API, and its pages carry no JSON-LD or
// og:price tags, so this reads the HTML defensively: several ways to find the
// price, and a result of "unreadable" (never a guess) when none of them work.
// Every parser is a plain function over an HTML string, so it can be tested
// against saved pages (see scripts/sync.mjs --save-html and scripts/test).

export const BASE = 'https://www.quince.com/';
const UA = 'quince-outfits-sync/1.0 (personal catalog check; run by hand, low volume)';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Fetch a page. Resolves to { status, finalUrl, html } and never throws for
 * HTTP errors; network failures resolve with status 0.
 */
export async function fetchPage(url, { timeoutMs = 20000, retries = 1 } = {}) {
  for (let attempt = 0; ; attempt++) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { redirect: 'follow', signal: ctl.signal, headers: { 'user-agent': UA, accept: 'text/html' } });
      const html = res.ok ? await res.text() : '';
      clearTimeout(t);
      if ((res.status === 429 || res.status >= 500) && attempt < retries) { await sleep(3000 * (attempt + 1)); continue; }
      return { status: res.status, finalUrl: res.url || url, html };
    } catch (err) {
      clearTimeout(t);
      if (attempt < retries) { await sleep(2000); continue; }
      return { status: 0, finalUrl: url, html: '', error: err.name === 'AbortError' ? 'timed out' : err.message };
    }
  }
}

/** Run tasks with a small concurrency limit and a pause between starts. */
export async function throttle(items, fn, { concurrency = 2, delayMs = 600, onProgress } = {}) {
  const out = new Array(items.length);
  let next = 0, done = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
      onProgress?.(++done, items.length);
      await sleep(delayMs);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return out;
}

// ---------- HTML helpers ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };
export const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m);
export const textOf = (html) => decode(html
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' '))
  .replace(/\s+/g, ' ').trim();

function meta(html, prop) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, 'i');
  const tag = html.match(re)?.[0];
  return tag ? decode(tag.match(/content=["']([^"']*)["']/i)?.[1] || '') : '';
}

/** Product path + color: the key that ties a page to a catalog entry. */
export function productKey(url) {
  try {
    const u = new URL(url, BASE);
    const color = (u.searchParams.get('color') || '').toLowerCase();
    return `${u.pathname.replace(/\/+$/, '').toLowerCase()}|${color}`;
  } catch { return ''; }
}

const PRICE = /\$\s?(\d{1,4}(?:,\d{3})*(?:\.\d{2})?)/;
const toNum = (s) => Math.round(parseFloat(s.replace(/,/g, '')) * 100) / 100;

/**
 * Read a product page. Returns:
 *   { state: 'ok', title, price, priceFrom, soldOut }
 *   { state: 'gone', reason }        404/410, or redirected off the product
 *   { state: 'unreadable', reason }  page loaded but no price was found
 */
export function readProduct(page, requestedUrl) {
  if (page.status === 404 || page.status === 410) return { state: 'gone', reason: `HTTP ${page.status}` };
  if (page.status !== 200) return { state: 'unreadable', reason: page.error || `HTTP ${page.status}` };

  const want = new URL(requestedUrl, BASE).pathname.replace(/\/+$/, '');
  const got = new URL(page.finalUrl, BASE).pathname.replace(/\/+$/, '');
  if (got !== want && !got.startsWith(want)) return { state: 'gone', reason: `redirected to ${got || '/'}` };

  const html = page.html;
  const title = (meta(html, 'og:title') || decode(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || ''))
    .replace(/\s*[|–-]\s*Quince\s*$/i, '').trim();
  const text = textOf(html);
  if (/page (?:not|cannot be) found|no longer available|this product is unavailable/i.test(text) && !PRICE.test(text))
    return { state: 'gone', reason: 'page says the product is unavailable' };

  // 1) Embedded state, e.g. "price":99.9 or "salePrice":"99.90". Take the lowest
  //    of the first few, since the original price usually sits beside the sale one.
  const embedded = [...html.matchAll(/"(?:salePrice|price|finalPrice|currentPrice)"\s*:\s*"?(\d{1,4}(?:\.\d{1,2})?)"?/g)]
    .slice(0, 6).map((m) => toNum(m[1])).filter((n) => n > 0);
  // 2) Visible text: the first $ amount that isn't labelled as the old price.
  let visible = null;
  const head = title ? text.slice(Math.max(0, text.indexOf(title.split(' ').slice(-3).join(' ')))) : text;
  let lastEnd = 0;
  for (const m of head.matchAll(new RegExp(PRICE.source, 'g'))) {
    // Only the words between the previous price and this one label it.
    const before = head.slice(Math.max(lastEnd, m.index - 24), m.index).toLowerCase();
    lastEnd = m.index + m[0].length;
    if (/original|\bwas\b|compare|regular|save/.test(before)) continue;
    visible = toNum(m[1]);
    break;
  }
  const price = visible ?? (embedded.length ? Math.min(...embedded) : null);
  if (price == null) return { state: 'unreadable', reason: 'no price found', title };

  const addable = /add to (bag|cart)/i.test(text);
  const soldOut = !addable && /sold out/i.test(text);
  return { state: 'ok', title, price, priceFrom: visible != null ? 'text' : 'embedded', soldOut };
}

/** The best photo URL inside a chunk of HTML: srcset (largest), data-src, then src. */
export function pickImage(html) {
  for (const tag of html.match(/<(?:img|source)\b[^>]*>/gi) || []) {
    const attr = (n) => decode(tag.match(new RegExp(`\\s${n}=["']([^"']+)["']`, 'i'))?.[1] || '');
    const cands = [];
    const srcset = attr('srcset') || attr('data-srcset');
    if (srcset) {
      const parts = srcset.split(',').map((x) => x.trim().split(/\s+/)).filter((x) => x[0]);
      parts.sort((a, b) => (parseFloat(b[1]) || 0) - (parseFloat(a[1]) || 0));
      if (parts[0]) cands.push(parts[0][0]);
    }
    cands.push(attr('data-src'), attr('src'));
    for (const c of cands) {
      if (!c || /^data:|\.svg(\?|$)|placeholder|spacer|blank\.gif/i.test(c)) continue;
      try { const u = new URL(c, BASE); if (u.protocol === 'https:') return u.href; } catch { /* skip */ }
    }
  }
  return '';
}

/** og:image of a product page, if it has one. */
export const readOgImage = (html) => {
  const u = meta(html, 'og:image');
  try { return u && new URL(u, BASE).protocol === 'https:' ? new URL(u, BASE).href : ''; } catch { return ''; }
};

/**
 * Read a listing (department) page into product links.
 * Returns [{ url, key, path, color, label, image }], one per product + color.
 * `image` is the color-specific card photo when the card has one.
 */
export function readListing(html) {
  const out = new Map();
  const re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const m of html.matchAll(re)) {
    const href = decode(m[1]);
    if (!/^(?:https:\/\/www\.quince\.com)?\/(?:men|mens|women|womens|unisex)\/[^?#]+\?[^#]*\bcolor=/i.test(href)) continue;
    const url = new URL(href, BASE);
    const key = productKey(url.href);
    const label = textOf(m[2]) || decode(m[0].match(/aria-label=["']([^"']+)["']/i)?.[1] || '');
    const image = pickImage(m[2]);
    const prev = out.get(key);
    // The same product appears in image and title links; keep the words from one and the photo from the other.
    if (!prev) out.set(key, { url: url.href, key, path: url.pathname, color: url.searchParams.get('color') || '', label, image });
    else { if (!prev.label && label) prev.label = label; if (!prev.image && image) prev.image = image; }
  }
  return [...out.values()];
}
