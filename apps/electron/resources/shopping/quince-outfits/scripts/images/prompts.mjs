// Builds one text prompt per product for the product-shot generator.
// Prompts describe the garment from its own data (name, color, fabric, cut),
// in one shared studio style so every shot sits together on the site.
import { readProducts } from '../lib/store.mjs';

const STYLE = 'Seamless warm light grey background (#efece6), soft diffused studio light, subtle natural contact shadow. No person, no hanger, no text, no logos, no labels. Minimal premium catalog style, sharp focus, true-to-life color.';
export const STYLE_TEXT = STYLE;
const who = (g) => (g === 'w' ? "women's " : g === 'm' ? "men's " : '');

function details(p) {
  const n = p.name.toLowerCase();
  const d = [];
  if (/cable/.test(n)) d.push('visible cable-knit texture');
  else if (p.slot !== 'jacket' && p.slot !== 'socks' && /cashmere|merino|alpaca|yak|sweater/.test(n)) d.push('soft knit texture with ribbed cuffs and hem');
  if (p.slot === 'jacket' && /overcoat|coat/.test(n)) d.push('tailored wool coat with lapels');
  if (/herringbone/.test(n)) d.push('herringbone weave');
  if (/hood/.test(n)) d.push('hood laid flat above the collar');
  if (/denim|jean/.test(n)) d.push('visible denim twill, five-pocket styling, tonal topstitching');
  if (/corduroy/.test(n)) d.push('visible corduroy wale');
  if (/linen/.test(n)) d.push('natural linen slub texture');
  if (/puffer|down (jacket|parka|puffer)|responsible down|hooded parka/.test(n)) d.push('horizontal quilted down baffles');
  if (/quilted/.test(n)) d.push('diamond quilting');
  if (/silk|chiffon/.test(n)) d.push('fluid silk drape with soft sheen');
  if (/flannel|plaid|check/i.test(n + ' ' + p.color)) d.push('woven plaid pattern');
  if (/stripe/i.test(p.color)) d.push('striped pattern as named');
  if (/suede/.test(n)) d.push('soft suede nap');
  else if (/leather|calfskin|nappa/.test(n)) d.push('fine leather grain');
  if (/oxford/.test(n) && p.slot === 'shirt') d.push('oxford weave, buttons');
  if (/heather|melange|marl/i.test(p.color)) d.push('heathered yarn');
  if (!d.length) return '';
  const t = d.join(', ');
  return ' ' + t[0].toUpperCase() + t.slice(1) + '.';
}

export function promptFor(p) {
  const item = `${who(p.g)}${p.color.toLowerCase()} ${p.name.replace(/^100% /, '')}`;
  const tone = ` Color close to ${p.hex}.`;
  switch (p.slot) {
    case 'shoes': return `E-commerce studio product photograph of a pair of ${item}, three-quarter side view, one shoe slightly in front of the other, centered with generous margin.${details(p)}${tone} ${STYLE}`;
    case 'socks': return `E-commerce studio product photograph of a pair of ${item} laid flat side by side, profile view showing heel and toe, centered with generous margin.${details(p)}${tone} ${STYLE}`;
    case 'bag': return `E-commerce studio product photograph of a ${item}, standing upright, front view, centered with generous margin.${details(p)}${tone} ${STYLE}`;
    case 'pants': return `E-commerce studio product photograph of ${item} laid flat full length, front view, centered with generous margin.${details(p)}${tone} ${STYLE}`;
    default: return `E-commerce studio product photograph of a ${item}, laid perfectly flat and symmetrical, front view, centered with generous margin.${details(p)}${tone} ${STYLE}`;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const done = new Set(process.argv.slice(2));
  for (const [id, p] of await readProducts()) if (!done.has(id)) console.log(`${id}\t${promptFor(p)}`);
}
