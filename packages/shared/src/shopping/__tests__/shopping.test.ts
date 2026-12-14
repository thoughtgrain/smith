import { describe, it, expect, beforeAll, afterAll } from 'bun:test'
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createPage, getPageSnapshotPath, loadPageConfig } from '../../pages/storage.ts'
import { writePageData } from '../../pages/data-write.ts'
import { buildScriptEnv, executeScriptAction } from '../../automations/index.ts'
import { checkProducts, readPrice, robotsAllows, type FetchLike } from '../price.ts'
import { applyOutcomes, CHECK_SCRIPT_PATH } from '../check-script.ts'
import { freeze, parseShoppingData, priceChange, productId } from '../data.ts'
import { freezePicker, listShopping, recheckAction, unfreezeWatch } from '../pages.ts'
import { SHOPPING_KEY } from '../types.ts'

const SAVED_IS_PACKAGED = process.env.CRAFT_IS_PACKAGED
beforeAll(() => {
  process.env.CRAFT_IS_PACKAGED = '0'
})
afterAll(() => {
  if (SAVED_IS_PACKAGED === undefined) delete process.env.CRAFT_IS_PACKAGED
  else process.env.CRAFT_IS_PACKAGED = SAVED_IS_PACKAGED
})

const ld = (o: unknown) => `<html><head><script type="application/ld+json">${JSON.stringify(o)}</script></head><body>$9.99 was $19.99</body></html>`

describe('reading a price', () => {
  it('takes the product offer from JSON-LD, with currency and stock', () => {
    expect(readPrice(ld({ '@type': 'Product', name: 'Boot', offers: { '@type': 'Offer', price: '129.00', priceCurrency: 'usd', availability: 'https://schema.org/InStock' } })))
      .toEqual({ price: 129, currency: 'USD', inStock: true })
  })

  it('finds a product inside @graph, and a list of offers', () => {
    const html = ld({ '@graph': [{ '@type': 'WebPage' }, { '@type': ['Product'], offers: [{ price: 'x' }, { price: 54.5, priceCurrency: 'EUR', availability: 'OutOfStock' }] }] })
    expect(readPrice(html)).toEqual({ price: 54.5, currency: 'EUR', inStock: false })
  })

  it('reads European number formats', () => {
    expect(readPrice(ld({ '@type': 'Product', offers: { price: '1.299,00', priceCurrency: 'EUR' } })).price).toBe(1299)
    expect(readPrice(ld({ '@type': 'Product', offers: { price: '1,299.00' } })).price).toBe(1299)
  })

  it('falls back to price meta tags', () => {
    const html = `<meta property="product:price:amount" content="45.00"><meta property="product:price:currency" content="GBP"><meta property="og:availability" content="out of stock">`
    expect(readPrice(html)).toEqual({ price: 45, currency: 'GBP', inStock: false })
  })

  it('never reads a price out of the page text', () => {
    expect(readPrice('<p>Now $39.99</p>').price).toBeNull()
    expect(readPrice('<script type="application/ld+json">{not json</script>').price).toBeNull()
  })
})

describe('robots.txt', () => {
  const txt = `User-agent: *\nDisallow: /cart\nDisallow: /p/secret\nAllow: /p/secret/ok\n\nUser-agent: SmithPriceCheck\nDisallow: /\n`
  it('uses the group that names the agent over *', () => {
    expect(robotsAllows(txt, 'SmithPriceCheck/1', '/p/boot')).toBe(false)
    expect(robotsAllows(txt, 'OtherBot', '/p/boot')).toBe(true)
  })
  it('longest rule wins, Allow wins a tie', () => {
    expect(robotsAllows(txt, 'OtherBot', '/cart/1')).toBe(false)
    expect(robotsAllows(txt, 'OtherBot', '/p/secret/x')).toBe(false)
    expect(robotsAllows(txt, 'OtherBot', '/p/secret/ok')).toBe(true)
    expect(robotsAllows('User-agent: *\nDisallow: /*.json$', 'x', '/a.json')).toBe(false)
    expect(robotsAllows('User-agent: *\nDisallow: /*.json$', 'x', '/a.json?x')).toBe(true)
    expect(robotsAllows('User-agent: *\nDisallow:', 'x', '/anything')).toBe(true)
  })
})

