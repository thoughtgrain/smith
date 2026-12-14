// Availability check for saved looks. Used at build time (looks page, deploy
// check script mirrors it) and in the browser for looks saved locally.
import { SLOTS, type Look, type Product, type Slot } from './types';

export interface Missing { slot: Slot; id: string; product: Product | null }

export function missingPieces(look: Pick<Look, 'ids'>, byId: Record<string, Product>): Missing[] {
  const out: Missing[] = [];
  for (const [slot] of SLOTS) {
    const id = look.ids?.[slot];
    if (!id) continue;
    const p = byId[id] || null;
    if (!p || p.status !== 'active') out.push({ slot, id, product: p });
  }
  return out;
}

export const lookTotal = (look: Pick<Look, 'ids'>, byId: Record<string, Product>) =>
  SLOTS.reduce((t, [s]) => t + (look.ids?.[s] && byId[look.ids[s]!] ? byId[look.ids[s]!].price : 0), 0);

/** A look as a file body for src/data/looks/<id>.json */
export function lookFile(l: Look): string {
  const { name, g, o, w, p, ids } = l;
  return JSON.stringify({ name, g, o, w, p, ids, created: l.created || new Date().toISOString().slice(0, 10) }, null, 2) + '\n';
}

export const lookSlug = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'look';
