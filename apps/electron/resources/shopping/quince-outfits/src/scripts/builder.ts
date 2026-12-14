// The builder: a styled flat-lay of the current look, a tray for the selected
// piece (color swatches, a rail of alternatives, shuffle/lock/remove), and a
// row of alternate looks. All picking logic lives in ../lib/stylist.
import { buildOutfit, ctxFrom, lum, pick, ranked, rationale, BUILD_ORDER } from '../lib/stylist';
import { missingPieces } from '../lib/looks';
import {
  OCCASIONS, PALETTES, SLOTS, SLOT_NAME, WARDROBES, WEATHER, fitsWardrobe, illustrationFor, imageFor, isActive, label, money,
  type Look, type Outfit, type Product, type Slot,
} from '../lib/types';
import { $, byId, catalog, copyText, esc, hexOk, newId, pref, readJSON, readLocal, urlOk, writeLocal } from './shared';

const ALL = catalog();
const BY = byId(ALL);
const SHARED = readJSON<Look[]>('looks-data', []);
const BASE = $('build-root').dataset.base || '/';

type State = { g: string; o: string; w: string; p: string };
const valid = (list: [string, ...unknown[]][], v: string, d: string) => (list.some((x) => x[0] === v) ? v : d);
const saved = pref.get<Partial<State>>('qob-set', {});
const st: State = {
  g: valid(WARDROBES, saved.g || '', 'm'), o: valid(OCCASIONS, saved.o || '', 'weekend'),
  w: valid(WEATHER, saved.w || '', 'm'), p: valid(PALETTES, saved.p || '', 'a'),
};
let fit: Outfit = {};
let lock: Partial<Record<Slot, boolean>> = {};
let sel: Slot = 'shirt';
let alts: Outfit[] = [];
let editing: Look | null = null;

const ctx = () => ctxFrom(st);
const flash = (() => { let t: number | undefined; return (s: string) => { $('msg').textContent = s; clearTimeout(t); t = window.setTimeout(() => ($('msg').textContent = ''), 3500); }; })();
const imgTag = (p: Product, extra = '') =>
  `<img src="${esc(imageFor(p, BASE))}" data-fb="${esc(illustrationFor(p.id, BASE))}" alt="" referrerpolicy="no-referrer" decoding="async"${p.image ? ` class="photo${lum(p.hex) > 0.84 ? ' light' : ''}"` : ''}${extra}>`;

// ---------- layout of the flat-lay ----------
// Percent boxes on the surface: [left, top, width, rotate°, z]. Tops fill the
// upper row in order (outer, mid, top) so a missing layer leaves no hole.
const TOP_SPOTS: [number, number, number, number, number][] = [[1, 0, 44, -4, 2], [29, 2, 40, 3, 3], [56, 0, 42, 2, 2]];
const SPOT: Partial<Record<Slot, [number, number, number, number, number]>> = {
  pants: [28, 36, 38, -2, 4], socks: [68, 40, 24, 7, 3], shoes: [58, 60, 38, -1, 6], bag: [1, 56, 32, -4, 5],
};
function flatlay(o: Outfit, interactive: boolean): string {
  const tops = (['jacket', 'layer', 'shirt'] as Slot[]).filter((s) => o[s]);
  const topIdx = (i: number) => (tops.length === 1 ? 1 : tops.length === 2 ? i * 2 : i); // 1 top centered, 2 tops left and right
  const spot = (s: Slot) => (tops.includes(s) ? TOP_SPOTS[topIdx(tops.indexOf(s))] : SPOT[s]!);
  const pieces = SLOTS.filter(([s]) => o[s]).map(([s, name]) => {
    const p = o[s]!;
    const [l, t, w, r, z] = spot(s);
    const style = `left:${l}%;top:${t}%;width:${w}%;transform:rotate(${r}deg);z-index:${z}`;
    if (!interactive) return `<div class="pc" style="${style}">${imgTag(p, ' loading="lazy"')}</div>`;
    return `<button type="button" class="pc${isActive(p) ? '' : ' gone'}" data-pick="${s}" aria-pressed="${sel === s}" style="${style}"
      aria-label="${esc(`${name}: ${p.name}, ${p.color}, ${money(p.price)}${isActive(p) ? '' : ', no longer available'}`)}">
      ${imgTag(p)}<span class="pin" aria-hidden="true">${esc(p.name)} · ${money(p.price)}</span></button>`;
  }).join('');
  return pieces || '<p class="empty msg">No pieces match these settings.</p>';
}

