/**
 * Shopping in the playground: the real view, with `window.electronAPI`'s shopping calls answered
 * from memory. Freezing, unfreezing and checks change the in-memory pages and fire
 * `onPagesChanged` like the app's watcher does; outfit maker tasks answer with a short fake run.
 */

import * as React from 'react'
import type { ComponentEntry } from './types'
import { ActionRegistryProvider } from '@/actions/registry'
import { ShoppingPage } from '@/components/shopping/ShoppingPage'
import type { ShoppingNavigationState, ShoppingSection } from '../../../shared/types'
import { freeze, unfreeze } from '@craft-agent/shared/shopping/data'
import type { QuinceStatus, ShoppingJobEvent, ShoppingOverview, ShoppingPageSummary, ShoppingProduct } from '@craft-agent/shared/shopping/types'

const DAY = 86_400_000
const now = Date.now()

const boots: ShoppingProduct[] = [
  { id: 'hunter-original-tall', title: 'Original Tall Rain Boot', store: 'Hunter', url: 'https://example.com/hunter/original-tall', price: 175, currency: 'USD', note: 'The classic; runs narrow in the calf' },
  { id: 'bogs-classic-tall', title: 'Classic Tall Wide Calf', store: 'Bogs', url: 'https://example.com/bogs/classic-tall-wide', price: 140, currency: 'USD', note: 'Wide fit, insulated, heavier' },
  { id: 'le-chameau-iris', title: 'Iris Rain Boot', store: 'Le Chameau', url: 'https://example.com/le-chameau/iris', price: 149, currency: 'USD', note: 'Hand-made rubber, slimmer look' },
]
const lamps: ShoppingProduct[] = [
  { id: 'flos-bellhop', title: 'Bellhop Portable Lamp', store: 'Flos', url: 'https://example.com/flos/bellhop', price: 225, currency: 'USD' },
  { id: 'hay-pc-portable', title: 'PC Portable Lamp', store: 'HAY', url: 'https://example.com/hay/pc-portable', price: 129, currency: 'USD' },
]

function history(prices: number[]): { t: number; v: number }[] {
  return prices.map((v, i) => ({ t: now - (prices.length - 1 - i) * DAY, v }))
}

const pages = new Map<string, ShoppingPageSummary>()
const pagesListeners = new Set<(ws: string, pages: unknown[]) => void>()
const jobListeners = new Set<(e: ShoppingJobEvent) => void>()

function seed() {
  if (pages.size) return
  pages.set('rain-boots', {
    slug: 'rain-boots', name: 'Rain boots under $150', createdAt: now - 3 * DAY, updatedAt: now - DAY,
    data: { kind: 'picker', question: 'Rain boots under $150, wide fit, for city walking', products: boots }, history: {},
  })
  const watched = freeze({ kind: 'picker', question: 'A portable lamp for the balcony', products: lamps }, 'daily', new Date(now - 6 * DAY))
  watched.watch!.lastCheckedAt = new Date(now - 3_600_000).toISOString()
  watched.watch!.prices['flos-bellhop'] = { frozenPrice: 225, lastPrice: 189, state: 'ok', checkedAt: watched.watch!.lastCheckedAt, inStock: true }
  watched.watch!.prices['hay-pc-portable'] = { frozenPrice: 129, lastPrice: 129, state: 'unreadable', checkedAt: watched.watch!.lastCheckedAt }
  pages.set('balcony-lamp', {
    slug: 'balcony-lamp', name: 'Balcony lamp', createdAt: now - 6 * DAY, updatedAt: now - 3_600_000,
    data: watched, history: { 'flos-bellhop': history([225, 225, 210, 210, 199, 189]), 'hay-pc-portable': history([129]) },
  })
}

function overview(): ShoppingOverview {
  const all = [...pages.values()].sort((a, b) => b.updatedAt - a.updatedAt)
  return { pickers: all.filter(p => !p.data.watch), watches: all.filter(p => p.data.watch) }
}

/** The workspace id the view asks with; events carry it back, like the app's pushes */
let ws = 'playground'

function changed() {
  for (const l of pagesListeners) l(ws, [])
}

let quince: QuinceStatus & { defaultFolder: string } = {
  folder: '/Users/me/Projects/quince-outfits', bundled: true, exists: true, installed: true, git: true,
  remote: null, branch: 'main', changes: 2, ahead: 0, products: 253, looks: 12,
  syncReport: { lastRun: null, note: 'Catalog seeded from quince.com listing pages on 2026-12-12. No sync has run yet.' },
  gh: true, defaultFolder: '/Users/me/Projects/quince-outfits',
}

