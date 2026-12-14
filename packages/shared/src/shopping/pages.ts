/**
 * Shopping's pickers and watches, on top of Pages (docs/shopping/plan.md). A page is Shopping's
 * when its data has a `shopping` value (types.ts); a picker becomes a watch when it's frozen,
 * which gives the page a refresh schedule that runs the price check (check-script.ts).
 *
 * Node only. Every write goes through the pages module's own functions (writePageData,
 * updatePage), so the config watcher, open renders and the scheduler all see it the usual way.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { loadPageConfig, loadWorkspacePages, readPageDataSnapshot, updatePage } from '../pages/storage.ts'
import { writePageData } from '../pages/data-write.ts'
import { CHECK_SCRIPT_PATH, buildPriceCheckScript } from './check-script.ts'
import { freeze, parseShoppingData, priceSeries, scheduleCron, unfreeze } from './data.ts'
import { SHOPPING_KEY, type ShoppingOverview, type ShoppingPageSummary, type WatchSchedule } from './types.ts'

/** How long one run of the price check may take (40 products, two seconds apart, plus robots.txt) */
export const CHECK_TIMEOUT_MS = 10 * 60_000

function summaryOf(root: string, slug: string): ShoppingPageSummary | undefined {
  const config = loadPageConfig(root, slug)
  if (!config) return undefined
  const snapshot = readPageDataSnapshot(root, slug)
  const data = parseShoppingData(snapshot?.kv?.[SHOPPING_KEY])
  if (!data) return undefined
  const history: ShoppingPageSummary['history'] = {}
  for (const p of data.products) {
    const points = snapshot?.series?.[priceSeries(p.id)]
    if (points?.length) history[p.id] = points.map(x => ({ t: x.t, v: x.v }))
  }
  return {
    slug,
    name: config.name,
    ...(config.description ? { description: config.description } : {}),
    createdAt: config.createdAt,
    updatedAt: config.updatedAt,
    data,
    history,
  }
}

/** Every picker and watch in the workspace, newest first */
export function listShopping(root: string): ShoppingOverview {
  const pickers: ShoppingPageSummary[] = []
  const watches: ShoppingPageSummary[] = []
  for (const page of loadWorkspacePages(root)) {
    const s = summaryOf(root, page.config.slug)
    if (!s) continue
    ;(s.data.watch ? watches : pickers).push(s)
  }
  const newest = (a: ShoppingPageSummary, b: ShoppingPageSummary) => b.updatedAt - a.updatedAt
  return { pickers: pickers.sort(newest), watches: watches.sort(newest) }
}

export function getShoppingPage(root: string, slug: string): ShoppingPageSummary {
  const s = summaryOf(root, slug)
  if (!s) throw new Error(`Not a Shopping page: ${slug}`)
  return s
}

/** Writes the price check into the workspace, when it's missing or this build's differs */
export function ensureCheckScript(root: string): string {
  const path = join(root, CHECK_SCRIPT_PATH)
  const source = buildPriceCheckScript()
  if (existsSync(path) && readFileSync(path, 'utf8') === source) return path
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, source)
  renameSync(tmp, path)
  return path
}

/** The page's refresh spec for a watch */
function refreshFor(schedule: WatchSchedule) {
  return { cron: scheduleCron(schedule), script: CHECK_SCRIPT_PATH, runtime: 'bun' as const, timeoutMs: CHECK_TIMEOUT_MS, enabled: true }
}

/**
 * Freezes a picker into a watch: every product's price now is where its history starts, and the
 * page rechecks them on the schedule. Freezing a watch again just changes its schedule.
 */
export async function freezePicker(root: string, slug: string, schedule: WatchSchedule): Promise<ShoppingPageSummary> {
  const current = getShoppingPage(root, slug)
  ensureCheckScript(root)
  if (current.data.watch) {
    await writePageData(root, slug, { set: { [SHOPPING_KEY]: { ...current.data, watch: { ...current.data.watch, schedule } } } })
  } else {
    const now = Date.now()
    const frozen = freeze(current.data, schedule, new Date(now))
    const start = Object.fromEntries(
      current.data.products.filter(p => p.price !== null).map(p => [priceSeries(p.id), [{ t: now, v: p.price! }]]),
    )
    await writePageData(root, slug, { set: { [SHOPPING_KEY]: frozen }, appendSeries: start })
  }
  updatePage(root, slug, { refresh: refreshFor(schedule) })
  return getShoppingPage(root, slug)
}

/** Turns a watch back into a picker: no more checks; its price history stays */
export async function unfreezeWatch(root: string, slug: string): Promise<ShoppingPageSummary> {
  const current = getShoppingPage(root, slug)
  await writePageData(root, slug, { set: { [SHOPPING_KEY]: unfreeze(current.data) } })
  updatePage(root, slug, { refresh: null })
  return getShoppingPage(root, slug)
}

/** The script action that rechecks one watch now: the same run its schedule makes */
export function recheckAction(root: string, slug: string) {
  const s = getShoppingPage(root, slug)
  if (!s.data.watch) throw new Error(`Not a watch: ${slug}`)
  ensureCheckScript(root)
  return { type: 'script' as const, script: CHECK_SCRIPT_PATH, runtime: 'bun' as const, timeoutMs: CHECK_TIMEOUT_MS, page: slug }
}
