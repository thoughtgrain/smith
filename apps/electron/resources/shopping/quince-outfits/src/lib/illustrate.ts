// Original product illustrations, drawn from each product's data.
//
// Every product gets a studio-style image: the garment laid flat (tops,
// pants, socks) or in profile (shoes) on a warm stone backdrop with a soft
// shadow. The shape comes from keywords in the name (polo, hoodie, chino,
// loafer, …), the color from the swatch hex, and the fabric texture (knit
// rib, denim twill, corduroy wale, linen slub, plaid, quilting, …) from the
// name and color words. Nothing is copied from Quince's photography.
import type { Product } from './types';

const W = 400, H = 480;

// ---------- color helpers ----------
const hexOk = (h: string) => (/^#[0-9a-f]{6}$/i.test(h) ? h : '#888888');
const rgb = (h: string) => { const n = parseInt(hexOk(h).slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const toHex = (c: number[]) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
/** amt > 0 lightens toward white, amt < 0 darkens toward black */
export const shade = (h: string, amt: number) => toHex(rgb(h).map((v) => (amt >= 0 ? v + (255 - v) * amt : v * (1 + amt))));
const lum = (h: string) => { const [r, g, b] = rgb(h); return (r * 0.299 + g * 0.587 + b * 0.114) / 255; };
const mirrorX = (d: string) => d.replace(/(-?\d+(?:\.\d+)?)[ ,](-?\d+(?:\.\d+)?)/g, (_m, x, y) => `${(W - +x).toFixed(1).replace(/\.0$/, '')} ${y}`);

interface Ink { base: string; line: string; detail: string; hi: string; lo: string; dark: boolean }
function ink(hex: string): Ink {
  const base = hexOk(hex);
  const dark = lum(base) < 0.28;
  return {
    base,
    dark,
    line: dark ? shade(base, -0.5) : shade(base, -0.32),
    detail: dark ? shade(base, 0.2) : shade(base, -0.2),
    hi: shade(base, 0.25),
    lo: shade(base, -0.25),
  };
}

// ---------- fabric ----------
type Fabric = 'plain' | 'rib' | 'cable' | 'denim' | 'cord' | 'linen' | 'herring' | 'plaid' | 'stripe' | 'quilt' | 'fur' | 'heather' | 'leather' | 'puffer';
function fabricOf(p: Product): Fabric {
  const n = p.name.toLowerCase(), c = p.color.toLowerCase();
  if (/plaid|check|minigrid/.test(c) || /plaid|flannel/.test(n)) return 'plaid';
  if (/stripe/.test(c)) return 'stripe';
  if (/cable/.test(n)) return 'cable';
  if (/jean|denim/.test(n) || /wash/.test(c)) return 'denim';
  if (/corduroy/.test(n)) return 'cord';
  if (/linen/.test(n)) return 'linen';
  if (/herringbone/.test(n)) return 'herring';
  if (/quilted/.test(n)) return 'quilt';
  if (/puffer|down .*parka|down hooded/.test(n)) return 'puffer';
  if (/faux fur|shearling/.test(n)) return 'fur';
  if (/leather|suede|calfskin|deerskin|nubuck/.test(n)) return 'leather';
  if (/ribbed|rib/.test(n)) return 'rib';
  if (/heather|melange|speckled|marl/.test(c)) return 'heather';
  return 'plain';
}

function patternDefs(f: Fabric, k: Ink, color: string): string {
  const d = k.detail;
  const stripeColor = /navy/i.test(color) ? '#26304b' : /grey|gray/i.test(color) ? '#8e8e8c' : /blue|chambray|mariner/i.test(color) ? '#5f7ea6' : d;
  switch (f) {
    case 'rib': return `<pattern id="tx" width="6" height="10" patternUnits="userSpaceOnUse"><path d="M3 0V10" stroke="${d}" stroke-opacity=".28" stroke-width="1.4"/></pattern>`;
    case 'cable': return `<pattern id="tx" width="44" height="40" patternUnits="userSpaceOnUse"><path d="M8 0C8 10 22 10 22 20S8 30 8 40M22 0C22 10 8 10 8 20S22 30 22 40" fill="none" stroke="${d}" stroke-opacity=".38" stroke-width="2.4"/><path d="M34 0V40" stroke="${d}" stroke-opacity=".25" stroke-width="1.4"/></pattern>`;
    case 'denim': return `<pattern id="tx" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)"><path d="M0 2.5H5" stroke="#fff" stroke-opacity=".13" stroke-width="1.4"/></pattern>`;
    case 'cord': return `<pattern id="tx" width="7" height="10" patternUnits="userSpaceOnUse"><path d="M2 0V10" stroke="${k.lo}" stroke-opacity=".45" stroke-width="2.2"/><path d="M5 0V10" stroke="${k.hi}" stroke-opacity=".3" stroke-width="1"/></pattern>`;
    case 'linen': return `<pattern id="tx" width="70" height="26" patternUnits="userSpaceOnUse"><path d="M0 4H38M46 4H70M0 12H12M20 12H62M0 20H30M36 20H52M58 20H70" stroke="${d}" stroke-opacity=".22" stroke-width="1.2"/><path d="M14 0V26M48 0V26" stroke="${d}" stroke-opacity=".08"/></pattern>`;
    case 'herring': return `<pattern id="tx" width="12" height="12" patternUnits="userSpaceOnUse"><path d="M0 0L6 6L0 12M6 0L12 6L6 12" fill="none" stroke="${d}" stroke-opacity=".3" stroke-width="1.2"/></pattern>`;
    case 'plaid': return `<pattern id="tx" width="46" height="46" patternUnits="userSpaceOnUse"><rect x="16" width="14" height="46" fill="${k.lo}" fill-opacity=".38"/><rect y="16" width="46" height="14" fill="${k.lo}" fill-opacity=".38"/><path d="M38 0V46M0 38H46" stroke="${k.hi}" stroke-opacity=".5" stroke-width="2"/><path d="M6 0V46M0 6H46" stroke="${k.lo}" stroke-opacity=".5"/></pattern>`;
    case 'stripe': return `<pattern id="tx" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M3 0V10" stroke="${stripeColor}" stroke-opacity=".55" stroke-width="2.2"/></pattern>`;
    case 'quilt': return `<pattern id="tx" width="34" height="34" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0H34M0 0V34" stroke="${k.lo}" stroke-opacity=".5" stroke-width="1.6" stroke-dasharray="3 2"/></pattern>`;
    case 'puffer': return `<pattern id="tx" width="400" height="46" patternUnits="userSpaceOnUse"><rect width="400" height="46" fill="url(#puff)"/><path d="M0 45.5H400" stroke="${k.lo}" stroke-opacity=".7" stroke-width="2"/></pattern><linearGradient id="puff" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".1"/><stop offset=".35" stop-color="#fff" stop-opacity=".14"/><stop offset="1" stop-color="#000" stop-opacity=".18"/></linearGradient>`;
    case 'fur': return `<pattern id="tx" width="16" height="16" patternUnits="userSpaceOnUse"><path d="M2 6q3-4 6 0M9 13q3-4 6 0" fill="none" stroke="${k.hi}" stroke-opacity=".6" stroke-width="1.6" stroke-linecap="round"/><path d="M5 12q3-3 5 0" fill="none" stroke="${k.lo}" stroke-opacity=".35" stroke-width="1.2" stroke-linecap="round"/></pattern>`;
    case 'heather': return `<pattern id="tx" width="14" height="14" patternUnits="userSpaceOnUse"><circle cx="2" cy="3" r=".9" fill="${k.hi}" fill-opacity=".55"/><circle cx="9" cy="1" r=".8" fill="${k.lo}" fill-opacity=".45"/><circle cx="6" cy="9" r=".9" fill="${k.hi}" fill-opacity=".5"/><circle cx="12" cy="11" r=".8" fill="${k.lo}" fill-opacity=".45"/><circle cx="3" cy="12" r=".7" fill="${k.lo}" fill-opacity=".35"/></pattern>`;
    case 'leather': return '';
    default: return '';
  }
}

// ---------- shared drawing ----------
const commonDefs = `
  <linearGradient id="vol" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#000" stop-opacity=".16"/><stop offset=".22" stop-color="#fff" stop-opacity=".07"/>
    <stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".16"/>
  </linearGradient>
  <linearGradient id="top" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fff" stop-opacity=".10"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".10"/>
  </linearGradient>
  <linearGradient id="gloss" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fff" stop-opacity=".32"/><stop offset=".35" stop-color="#fff" stop-opacity=".04"/><stop offset="1" stop-color="#000" stop-opacity=".18"/>
  </linearGradient>
  <radialGradient id="bg" cx=".5" cy=".42" r=".75"><stop offset="0" stop-color="#f6f4f0"/><stop offset="1" stop-color="#e9e5de"/></radialGradient>
  <filter id="dim"><feComponentTransfer><feFuncR type="linear" slope=".82"/><feFuncG type="linear" slope=".82"/><feFuncB type="linear" slope=".82"/></feComponentTransfer></filter>
  <filter id="fold" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="7"/></filter>
  <filter id="drop" x="-15%" y="-15%" width="130%" height="135%"><feDropShadow dx="0" dy="7" stdDeviation="9" flood-color="#3b342b" flood-opacity=".22"/></filter>
  <filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="9"/></filter>`;

/** Fill a shape: base color, fabric texture, volume shading, outline. */
// Soft fabric folds, different for every product (seeded by its id), clipped to each shape.
let seed = 1, clipN = 0;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function folds(clip: string, k: Ink): string {
  let s = `<g clip-path="url(#${clip})" filter="url(#fold)">`;
  for (let i = 0; i < 4; i++) {
    const x = 90 + rnd() * 220, y = 110 + rnd() * 300, len = 60 + rnd() * 120, a = (rnd() - 0.5) * 1.2;
    const x2 = x + Math.sin(a) * len, y2 = y + Math.cos(a) * len;
    s += `<path d="M${x.toFixed(0)} ${y.toFixed(0)} Q${(x + 18).toFixed(0)} ${((y + y2) / 2).toFixed(0)} ${x2.toFixed(0)} ${y2.toFixed(0)}" stroke="#000" stroke-opacity="${k.dark ? 0.35 : 0.13}" stroke-width="${(7 + rnd() * 8).toFixed(1)}" fill="none" stroke-linecap="round"/>`;
    s += `<path d="M${(x + 9).toFixed(0)} ${y.toFixed(0)} Q${(x + 27).toFixed(0)} ${((y + y2) / 2).toFixed(0)} ${(x2 + 9).toFixed(0)} ${y2.toFixed(0)}" stroke="#fff" stroke-opacity="${k.dark ? 0.08 : 0.16}" stroke-width="5" fill="none" stroke-linecap="round"/>`;
  }
  return s + '</g>';
}
function body(d: string, k: Ink, f: Fabric, extra = '', fold = true) {
  const id = `c${++clipN}`;
  const tex = f !== 'plain' && f !== 'leather' ? `<path d="${d}" fill="url(#tx)"/>` : '';
  const sheen = f === 'leather' ? `<path d="${d}" fill="url(#gloss)"/>` : '';
  return `<clipPath id="${id}"><path d="${d}"/></clipPath><path d="${d}" fill="${k.base}"/>${tex}${sheen}${fold ? folds(id, k) : ''}<path d="${d}" fill="url(#vol)"/><path d="${d}" fill="url(#top)"/>${extra}<path d="${d}" fill="none" stroke="${k.line}" stroke-opacity=".32" stroke-width="1.2" stroke-linejoin="round"/>`;
}
const line = (d: string, c: string, o = 0.6, w = 1.4, dash = '') =>
  `<path d="${d}" fill="none" stroke="${c}" stroke-opacity="${o}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
const both = (d: string, c: string, o?: number, w?: number, dash?: string) => line(d, c, o, w, dash) + line(mirrorX(d), c, o, w, dash);
const button = (x: number, y: number, k: Ink, r = 3.6) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${k.dark ? shade(k.base, 0.35) : shade(k.base, -0.12)}" stroke="${k.line}" stroke-opacity=".6"/>`;
const shadow = (cx: number, cy: number, rx: number, ry: number, o = 0.22) =>
  `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#3b342b" fill-opacity="${o}" filter="url(#soft)"/>`;

// ---------- tops, layers, jackets ----------
interface TopOpts {
  w: number; hem: number; sleeve: 'long' | 'short' | 'dolman';
  neck: 'crew' | 'v' | 'collar' | 'camp' | 'polo' | 'turtle' | 'hood' | 'stand' | 'henley' | 'lapel' | 'shawl' | 'band';
  front?: 'buttons' | 'zip' | 'halfzip' | 'snaps' | 'none' | 'open';
  pockets?: 'chest' | 'two-chest' | 'patch4' | 'kangaroo' | 'welt' | 'none';
  bands?: boolean; puffy?: boolean; belt?: boolean; contrastCollar?: string;
}

function top(o: TopOpts, k: Ink, f: Fabric): string {
  const L = 200 - o.w / 2, R = 200 + o.w / 2;
  const sh = 94;
  const nd = o.neck === 'crew' || o.neck === 'band' ? 104 : o.neck === 'v' ? 150 : o.neck === 'lapel' || o.neck === 'shawl' ? 175 : 98;
  let oc: [number, number], ic: [number, number], ap: number;
  if (o.sleeve === 'short') { oc = [L - 46, 184]; ic = [L - 12, 204]; ap = 164; }
  else if (o.sleeve === 'dolman') { oc = [L - 56, 330]; ic = [L - 26, 346]; ap = 250; }
  else { oc = [L - 60, Math.min(o.hem - 6, 372)]; ic = [L - 24, Math.min(o.hem + 2, 380)]; ap = 172; }
  const dOut = `M172 80 L${L + 8} ${sh} L${oc[0]} ${oc[1]} L${ic[0]} ${ic[1]} L${L + 2} ${ap} L${L + 5} ${o.hem} L${R - 5} ${o.hem} L${R - 2} ${ap} L${W - ic[0]} ${ic[1]} L${W - oc[0]} ${oc[1]} L${R - 8} ${sh} L228 80 Q200 ${nd} 172 80Z`;
  let s = '';

  // hood sits behind the body
  if (o.neck === 'hood') {
    const hood = `M150 96 C140 58 168 34 200 34 C232 34 260 58 250 96 Z`;
    s += body(hood, k, f) + `<path d="M170 92 C166 66 182 54 200 54 C218 54 234 66 230 92Z" fill="${k.lo}"/><path d="M170 92 C166 66 182 54 200 54 C218 54 234 66 230 92Z" fill="#000" fill-opacity=".28"/>`;
  }
  s += body(dOut, k, f);
  // armhole seams
  s += both(`M${L + 8} ${sh} Q${L + 16} ${(sh + ap) / 2} ${L + 2} ${ap}`, k.detail, 0.55, 1.3);

  // cuffs and hem bands
  if (o.bands || o.puffy) {
    const cuff = (a: [number, number], b: [number, number], from: [number, number]) => {
      const len = 22;
      const v = (p: [number, number], q: [number, number]) => { const dx = p[0] - q[0], dy = p[1] - q[1]; const m = Math.hypot(dx, dy) || 1; return [dx / m * len, dy / m * len]; };
      const va = v(a, [L + 8, sh]), vb = v(b, from);
      return `M${a[0]} ${a[1]} L${b[0]} ${b[1]} L${b[0] - vb[0]} ${b[1] - vb[1]} L${a[0] - va[0]} ${a[1] - va[1]}Z`;
    };
    if (o.sleeve !== 'short') {
      const c = cuff(oc, ic, [L + 2, ap]);
      s += `<path d="${c}" fill="${k.lo}" fill-opacity=".25"/><path d="${mirrorX(c)}" fill="${k.lo}" fill-opacity=".25"/>`;
      s += both(c, k.line, 0.5, 1.2);
    }
    const band = `M${L + 5} ${o.hem - 24} L${R - 5} ${o.hem - 24} L${R - 5} ${o.hem} L${L + 5} ${o.hem}Z`;
    s += `<path d="${band}" fill="${k.lo}" fill-opacity=".22"/>` + (f === 'plain' || f === 'heather' ? `<path d="${band}" fill="url(#rib)"/>` : '') + line(`M${L + 5} ${o.hem - 24} L${R - 5} ${o.hem - 24}`, k.line, 0.5, 1.2);
  }
  if (o.puffy) {
    for (let y = 140; y < o.hem - 20; y += 46) s += line(`M${L + 4} ${y} Q200 ${y + 6} ${R - 4} ${y}`, k.line, 0.55, 1.6);
    if (o.sleeve !== 'short') for (let t = 0.3; t < 0.95; t += 0.22) {
      const x1 = L + 8 + (oc[0] - L - 8) * t, y1 = sh + (oc[1] - sh) * t, x2 = L + 2 + (ic[0] - L - 2) * t, y2 = ap + (ic[1] - ap) * t;
      s += both(`M${x1} ${y1} L${x2} ${y2}`, k.line, 0.5, 1.5);
    }
  }

  // necklines and collars
  const collarFill = o.contrastCollar || k.base;
  switch (o.neck) {
    case 'crew':
      s += line(`M172 80 Q200 104 228 80`, k.line, 0.6, 7) + line(`M172 80 Q200 104 228 80`, k.lo, 0.5, 4);
      break;
    case 'band':
      s += line(`M172 80 Q200 104 228 80`, k.line, 0.5, 2.2);
      break;
    case 'v':
      s += line(`M172 80 L200 150 L228 80`, k.line, 0.55, 6);
      break;
    case 'turtle': {
      const t = `M170 84 L170 44 Q200 36 230 44 L230 84 Q200 96 170 84Z`;
      s += body(t, k, 'rib') + line('M172 60 Q200 54 228 60', k.line, 0.4, 1);
      break;
    }
    case 'stand':
      s += body(`M174 84 L174 58 Q200 52 226 58 L226 84 Q200 92 174 84Z`, k, f);
      break;
    case 'hood':
      s += line(`M172 80 Q200 112 228 80`, k.line, 0.6, 3);
      s += line('M190 98 L186 160', '#f3efe7', 0.9, 2.4) + line('M210 98 L214 160', '#f3efe7', 0.9, 2.4);
      break;
    case 'collar': case 'polo': case 'camp': {
      const spread = o.neck === 'camp' ? 34 : 22;
      const left = `M172 80 L200 ${o.neck === 'camp' ? 128 : 102} L${200 - spread} ${o.neck === 'camp' ? 132 : 122} L${162 - (o.neck === 'camp' ? 6 : 0)} 88 Z`;
      s += `<path d="${left}" fill="${collarFill}"/><path d="${mirrorX(left)}" fill="${collarFill}"/>` + both(left, k.line, 0.7, 1.4);
      s += line(`M172 80 Q200 70 228 80`, k.line, 0.5, 1.2);
      break;
    }
    case 'lapel': {
      const lap = `M172 80 L200 175 L186 175 L148 120 L160 108 L150 98Z`;
      s += `<path d="${lap}" fill="${collarFill}"/><path d="${mirrorX(lap)}" fill="${collarFill}"/>` + both(lap, k.line, 0.65, 1.5) + `<path d="${lap}" fill="url(#vol)"/>`;
      break;
    }
    case 'shawl': {
      const sw = `M172 80 C150 120 168 190 200 240 L200 252 C150 200 136 130 160 84Z`;
      s += `<path d="${sw}" fill="${collarFill}"/><path d="${mirrorX(sw)}" fill="${collarFill}"/>` + both(sw, k.line, 0.6, 1.4);
      break;
    }
    case 'henley':
      s += line(`M172 80 Q200 102 228 80`, k.line, 0.6, 5) + `<path d="M194 94 L206 94 L206 150 L194 150Z" fill="${k.lo}" fill-opacity=".2"/>` + button(200, 108, k, 3) + button(200, 124, k, 3) + button(200, 140, k, 3);
      break;
  }

  // fronts
  const fTop = o.neck === 'polo' ? 102 : o.neck === 'lapel' ? 175 : o.neck === 'shawl' ? 250 : o.neck === 'camp' ? 128 : o.neck === 'stand' || o.neck === 'turtle' ? 86 : o.neck === 'hood' ? 100 : 100;
  switch (o.front) {
    case 'buttons': {
      const end = o.neck === 'polo' ? 160 : o.hem - 10;
      s += line(`M194 ${fTop} L194 ${end}M206 ${fTop} L206 ${end}`, k.line, 0.35, 1.1);
      const step = o.neck === 'polo' ? 24 : Math.max(36, (end - fTop) / 7);
      for (let y = fTop + 14; y < end - 6; y += step) s += button(200, y, k);
      break;
    }
    case 'snaps': {
      s += line(`M200 ${fTop} L200 ${o.hem}`, k.line, 0.5, 1.2);
      for (let y = fTop + 18; y < o.hem - 10; y += 44) s += `<circle cx="200" cy="${y}" r="4.5" fill="#c9c3b8" stroke="#7d766b" stroke-opacity=".7"/>`;
      break;
    }
    case 'zip':
      s += line(`M200 ${fTop - 30} L200 ${o.hem}`, '#3a3732', 0.55, 3) + line(`M200 ${fTop - 30} L200 ${o.hem}`, '#b9b3a8', 0.8, 1, '2 2');
      s += `<rect x="196" y="${fTop - 30}" width="8" height="14" rx="2" fill="#b9b3a8" stroke="#5c564d" stroke-opacity=".6"/>`;
      break;
    case 'halfzip':
      s += line(`M200 54 L200 170`, '#3a3732', 0.55, 3) + line(`M200 54 L200 170`, '#b9b3a8', 0.8, 1, '2 2') + `<rect x="196" y="56" width="8" height="14" rx="2" fill="#b9b3a8"/>`;
      break;
    case 'open':
      s += line(`M200 ${fTop} L200 ${o.hem}`, k.line, 0.6, 1.4) + button(212, fTop + 40, k, 5) + button(212, fTop + 100, k, 5);
      break;
  }
  if (o.belt) s += `<path d="M${L + 6} 250 L${R - 6} 250 L${R - 6} 270 L${L + 6} 270Z" fill="${k.base}"/><path d="M${L + 6} 250 L${R - 6} 250 L${R - 6} 270 L${L + 6} 270Z" fill="#000" fill-opacity=".1"/>` + line(`M${L + 6} 250 L${R - 6} 250M${L + 6} 270 L${R - 6} 270`, k.line, 0.55);

  // pockets
  const patch = (x: number, y: number, w: number, h: number, flap = true) =>
    line(`M${x} ${y} L${x + w} ${y} L${x + w} ${y + h} L${x} ${y + h}Z`, k.line, 0.55, 1.3) +
    (flap ? line(`M${x - 2} ${y} L${x + w + 2} ${y} L${x + w + 2} ${y + 14} L${x + w / 2} ${y + 20} L${x - 2} ${y + 14}Z`, k.line, 0.55, 1.3) : '');
  switch (o.pockets) {
    case 'chest': s += patch(R - 62, 134, 36, 40, false); break;
    case 'two-chest': s += patch(L + 26, 134, 38, 42) + patch(R - 64, 134, 38, 42); break;
    case 'patch4': s += patch(L + 24, 140, 40, 40) + patch(R - 64, 140, 40, 40) + patch(L + 20, o.hem - 110, 50, 56) + patch(R - 70, o.hem - 110, 50, 56); break;
    case 'kangaroo': s += line(`M150 ${o.hem - 100} L250 ${o.hem - 100} L268 ${o.hem - 30} L132 ${o.hem - 30}Z`, k.line, 0.55, 1.4); break;
    case 'welt': s += both(`M${L + 22} ${o.hem - 120} L${L + 60} ${o.hem - 128}`, k.line, 0.7, 3); break;
  }
  return s;
}

function topFor(p: Product, k: Ink, f: Fabric): string {
  const n = p.name.toLowerCase();
  const longish = /long sleeve|oxford|dress shirt|flannel|button down|button up|corduroy|denim|sweater fleece shirt|turtleneck|henley|western|chamois|overshirt|shirt jacket/.test(n);
  if (p.slot === 'jacket') {
    if (/parka/.test(n)) return top({ w: 200, hem: 452, sleeve: 'long', neck: 'hood', front: 'zip', pockets: 'patch4', puffy: true }, k, 'puffer');
    if (/puffer/.test(n)) return top({ w: 196, hem: /long/.test(n) ? 456 : 372, sleeve: 'long', neck: 'stand', front: 'zip', pockets: 'welt', puffy: true }, k, 'puffer');
    if (/overcoat|long coat|cocoon|wrap coat/.test(n)) return top({ w: 190, hem: 456, sleeve: 'long', neck: /shawl|wrap/.test(n) ? 'shawl' : 'lapel', front: /wrap/.test(n) ? 'none' : 'open', pockets: 'welt', belt: /wrap/.test(n) }, k, f === 'plain' ? 'heather' : f);
    if (/bomber/.test(n)) return top({ w: 196, hem: 360, sleeve: 'long', neck: 'band', front: 'zip', pockets: 'welt', bands: true }, k, f);
    if (/barn/.test(n)) return top({ w: 192, hem: 380, sleeve: 'long', neck: 'collar', front: 'buttons', pockets: 'patch4', contrastCollar: '#5a3d2b' }, k, f);
    if (/faux fur/.test(n)) return top({ w: 200, hem: 380, sleeve: 'long', neck: 'hood', front: 'zip', pockets: 'welt' }, k, 'fur');
    if (/rain/.test(n)) return top({ w: 204, hem: 420, sleeve: 'long', neck: 'hood', front: 'snaps', pockets: 'patch4' }, k, f);
    if (/leather|suede/.test(n) && /zip|bomber|cropped/.test(n)) return top({ w: 192, hem: /cropped/.test(n) ? 320 : 360, sleeve: 'long', neck: 'collar', front: 'zip', pockets: 'welt' }, k, 'leather');
    if (/quilted/.test(n)) return top({ w: 190, hem: 380, sleeve: 'long', neck: 'collar', front: 'snaps', pockets: 'two-chest' }, k, 'quilt');
    return top({ w: 188, hem: 384, sleeve: 'long', neck: 'collar', front: /suede/.test(n) ? 'snaps' : 'buttons', pockets: 'two-chest' }, k, f);
  }
  if (/hoodie/.test(n)) return top({ w: 184, hem: 384, sleeve: 'long', neck: 'hood', front: /zip/.test(n) ? 'zip' : 'none', pockets: /zip/.test(n) ? 'welt' : 'kangaroo', bands: true }, k, f);
  if (/half[- ]zip|quarter[- ]zip/.test(n)) return top({ w: 182, hem: 380, sleeve: 'long', neck: 'stand', front: 'halfzip', bands: true }, k, f);
  if (/full[- ]zip/.test(n)) return top({ w: 182, hem: 380, sleeve: 'long', neck: 'stand', front: 'zip', bands: true }, k, f);
  if (/turtleneck|high neck/.test(n)) return top({ w: 176, hem: 384, sleeve: 'long', neck: 'turtle', bands: true }, k, f === 'plain' ? 'heather' : f);
  if (/henley/.test(n)) return top({ w: 178, hem: 384, sleeve: 'long', neck: 'henley', bands: true }, k, f);
  if (/polo/.test(n)) return top({ w: 178, hem: 374, sleeve: /sweater polo$|textured sweater polo|short/.test(n) && !/cashmere polo/.test(n) ? 'short' : 'long', neck: 'polo', front: 'buttons', bands: /sweater|cashmere/.test(n) }, k, f === 'plain' ? 'rib' : f);
  if (/dolman/.test(n)) return top({ w: 190, hem: 360, sleeve: 'dolman', neck: 'crew', bands: true }, k, f === 'plain' ? 'rib' : f);
  if (/overshirt|shirt jacket|sweater fleece shirt/.test(n)) return top({ w: 186, hem: 388, sleeve: 'long', neck: 'collar', front: /suede/.test(n) ? 'snaps' : 'buttons', pockets: 'two-chest' }, k, f);
  if (/cardigan/.test(n)) return top({ w: 184, hem: /cropped/.test(n) ? 340 : 384, sleeve: 'long', neck: /roll neck/.test(n) ? 'turtle' : /v-neck/.test(n) ? 'v' : 'crew', front: 'buttons', bands: true }, k, f === 'plain' ? 'heather' : f);
  if (/v-neck/.test(n)) return top({ w: 180, hem: 384, sleeve: 'long', neck: 'v', bands: true }, k, f === 'plain' ? 'heather' : f);
  if (/roll neck/.test(n)) return top({ w: 180, hem: 384, sleeve: 'long', neck: 'turtle', bands: true }, k, f);
  if (/blouse|three-quarter/.test(n)) return top({ w: 178, hem: 380, sleeve: 'long', neck: /tie neck|three-quarter/.test(n) ? 'collar' : 'v', front: /three-quarter/.test(n) ? 'buttons' : 'none' }, k, f);
  if (/sweater|crewneck|crew\b|fleece crew|cardigan|boyfriend/.test(n)) return top({ w: 182, hem: 384, sleeve: 'long', neck: 'crew', bands: true }, k, f === 'plain' ? 'heather' : f);
  if (/tee\b|t-shirt/.test(n)) return top({ w: 176, hem: 384, sleeve: /long sleeve/.test(n) ? 'long' : 'short', neck: 'band' }, k, f);
  if (/shirt|oxford|button/.test(n)) {
    const camp = /camp/.test(n);
    return top({ w: 178, hem: 388, sleeve: longish && !/short sleeve/.test(n) && !camp ? 'long' : 'short', neck: camp ? 'camp' : 'collar', front: /western|pearl snap/.test(n) ? 'snaps' : 'buttons', pockets: /utility|western|denim|flannel|corduroy/.test(n) ? 'two-chest' : /oxford|camp|linen/.test(n) ? 'chest' : 'none' }, k, f);
  }
  return top({ w: 180, hem: 384, sleeve: 'long', neck: 'crew', bands: true }, k, f);
}

// ---------- pants ----------
function pantsFor(p: Product, k: Ink, f: Fabric): string {
  const n = p.name.toLowerCase();
  const kind = /jogger/.test(n) ? 'jogger' : /palazzo|wide leg/.test(n) ? 'wide' : /barrel/.test(n) ? 'barrel' : /bootcut/.test(n) ? 'boot'
    : /base layer/.test(n) ? 'slim' : /beach|drawstring|sweater pants|cloudcomfort/.test(n) ? 'relaxed' : /slim|tapered|technical/.test(n) ? 'slim' : 'straight';
  const jeans = /jean/.test(n);
  const top = 64, wb = 22, hem = 448, cx = 200;
  const hip = 82;            // half width at the hip
  const crotch = 176;
  const hw: Record<string, [number, number]> = { // [outer x at hem, inner x at hem] for the left leg
    straight: [128, 194], slim: [140, 192], jogger: [146, 194], wide: [100, 196], relaxed: [116, 196], barrel: [136, 192], boot: [118, 196],
  };
  const [ox, ix] = hw[kind];
  const outer = kind === 'barrel' ? `C${cx - hip - 22} 260 ${cx - hip - 10} 380 ${ox} ${hem}` : kind === 'boot' ? `L${cx - hip + 8} 330 L${ox} ${hem}` : `L${ox} ${hem}`;
  const left = `M${cx - hip} ${top + wb} ${outer} L${ix} ${hem} L${cx - 2} ${crotch}`;
  const d = `${left} L${cx + 2} ${crotch} L${W - ix} ${hem} ${kind === 'barrel' ? `L${W - ox} ${hem} C${W - (cx - hip - 10)} 380 ${W - (cx - hip - 22)} 260 ${cx + hip} ${top + wb}` : kind === 'boot' ? `L${W - ox} ${hem} L${W - (cx - hip + 8)} 330 L${cx + hip} ${top + wb}` : `L${W - ox} ${hem} L${cx + hip} ${top + wb}`}Z`;
  const waist = `M${cx - hip} ${top} L${cx + hip} ${top} L${cx + hip} ${top + wb} L${cx - hip} ${top + wb}Z`;
  let s = body(d, k, f) + body(waist, k, kind === 'jogger' || kind === 'relaxed' ? 'rib' : f);
  if (kind === 'jogger' || kind === 'relaxed') {
    s += line(`M192 ${top + wb} Q186 ${top + 56} 180 ${top + 70}M208 ${top + wb} Q214 ${top + 56} 220 ${top + 70}`, '#f3efe7', 0.9, 2.2);
  } else {
    // belt loops + fly
    for (const x of [cx - hip + 14, cx - 40, cx + 40, cx + hip - 14]) s += `<rect x="${x - 3}" y="${top - 2}" width="6" height="${wb + 6}" rx="1.5" fill="${k.base}" stroke="${k.line}" stroke-opacity=".55"/>`;
    s += line(`M${cx + 2} ${top + wb} L${cx + 2} 140 Q${cx - 4} 156 ${cx - 14} 150`, k.line, 0.55, 1.3) + button(cx, top + wb / 2, k, 4);
  }
  if (jeans) {
    s += both(`M${cx - hip + 4} ${top + wb + 4} Q${cx - hip + 44} ${top + wb + 12} ${cx - 34} ${top + wb + 2}`, '#c8893a', 0.85, 1.4, '3 2');
    s += line(`M${cx + 36} ${top + wb + 6} L${cx + 62} ${top + wb + 6} L${cx + 62} ${top + wb + 28} L${cx + 36} ${top + wb + 28}`, '#c8893a', 0.8, 1.2, '3 2');
    s += both(`M${cx - hip + 4} ${top + wb + 2} L${ox + 2} ${hem - 2}`, '#c8893a', 0.6, 1.2, '3 2');
  } else if (kind !== 'jogger' && kind !== 'relaxed') {
    s += both(`M${cx - hip + 4} ${top + wb} L${cx - hip + 26} ${top + 92}`, k.line, 0.6, 1.4);
    if (/dress|trouser|technical|ponte|chino|palazzo|silk|wool/.test(n)) s += both(`M${(cx - hip + cx - 2) / 2 + 6} ${top + wb + 10} L${(ox + ix) / 2} ${hem - 4}`, k.hi, 0.6, 1.2);
  }
  if (kind === 'jogger') s += both(`M${ox} ${hem - 26} L${ix} ${hem - 26}`, k.line, 0.55, 1.4);
  if (/cargo/.test(n)) s += both(`M${cx - hip + 4} 250 L${cx - hip + 46} 250 L${cx - hip + 46} 300 L${cx - hip + 6} 300`, k.line, 0.55, 1.3);
  return s;
}

// ---------- socks ----------
function socksFor(p: Product, k: Ink, f: Fabric): string {
  const n = p.name.toLowerCase();
  const tall = /trouser|crew\b|crew sock|ski|slouch|compression|crew socks/.test(n) && !/half-crew/.test(n);
  const topY = tall ? 56 : /quarter|half-crew/.test(n) ? 150 : 228;
  const one = (dx: number) => {
    const x0 = 118 + dx, x1 = x0 + 64;
    const d = `M${x0} ${topY} L${x1} ${topY} L${x1} 300 Q${x1 + 4} 330 ${x1 + 40} 338 L${x1 + 66} 344 Q${x1 + 92} 352 ${x1 + 86} 380 Q${x1 + 78} 404 ${x1 + 46} 400 L${x0 + 30} 398 Q${x0 - 6} 394 ${x0} 352 Z`;
    let s = body(d, k, f === 'plain' ? 'rib' : f === 'heather' ? 'heather' : f);
    s += `<path d="M${x0} ${topY} L${x1} ${topY} L${x1} ${topY + 26} L${x0} ${topY + 26}Z" fill="url(#rib)"/>` + line(`M${x0} ${topY + 26} L${x1} ${topY + 26}`, k.line, 0.45, 1);
    // heel and toe
    s += `<path d="M${x0} 352 Q${x0 - 4} 392 ${x0 + 30} 398 L${x0 + 40} 398 Q${x0 + 14} 380 ${x0 + 18} 350Z" fill="${k.lo}" fill-opacity=".35"/>`;
    s += `<path d="M${x1 + 66} 344 Q${x1 + 92} 352 ${x1 + 86} 380 Q${x1 + 78} 404 ${x1 + 46} 400 Q${x1 + 66} 372 ${x1 + 58} 344Z" fill="${k.lo}" fill-opacity=".35"/>`;
    if (/stripe/i.test(p.color)) {
      const sc = /navy/i.test(p.color) ? '#26304b' : '#8e8e8c';
      s += `<rect x="${x0 + 1}" y="${topY + 34}" width="62" height="7" fill="${sc}"/><rect x="${x0 + 1}" y="${topY + 48}" width="62" height="7" fill="${sc}"/>`;
    }
    return s;
  };
  return one(-34) + one(26);
}

// ---------- shoes ----------
let shoeTop = 240; // highest point of the last shoe drawn, for framing
function shoesFor(p: Product, k: Ink, f: Fabric): string {
  shoeTop = 240;
  const n = p.name.toLowerCase();
  const g = 360; // ground line
  const soleWhite = /everyday sneaker|court|trainer|runner|derby sneaker/.test(n);
  const sole = soleWhite ? '#f3f1ec' : /clog|mule/.test(n) && /water repellent/.test(n) ? '#2a2824' : /rain/.test(n) ? shade(k.base, -0.3) : '#3a2d24';
  const fab: Fabric = /suede|nubuck|knit|shearling|deerskin/.test(n) ? (f === 'fur' ? 'fur' : 'plain') : /rain/.test(n) ? 'leather' : 'leather';
  const solePath = (x0: number, x1: number, h: number, heel = 0) =>
    `M${x0} ${g - h - heel} L${x1 - 30} ${g - h} Q${x1 + 6} ${g - h} ${x1} ${g - 4} Q${x1 - 2} ${g} ${x1 - 20} ${g} L${x0 + 40} ${g} ${heel ? `L${x0 + 40} ${g} L${x0 + 40} ${g - heel + 4} L${x0 + 6} ${g - heel + 2} L${x0 + 6} ${g}` : `Q${x0} ${g} ${x0} ${g - h}`}Z`;
  let s = '';
  const lace = (x0: number, x1: number, y0: number, y1: number, c: string) => {
    let l = '';
    for (let i = 0; i < 5; i++) {
      const t = i / 4; const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      l += line(`M${x - 5} ${y - 9} L${x + 5} ${y + 9}`, c, 0.9, 3.2) + `<circle cx="${x - 7}" cy="${y - 11}" r="1.8" fill="#1b1916" fill-opacity=".5"/><circle cx="${x + 7}" cy="${y + 11}" r="1.8" fill="#1b1916" fill-opacity=".5"/>`;
    }
    return l;
  };

  if (/sneaker|trainer|runner|court/.test(n)) {
    const slim = /tailored|deerskin|derby/.test(n);
    const up = `M62 ${g - 26} Q58 ${g - 92} 92 ${g - 112} Q120 ${g - 100} 146 ${g - 108} L${slim ? 236 : 226} ${g - 92} Q${slim ? 300 : 294} ${g - 70} 338 ${g - 42} Q352 ${g - 32} 346 ${g - 22} L62 ${g - 22}Z`;
    s += body(up, k, fab);
    s += `<path d="${solePath(56, 350, slim ? 20 : 30)}" fill="${slim ? shade(k.base, k.dark ? 0.12 : -0.18) : sole}" stroke="#00000030"/>`;
    if (!slim) s += line(`M64 ${g - 14} L344 ${g - 14}`, '#bdb7ad', 0.7, 1.2);
    s += line(`M92 ${g - 112} Q96 ${g - 86} 78 ${g - 70}`, k.line, 0.5, 1.4) + `<path d="M84 ${g - 108} Q112 ${g - 96} 146 ${g - 106} Q130 ${g - 88} 96 ${g - 92}Z" fill="#1b1916" fill-opacity=".55"/>`;
    s += lace(160, 226, g - 100, g - 82, k.dark ? '#d8d2c7' : shade(k.base, -0.35));
    if (/trainer|runner/.test(n)) s += `<path d="M120 ${g - 30} Q170 ${g - 70} 238 ${g - 40} Q190 ${g - 50} 140 ${g - 26}Z" fill="${k.lo}" fill-opacity=".55"/>` + `<path d="M276 ${g - 70} Q320 ${g - 60} 342 ${g - 32} L300 ${g - 26}Z" fill="${k.lo}" fill-opacity=".45"/>`;
    return s;
  }
  if (/loafer|moccasin|driver|driving/.test(n)) {
    const up = `M62 ${g - 22} Q60 ${g - 70} 96 ${g - 74} L220 ${g - 70} Q300 ${g - 62} 340 ${g - 36} Q354 ${g - 26} 344 ${g - 16} L62 ${g - 16}Z`;
    s += body(up, k, fab);
    s += `<path d="${solePath(56, 350, 16, /driver|driving|moccasin/.test(n) ? 0 : 18)}" fill="${/driver|driving/.test(n) ? shade(k.base, -0.3) : sole}"/>`;
    s += `<path d="M96 ${g - 74} Q150 ${g - 60} 208 ${g - 70} L222 ${g - 68} Q150 ${g - 50} 92 ${g - 66}Z" fill="#1b1916" fill-opacity=".5"/>`;
    s += line(`M212 ${g - 70} Q250 ${g - 54} 300 ${g - 56}`, k.line, 0.6, 1.4, '3 3');
    if (/penny/.test(n)) s += `<path d="M190 ${g - 64} L262 ${g - 58} L258 ${g - 44} L188 ${g - 50}Z" fill="${k.lo}" fill-opacity=".6" stroke="${k.line}" stroke-opacity=".6"/><ellipse cx="224" cy="${g - 54}" rx="10" ry="4" fill="#1b1916" fill-opacity=".6"/>`;
    if (/driver|driving/.test(n)) for (let x = 90; x < 330; x += 24) s += `<circle cx="${x}" cy="${g - 3}" r="4" fill="${shade(k.base, -0.4)}"/>`;
    return s;
  }
  if (/ballet flat|huarache|\bflat\b/.test(n)) {
    const up = `M70 ${g - 18} Q66 ${g - 50} 100 ${g - 52} Q170 ${g - 34} 250 ${g - 46} Q320 ${g - 50} 344 ${g - 30} L346 ${g - 14} L70 ${g - 14}Z`;
    s += body(up, k, /handwoven|huarache/.test(n) ? 'herring' : fab) + `<path d="${solePath(64, 350, 12)}" fill="${sole}"/>`;
    s += `<path d="M100 ${g - 52} Q170 ${g - 30} 250 ${g - 46} Q180 ${g - 40} 104 ${g - 44}Z" fill="#1b1916" fill-opacity=".55"/>`;
    return s;
  }
  if (/mule|clog/.test(n)) {
    const kitten = /heel/.test(n);
    const up = `M150 ${g - (kitten ? 56 : 30)} Q150 ${g - 96} 210 ${g - 100} Q300 ${g - 92} 342 ${g - 40} L346 ${g - 24} L150 ${g - 24}Z`;
    s += body(up, k, /shearling/.test(n) ? 'fur' : fab);
    if (kitten) s += `<path d="M66 ${g - 60} Q104 ${g - 58} 150 ${g - 44} L330 ${g - 26} Q352 ${g - 22} 346 ${g - 8} L332 ${g - 4} L160 ${g - 30} Q118 ${g - 42} 106 ${g - 46} L104 ${g} L94 ${g} L86 ${g - 48} L66 ${g - 52}Z" fill="${shade(k.base, -0.3)}"/>`;
    else s += `<path d="M60 ${g - 34} L330 ${g - 30} Q356 ${g - 26} 350 ${g - 8} L340 ${g} L66 ${g} Q56 ${g - 14} 60 ${g - 34}Z" fill="${sole}"/>` + line(`M62 ${g - 22} L348 ${g - 20}`, '#000', 0.25, 1);
    if (/shearling/.test(n)) s += line(`M150 ${g - 30} Q156 ${g - 92} 210 ${g - 98}`, '#efe6d6', 0.95, 8);
    return s;
  }
  if (/sandal/.test(n)) {
    s += `<path d="${solePath(60, 350, 18)}" fill="${shade(k.base, -0.15)}"/>`;
    s += body(`M196 ${g - 18} Q240 ${g - 84} 304 ${g - 20} L282 ${g - 20} Q240 ${g - 60} 214 ${g - 18}Z`, k, 'leather');
    s += body(`M120 ${g - 18} Q150 ${g - 74} 200 ${g - 50} L198 ${g - 36} Q152 ${g - 56} 136 ${g - 18}Z`, k, 'leather');
    s += body(`M70 ${g - 20} Q66 ${g - 60} 96 ${g - 66} L132 ${g - 60} L128 ${g - 48} L98 ${g - 52} Q82 ${g - 46} 86 ${g - 20}Z`, k, 'leather');
    return s;
  }
  // boots
  const tall = /tall|mid-calf|shearling.*boot/.test(n);
  const shaftTop = tall ? 70 : /rain/.test(n) ? 150 : 170;
  shoeTop = shaftTop - 8;
  const heeled = /heel|block|western|kitten/.test(n);
  const heel = /block heel|heeled ankle/.test(n) ? 46 : /kitten/.test(n) ? 40 : /western/.test(n) ? 26 : 10;
  const toe = /western/.test(n) ? `Q330 ${g - 40} 356 ${g - 24}` : `Q336 ${g - 54} 344 ${g - 30}`;
  const up = `M78 ${g - 20 - (heeled ? heel : 0)} Q64 ${g - 70} 76 ${g - 120} L80 ${shaftTop} Q118 ${shaftTop - 8} 164 ${shaftTop} Q170 ${g - 120} 182 ${g - 100} Q222 ${g - 88} 268 ${g - 72} ${toe} L346 ${g - 18} L74 ${g - 18}Z`;
  s += body(up, k, /shearling/.test(n) ? 'plain' : /rain/.test(n) ? 'leather' : fab);
  if (heeled) {
    const hd = `M70 ${g - 20 - heel} L300 ${g - 20} Q352 ${g - 18} 346 ${g - 4} L336 ${g} L186 ${g - 4} L118 ${g - 18 - heel + 30} L116 ${g} L76 ${g} Z`;
    s += `<path d="${hd}" fill="${sole}"/>`;
  } else s += `<path d="${solePath(66, 352, /lug|moto|moc toe|rain/.test(n) ? 26 : 18)}" fill="${sole}"/>` + (/lug|moto/.test(n) ? line(`M80 ${g - 6} L340 ${g - 6}`, '#000', 0.3, 6, '10 8') : '');
  if (/shearling/.test(n)) s += `<path d="M66 ${shaftTop + 6} Q116 ${shaftTop - 20} 166 ${shaftTop + 6} L166 ${shaftTop + 30} Q116 ${shaftTop + 10} 68 ${shaftTop + 30}Z" fill="#efe6d6"/><path d="M66 ${shaftTop + 6} Q116 ${shaftTop - 20} 166 ${shaftTop + 6} L166 ${shaftTop + 30} Q116 ${shaftTop + 10} 68 ${shaftTop + 30}Z" fill="url(#tx)"/>`;
  if (/moc toe/.test(n)) s += line(`M232 ${g - 74} Q262 ${g - 92} 310 ${g - 60}`, k.line, 0.7, 1.6, '4 3') + lace(150, 210, shaftTop + 30, g - 100, '#d8c6a4');
  if (/western/.test(n)) s += line(`M90 ${shaftTop + 30} Q120 ${shaftTop + 70} 100 ${shaftTop + 110}M140 ${shaftTop + 30} Q116 ${shaftTop + 70} 136 ${shaftTop + 110}`, k.detail, 0.8, 1.4);
  if (/zip/.test(n)) s += line(`M150 ${shaftTop + 6} L156 ${g - 40}`, '#3a3732', 0.6, 3);
  if (/moto/.test(n)) s += `<path d="M160 ${g - 96} L240 ${g - 80} L238 ${g - 66} L160 ${g - 82}Z" fill="${k.lo}" fill-opacity=".6"/><rect x="226" y="${g - 82}" width="14" height="12" rx="2" fill="#b9b3a8"/>`;
  if (/rain/.test(n)) s += `<path d="M76 ${shaftTop + 2} L156 ${shaftTop + 2} L156 ${shaftTop + 16} L76 ${shaftTop + 16}Z" fill="#000" fill-opacity=".18"/>`;
  return s;
}

// ---------- bags ----------
function bagFor(p: Product, k: Ink, f: Fabric): string {
  const n = p.name.toLowerCase();
  const fab: Fabric = /quilted/.test(n) ? 'quilt' : /handwoven/.test(n) ? 'herring' : /croco/i.test(p.color) ? 'herring' : /nylon/.test(n) ? 'plain' : 'leather';
  const hw = '#c9b48a'; // brass hardware
  const stitch = (d: string) => line(d, k.dark ? shade(k.base, 0.3) : shade(k.base, -0.3), 0.7, 1.1, '4 3');
  let s = '';
  if (/weekender|duffle/.test(n)) {
    const d = 'M70 220 Q70 180 112 176 L288 176 Q330 180 330 220 L332 366 Q332 386 312 388 L88 388 Q68 386 68 366 Z';
    s += line('M140 180 C140 96 260 96 260 180', k.lo, 1, 12) + line('M140 180 C140 96 260 96 260 180', k.hi, 0.5, 3);
    s += body(d, k, fab, '', fab !== 'leather');
    s += line('M96 192 L304 192', '#3a3732', 0.6, 3) + `<rect x="286" y="185" width="10" height="16" rx="2" fill="${hw}"/>`;
    s += stitch('M80 226 Q80 196 112 190 L288 190 Q320 196 320 226 L320 362 Q320 376 306 378 L94 378 Q80 376 80 362 Z');
    s += `<circle cx="74" cy="214" r="7" fill="none" stroke="${hw}" stroke-width="3"/><circle cx="326" cy="214" r="7" fill="none" stroke="${hw}" stroke-width="3"/>`;
    if (/triple/.test(n)) s += line('M120 300 L280 300', k.line, 0.4, 1.4) + line('M120 230 L280 230', k.line, 0.4, 1.4);
    return `<g transform="translate(0 30)">${s}</g>`;
  }
  if (/tote/.test(n)) {
    const d = 'M84 168 L316 168 L338 400 Q338 410 326 410 L74 410 Q62 410 62 400 Z';
    s += line('M140 172 C140 76 200 70 200 70 C200 70 260 76 260 172', k.lo, 1, 11) + line('M140 172 C140 76 200 70 200 70 C200 70 260 76 260 172', k.hi, 0.45, 3);
    if (/crossbody/.test(n)) s += line('M92 172 C70 40 330 40 308 172', k.lo, 0.9, 5);
    s += body(d, k, fab, '', fab !== 'leather');
    s += stitch('M94 180 L306 180 L326 398 L74 398 Z');
    if (/work|classic/.test(n)) s += line('M90 230 L310 230', k.line, 0.35, 1.2);
    s += `<rect x="134" y="164" width="12" height="16" rx="2" fill="${hw}"/><rect x="254" y="164" width="12" height="16" rx="2" fill="${hw}"/>`;
    return s;
  }
  // crossbody / trapeze / camera bag
  const trap = /trapeze|kaia/.test(n);
  const d = trap ? 'M126 196 L274 196 L318 382 Q320 392 308 392 L92 392 Q80 392 82 382 Z' : 'M96 206 L304 206 Q318 206 318 222 L318 374 Q318 390 302 390 L98 390 Q82 390 82 374 L82 222 Q82 206 96 206 Z';
  s += line(trap ? 'M150 200 C150 140 250 140 250 200' : 'M100 210 C40 40 360 40 300 210', k.lo, 1, trap ? 9 : 5);
  s += body(d, k, fab, '', fab !== 'leather');
  if (trap) s += line('M120 214 L280 214', k.line, 0.35, 1.2) + `<circle cx="200" cy="240" r="7" fill="${hw}"/>`;
  else {
    const flap = 'M82 222 Q82 206 96 206 L304 206 Q318 206 318 222 L318 300 Q200 318 82 300 Z';
    s += body(flap, { ...k, base: shade(k.base, k.dark ? 0.05 : -0.04) }, fab, '', false) + `<rect x="186" y="292" width="28" height="18" rx="4" fill="${hw}" stroke="#8a7650"/>`;
  }
  return s;
}

// ---------- entry ----------
const rib = `<pattern id="rib" width="5" height="10" patternUnits="userSpaceOnUse"><path d="M2.5 0V10" stroke="#000" stroke-opacity=".14" stroke-width="1.4"/></pattern>`;

export function illustrate(p: Product): string {
  const k = ink(p.hex);
  const f = fabricOf(p);
  seed = [...p.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 2147483647, 7) || 1;
  clipN = 0;
  let art = '';
  if (p.slot === 'shoes') {
    const one = shoesFor(p, k, f);
    const extent = 360 - (shoeTop - 22);          // ground to top, back shoe included
    const sc = Math.min(1.05, 300 / extent);
    art = shadow(200, 348, 168 * sc, 10, 0.22) +
      `<g filter="url(#drop)" transform="translate(200 342) scale(${sc.toFixed(3)}) translate(-196 -360)"><g transform="translate(-22 -22)" filter="url(#dim)">${one}</g>${one}</g>`;
  } else if (p.slot === 'bag') art = `<g filter="url(#drop)">${bagFor(p, k, f)}</g>`;
  else if (p.slot === 'socks') art = `<g filter="url(#drop)">${socksFor(p, k, f)}</g>`;
  else if (p.slot === 'pants') art = `<g filter="url(#drop)">${pantsFor(p, k, f)}</g>`;
  else art = `<g filter="url(#drop)">${topFor(p, k, f)}</g>`;
  const title = `${p.color} ${p.name}`.replace(/[<&>"]/g, '');
  // Transparent background: the page supplies the surface, so pieces can share one flat-lay.
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Illustration: ${title}"><title>${title}</title><defs>${commonDefs}${rib}${patternDefs(f, k, p.color)}</defs>${art}</svg>`;
}
