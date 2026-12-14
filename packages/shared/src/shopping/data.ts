/**
 * Reading and changing Shopping's page data. Pure and browser-safe: the view uses the same
 * reader as the server, so a page the server lists is one the view can show.
 *
 * The agent writes a picker's `shopping` value with `write_page_data`, so this reader is
 * forgiving about what it skips and strict about what it keeps: a product without a title, an
 * http(s) URL or a sensible price is dropped rather than guessed at.
 */

import {
  SHOPPING_MAX_PRODUCTS,
  type CheckState,
  type ShoppingPageData,
  type ShoppingProduct,
  type WatchInfo,
  type WatchSchedule,
  type WatchedPrice,
} from './types.ts'

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/
const STATES = new Set<CheckState | 'pending'>(['ok', 'unreadable', 'gone', 'not-allowed', 'blocked', 'error', 'pending'])

const text = (v: unknown, max: number): string | undefined => {
  if (typeof v !== 'string') return undefined
  const s = v.replace(/\s+/g, ' ').trim()
  return s ? s.slice(0, max) : undefined
}

const price = (v: unknown): number | null => {
  if (typeof v === 'string' && v.trim()) v = Number(v.replace(/[^0-9.]/g, ''))
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 10_000_000 ? Math.round(v * 100) / 100 : null
}

/** A web URL a product can link to: http or https only */
export function productUrl(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  try {
    const u = new URL(v.trim())
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : undefined
  } catch {
    return undefined
  }
}

/** A product id from its URL: the host and path, lower-cased to letters, digits and hyphens */
export function productId(url: string): string {
  let base = url
  try {
    const u = new URL(url)
    base = `${u.hostname.replace(/^www\./, '')}${u.pathname}${u.search}`
  } catch {
    // not a URL: use it as it is
  }
  const slug = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  if (slug.length <= 64) return slug || 'product'
  // Long URLs: keep the end (the product part) and a short hash of the whole
  let h = 0
  for (let i = 0; i < base.length; i++) h = (Math.imul(h, 31) + base.charCodeAt(i)) | 0
  return `${slug.slice(-55).replace(/^-+/, '')}-${(h >>> 0).toString(36)}`.slice(0, 64)
}

function product(v: unknown): ShoppingProduct | undefined {
  if (!v || typeof v !== 'object') return undefined
  const o = v as Record<string, unknown>
  const url = productUrl(o.url)
  const title = text(o.title ?? o.name, 200)
  if (!url || !title) return undefined
  const store = text(o.store, 80) ?? new URL(url).hostname.replace(/^www\./, '')
  const id = typeof o.id === 'string' && ID.test(o.id) ? o.id : productId(url)
  const currency = typeof o.currency === 'string' && /^[A-Za-z]{3}$/.test(o.currency) ? o.currency.toUpperCase() : 'USD'
  const note = text(o.note, 300)
  return { id, title, store, url, price: price(o.price), currency, ...(note ? { note } : {}) }
}

function watched(v: unknown): WatchedPrice | undefined {
  if (!v || typeof v !== 'object') return undefined
  const o = v as Record<string, unknown>
  const state = STATES.has(o.state as CheckState) ? (o.state as CheckState) : 'pending'
  return {
    frozenPrice: price(o.frozenPrice),
    lastPrice: price(o.lastPrice),
    state,
    ...(typeof o.checkedAt === 'string' ? { checkedAt: o.checkedAt } : {}),
    ...(typeof o.inStock === 'boolean' ? { inStock: o.inStock } : {}),
  }
}

function watch(v: unknown, ids: Set<string>): WatchInfo | undefined {
  if (!v || typeof v !== 'object') return undefined
  const o = v as Record<string, unknown>
  if (typeof o.frozenAt !== 'string') return undefined
  const prices: Record<string, WatchedPrice> = {}
  if (o.prices && typeof o.prices === 'object') {
    for (const [id, p] of Object.entries(o.prices as Record<string, unknown>)) {
      const w = ids.has(id) ? watched(p) : undefined
      if (w) prices[id] = w
    }
  }
  return {
    frozenAt: o.frozenAt,
    schedule: o.schedule === 'weekly' ? 'weekly' : 'daily',
    ...(typeof o.lastCheckedAt === 'string' ? { lastCheckedAt: o.lastCheckedAt } : {}),
    prices,
  }
}

/**
 * A page's `shopping` value, cleaned up; undefined when it isn't one of Shopping's.
 * Products past the cap, without a title or URL, or repeating an id are left out.
 */
export function parseShoppingData(v: unknown): ShoppingPageData | undefined {
  if (!v || typeof v !== 'object') return undefined
  const o = v as Record<string, unknown>
  if (o.kind !== 'picker' || !Array.isArray(o.products)) return undefined
  const seen = new Set<string>()
  const products: ShoppingProduct[] = []
  for (const raw of o.products) {
    const p = product(raw)
    if (!p || seen.has(p.id)) continue
    seen.add(p.id)
    products.push(p)
    if (products.length >= SHOPPING_MAX_PRODUCTS) break
  }
  const question = text(o.question, 500)
  const w = watch(o.watch, seen)
  return { kind: 'picker', ...(question ? { question } : {}), products, ...(w ? { watch: w } : {}) }
}

/** The page series that holds one product's price history */
export function priceSeries(id: string): string {
  return `price.${id}`
}

/** The cron a schedule runs on: a morning time, off the hour, so checks don't all land at once */
export function scheduleCron(schedule: WatchSchedule): string {
  return schedule === 'weekly' ? '17 9 * * 1' : '17 9 * * *'
}

/** The data after freezing: every product watched, from its price now */
export function freeze(data: ShoppingPageData, schedule: WatchSchedule, now = new Date()): ShoppingPageData {
  const prices: Record<string, WatchedPrice> = {}
  for (const p of data.products) prices[p.id] = { frozenPrice: p.price, lastPrice: p.price, state: 'pending' }
  return { ...data, watch: { frozenAt: now.toISOString(), schedule, prices } }
}

/** The data after unfreezing: a plain picker again (its price history stays in the page) */
export function unfreeze(data: ShoppingPageData): ShoppingPageData {
  const { watch: _watch, ...rest } = data
  return rest
}

/** How a watched price moved since freezing: the amount and the share, or null when either price is unknown */
export function priceChange(w: WatchedPrice | undefined): { amount: number; percent: number } | null {
  if (!w || w.frozenPrice === null || w.lastPrice === null) return null
  const amount = Math.round((w.lastPrice - w.frozenPrice) * 100) / 100
  const percent = w.frozenPrice === 0 ? 0 : Math.round((amount / w.frozenPrice) * 1000) / 10
  return { amount, percent }
}
