/**
 * Reading a price off a store's product page, and the check loop that does it politely.
 *
 * These functions run in two places: here (tests, and anything on the server that wants them) and
 * inside the generated price-check script a watch's page runs on its schedule (check-script.ts),
 * which embeds their source text. So each one is self-contained on purpose: no imports, no
 * module-level helpers, nothing from outside its own body except its parameters.
 *
 * What counts as a price: only what the page states for programs to read, the product's
 * structured data (JSON-LD `offers.price`) or its price meta tags. Visible text is never
 * scraped and nothing is guessed; a page without either is "unreadable". And a store that asks
 * programs to stay out (robots.txt) or refuses the request is left alone, never retried another way.
 */

export interface ReadPriceResult {
  price: number | null
  currency: string | null
  inStock: boolean | null
}

/** The price a product page states in its structured data or meta tags */
export function readPrice(html: string): ReadPriceResult {
  const toNumber = (v: unknown): number | null => {
    if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null
    if (typeof v !== 'string') return null
    const cleaned = v.replace(/[^0-9.,]/g, '')
    if (!cleaned) return null
    // 1.299,00 and 1,299.00 both read as 1299
    const lastDot = cleaned.lastIndexOf('.')
    const lastComma = cleaned.lastIndexOf(',')
    const decimal = lastComma > lastDot && cleaned.length - lastComma - 1 === 2 ? ',' : '.'
    const normal = decimal === ',' ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned.replace(/,/g, '')
    const n = Number(normal)
    return Number.isFinite(n) && n >= 0 ? n : null
  }
  const stockOf = (v: unknown): boolean | null => {
    if (typeof v !== 'string') return null
    if (/InStock|LimitedAvailability|OnlineOnly|PreOrder/i.test(v)) return true
    if (/OutOfStock|SoldOut|Discontinued/i.test(v)) return false
    return null
  }
  const types = (o: Record<string, unknown>): string[] => {
    const t = o['@type']
    return Array.isArray(t) ? t.map(String) : typeof t === 'string' ? [t] : []
  }

  // 1. JSON-LD: the first Product (or bare Offer) with a price
  const scripts = html.match(/<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi) ?? []
  const found: ReadPriceResult[] = []
  const visit = (node: unknown, depth: number): void => {
    if (!node || typeof node !== 'object' || depth > 8 || found.length) return
    if (Array.isArray(node)) {
      for (const n of node) visit(n, depth + 1)
      return
    }
    const o = node as Record<string, unknown>
    const ts = types(o)
    if (ts.includes('Product') || ts.includes('ProductGroup')) {
      const offers = Array.isArray(o.offers) ? o.offers : o.offers ? [o.offers] : []
      for (const offer of offers as Record<string, unknown>[]) {
        if (!offer || typeof offer !== 'object') continue
        const spec = offer.priceSpecification as Record<string, unknown> | undefined
        const p = toNumber(offer.price ?? offer.lowPrice ?? spec?.price)
        if (p !== null) {
          const currency = offer.priceCurrency ?? spec?.priceCurrency
          found.push({ price: p, currency: typeof currency === 'string' ? currency.toUpperCase() : null, inStock: stockOf(offer.availability) })
          return
        }
      }
    }
    if (ts.includes('Offer') && o.price !== undefined) {
      const p = toNumber(o.price)
      if (p !== null) {
        found.push({ price: p, currency: typeof o.priceCurrency === 'string' ? o.priceCurrency.toUpperCase() : null, inStock: stockOf(o.availability) })
        return
      }
    }
    for (const key of ['@graph', 'mainEntity', 'hasVariant', 'itemListElement', 'item']) {
      if (o[key]) visit(o[key], depth + 1)
    }
  }
  for (const s of scripts) {
    const body = s.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '').trim()
    try {
      visit(JSON.parse(body), 0)
    } catch {
      // a malformed block: skip it
    }
    if (found.length) return found[0]!
  }

  // 2. Meta tags: product:price:amount, og:price:amount, itemprop="price"
  const attr = (tag: string, name: string): string | null => {
    const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'))
    return m ? (m[2] ?? m[3] ?? null) : null
  }
  const tags = html.match(/<meta\b[^>]*>/gi) ?? []
  let amount: number | null = null
  let currency: string | null = null
  let inStock: boolean | null = null
  for (const tag of tags) {
    const key = (attr(tag, 'property') ?? attr(tag, 'name') ?? attr(tag, 'itemprop') ?? '').toLowerCase()
    const content = attr(tag, 'content')
    if (content === null) continue
    if ((key === 'product:price:amount' || key === 'og:price:amount' || key === 'price') && amount === null) amount = toNumber(content)
    if ((key === 'product:price:currency' || key === 'og:price:currency' || key === 'pricecurrency') && !currency) currency = content.trim().toUpperCase() || null
    if ((key === 'product:availability' || key === 'og:availability' || key === 'availability') && inStock === null) {
      inStock = /out|sold/i.test(content) ? false : /in ?stock|available|instock/i.test(content) ? true : null
    }
  }
  return { price: amount, currency, inStock }
}

