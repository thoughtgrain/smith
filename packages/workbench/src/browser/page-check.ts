/**
 * The verify loop's check on the running page (docs/workbench/plan.md → The agent): after a turn,
 * when the project is open in the browser, Workbench looks at the page as rendered, which the
 * source checks can't see: text contrast against what's actually behind it, and names on
 * controls whose words come from data or components.
 *
 * Dependency-free on purpose: a script run in the page with the browser pane's evaluate, its answer
 * bounded and checked (`parsePageCheck`) like any page output. It covers the WCAG 2.2 AA rules it
 * can measure reliably from the DOM:
 *
 *   contrast    text below 4.5:1 (3:1 for large text) against the nearest opaque background
 *   name        buttons, links, form fields and dialogs with no accessible name
 *   alt         images with no alt attribute
 *   target      buttons and links smaller than 24 by 24 CSS pixels (2.5.8)
 *
 * Keyboard scripts per pattern and the screenshot come later; contrast over images and gradients
 * is skipped rather than guessed.
 */

import type { CheckProblem, CheckResult } from '../agent/types'

export interface PageIssue {
  rule: 'contrast' | 'name' | 'alt' | 'target'
  /** A short description of the element: tag, words, classes */
  where: string
  detail: string
}

export const MAX_PAGE_ISSUES = 60

export const PAGE_CHECK_SCRIPT = `(() => {
  const out = [];
  const add = (rule, el, detail) => {
    if (out.length >= ${MAX_PAGE_ISSUES}) return;
    const words = (el.innerText || el.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim().slice(0, 40);
    const cls = (typeof el.className === 'string' ? el.className : '').split(/\\s+/).filter(Boolean).slice(0, 4).join('.');
    out.push({ rule, where: '<' + el.tagName.toLowerCase() + (cls ? ' .' + cls : '') + '>' + (words ? ' ' + words : ''), detail });
  };
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const background = (el) => {
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.backgroundImage && s.backgroundImage !== 'none') return null;
      const c = parse(s.backgroundColor);
      if (c && c.a >= 0.99) return c;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  };
  const name = (el) => {
    const label = el.getAttribute('aria-label'); if (label && label.trim()) return label;
    const by = el.getAttribute('aria-labelledby');
    if (by) { const t = by.split(/\\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ').trim(); if (t) return t; }
    if (el.labels && el.labels.length) { const t = Array.from(el.labels).map(l => l.textContent).join(' ').trim(); if (t) return t; }
    const text = (el.innerText || '').trim(); if (text) return text;
    const img = el.querySelector && el.querySelector('img[alt]'); if (img && img.getAttribute('alt').trim()) return img.getAttribute('alt');
    const title = el.getAttribute('title'); if (title && title.trim()) return title;
    if (el.tagName === 'INPUT' && ['submit', 'button', 'reset'].includes(el.type) && el.value) return el.value;
    return '';
  };
  // Text contrast: elements with their own text
  for (const el of document.body.querySelectorAll('*')) {
    if (out.length >= ${MAX_PAGE_ISSUES}) break;
    if (!Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    if (!visible(el)) continue;
    const s = getComputedStyle(el);
    const fg = parse(s.color); const bg = background(el);
    if (!fg || !bg || fg.a < 0.99) continue;
    const L1 = lum(fg), L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(s.fontSize); const bold = parseInt(s.fontWeight, 10) >= 700;
    const large = size >= 24 || (bold && size >= 18.66);
    const need = large ? 3 : 4.5;
    if (ratio < need) add('contrast', el, ratio.toFixed(2) + ':1, needs ' + need + ':1');
  }
  const controls = 'button, a[href], [role=button], [role=link], input:not([type=hidden]), select, textarea, dialog, [role=dialog], [role=alertdialog]';
  for (const el of document.body.querySelectorAll(controls)) {
    if (out.length >= ${MAX_PAGE_ISSUES}) break;
    if (!visible(el) && !el.matches('dialog, [role=dialog], [role=alertdialog]')) continue;
    if (!name(el)) add('name', el, 'no accessible name');
    if (el.matches('button, a[href], [role=button]') && visible(el)) {
      const r = el.getBoundingClientRect();
      const inline = el.tagName === 'A' && getComputedStyle(el).display === 'inline' && el.closest('p, li');
      if (!inline && (r.width < 24 || r.height < 24)) add('target', el, Math.round(r.width) + ' by ' + Math.round(r.height) + ' px, needs 24 by 24');
    }
  }
  for (const img of document.body.querySelectorAll('img:not([alt])')) {
    if (out.length >= ${MAX_PAGE_ISSUES}) break;
    if (visible(img)) add('alt', img, 'no alt');
  }
  return JSON.stringify({ url: location.pathname, issues: out });
})()`

const RULES = new Set(['contrast', 'name', 'alt', 'target'])

/** Bounds and checks what the page sent back */
export function parsePageCheck(raw: unknown): { url: string; issues: PageIssue[] } | null {
  if (typeof raw !== 'string' || raw.length > 200_000) return null
  try {
    const v = JSON.parse(raw) as { url?: unknown; issues?: unknown }
    if (!Array.isArray(v.issues)) return null
    const issues = v.issues
      .filter((i): i is PageIssue => !!i && typeof i === 'object' && RULES.has((i as PageIssue).rule))
      .slice(0, MAX_PAGE_ISSUES)
      .map(i => ({ rule: i.rule, where: String(i.where ?? '').slice(0, 160), detail: String(i.detail ?? '').slice(0, 120) }))
    return { url: typeof v.url === 'string' ? v.url.slice(0, 200) : '/', issues }
  } catch {
    return null
  }
}

const RULE_NAMES: Record<PageIssue['rule'], string> = {
  contrast: 'Text contrast',
  name: 'No accessible name',
  alt: 'Image without alt',
  target: 'Target smaller than 24 px',
}

/** The page check as one of a turn's checks */
export function pageCheckResult(parsed: { url: string; issues: PageIssue[] } | null, why?: string): CheckResult {
  if (!parsed) return { id: 'page', status: 'skipped', note: why ?? "The page couldn't be checked", problems: [] }
  const problems: CheckProblem[] = parsed.issues.map(i => ({ file: parsed.url, message: `${RULE_NAMES[i.rule]}: ${i.where} (${i.detail})` }))
  return { id: 'page', status: problems.length ? 'fail' : 'pass', note: problems.length ? undefined : `Checked ${parsed.url} as rendered`, problems }
}
