import { $, copyText } from './shared';

const root = $('cat-root');
const repo = root.dataset.repo || '';
const branch = root.dataset.branch || 'main';
const slug = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/%/g, 'pct').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 110);
const val = (id: string) => ($(id) as HTMLInputElement).value;
const checked = (id: string) => ($(id) as HTMLInputElement).checked;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// ---- filters ----
const rows = [...document.querySelectorAll<HTMLElement>('#clist .ci')];
function filter() {
  const g = val('f-g'), s = val('f-slot'), st = val('f-st'), q = val('f-q').trim().toLowerCase();
  let n = 0;
  for (const r of rows) {
    const show = (!g || r.dataset.g === g) && (!s || r.dataset.slot === s) && (!st || r.dataset.st === st) && (!q || (r.dataset.q || '').includes(q));
    r.hidden = !show;
    if (show) n++;
  }
  $('ccount').textContent = `${n} of ${rows.length} products`;
}
for (const id of ['f-g', 'f-slot', 'f-st']) $(id).addEventListener('change', filter);
$('f-q').addEventListener('input', filter);

// ---- copy CLI commands ----
$('clist').addEventListener('click', async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-cmd]');
  if (!b) return;
  const label = b.textContent;
  b.textContent = (await copyText(b.dataset.cmd || '')) ? 'Copied' : b.dataset.cmd || '';
  setTimeout(() => (b.textContent = label), 2200);
});

// ---- add-a-product file maker ----
const ed = $('ed') as HTMLFormElement;
const add = $('addbtn');
add.addEventListener('click', () => {
  ed.hidden = !ed.hidden;
  add.setAttribute('aria-expanded', String(!ed.hidden));
  if (!ed.hidden) { ed.scrollIntoView({ block: 'start' }); $('e-color').focus({ preventScroll: true }); }
});
$('e-cancel').addEventListener('click', () => { ed.hidden = true; add.setAttribute('aria-expanded', 'false'); add.focus(); });

let cli = '';
ed.addEventListener('submit', (e) => {
  e.preventDefault();
  const v = {
    g: val('e-g'), slot: val('e-slot'), color: val('e-color').trim(), name: val('e-name').trim(), hex: val('e-hex'),
    price: Math.round(parseFloat(val('e-price')) * 100) / 100, url: val('e-url').trim(), f: +val('e-f'),
    sea: (checked('e-sw') ? 'w' : '') + (checked('e-sm') ? 'm' : '') + (checked('e-sc') ? 'c' : '') || 'wmc',
    fam: val('e-fam'), bare: checked('e-bare'), catLink: false, status: 'active', source: 'manual', lastSeen: '', updated: today(),
  };
  const errs: string[] = [];
  if (!v.color) errs.push('a color name');
  if (!v.name) errs.push('a product name');
  if (!/^https:\/\/(www\.)?quince\.com\//.test(v.url)) errs.push('a link that starts with https://www.quince.com/');
  if (!(v.price >= 0)) errs.push('a price');
  $('e-err').textContent = errs.length ? `Add ${errs.join(', ')}.` : '';
  if (errs.length) { $('e-out').hidden = true; return; }

  const id = `${v.g}-${v.slot}-${slug(v.color + ' ' + v.name)}`;
  if (rows.some((r) => (r.dataset.q || '').endsWith(' ' + id))) {
    $('e-err').textContent = `${id} is already in the catalog. Edit that file instead.`;
    $('e-out').hidden = true;
    return;
  }
  const path = `src/data/products/${id}.json`;
  const body = JSON.stringify(v, null, 2) + '\n';
  const q = (s: string) => `"${s.replace(/(["\\$`])/g, '\\$1')}"`;
  cli = `npm run catalog -- add --g ${v.g} --slot ${v.slot} --color ${q(v.color)} --name ${q(v.name)} --url ${q(v.url)} --price ${v.price} --hex ${q(v.hex)} --fam ${v.fam} --f ${v.f} --sea ${v.sea}${v.bare ? ' --bare' : ''}`;
  $('e-path').textContent = path;
  $('e-json').textContent = body;
  const gh = document.getElementById('e-gh') as HTMLAnchorElement | null;
  if (gh && repo) gh.href = `https://github.com/${repo}/new/${branch}/src/data/products?filename=${encodeURIComponent(id + '.json')}&value=${encodeURIComponent(body)}`;
  $('e-out').hidden = false;
  $('e-msg').textContent = '';
  $('e-copy').focus();
});
$('e-copy').addEventListener('click', async () => { $('e-msg').textContent = (await copyText($('e-json').textContent || '')) ? 'Copied.' : 'Copy was blocked. Select the text instead.'; });
$('e-cli').addEventListener('click', async () => { $('e-msg').textContent = (await copyText(cli)) ? 'Command copied.' : cli; });