/** Whether robots.txt lets a program with this user agent read a path (longest matching rule wins; Allow wins a tie) */
export function robotsAllows(robotsTxt: string, agent: string, path: string): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = []
  let current: { agents: string[]; rules: { allow: boolean; path: string }[] } | null = null
  let lastWasAgent = false
  for (const raw of robotsTxt.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim()
    const colon = line.indexOf(':')
    if (colon < 0) continue
    const field = line.slice(0, colon).trim().toLowerCase()
    const value = line.slice(colon + 1).trim()
    if (field === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] }
        groups.push(current)
      }
      current.agents.push(value.toLowerCase())
      lastWasAgent = true
    } else if ((field === 'allow' || field === 'disallow') && current) {
      lastWasAgent = false
      if (field === 'disallow' && !value) continue
      current.rules.push({ allow: field === 'allow', path: value })
    } else {
      lastWasAgent = false
    }
  }
  const me = agent.toLowerCase()
  const mine = groups.filter(g => g.agents.some(a => a !== '*' && me.includes(a)))
  const chosen = mine.length ? mine : groups.filter(g => g.agents.includes('*'))
  const matches = (pattern: string): number => {
    // * matches anything, $ anchors the end; returns the pattern's length when it matches
    const re = new RegExp('^' + pattern.split('*').map(p => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*').replace(/\\\$$/, '$'))
    return re.test(path) ? pattern.length : -1
  }
  let best = -1
  let allow = true
  for (const g of chosen) {
    for (const r of g.rules) {
      const n = matches(r.path)
      if (n > best || (n === best && n >= 0 && r.allow)) {
        best = n
        allow = r.allow
      }
    }
  }
  return allow
}

export type FetchLike = (url: string, init: { headers: Record<string, string>; redirect: 'follow'; signal: AbortSignal }) => Promise<{ status: number; url: string; text(): Promise<string> }>

export interface CheckDeps {
  fetch: FetchLike
  readPrice: typeof readPrice
  robotsAllows: typeof robotsAllows
  sleep: (ms: number) => Promise<void>
  /** Pause between two requests to the same store */
  delayMs: number
  timeoutMs: number
  userAgent: string
}

export interface CheckOutcome {
  id: string
  state: 'ok' | 'unreadable' | 'gone' | 'not-allowed' | 'blocked' | 'error'
  price: number | null
  inStock: boolean | null
}

/**
 * Checks each product's page once, one at a time, pausing between requests to the same store.
 * robots.txt is read once per store; a store that disallows the page, or refuses a request, isn't
 * asked again in this run.
 */
export async function checkProducts(products: { id: string; url: string }[], deps: CheckDeps): Promise<CheckOutcome[]> {
  const robots = new Map<string, string | null>()
  const refused = new Set<string>()
  const lastHit = new Map<string, number>()
  const out: CheckOutcome[] = []
  const get = async (url: string) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), deps.timeoutMs)
    try {
      const res = await deps.fetch(url, { headers: { 'user-agent': deps.userAgent, accept: 'text/html,application/xhtml+xml' }, redirect: 'follow', signal: controller.signal })
      return { status: res.status, url: res.url, body: res.status < 400 ? await res.text() : '' }
    } finally {
      clearTimeout(timer)
    }
  }
  const wait = async (host: string) => {
    const last = lastHit.get(host)
    if (last !== undefined) {
      const left = deps.delayMs - (Date.now() - last)
      if (left > 0) await deps.sleep(left)
    }
    lastHit.set(host, Date.now())
  }
  for (const p of products) {
    let u: URL
    try {
      u = new URL(p.url)
    } catch {
      out.push({ id: p.id, state: 'error', price: null, inStock: null })
      continue
    }
    const host = u.host
    if (refused.has(host)) {
      out.push({ id: p.id, state: 'blocked', price: null, inStock: null })
      continue
    }
    try {
      if (!robots.has(host)) {
        await wait(host)
        try {
          const r = await get(`${u.protocol}//${host}/robots.txt`)
          robots.set(host, r.status < 400 ? r.body : r.status === 401 || r.status === 403 ? 'User-agent: *\nDisallow: /' : null)
        } catch {
          robots.set(host, null)
        }
      }
      const rules = robots.get(host)
      if (rules && !deps.robotsAllows(rules, deps.userAgent, u.pathname + u.search)) {
        out.push({ id: p.id, state: 'not-allowed', price: null, inStock: null })
        continue
      }
      await wait(host)
      const res = await get(p.url)
      if (res.status === 404 || res.status === 410) {
        out.push({ id: p.id, state: 'gone', price: null, inStock: null })
      } else if (res.status === 401 || res.status === 403 || res.status === 429) {
        refused.add(host)
        out.push({ id: p.id, state: 'blocked', price: null, inStock: null })
      } else if (res.status >= 400) {
        out.push({ id: p.id, state: 'error', price: null, inStock: null })
      } else {
        const r = deps.readPrice(res.body)
        out.push({ id: p.id, state: r.price === null ? 'unreadable' : 'ok', price: r.price, inStock: r.inStock })
      }
    } catch {
      out.push({ id: p.id, state: 'error', price: null, inStock: null })
    }
  }
  return out
}
