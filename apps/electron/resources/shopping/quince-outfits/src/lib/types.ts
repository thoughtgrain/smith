export type Slot = 'jacket' | 'layer' | 'shirt' | 'pants' | 'socks' | 'shoes' | 'bag';
export type Fam = 'n' | 'e' | 'b' | 'r' | 'g';

export interface Product {
  id: string;
  g: 'm' | 'w' | 'u'; // u = both wardrobes
  slot: Slot;
  color: string;
  name: string;
  hex: string;
  price: number;
  url: string;
  f: number;          // formality 1 (lounge) … 5 (dressy)
  sea: string;        // seasons it suits: w(arm) m(ild) c(old)
  fam: Fam;           // color family: n(eutral) e(arth) b(lue) r(ed) g(reen)
  bare: boolean;      // shoes worn without socks
  catLink: boolean;   // url points at a department page, not the product
  status: 'active' | 'unavailable' | 'draft';
  image?: string;     // optional licensed photo; falls back to the generated illustration
  privatePhoto?: boolean; // image came from .private/photos.json (local only)
  source?: string;
  lastSeen?: string;
  updated?: string;
}

export type Outfit = Partial<Record<Slot, Product | null>>;
export type LookIds = Record<Slot, string | null>;

export interface Look {
  id: string;
  name: string;
  g: 'm' | 'w';
  o: string;
  w: 'w' | 'm' | 'c';
  p: string;
  ids: LookIds;
  created?: string;
  shared?: boolean;   // true when it comes from the repo, false when it lives in this browser
}

// Head-to-toe display order. The flag marks slots that can be left empty.
export const SLOTS: [Slot, string, boolean][] = [
  ['jacket', 'Outer layer', true],
  ['layer', 'Mid layer', true],
  ['shirt', 'Top', false],
  ['pants', 'Pants', false],
  ['socks', 'Socks', true],
  ['shoes', 'Shoes', false],
  ['bag', 'Bag', true],
];
export const SLOT_NAME = Object.fromEntries(SLOTS.map(([s, l]) => [s, l])) as Record<Slot, string>;

export const OCCASIONS: [string, string, number][] = [
  ['lounge', 'Lounge', 1],
  ['weekend', 'Weekend', 2],
  ['travel', 'Travel day', 2],
  ['smart', 'Smart casual', 3],
  ['office', 'Office', 4],
  ['dinner', 'Dinner out', 4.5],
];
export const WEATHER: [string, string][] = [['w', 'Warm'], ['m', 'Mild'], ['c', 'Cold']];
export const PALETTES: [string, string][] = [['a', 'Anything'], ['n', 'Neutrals'], ['e', 'Earthy'], ['c', 'One pop of color']];
export const WARDROBES: [string, string][] = [['m', "Men's"], ['w', "Women's"]];
export const FAM_NAME: Record<Fam, string> = { n: 'neutral', e: 'earth tones', b: 'blue', r: 'red', g: 'green' };

export const label = (list: [string, string, ...unknown[]][], v: string) => (list.find((x) => x[0] === v) || ['', v])[1];
export const money = (n: number) => '$' + (+n || 0).toFixed(2).replace(/\.00$/, '');
export const fitsWardrobe = (p: Pick<Product, 'g'>, g: string) => p.g === g || p.g === 'u';
export const isActive = (p?: Product | null): p is Product => !!p && p.status === 'active';

/** Image for a product: its own photo when set, else the generated illustration. `base` is the site base URL. */
export function imageFor(p: Pick<Product, 'id' | 'image'>, base: string): string {
  const b = base.endsWith('/') ? base : base + '/';
  if (p.image && /^https:\/\//.test(p.image)) return p.image;
  if (p.image && /^images\//.test(p.image)) return b + p.image;
  return `${b}img/${p.id}.svg`;
}
export const illustrationFor = (id: string, base: string) => `${base.endsWith('/') ? base : base + '/'}img/${id}.svg`;
