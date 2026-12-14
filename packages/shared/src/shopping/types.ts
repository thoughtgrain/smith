/**
 * Shopping's data (docs/shopping/plan.md). Pickers and watches are Pages: what makes a page one
 * of Shopping's is a `shopping` value in its data store, in this shape. Pure types, browser-safe.
 */

/** The page data key Shopping reads and the price check writes */
export const SHOPPING_KEY = 'shopping'

/** At most this many products in one picker or watch (each watched price is a series, and a page holds 100) */
export const SHOPPING_MAX_PRODUCTS = 40

/** A product as the agent found it. The URL is the store's own page; nothing here buys anything. */
export interface ShoppingProduct {
  /** Stable within the page, from the URL (lower-case letters, digits, hyphens) */
  id: string
  title: string
  /** The store's name, as a person would say it */
  store: string
  url: string
  /** The price when it was found, in `currency`; null when the page didn't say */
  price: number | null
  currency: string
  /** One line on why it's here */
  note?: string
}

export type WatchSchedule = 'daily' | 'weekly'

/**
 * How the last check of one product went:
 * ok (price read), unreadable (the page loads but says no price in a form a program can read),
 * gone (404 or 410), not-allowed (the store's robots.txt asks programs not to read it),
 * blocked (the store refused: 401, 403 or 429), error (the network, a timeout, a 5xx).
 */
export type CheckState = 'ok' | 'unreadable' | 'gone' | 'not-allowed' | 'blocked' | 'error'

export interface WatchedPrice {
  /** The price when the view was frozen */
  frozenPrice: number | null
  /** The latest price read; stays at the last good one when a check fails */
  lastPrice: number | null
  state: CheckState | 'pending'
  /** ISO time of the last check */
  checkedAt?: string
  inStock?: boolean
}

/** A frozen picker: its products are checked on a schedule */
export interface WatchInfo {
  frozenAt: string
  schedule: WatchSchedule
  lastCheckedAt?: string
  prices: Record<string, WatchedPrice>
}

/** The `shopping` value on a page */
export interface ShoppingPageData {
  kind: 'picker'
  /** What I asked for, when the picker came from a question */
  question?: string
  products: ShoppingProduct[]
  watch?: WatchInfo
}

/** One picker or watch, as the Shopping view lists it */
export interface ShoppingPageSummary {
  slug: string
  name: string
  description?: string
  createdAt: number
  updatedAt: number
  data: ShoppingPageData
  /** Price history per product id: [epoch ms, price] ascending */
  history: Record<string, Array<{ t: number; v: number }>>
}

export interface ShoppingOverview {
  pickers: ShoppingPageSummary[]
  watches: ShoppingPageSummary[]
}

// ---- Quince ----

/** Where the outfit maker lives on this Mac, and what state it's in */
export interface QuinceStatus {
  /** The folder Shopping works on, once set up */
  folder: string | null
  /** True when the bundled project is in this build */
  bundled: boolean
  exists: boolean
  installed: boolean
  git: boolean
  remote: string | null
  branch: string | null
  /** Files changed and not committed */
  changes: number
  /** Commits not pushed */
  ahead: number
  products: number
  looks: number
  /** The last sync's summary (src/data/sync-report.json), as the project writes it */
  syncReport: unknown
  /** True when `gh` is installed and signed in */
  gh: boolean
}

export type QuinceTask = 'install' | 'test' | 'sync' | 'sync-write' | 'check' | 'build'

export interface QuinceRunResult {
  task: QuinceTask
  exitCode: number
  /** The last part of the output (stdout and stderr together) */
  output: string
  durationMs: number
}

/** What a Publish would do, shown before it does it */
export interface QuincePublishPreview {
  remote: string | null
  branch: string | null
  /** `git status --short` lines */
  files: string[]
  /** Commits that would be pushed, newest first (subject lines) */
  commits: string[]
}

export interface QuincePublishResult {
  committed: boolean
  pushed: boolean
  output: string
}

/** A background job's end, pushed to the workspace */
export interface ShoppingJobEvent {
  workspaceId: string
  jobId: string
  kind: 'run' | 'publish' | 'create-repo'
  ok: boolean
  result?: QuinceRunResult | QuincePublishResult
  error?: string
}
