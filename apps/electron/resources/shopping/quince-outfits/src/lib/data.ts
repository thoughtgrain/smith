// Build-time access to the repo data. Pages call these; the browser gets the
// results embedded as JSON so the builder works with no server.
import { getCollection, getEntry } from 'astro:content';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Look, Product } from './types';

// ---- private photos (your computer only) ----
// `npm run photos` writes .private/photos.json (gitignored). It's used by
// `npm run dev`, or a local build with PRIVATE_PHOTOS=1, and never on CI,
// so the public GitHub Pages site always ships illustrations.
const PRIVATE_FILE = join(process.cwd(), '.private/photos.json');
function readPrivate(): Record<string, string> {
  if (process.env.CI || process.env.GITHUB_ACTIONS) return {};
  if (!import.meta.env.DEV && process.env.PRIVATE_PHOTOS !== '1') return {};
  if (!existsSync(PRIVATE_FILE)) return {};
  try {
    const photos = JSON.parse(readFileSync(PRIVATE_FILE, 'utf8')).photos || {};
    return Object.fromEntries(Object.entries(photos).filter(([, u]) => typeof u === 'string' && /^https:\/\//.test(u as string))) as Record<string, string>;
  } catch { return {}; }
}
const PRIVATE = readPrivate();
export const PRIVATE_PHOTOS = Object.keys(PRIVATE).length;

export async function loadProducts(): Promise<Product[]> {
  return (await getCollection('products')).map((e) => {
    const p = { id: e.id, ...e.data } as Product;
    return !p.image && PRIVATE[p.id] ? { ...p, image: PRIVATE[p.id], privatePhoto: true } : p;
  });
}

export async function loadLooks(): Promise<Look[]> {
  return (await getCollection('looks'))
    .map((e) => ({ id: e.id, ...e.data, shared: true }) as Look)
    .sort((a, b) => (b.created || '').localeCompare(a.created || '') || a.name.localeCompare(b.name));
}

export async function loadSync() {
  const e = await getEntry('sync', 'report');
  return e ? e.data : null;
}

/** JSON safe to place inside <script type="application/json">. */
export const embed = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');

/** Join a path onto the configured base, for GitHub Pages project sites. */
export const href = (p = '') => {
  const b = import.meta.env.BASE_URL;
  return (b.endsWith('/') ? b : b + '/') + p.replace(/^\//, '');
};

/** owner/repo and branch, set by the deploy workflow. Empty locally. */
export const REPO = (import.meta.env.PUBLIC_REPO as string) || '';
export const BRANCH = (import.meta.env.PUBLIC_BRANCH as string) || 'main';
export const ghUrl = (action: 'new' | 'edit' | 'delete' | 'blob', path: string, q = '') =>
  REPO ? `https://github.com/${REPO}/${action}/${BRANCH}/${path}${q}` : '';