function job(kind: ShoppingJobEvent['kind'], output: string, ok = true) {
  const jobId = `job-${Math.random().toString(36).slice(2)}`
  setTimeout(() => {
    const result = kind === 'run' ? { task: 'test' as const, exitCode: ok ? 0 : 1, output, durationMs: 800 } : { committed: true, pushed: ok, output }
    for (const l of jobListeners) l({ workspaceId: ws, jobId, kind, ok: true, result })
  }, 800)
  return { jobId }
}

function install() {
  seed()
  const api = window.electronAPI as unknown as Record<string, unknown>
  api.listShopping = async (workspaceId: string) => { ws = workspaceId; return overview() }
  api.onPagesChanged = (cb: (ws: string, pages: unknown[]) => void) => {
    pagesListeners.add(cb)
    return () => pagesListeners.delete(cb)
  }
  api.freezeShoppingPicker = async (_ws: string, slug: string, schedule: 'daily' | 'weekly') => {
    const p = pages.get(slug)!
    const next = { ...p, data: freeze(p.data, schedule), updatedAt: Date.now() }
    pages.set(slug, next)
    changed()
    return next
  }
  api.unfreezeShoppingWatch = async (_ws: string, slug: string) => {
    const p = pages.get(slug)!
    const next = { ...p, data: unfreeze(p.data), updatedAt: Date.now() }
    pages.set(slug, next)
    changed()
    return next
  }
  api.recheckShoppingWatch = async (_ws: string, slug: string) => {
    setTimeout(() => {
      const p = pages.get(slug)
      if (!p?.data.watch) return
      const at = new Date().toISOString()
      pages.set(slug, { ...p, updatedAt: Date.now(), data: { ...p.data, watch: { ...p.data.watch, lastCheckedAt: at } } })
      changed()
    }, 1200)
    return { started: true }
  }
  api.getQuinceStatus = async (workspaceId: string) => { ws = workspaceId; return quince }
  api.setUpQuince = async (_ws: string, folder: string) => {
    quince = { ...quince, folder, exists: true }
    return quince
  }
  api.runQuinceTask = async (_ws: string, task: string) =>
    job('run', task === 'sync' ? 'Quince sync (dry run: add --write to apply)\n\nChecking product pages 243/243\nPrice changes: 3\nGone: 1\nNew drafts: 2\n' : `> quince-outfits@1.0.0 ${task}\n\n✓ done\n`)
  api.previewQuincePublish = async () => ({ remote: quince.remote, branch: 'main', files: [' M src/data/products/sneaker-white.json', ' M src/data/sync-report.json'], commits: [] })
  api.publishQuince = async () => job('publish', 'To github.com:me/quince-outfits.git\n   1a2b3c4..5d6e7f8  main -> main\n')
  api.createQuinceRepo = async (_ws: string, name: string) => {
    quince = { ...quince, remote: `https://github.com/me/${name}.git` }
    return job('create-repo', `✓ Created repository me/${name} on GitHub\n✓ Pushed commits\nGitHub Pages turned on (deploys from GitHub Actions).`)
  }
  api.onShoppingJob = (cb: (e: ShoppingJobEvent) => void) => {
    jobListeners.add(cb)
    return () => jobListeners.delete(cb)
  }
  ;(window as unknown as { __shoppingPages?: typeof pages }).__shoppingPages = pages
}

function ShoppingDemo({ section = 'ask' }: { section?: string }) {
  install()
  const navState: ShoppingNavigationState = section === 'ask'
    ? { navigator: 'shopping', details: null }
    : { navigator: 'shopping', details: { type: 'section', section: section as ShoppingSection } }
  return (
    <ActionRegistryProvider>
      <div key={section} data-shopping-demo="" className="flex h-[820px] w-[1200px] shrink-0 overflow-hidden rounded-xl bg-background shadow-elev-1">
        <div className="min-w-0 flex-1">
          <ShoppingPage navState={navState} />
        </div>
      </div>
    </ActionRegistryProvider>
  )
}

export const shoppingComponents: ComponentEntry[] = [
  {
    id: 'shopping-view',
    name: 'Shopping',
    category: 'Shopping',
    description: 'Shopping: ask, pickers, the watch board and the Quince outfit maker',
    component: ShoppingDemo,
    layout: 'top',
    previewOverflow: 'visible',
    props: [
      { name: 'section', control: { type: 'select', options: [
        { label: 'Ask', value: 'ask' }, { label: 'Pickers', value: 'pickers' }, { label: 'Watching', value: 'watching' }, { label: 'Outfit maker', value: 'quince' },
      ] }, defaultValue: 'ask' },
    ],
    variants: [
      { name: 'Ask', props: {} },
      { name: 'Pickers', props: { section: 'pickers' } },
      { name: 'Watching', props: { section: 'watching' } },
      { name: 'Outfit maker', props: { section: 'quince' } },
    ],
  },
]
