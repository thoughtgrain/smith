/**
 * Rendered text contrast for the Writing screens: opens each Writing entry of the playground (and the
 * glyph picker) in light and dark, drives the states that matter (a selection, the Margin working,
 * a pending proposal and its card, an accepted one, the @ menu, every daily prompt state), and
 * checks every piece of text against the background it actually sits on, tints included.
 *
 *     cd apps/electron && bun run contrast:writing
 *
 * The theme test (theme-roles.test.ts) checks the colour roles themselves; this checks how the
 * components use them. Exits 1 when any enabled text is under 4.5:1 (3:1 for large text).
 */
const { chromium } = require('playwright')
const { audit } = require('./audit-lib.cjs')
const { spawn } = require('node:child_process')
const { join } = require('node:path')
const PORT = Number(process.env.CONTRAST_PORT || 5197)
const URL = `http://localhost:${PORT}/playground.html`
const results = []
async function openEntry(p, cat, entry) {
  // Fresh page per entry, so one scene's state never leaks into the next
  await p.goto(URL, { waitUntil: 'load', timeout: 240000 })
  await p.waitForSelector('text=PRIMITIVES', { timeout: 240000 })
  const item = p.getByRole('button', { name: entry, exact: true }).first()
  if (!(await item.isVisible().catch(() => false))) await p.getByRole('button', { name: new RegExp('^' + cat, 'i') }).first().click()
  await item.click()
  await p.waitForTimeout(700)
}
// Marks the preview area (the component's card and anything floating) for the audit
async function scope(p, inner) {
  await p.evaluate(sel => {
    document.querySelectorAll('[data-audit]').forEach(n => n.removeAttribute('data-audit'))
    const el = document.querySelector(sel)
    let n = el
    for (let i = 0; i < 12 && n && !(n.className || '').toString().includes('rounded-xl'); i++) n = n.parentElement
    ;(n || el)?.setAttribute('data-audit', '')
  }, inner)
}
async function both(p, label, inner, extra = []) {
  for (const mode of ['light', 'dark']) {
    await p.emulateMedia({ colorScheme: mode })
    await p.waitForTimeout(250)
    await scope(p, inner)
    results.push(...await audit(p, '[data-audit]', `${label} (${mode})`))
    for (const sel of extra) results.push(...await audit(p, sel, `${label} floating (${mode})`))
  }
  await p.emulateMedia({ colorScheme: 'light' })
}
async function startPlayground() {
  // Its own process group, so stopping it also stops the server npx starts under it
  const vite = spawn('npx', ['vite', 'dev', '--port', String(PORT), '--strictPort'], { cwd: join(__dirname, '..', '..'), stdio: ['ignore', 'pipe', 'ignore'], detached: true })
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The playground did not start')), 120000)
    // The banner is coloured, so match without the escape codes
    vite.stdout.on('data', d => { if (String(d).replace(/\u001b\[[0-9;]*m/g, '').includes(`localhost:${PORT}`)) { clearTimeout(timer); resolve() } })
  })
  return vite
}
;(async () => {
  const vite = await startPlayground()
  const b = await chromium.launch()
  const p = await b.newPage({ viewport: { width: 1600, height: 900 } })

  // Writing column: a pending Margin proposal with its card, then accepted, a question answered
  await openEntry(p, 'Writing', 'Writing column')
  const line = p.locator('.cm-line', { hasText: 'Writing is the part of the app' })
  await line.click({ position: { x: 2, y: 8 } }); await p.keyboard.press('Home'); await p.keyboard.press('Shift+End')
  await both(p, 'Writing, text selected', '[data-writing-editor]')
  await p.getByRole('button', { name: 'Comment', exact: true }).click(); await p.waitForTimeout(300)
  await p.keyboard.type('Tighten this.'); await p.keyboard.press('Enter'); await p.waitForTimeout(200)
  await both(p, 'Writing, Margin working', '[data-writing-editor]')
  await p.waitForTimeout(1200)
  await both(p, 'Writing, proposal pending', '[data-writing-editor]', ['[role=group].glass-control'])
  await p.getByRole('button', { name: 'Accept' }).click(); await p.waitForTimeout(300)
  await both(p, 'Writing, accepted', '[data-writing-editor]')
  await p.locator('.cm-content').click({ position: { x: 5, y: 5 } })
  await p.keyboard.press('Control+End'); await p.keyboard.press('Enter'); await p.keyboard.type('See @'); await p.waitForTimeout(400)
  await both(p, 'Writing, @ menu', '[data-writing-editor]', ['.cm-tooltip-autocomplete'])
  await p.keyboard.press('Escape')

  await openEntry(p, 'Writing', 'Daily prompt')
  for (const v of ['ready', 'noLocalModel', 'error', 'hidden']) {
    await p.locator('select').first().selectOption(v).catch(() => {}); await p.waitForTimeout(250)
    await both(p, `Daily prompt ${v}`, 'p.mt-4')
  }
  await openEntry(p, 'Writing', 'Today calendar')
  await both(p, 'Calendar', 'table[role=grid]')
  await openEntry(p, 'Writing', 'Writing settings')
  await both(p, 'Writing settings', '[data-layout="settings-row"]')
  await openEntry(p, 'Icons', 'Glyph picker')
  await p.getByRole('button', { name: 'Change icon for Mail' }).click(); await p.waitForTimeout(300)
  await p.keyboard.type('check'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(200)
  await both(p, 'Glyph picker', 'button[aria-label="Change icon for Mail"]', ['[data-slot=popover-content]'])

  const byKey = new Map()
  for (const r of results) {
    const k = `${r.text}|${r.fg}|${r.bg}`
    if (!byKey.has(k)) byKey.set(k, r)
  }
  for (const r of byKey.values()) console.log(`${r.ratio}:1 (need ${r.need})${r.disabled ? ' [disabled]' : ''}  ${r.label}  "${r.text}"  ${r.fg} on ${r.bg}  .${r.cls}`)
  const failing = [...byKey.values()].filter(r => !r.disabled)
  console.log(`\n${failing.length} failing text/background pairs (${byKey.size - failing.length} more on disabled controls, which WCAG exempts)`)
  await b.close()
  try { process.kill(-vite.pid, 'SIGTERM') } catch {}
  process.exit(failing.length ? 1 : 0)
})().catch(err => { console.error(err); process.exit(2) })