// ---------- build ----------
const keepLocked = (): Outfit => { const k: Outfit = {}; for (const [s] of SLOTS) if (lock[s]) k[s] = fit[s] ?? null; return k; };
const sameLook = (a: Outfit, b: Outfit) => SLOTS.every(([s]) => (a[s]?.id ?? null) === (b[s]?.id ?? null));
function makeAlts() {
  alts = [];
  for (let tries = 0; alts.length < 4 && tries < 16; tries++) {
    const o = buildOutfit(ALL, ctx(), keepLocked());
    if (!sameLook(o, fit) && !alts.some((a) => sameLook(a, o))) alts.push(o);
  }
}
function build() {
  fit = buildOutfit(ALL, ctx(), keepLocked());
  if (!fit[sel]) sel = (SLOTS.find(([s]) => fit[s])?.[0]) || 'shirt';
  makeAlts();
  render();
}
function resock() { if (!lock.socks) fit.socks = fit.shoes && fit.shoes.bare ? null : pick(ALL, 'socks', fit, ctx()); }
function choose(s: Slot, p: Product | null) {
  fit[s] = p; lock[s] = true;
  if (s === 'shoes') resock();
  makeAlts(); render();
}

// ---------- render ----------
function render() {
  const c = ctx();
  const pcs = SLOTS.map(([s]) => fit[s]).filter(Boolean) as Product[];
  const total = money(pcs.reduce((a, x) => a + x.price, 0));
  $('lt').textContent = editing ? editing.name : `${label(OCCASIONS, c.o)} look, ${label(WEATHER, c.w).toLowerCase()} weather`;
  $('total').textContent = total;
  $('dock-total').textContent = total;
  $('count').textContent = `${pcs.length} pieces`;
  $('why').innerHTML = rationale(fit, c).map((t) => `<li${/no longer available/.test(t) ? ' class="bad"' : ''}>${esc(t)}</li>`).join('');

  const focusPick = (document.activeElement as HTMLElement)?.dataset?.pick;
  $('flatlay').innerHTML = flatlay(fit, true);
  $('flatlay').classList.toggle('has-sel', !!fit[sel]);
  if (focusPick) document.querySelector<HTMLElement>(`[data-pick="${focusPick}"]`)?.focus();

  renderTabs();
  renderTray();
  renderAlts();

  $('editing').hidden = !editing;
  $('upd').hidden = !editing || !!editing.shared;
  if (editing) $('editing').textContent = editing.shared
    ? `Opened the shared look “${editing.name}”. Save it to keep your own copy.`
    : `Editing “${editing.name}”, saved in this browser.`;
}

function renderTabs() {
  const focusTab = (document.activeElement as HTMLElement)?.dataset?.tab;
  $('tabs').innerHTML = SLOTS.map(([s, name, optional]) => {
    const p = fit[s];
    if (!p && !optional) return '';
    if (!p) return `<button type="button" class="add" role="tab" data-tab="${s}" aria-selected="${sel === s}">+ ${name}</button>`;
    return `<button type="button" role="tab" data-tab="${s}" aria-selected="${sel === s}" aria-controls="tray"><i style="background:${hexOk(p.hex)}"></i>${name}${lock[s] ? '<span class="sr">, locked</span> <span aria-hidden="true">·&#xFE0E;🔒&#xFE0E;</span>' : ''}</button>`;
  }).join('');
  if (focusTab) document.querySelector<HTMLElement>(`[data-tab="${focusTab}"]`)?.focus();
}

