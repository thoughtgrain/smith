#!/usr/bin/env bun
/**
 * Workbench's Phase 1 slice, end to end, without the desktop app (docs/workbench/plan.md → step 7):
 *
 *   1. New project in a temp folder, and its packages installed (downloads from the npm registry)
 *   2. Open in browser: the project's own Vite dev server, shown in a real Chromium page that
 *      stands in for Smith's browser pane (same three calls: navigate, evaluate, focus)
 *   3. Pick from page: the picker script, then a real click on the heading
 *   4. The pick is matched to the layer in src/App.tsx
 *   5. An inspector edit on that layer is written: a declaration in its CSS module rule, and its words
 *   6. Vite's hot reload shows it on the page, without a reload
 *   7. The verify loop's page check flags text that loses contrast on the rendered page
 *
 *   bun scripts/workbench/round-trip.ts          prints each step; exit 1 on the first failure
 *
 * Needs network for step 1, and Playwright's Chromium (preinstalled in Smith's cloud containers).
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright'
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import { ProjectRegistry } from '@craft-agent/workbench'
import { TurnStore } from '@craft-agent/workbench/agent'
import { PAGE_CHECK_SCRIPT, parsePageCheck } from '@craft-agent/workbench/browser'
import { registerWorkbenchHandlers } from '../../packages/server-core/src/handlers/rpc/workbench'

const step = (n: number, what: string) => console.log(`\n${n}. ${what}`)
const ok = (what: string) => console.log(`   ok  ${what}`)
function fail(what: string): never { console.error(`   !!  ${what}`); process.exit(1) }

const handlers = new Map<string, (...a: unknown[]) => Promise<unknown>>()
const server = {
  handle: (c: string, h: (...a: unknown[]) => Promise<unknown>) => handlers.set(c, h),
  push() {}, invokeClient: async () => undefined, hasClientCapability: () => false, findClientsWithCapability: () => [],
}
const call = <T>(channel: string, ...args: unknown[]) => handlers.get(channel)!({ clientId: 'x', workspaceId: null, webContentsId: null }, ...args) as Promise<T>

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
// Smith's browser pane, as far as the round trip uses it
const browserPaneManager = {
  createForSessionAsync: async () => 'pane-1',
  navigate: async (_id: string, url: string) => { await page.goto(url, { waitUntil: 'networkidle' }); return { url, title: await page.title() } },
  evaluate: async (_id: string, expression: string) => page.evaluate(expression),
  focus: () => undefined,
}
const deps = { platform: { logger: { info: (...a: unknown[]) => console.log('   ·', ...a), warn() {}, error() {}, debug() {} } }, browserPaneManager } as never
registerWorkbenchHandlers(server as never, deps, new ProjectRegistry(mkdtempSync(path.join(tmpdir(), 'wb-cfg-'))), new TurnStore(mkdtempSync(path.join(tmpdir(), 'wb-turns-'))))

try {
  step(1, 'New project, and its packages')
  const folder = path.join(mkdtempSync(path.join(tmpdir(), 'wb-rt-')), 'round-trip')
  const created = await call<{ record: { id: string }; page: string }>(RPC_CHANNELS.workbench.NEW_PROJECT, folder)
  const id = created.record.id
  ok(`wrote ${folder}`)
  const installed = await call<{ ok: boolean; tool: string; output: string }>(RPC_CHANNELS.workbench.INSTALL_DEPS, id)
  if (!installed.ok) fail(`${installed.tool} install failed: ${installed.output}`)
  ok(`${installed.tool} install`)

  step(2, 'Open in browser')
  const opened = await call<{ url: string }>(RPC_CHANNELS.workbench.BROWSER_OPEN, id)
  ok(`dev server at ${opened.url}`)
  await page.waitForSelector('h1')
  ok(`page shows "${await page.textContent('h1')}"`)

  step(3, 'Pick from page')
  await call(RPC_CHANNELS.workbench.PICK_START, id)
  await page.hover('h1')
  await page.click('h1')
  ok('clicked the heading')

  step(4, 'The pick, matched to the source')
  const picked = await call<{ status: string; best: { file: string; nodeId: string; line: number } | null }>(RPC_CHANNELS.workbench.PICK_READ, id)
  if (picked.status !== 'picked' || !picked.best) fail(`no match: ${JSON.stringify(picked)}`)
  if (picked.best.file !== 'src/App.tsx') fail(`matched ${picked.best.file}`)
  ok(`${picked.best.file}:${picked.best.line}, layer ${picked.best.nodeId}`)

  step(5, 'An inspector edit on that layer')
  const doc = await call<{ version: string }>(RPC_CHANNELS.workbench.OPEN_FILE, id, picked.best.file)
  const written = await call<{ ok: boolean; linesChanged: number }>(RPC_CHANNELS.workbench.WRITE_EDITS, id, picked.best.file, doc.version, [
    { op: 'setDeclaration', id: picked.best.nodeId, property: 'color', value: 'var(--color-accent)' },
    { op: 'setText', id: `${picked.best.nodeId}.0`, text: 'Round trip' },
  ])
  if (!written.ok) fail('the write was refused')
  ok(`${written.linesChanged} line(s) written`)

  step(6, 'Hot reload shows it on the page')
  const marker = await page.evaluate(() => { (window as unknown as { __marker: number }).__marker = 1; return 1 })
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Round trip', null, { timeout: 15_000 })
  const ACCENT = 'rgb(180, 67, 43)'
  await page.waitForFunction(c => getComputedStyle(document.querySelector('h1')!).color === c, ACCENT, { timeout: 15_000 })
  const sameDocument = await page.evaluate(() => (window as unknown as { __marker?: number }).__marker === 1)
  ok(`h1 now "Round trip" in the accent colour (${ACCENT})${sameDocument && marker ? ', updated in place (no page reload)' : ''}`)

  step(7, "The verify loop's page check sees what the source can't")
  const clean = parsePageCheck(await page.evaluate(PAGE_CHECK_SCRIPT))
  if (!clean) fail('the page check sent nothing back')
  const doc2 = await call<{ version: string }>(RPC_CHANNELS.workbench.OPEN_FILE, id, picked.best.file)
  await call(RPC_CHANNELS.workbench.WRITE_EDITS, id, picked.best.file, doc2.version, [{ op: 'setDeclaration', id: picked.best.nodeId, property: 'color', value: 'var(--color-paper)' }])
  await page.waitForFunction(() => getComputedStyle(document.querySelector('h1')!).color === 'rgb(250, 248, 244)', null, { timeout: 15_000 })
  const faint = parsePageCheck(await page.evaluate(PAGE_CHECK_SCRIPT))
  const contrast = faint?.issues.filter(i => i.rule === 'contrast') ?? []
  if (!contrast.length) fail(`paper-on-paper text wasn't flagged: ${JSON.stringify(faint)}`)
  ok(`${clean.issues.length} issue(s) before; after paper-coloured text: ${contrast[0]!.where} (${contrast[0]!.detail})`)

  await call(RPC_CHANNELS.workbench.BROWSER_STOP, id)
  console.log('\nRound trip passed.')
} finally {
  await browser.close()
}
process.exit(0)
