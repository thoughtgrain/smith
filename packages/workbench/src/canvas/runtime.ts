/**
 * The canvas runtime: the small script every frame runs, and the srcdoc that carries it.
 *
 * It measures every `[data-wb-id]` element and reports the boxes to the host whenever layout
 * settles (load, fonts, resize, DOM changes), and it applies the host's instant previews. It
 * never acts on a message that isn't from its parent window, on this protocol, with its nonce.
 *
 * The srcdoc sets a Content Security Policy: no network at all, inline styles, data and blob
 * images, and only the script carrying this load's nonce. Project code can't phone home from the
 * canvas, and a `<script>` in a model's markup doesn't run.
 */

import { CANVAS_PROTOCOL, MAX_CLASSES, MAX_NODES, MAX_STYLE_VALUE, MAX_TEXT_LENGTH } from './protocol'

/** The runtime's source, with the nonce filled in. Plain ES2017 with no dependencies. */
export function runtimeSource(nonce: string): string {
  if (!/^[0-9a-f]{16,64}$/.test(nonce)) throw new Error('The nonce must be hex')
  return `(() => {
  const PROTOCOL = ${JSON.stringify(CANVAS_PROTOCOL)};
  const NONCE = ${JSON.stringify(nonce)};
  const MAX_NODES = ${MAX_NODES};
  const MAX_CLASSES = ${MAX_CLASSES};
  const MAX_TEXT = ${MAX_TEXT_LENGTH};
  const ID = /^r\\d{1,4}(\\.\\d{1,4}){0,48}$/;
  const TOKEN = /^[^\\s"'<>\`]{1,200}$/;
  const MAX_STYLE_VALUE = ${MAX_STYLE_VALUE};
  const STYLE_PROPERTY = /^(--[\\w-]{1,62}|-?[a-z][a-z-]{0,62})$/;
  const STYLE_VALUE = /^[^;{}<>]*$/;
  const originals = new Map();
  let queued = false;

  const post = (message) => parent.postMessage(Object.assign({ protocol: PROTOCOL, nonce: NONCE }, message), '*');

  const measure = () => {
    queued = false;
    const nodes = [];
    const els = document.querySelectorAll('[data-wb-id]');
    for (let i = 0; i < els.length && nodes.length < MAX_NODES; i++) {
      const el = els[i];
      const id = el.getAttribute('data-wb-id');
      if (!ID.test(id)) continue;
      const r = el.getBoundingClientRect();
      nodes.push({ id, x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height });
    }
    // The body's own height, not the document's: the document is never shorter than the
    // iframe, so measuring it would stop a frame from ever shrinking
    let bottom = document.body.scrollHeight;
    for (const n of nodes) bottom = Math.max(bottom, n.y + n.h);
    post({ type: 'layout', nodes, width: document.documentElement.scrollWidth, height: Math.ceil(bottom) });
  };
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => requestAnimationFrame(measure));
  };

  const find = (id) => ID.test(id) ? document.querySelector('[data-wb-id="' + id + '"]') : null;
  const remember = (el, key, value) => {
    const saved = originals.get(el) || {};
    if (!(key in saved)) saved[key] = value;
    originals.set(el, saved);
  };

  addEventListener('message', (event) => {
    if (event.source !== parent) return;
    const m = event.data;
    if (!m || m.protocol !== PROTOCOL || m.nonce !== NONCE) return;
    try {
      if (m.type === 'measure') return schedule();
      if (m.type === 'preview') {
        const el = find(m.id);
        if (!el || !Array.isArray(m.classes) || m.classes.length > MAX_CLASSES || !m.classes.every((c) => TOKEN.test(c))) return;
        remember(el, 'className', el.getAttribute('class') || '');
        el.setAttribute('class', m.classes.join(' '));
        return schedule();
      }
      if (m.type === 'style') {
        const el = find(m.id);
        if (!el || typeof m.property !== 'string' || typeof m.value !== 'string') return;
        if (!STYLE_PROPERTY.test(m.property) || m.value.length > MAX_STYLE_VALUE || !STYLE_VALUE.test(m.value)) return;
        remember(el, 'style', el.getAttribute('style'));
        if (m.value) el.style.setProperty(m.property, m.value);
        else el.style.removeProperty(m.property);
        return schedule();
      }
      if (m.type === 'text') {
        const el = find(m.id);
        if (!el || typeof m.text !== 'string' || m.text.length > MAX_TEXT) return;
        remember(el, 'text', el.textContent);
        el.textContent = m.text;
        return schedule();
      }
      if (m.type === 'reset') {
        originals.forEach((saved, el) => {
          if ('className' in saved) el.setAttribute('class', saved.className);
          if ('text' in saved) el.textContent = saved.text;
          if ('style' in saved) {
            if (saved.style === null) el.removeAttribute('style');
            else el.setAttribute('style', saved.style);
          }
        });
        originals.clear();
        return schedule();
      }
    } catch (err) {
      post({ type: 'error', message: String(err && err.message || err) });
    }
  });

  new ResizeObserver(schedule).observe(document.documentElement);
  new MutationObserver(schedule).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  if (document.fonts) document.fonts.ready.then(schedule);
  addEventListener('load', schedule);
  schedule();
})();`
}

export interface FrameDocument {
  /** The rendered markup for the frame's body */
  body: string
  /** CSS for the frame: the project's compiled Tailwind and anything else it needs */
  css: string
  /** The frame's lang attribute */
  lang?: string
}

/** Keeps CSS from closing its own <style> element */
export function escapeStyle(css: string): string {
  return css.replace(/<\/(style)/gi, '<\\/$1')
}

/** The whole document a frame renders, as a srcdoc string */
export function buildSrcdoc(doc: FrameDocument, nonce: string): string {
  const csp = [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'font-src data:',
    `script-src 'nonce-${nonce}'`,
  ].join('; ')
  const lang = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(doc.lang ?? '') ? doc.lang : 'en'
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<style>${escapeStyle(doc.css)}</style>
<style>html,body{margin:0;min-height:0}body{overflow:hidden}[data-wb-expr]{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.85em;opacity:.7}[data-wb-component-empty]{display:block;padding:12px;border:1px dashed currentColor;opacity:.6;font:12px ui-monospace,SFMono-Regular,Menlo,monospace}</style>
</head>
<body>
${doc.body}
<script nonce="${nonce}">${runtimeSource(nonce)}</script>
</body>
</html>`
}
