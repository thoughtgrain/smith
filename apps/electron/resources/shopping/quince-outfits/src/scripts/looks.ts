import { lookFile, lookSlug, lookTotal, missingPieces } from '../lib/looks';
import { OCCASIONS, SLOTS, SLOT_NAME, WEATHER, illustrationFor, imageFor, label, money, type Look } from '../lib/types';
import { $, byId, catalog, copyText, esc, keepFocus, readLocal, writeLocal } from './shared';

const BY = byId(catalog());
const root = $('looks-root');
const base = root.dataset.base || '/';
const repo = root.dataset.repo || '';
const branch = root.dataset.branch || 'main';
let open: string | null = null;      // look whose share panel is open
let confirming: string | null = null; // look whose removal is being confirmed
let renaming: string | null = null;

function card(l: Look): string {
  const miss = missingPieces(l, BY);
  const tiles = SLOTS.filter(([s]) => l.ids[s]).map(([s]) => {
    const p = BY[l.ids[s]!];
    return p ? `<div class="tile${p.status === 'active' ? '' : ' gone'}"><img src="${esc(imageFor(p, base))}" data-fb="${esc(illustrationFor(p.id, base))}" alt="" referrerpolicy="no-referrer" loading="lazy"></div>` : '<div class="tile gone"></div>';
  }).join('');
  const id = esc(l.id);
  const file = `${lookSlug(l.name)}.json`;
  const ghNew = repo ? `https://github.com/${repo}/new/${branch}/src/data/looks?filename=${encodeURIComponent(file)}&value=${encodeURIComponent(lookFile(l))}` : '';
  return `<article class="lc${miss.length ? ' bad' : ''}" data-bad="${miss.length ? 1 : 0}" aria-labelledby="ln-${id}">
    <a class="mos" href="${esc(base)}?look=${encodeURIComponent(l.id)}" aria-hidden="true" tabindex="-1">${tiles}</a>
    <div class="meta">
    ${renaming === l.id
      ? `<form class="rn" data-rf="${id}" style="display:flex;gap:6px;flex-wrap:wrap;width:100%"><label class="sr" for="rn-${id}">Look name</label><input class="fld" id="rn-${id}" maxlength="80" value="${esc(l.name)}" style="flex:1 1 160px"><button class="btn pri sm" type="submit">Save name</button></form>`
      : `<h3 id="ln-${id}">${esc(l.name)}</h3>`}
    <p>${l.g === 'w' ? "Women's" : "Men's"} · ${esc(label(OCCASIONS, l.o))} · ${esc(label(WEATHER, l.w))}</p>
    <p class="price tot">${money(lookTotal(l, BY))}</p>
    ${miss.length
      ? `<span class="badge">${miss.length} piece${miss.length > 1 ? 's' : ''} unavailable</span><ul>${miss.map((m) => `<li>${SLOT_NAME[m.slot]}: ${esc(m.product ? m.product.name + ', ' + m.product.color : m.id + ' (removed)')}</li>`).join('')}</ul>`
      : '<span class="badge ok">All pieces in stock</span>'}
    <div class="b">
      ${miss.length ? `<a class="btn pri sm" href="${esc(base)}?look=${encodeURIComponent(l.id)}&fix=1">Fix with replacements</a>` : ''}
      <a class="btn sm" href="${esc(base)}?look=${encodeURIComponent(l.id)}">Open in builder</a>
      <button class="btn sm quiet" type="button" data-share="${id}" aria-expanded="${open === l.id}">Share to repo</button>
      <button class="link" type="button" data-ren="${id}">Rename</button>
      ${confirming === l.id
        ? `<button class="btn sm dng" type="button" data-yes="${id}">Confirm remove</button><button class="link" type="button" data-no="${id}">Keep</button>`
        : `<button class="link" type="button" data-del="${id}">Remove</button>`}
    </div>
    ${open === l.id ? `<div class="share">
      <p>Add this file to the repo as <code>src/data/looks/${esc(file)}</code>. The next deploy publishes it to everyone.</p>
      <pre><code>${esc(lookFile(l))}</code></pre>
      <div class="b"><button class="btn sm" type="button" data-cp="${id}">Copy file contents</button>
      ${ghNew ? `<a class="btn pri sm" href="${esc(ghNew)}" target="_blank" rel="noopener">Create file on GitHub<span class="sr"> (opens github.com)</span></a>` : ''}
      <span class="msg" role="status" id="cpm-${id}"></span></div></div>` : ''}
    </div>
  </article>`;
}

function render() {
  const only = ($('onlybad') as HTMLInputElement).checked;
  const list = readLocal().filter((l) => !only || missingPieces(l, BY).length);
  keepFocus(() => {
    $('local').innerHTML = list.length ? list.map(card).join('')
      : `<p class="empty">${only ? 'Nothing here needs a swap.' : 'Nothing saved in this browser yet. Build a look and press “Save look.”'}</p>`;
  });
  // Shared cards are rendered at build time; the filter just hides them.
  document.querySelectorAll<HTMLElement>('#shared .lc').forEach((el) => (el.hidden = only && el.dataset.bad !== '1'));
  if (renaming) { const i = document.getElementById('rn-' + renaming) as HTMLInputElement | null; if (i) { i.focus(); i.select(); } }
}

$('onlybad').addEventListener('change', render);
$('local').addEventListener('click', async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
  if (!b) return;
  const d = b.dataset;
  const list = readLocal();
  if (d.share) { open = open === d.share ? null : d.share; return render(); }
  if (d.ren) { renaming = d.ren; return render(); }
  if (d.del) { confirming = d.del; render(); document.querySelector<HTMLElement>(`[data-yes="${CSS.escape(d.del)}"]`)?.focus(); return; }
  if (d.no) { confirming = null; render(); document.querySelector<HTMLElement>(`[data-del="${CSS.escape(d.no)}"]`)?.focus(); return; }
  if (d.yes) { writeLocal(list.filter((l) => l.id !== d.yes)); confirming = null; render(); $('local').focus?.(); return; }
  if (d.cp) {
    const l = list.find((x) => x.id === d.cp);
    if (!l) return;
    const ok = await copyText(lookFile(l));
    const m = document.getElementById('cpm-' + d.cp);
    if (m) m.textContent = ok ? 'Copied.' : 'Copy was blocked. Select the text above instead.';
  }
});
$('local').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target as HTMLFormElement;
  const id = f.dataset.rf;
  const v = (f.querySelector('input') as HTMLInputElement).value.trim().slice(0, 80);
  const list = readLocal();
  const l = list.find((x) => x.id === id);
  if (l && v) { l.name = v; writeLocal(list); }
  renaming = null;
  render();
  document.querySelector<HTMLElement>(`[data-ren="${CSS.escape(id || '')}"]`)?.focus();
});
render();
