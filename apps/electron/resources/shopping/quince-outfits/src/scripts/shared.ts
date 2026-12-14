// Browser helpers shared by the page scripts.
import type { Look, Product } from '../lib/types';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const hexOk = (h?: string) => (h && /^#[0-9a-f]{6}$/i.test(h) ? h : '#888888');
export const urlOk = (u?: string) => (u && /^https:\/\//.test(u) ? u : '');

export function readJSON<T>(id: string, fallback: T): T {
  try { return JSON.parse(document.getElementById(id)?.textContent || '') as T; } catch { return fallback; }
}

export const catalog = () => readJSON<Product[]>('catalog-data', []);
export const byId = (list: Product[]) => Object.fromEntries(list.map((p) => [p.id, p])) as Record<string, Product>;

// Looks saved in this browser. Shared looks live in the repo (src/data/looks).
const KEY = 'qob-looks';
export function readLocal(): Look[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.map((l) => ({ ...l, shared: false })) : [];
  } catch { return []; }
}
export function writeLocal(list: Look[]): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(list.map(({ shared, ...l }) => l))); return true; } catch { return false; }
}

export const pref = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } },
};

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/** Run a re-render without losing keyboard focus on the element the person was using. */
export function keepFocus(fn: () => void) {
  const a = document.activeElement as HTMLElement | null;
  const id = a?.id;
  const data = a?.dataset ? { ...a.dataset } : null;
  fn();
  if (id && document.getElementById(id)) { document.getElementById(id)!.focus(); return; }
  if (data) for (const [k, v] of Object.entries(data)) {
    const el = document.querySelector<HTMLElement>(`[data-${k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}="${CSS.escape(v || '')}"]`);
    if (el) { el.focus(); return; }
  }
}

export const newId = () => 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// If a product's own photo fails to load, fall back to its generated illustration.
document.addEventListener('error', (e) => {
  const img = e.target as HTMLImageElement;
  if (img?.tagName === 'IMG' && img.dataset.fb && img.src !== img.dataset.fb) img.src = img.dataset.fb;
}, true);
