// Outfit scoring and picking. Pure functions: the same code runs in the browser
// and in tests. Every piece is scored against the occasion, the weather, the
// palette and the pieces already chosen, then picked with weighted randomness
// from the top few so "Build" gives variety without bad combinations.
import { FAM_NAME, OCCASIONS, WEATHER, fitsWardrobe, label, type Outfit, type Product, type Slot } from './types';

export interface Ctx { g: 'm' | 'w'; o: string; w: 'w' | 'm' | 'c'; p: string; t: number }

export const ctxFrom = (s: { g: string; o: string; w: string; p: string }): Ctx => ({
  g: s.g === 'w' ? 'w' : 'm',
  o: s.o,
  w: (['w', 'm', 'c'].includes(s.w) ? s.w : 'm') as Ctx['w'],
  p: s.p,
  t: (OCCASIONS.find((x) => x[0] === s.o) || OCCASIONS[1])[2],
});

export const lum = (h: string) => {
  const n = parseInt((/^#[0-9a-f]{6}$/i.test(h) ? h : '#888888').slice(1), 16);
  return ((n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) / 255;
};
const pop = (f: string) => f !== 'n' && f !== 'e';

// Order matters: pants anchor the look, then tops, then outer layers, then feet.
export const BUILD_ORDER: Slot[] = ['pants', 'shirt', 'layer', 'jacket', 'shoes', 'socks', 'bag'];

export function score(i: Product, slot: Slot, o: Outfit, c: Ctx): number {
  let s = 0;
  const shoes = o.shoes || null;
  const target = slot === 'socks' && shoes ? shoes.f : c.t;
  const d = Math.abs(i.f - target);
  s -= d * 1.6;
  if (d > 2) s -= 5;

  if (c.p === 'n') { if (i.fam === 'e') s -= 1; else if (pop(i.fam)) s -= 6; }
  if (c.p === 'e') { if (i.fam === 'e') s += 1.6; else if (pop(i.fam)) s -= 4; }

  const others = Object.entries(o).filter(([k, x]) => x && k !== slot).map(([, x]) => x as Product);
  const fams = new Set(others.filter((x) => pop(x.fam)).map((x) => x.fam));
  if (c.p === 'c' && pop(i.fam)) s += fams.size ? -4 : 2.4;
  if (pop(i.fam) && fams.size && !fams.has(i.fam)) s -= 2.5; // a second color is a risk
  if (pop(i.fam) && fams.has(i.fam)) s -= 0.8;                // repeating it is heavy

  const vs = (a?: Product | null) => (a ? Math.abs(lum(i.hex) - lum(a.hex)) : null);
  if (slot === 'shirt' || slot === 'layer') { const v = vs(o.pants); if (v !== null) s += v > 0.22 ? 1.2 : v < 0.07 ? -1.5 : 0; }
  if (slot === 'pants') { const v = vs(o.layer || o.shirt); if (v !== null) s += v > 0.22 ? 1.2 : v < 0.07 ? -1.5 : 0; }
  if (slot === 'layer') { const v = vs(o.shirt); if (v !== null && v < 0.05) s -= 1; }
  if (slot === 'jacket') { const v = vs(o.layer || o.shirt); if (v !== null) s += v > 0.12 ? 0.8 : -0.6; }
  if (slot === 'shoes' && o.pants && o.pants.f >= 4 && i.f <= 1) s -= 3;
  if (slot === 'socks' && shoes) {
    // Dress shoes: sock follows the trouser so the leg reads as one line.
    if (shoes.f >= 4 && o.pants) s -= Math.abs(lum(i.hex) - lum(o.pants.hex)) * 5;
    // Casual shoes: sock follows the shoe.
    else s -= Math.abs(lum(i.hex) - lum(shoes.hex)) * 1.5;
  }
  if (slot === 'bag') {
    // Size follows the day: weekenders for travel, totes for work, small crossbodies for evenings.
    const big = /Weekender|Duffle/.test(i.name), tote = /Tote/.test(i.name), small = /Crossbody|Clutch/.test(i.name) && !tote;
    if (c.o === 'travel') s += big ? 4 : -1.5; else if (big) s -= 4;
    if (c.o === 'office' && tote) s += 1.5;
    if ((c.o === 'dinner' || c.o === 'weekend') && small) s += 1.2;
    // Leather goods read best when the bag echoes the shoes.
    if (shoes && /Leather|Nappa|Suede/.test(i.name) && i.fam === shoes.fam) s += 1 - Math.abs(lum(i.hex) - lum(shoes.hex));
  }
  if (c.o === 'travel' && /Stretch|Knit|Flowknit|Packable|Traveler/.test(i.name)) s += 1;
  if (c.o === 'lounge' && /Fleece|Jogger|Hoodie|Clog|Sweater Pants|Wide Leg Pants|Tee/.test(i.name)) s += 1;
  return s;
}

export function pool(all: Product[], slot: Slot, c: Ctx): Product[] {
  const inSlot = all.filter((p) => fitsWardrobe(p, c.g) && p.slot === slot && p.status === 'active');
  const fits = inSlot.filter((p) => p.sea.includes(c.w));
  return fits.length ? fits : inSlot;
}

export function ranked(all: Product[], slot: Slot, o: Outfit, c: Ctx): [Product, number][] {
  return pool(all, slot, c).map((p) => [p, score(p, slot, o, c)] as [Product, number]).sort((a, b) => b[1] - a[1]);
}

export function pick(all: Product[], slot: Slot, o: Outfit, c: Ctx, rnd = Math.random): Product | null {
  const top = ranked(all, slot, o, c).slice(0, 6);
  if (!top.length) return null;
  const ws = top.map(([, s]) => Math.exp((s - top[0][1]) / 1.1));
  let r = rnd() * ws.reduce((a, b) => a + b, 0);
  let k = 0;
  while (k < ws.length - 1 && (r -= ws[k]) > 0) k++;
  return top[k][0];
}

export function wants(slot: Slot, c: Ctx, rnd = Math.random): boolean {
  if (slot === 'jacket') return c.w !== 'w';
  if (slot === 'layer') return c.w === 'c' || (c.w === 'm' && rnd() < 0.45);
  if (slot === 'bag') return c.o !== 'lounge' && (c.o === 'travel' || rnd() < 0.75);
  return true;
}

/** Fill every slot that isn't in `keep`. Slots in `keep` (locked) are kept as given, null included. */
export function buildOutfit(all: Product[], c: Ctx, keep: Outfit, rnd = Math.random): Outfit {
  const o: Outfit = { ...keep };
  for (const s of BUILD_ORDER) {
    if (s in o) continue;
    if (s === 'socks') { o.socks = o.shoes && o.shoes.bare ? null : pick(all, 'socks', o, c, rnd); continue; }
    o[s] = wants(s, c, rnd) ? pick(all, s, o, c, rnd) : null;
  }
  return o;
}

export function rationale(o: Outfit, c: Ctx): string[] {
  const pcs = Object.values(o).filter(Boolean) as Product[];
  if (!pcs.length) return ['No pieces yet.'];
  const out: string[] = [];
  const gone = pcs.filter((p) => p.status !== 'active');
  if (gone.length) out.push(`${gone.length} piece${gone.length > 1 ? 's are' : ' is'} no longer available. Swap ${gone.length > 1 ? 'them' : 'it'} before you shop.`);
  const cols = [...new Set(pcs.filter((x) => pop(x.fam)).map((x) => FAM_NAME[x.fam]))];
  const top = o.layer || o.shirt;
  if (!cols.length) {
    const v = o.pants && top ? Math.abs(lum(top.hex) - lum(o.pants.hex)) : 0;
    out.push(pcs.some((x) => x.fam === 'e') ? 'Neutrals warmed up with earth tones, so nothing fights for attention.'
      : v > 0.25 && top && o.pants ? `All neutrals, with the ${top.color.toLowerCase()} against ${o.pants.color.toLowerCase()} pants doing the work.`
      : 'Tonal neutrals: a quiet, near-monochrome look.');
  } else if (cols.length === 1) out.push(`One color story (${cols[0]}), held in place by the neutrals around it.`);
  else out.push(`Two colors, ${cols[0]} and ${cols[1]}, kept apart by neutral pieces so they don't clash.`);
  if (o.shoes) {
    if (!o.socks && o.shoes.bare) out.push(`Bare ankle: the ${o.shoes.name.toLowerCase()} is made to go sockless.`);
    else if (o.socks && o.shoes.f >= 4) out.push('Dress socks keyed to the pants so the leg line runs unbroken into the shoe.');
    else if (o.socks) out.push('Casual socks pitched to the shoe, not the pants, which reads relaxed on purpose.');
  }
  out.push(`Built for ${label(OCCASIONS, c.o).toLowerCase()} in ${label(WEATHER, c.w).toLowerCase()} weather${o.jacket ? ', topped with ' + o.jacket.name.toLowerCase().replace(/^100% /, '') + '.' : '. No outer layer needed.'}`);
  return out;
}