function renderTray() {
  const c = ctx();
  const s = sel, name = SLOT_NAME[s], p = fit[s] || null;
  const optional = SLOTS.find((x) => x[0] === s)![2];
  const prevFocus = (document.activeElement as HTMLElement)?.dataset;
  const others = { ...fit, [s]: null };
  const seen = new Set<string>();
  const options = ranked(ALL, s, others, c).map((x) => x[0]).filter((x) => { const k = x.id; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 18);
  const siblings = p ? ALL.filter((x) => x.slot === s && x.name === p.name && fitsWardrobe(x, c.g) && isActive(x)) : [];
  const link = p && urlOk(p.url);
  $('tray').setAttribute('aria-label', name);
  $('tray').innerHTML = `
    <div class="th">
      <div>
        <p class="crumb" style="margin:0 0 4px">${name}${lock[s] ? ' · locked' : ''}</p>
        ${p ? `<h2>${esc(p.name)}</h2><div class="cl">${esc(p.color)}${isActive(p) ? '' : ' · <span class="badge">No longer available</span>'}</div><div class="pr price">${money(p.price)}</div>`
          : `<h2>${s === 'socks' && fit.shoes?.bare ? 'No socks: these shoes are worn bare-ankle' : `No ${name.toLowerCase()} in this look`}</h2>`}
      </div>
      <div class="tools">
        <button class="btn sm" type="button" data-act="shuffle">↻ Shuffle</button>
        ${p ? `<button class="btn sm quiet" type="button" data-act="lock" aria-pressed="${!!lock[s]}">${lock[s] ? 'Locked' : 'Lock'}</button>` : ''}
        ${p && optional ? `<button class="btn sm quiet" type="button" data-act="remove">Remove</button>` : ''}
        ${link ? `<a class="link" href="${esc(link)}" target="_blank" rel="noopener">${p!.catLink ? 'Shop socks' : 'View on Quince'}<span class="sr"> (opens quince.com)</span> ↗</a>` : ''}
      </div>
    </div>
    ${siblings.length > 1 ? `<div class="sw-row" role="group" aria-label="Colors"><span class="lbl">Color</span>${siblings.map((x) =>
      `<button type="button" class="swatch" data-color="${esc(x.id)}" style="background:${hexOk(x.hex)}" aria-pressed="${x.id === p!.id}" aria-label="${esc(x.color)}" title="${esc(x.color)}"></button>`).join('')}</div>` : ''}
    <div class="rail-h"><h3 id="rail-h">${p ? `Other ${name.toLowerCase()} options` : `Add a ${name.toLowerCase()}`}</h3>
      <div><button class="arrow" type="button" data-rail="-1" aria-label="Previous options">←</button><button class="arrow" type="button" data-rail="1" aria-label="Next options">→</button></div></div>
    <div class="rail" id="rail" role="list" aria-labelledby="rail-h">${options.map((x) =>
      `<button type="button" class="opt" role="listitem" data-opt="${esc(x.id)}" aria-current="${p?.id === x.id}">
        <div class="tile">${imgTag(x, ' loading="lazy"')}</div><b>${esc(x.name)}</b><span>${esc(x.color)}</span><span>${money(x.price)}${x.sea.includes(c.w) ? '' : ' · off-season'}</span></button>`).join('')}</div>`;
  if (prevFocus) for (const k of ['act', 'color', 'opt']) if (prevFocus[k]) { document.querySelector<HTMLElement>(`#tray [data-${k}="${CSS.escape(prevFocus[k]!)}"]`)?.focus(); break; }
}

function renderAlts() {
  $('alts').innerHTML = alts.map((o, i) => {
    const n = SLOTS.filter(([s]) => o[s]).length;
    const t = SLOTS.reduce((a, [s]) => a + (o[s]?.price || 0), 0);
    return `<button type="button" data-alt="${i}" aria-label="Use alternate look ${i + 1}: ${esc(SLOTS.filter(([s]) => o[s]).map(([s]) => o[s]!.name).join(', '))}">
      <div class="flatlay">${flatlay(o, false)}</div><b>Look ${i + 2}</b><span class="msg">${n} pieces · ${money(t)}</span></button>`;
  }).join('');
}

// ---------- events ----------
const syncRadios = () => { for (const k of ['g', 'o', 'w', 'p'] as const) { const r = document.querySelector<HTMLInputElement>(`input[name="${k}"][value="${st[k]}"]`); if (r) r.checked = true; } };
$('ctrl').addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement; const k = t.name as keyof State; if (!k) return;
  if (k === 'g') { lock = {}; fit = {}; editing = null; }
  st[k] = t.value; pref.set('qob-set', st); build();
});
$('ctrl').addEventListener('submit', (e) => { e.preventDefault(); build(); });
$('dock-go').addEventListener('click', build);
$('dock-save').addEventListener('click', () => ($('save') as HTMLButtonElement).click());