describe('checking products', () => {
  function fakeFetch(pages: Record<string, { status: number; body?: string }>, seen: string[]): FetchLike {
    return async url => {
      seen.push(url)
      const p = pages[url] ?? { status: 404 }
      return { status: p.status, url, text: async () => p.body ?? '' }
    }
  }
  const deps = (f: FetchLike) => ({ fetch: f, readPrice, robotsAllows, sleep: async () => {}, delayMs: 0, timeoutMs: 1000, userAgent: 'SmithPriceCheck/1' })

  it('reads each page once, respects robots.txt, and stops asking a store that refused', async () => {
    const seen: string[] = []
    const f = fakeFetch({
      'https://a.test/robots.txt': { status: 200, body: 'User-agent: *\nDisallow: /private' },
      'https://a.test/p/1': { status: 200, body: ld({ '@type': 'Product', offers: { price: 10 } }) },
      'https://a.test/p/2': { status: 200, body: '<p>$5</p>' },
      'https://a.test/p/3': { status: 410 },
      'https://b.test/robots.txt': { status: 404 },
      'https://b.test/x': { status: 403 },
    }, seen)
    const out = await checkProducts([
      { id: '1', url: 'https://a.test/p/1' },
      { id: '2', url: 'https://a.test/p/2' },
      { id: '3', url: 'https://a.test/p/3' },
      { id: '4', url: 'https://a.test/private/4' },
      { id: '5', url: 'https://b.test/x' },
      { id: '6', url: 'https://b.test/y' },
    ], deps(f))
    expect(out.map(o => o.state)).toEqual(['ok', 'unreadable', 'gone', 'not-allowed', 'blocked', 'blocked'])
    expect(out[0]!.price).toBe(10)
    expect(seen.filter(u => u.endsWith('robots.txt'))).toHaveLength(2)
    expect(seen).not.toContain('https://a.test/private/4')
    expect(seen).not.toContain('https://b.test/y')
  })
})

describe('shopping data', () => {
  it('keeps good products, drops bad ones, and makes stable ids', () => {
    const data = parseShoppingData({
      kind: 'picker',
      question: '  rain boots  ',
      products: [
        { title: 'Boot', url: 'https://www.shop.test/boots/rain?c=black', price: '$129.00', store: 'Shop' },
        { title: 'No url' },
        { title: 'Bad scheme', url: 'javascript:alert(1)' },
        { title: 'Boot again', url: 'https://www.shop.test/boots/rain?c=black' },
      ],
    })!
    expect(data.question).toBe('rain boots')
    expect(data.products).toHaveLength(1)
    expect(data.products[0]).toMatchObject({ id: 'shop-test-boots-rain-c-black', price: 129, currency: 'USD' })
    expect(parseShoppingData({ kind: 'other', products: [] })).toBeUndefined()
    expect(productId('https://x.test/' + 'a'.repeat(200)).length).toBeLessThanOrEqual(64)
  })

  it('freezing starts each watch at its price; a check moves the last price and keeps it through a failure', () => {
    const data = parseShoppingData({ kind: 'picker', products: [{ id: 'a', title: 'A', url: 'https://s.test/a', price: 100 }] })!
    const frozen = freeze(data, 'daily', new Date('2026-12-14T00:00:00Z'))
    expect(frozen.watch!.prices.a).toEqual({ frozenPrice: 100, lastPrice: 100, state: 'pending' })
    const after = applyOutcomes(frozen, [{ id: 'a', state: 'ok', price: 89.999, inStock: true }], '2026-12-15T09:17:00Z')
    expect(after.watch!.prices.a).toMatchObject({ lastPrice: 90, state: 'ok', inStock: true })
    expect(priceChange(after.watch!.prices.a)).toEqual({ amount: -10, percent: -10 })
    const failed = applyOutcomes(after, [{ id: 'a', state: 'blocked', price: null, inStock: null }], '2026-12-16T09:17:00Z')
    expect(failed.watch!.prices.a).toMatchObject({ lastPrice: 90, state: 'blocked' })
  })
})