$('flatlay').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pick]'); if (!b) return;
  sel = b.dataset.pick as Slot; render();
  if (matchMedia('(max-width: 960px)').matches) $('tabs').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
});
$('tabs').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]'); if (!b) return;
  sel = b.dataset.tab as Slot; render();
});
$('tabs').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  const tabs = [...$('tabs').querySelectorAll<HTMLElement>('[data-tab]')];
  const i = tabs.findIndex((t) => t.dataset.tab === sel);
  const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
  if (n) { sel = n.dataset.tab as Slot; render(); document.querySelector<HTMLElement>(`[data-tab="${sel}"]`)?.focus(); e.preventDefault(); }
});
$('tray').addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!el) return;
  const d = el.dataset, s = sel;
  if (d.act === 'shuffle') {
    const cur = fit[s];
    const list = ranked(ALL, s, { ...fit, [s]: null }, ctx()).slice(0, 8).map((x) => x[0]).filter((x) => !cur || x.id !== cur.id);
    if (list.length) { fit[s] = list[Math.floor(Math.random() * Math.min(4, list.length))]; if (s === 'shoes') resock(); makeAlts(); render(); }
  } else if (d.act === 'lock') { lock[s] = !lock[s]; render(); }
  else if (d.act === 'remove') { choose(s, null); }
  else if (d.color) choose(s, BY[d.color] || null);
  else if (d.opt) choose(s, BY[d.opt] || null);
  else if (d.rail) { const r = $('rail'); r.scrollBy({ left: Math.sign(+d.rail) * r.clientWidth * 0.8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
});
$('tray').addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  if (!t.dataset.opt || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
  const sib = (e.key === 'ArrowRight' ? t.nextElementSibling : t.previousElementSibling) as HTMLElement | null;
  if (sib) { sib.focus(); sib.scrollIntoView({ block: 'nearest', inline: 'nearest' }); e.preventDefault(); }
});
$('alts').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-alt]'); if (!b) return;
  fit = alts[+b.dataset.alt!]; makeAlts(); render();
  $('flatlay').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  flash('Swapped in that look.');
});

// ---------- save, update, copy ----------
const ids = () => Object.fromEntries(SLOTS.map(([s]) => [s, fit[s]?.id ?? null])) as Look['ids'];
const autoName = () => `${label(OCCASIONS, st.o)}, ${label(WEATHER, st.w).toLowerCase()} · ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
$('save').addEventListener('click', () => {
  const list = readLocal();
  const look: Look = { id: newId(), name: editing?.shared ? `${editing.name} (copy)` : autoName(), g: st.g as Look['g'], o: st.o, w: st.w as Look['w'], p: st.p, ids: ids(), created: new Date().toISOString().slice(0, 10), shared: false };
  list.unshift(look);
  if (!writeLocal(list)) return flash('This browser blocks saving.');
  editing = look; flash('Saved. Find it under Saved looks.'); render();
});
$('upd').addEventListener('click', () => {
  if (!editing || editing.shared) return;
  const list = readLocal(); const l = list.find((x) => x.id === editing!.id);
  if (!l) return flash('That look was removed. Save it again.');
  Object.assign(l, { g: st.g, o: st.o, w: st.w, p: st.p, ids: ids() }); writeLocal(list); editing = l; flash('Look updated.');
});
$('copy').addEventListener('click', async () => {
  const lines = SLOTS.filter(([s]) => fit[s]).map(([s, l]) => { const p = fit[s]!; return `${l}: ${p.name}, ${p.color}, ${money(p.price)}${isActive(p) ? '' : ' (unavailable)'}\n  ${p.url}`; });
  lines.push('Total: ' + $('total').textContent);
  flash((await copyText(lines.join('\n'))) ? 'Copied.' : 'Copy was blocked here.');
});

// ---------- open a saved look: ?look=<id>[&fix=1] ----------
function openLook(l: Look, fix: boolean) {
  st.g = l.g; st.o = valid(OCCASIONS, l.o, st.o); st.w = l.w; st.p = valid(PALETTES, l.p || 'a', st.p);
  syncRadios();
  const miss = new Set(missingPieces(l, BY).map((m) => m.slot));
  fit = {}; lock = {};
  for (const [s] of SLOTS) { const id = l.ids[s]; fit[s] = id ? BY[id] ?? null : null; lock[s] = !(fix && miss.has(s)); }
  if (fix) { const c = ctx(); for (const s of BUILD_ORDER) if (miss.has(s)) fit[s] = s === 'socks' ? (fit.shoes?.bare ? null : pick(ALL, 'socks', fit, c)) : pick(ALL, s, fit, c); }
  editing = l;
  sel = [...miss][0] || (SLOTS.find(([s]) => fit[s])?.[0]) || 'shirt';
  makeAlts(); render();
  if (fix) flash(miss.size ? `Picked replacements for ${miss.size} missing piece${miss.size > 1 ? 's' : ''}. Review them, then save.` : 'Every piece is still in stock.');
}

syncRadios();
const q = new URLSearchParams(location.search);
const want = q.get('look');
const target = want ? [...readLocal(), ...SHARED].find((l) => l.id === want) : null;
if (target) openLook(target, q.get('fix') === '1'); else build();