describe('pickers and watches on pages (spawns Bun)', () => {
  let workspace: string
  let slug: string
  let server: ReturnType<typeof Bun.serve>
  let price = 120

  beforeAll(async () => {
    server = Bun.serve({
      port: 0,
      fetch(req) {
        const path = new URL(req.url).pathname
        if (path === '/robots.txt') return new Response('User-agent: *\nDisallow: /cart\n')
        if (path === '/boot') return new Response(ld({ '@type': 'Product', offers: { price, priceCurrency: 'USD', availability: 'InStock' } }), { headers: { 'content-type': 'text/html' } })
        return new Response('nope', { status: 404 })
      },
    })
    workspace = mkdtempSync(join(tmpdir(), 'smith-shopping-'))
    slug = createPage(workspace, { name: 'Rain boots', kind: 'live', content: '<!doctype html><title>x</title>' }).slug
    await writePageData(workspace, slug, {
      set: {
        [SHOPPING_KEY]: {
          kind: 'picker',
          question: 'Rain boots',
          products: [
            { id: 'boot', title: 'Tall boot', store: 'Local', url: `http://localhost:${server.port}/boot`, price: 120 },
            { id: 'gone', title: 'Gone boot', store: 'Local', url: `http://localhost:${server.port}/gone`, price: 80 },
          ],
        },
      },
    })
  })
  afterAll(() => {
    server.stop(true)
    rmSync(workspace, { recursive: true, force: true })
  })

  it('lists a picker, freezes it into a watch with a schedule, and the check updates prices and history', async () => {
    expect(listShopping(workspace).pickers.map(p => p.slug)).toEqual([slug])

    const watch = await freezePicker(workspace, slug, 'daily')
    expect(watch.data.watch?.schedule).toBe('daily')
    expect(loadPageConfig(workspace, slug)?.refresh).toMatchObject({ script: CHECK_SCRIPT_PATH, cron: '17 9 * * *' })
    expect(existsSync(join(workspace, CHECK_SCRIPT_PATH))).toBe(true)
    expect(listShopping(workspace).watches.map(w => w.slug)).toEqual([slug])

    price = 99
    const action = recheckAction(workspace, slug)
    const env = buildScriptEnv('SchedulerTick', { workspaceId: 'test', timestamp: Date.now() }, { workspaceRootPath: workspace, page: slug })
    const result = await executeScriptAction(action, { workspaceRootPath: workspace, env })
    expect(result.stderr).toBe('')
    expect(result.success).toBe(true)

    const snapshot = JSON.parse(readFileSync(getPageSnapshotPath(workspace, slug), 'utf8'))
    const data = parseShoppingData(snapshot.kv[SHOPPING_KEY])!
    expect(data.watch!.prices.boot).toMatchObject({ frozenPrice: 120, lastPrice: 99, state: 'ok', inStock: true })
    expect(data.watch!.prices.gone).toMatchObject({ lastPrice: 80, state: 'gone' })
    expect(snapshot.series['price.boot'].map((p: { v: number }) => p.v)).toEqual([120, 99])

    const back = await unfreezeWatch(workspace, slug)
    expect(back.data.watch).toBeUndefined()
    expect(loadPageConfig(workspace, slug)?.refresh).toBeUndefined()
    expect(back.history.boot).toHaveLength(2)
  }, 60_000)
})

describe('the Quince outfit maker (spawns git)', () => {
  let root: string
  let target: string
  beforeAll(async () => {
    const { setBundledAssetsRoot } = await import('../../utils/paths.ts')
    // The bundled project lives in apps/electron/resources; point the asset root at apps/electron
    setBundledAssetsRoot(join(import.meta.dir, '..', '..', '..', '..', '..', 'apps', 'electron'))
    root = mkdtempSync(join(tmpdir(), 'smith-quince-ws-'))
    target = join(mkdtempSync(join(tmpdir(), 'smith-quince-')), 'quince-outfits')
  })
  afterAll(async () => {
    const { setBundledAssetsRoot } = await import('../../utils/paths.ts')
    setBundledAssetsRoot('')
    rmSync(root, { recursive: true, force: true })
    rmSync(join(target, '..'), { recursive: true, force: true })
  })

  it('sets up a copy as a git repository, reports it, and previews what a publish would push', async () => {
    const { quinceSetup, quinceStatus, quincePublishPreview, quincePublish, quinceFolder } = await import('../quince.ts')
    const status = await quinceSetup(root, target, { name: 'Test', email: 'test@example.com' })
    expect(quinceFolder(root)).toBe(target)
    expect(status).toMatchObject({ exists: true, git: true, installed: false, remote: null, branch: 'main', changes: 0 })
    expect(status.products).toBeGreaterThan(100)
    expect(existsSync(join(target, 'node_modules'))).toBe(false)

    // A second Set up on the same folder just remembers it; a folder with something else in it is refused
    await quinceSetup(root, target)
    const other = mkdtempSync(join(tmpdir(), 'smith-quince-other-'))
    await Bun.write(join(other, 'notes.txt'), 'mine')
    await expect(quinceSetup(root, other)).rejects.toThrow(/isn.t empty/)
    rmSync(other, { recursive: true, force: true })

    await Bun.write(join(target, 'src', 'data', 'looks', 'new-look.json'), '{}\n')
    const preview = await quincePublishPreview(root)
    expect(preview.remote).toBeNull()
    expect(preview.files.some(f => f.includes('new-look.json'))).toBe(true)
    await expect(quincePublish(root, 'x')).rejects.toThrow(/no GitHub repository/)
  }, 60_000)
})
