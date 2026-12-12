import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DevServers, findLocalUrl, matchCapture, parseCapture, type CapturedElement } from '../src/browser'

const PAGE = `export function Landing() {
  return (
    <main className="min-h-dvh bg-paper">
      <header className="flex items-center justify-between px-6 py-4">
        <a href="/" className="font-serif text-xl">Fieldnote</a>
        <nav aria-label="Main" className="flex gap-4"><a href="/collection" className="text-sm">Collection</a></nav>
      </header>
      <section className="px-6 py-16">
        <h1 className="max-w-3xl font-serif text-5xl">Spot good design</h1>
        <p className="mt-4 text-muted">Save the chair in a café.</p>
        <button className="rounded-md bg-accent px-4 py-2 text-white">Start a notebook</button>
      </section>
    </main>
  )
}
`
const CARD = `export function Card({ title }) {
  return <article className="rounded-lg border p-4"><h2 className="text-lg">{title}</h2></article>
}
`
const files = [{ file: 'src/pages/Landing.tsx', source: PAGE }, { file: 'src/Card.tsx', source: CARD }]

const el = (e: Partial<CapturedElement>): CapturedElement => ({ tag: 'div', classes: [], text: '', attrs: {}, ancestry: ['div', 'main'], ...e })

describe('capture', () => {
  test('a picked heading finds its layer, even with classes the page added', () => {
    const r = matchCapture(el({ tag: 'h1', classes: ['max-w-3xl', 'font-serif', 'text-5xl', 'is-hydrated'], text: 'Spot good design', ancestry: ['div', 'main', 'section'] }), files)
    expect(r.best).toMatchObject({ file: 'src/pages/Landing.tsx', nodeId: 'r0.1.0', line: 9 })
  })

  test('CSS module classes are recognised under the build\'s renamed names', () => {
    const plain = `import styles from './Hero.module.css'\nexport function Hero() {\n  return <section className={styles.hero}><div className={styles.box} /><div className={styles.tile} /></section>\n}\n`
    const r = matchCapture(el({ tag: 'div', classes: ['_tile_x7f2a'], ancestry: ['div', 'section'] }), [{ file: 'src/Hero.tsx', source: plain }])
    expect(r.best?.nodeId).toBe('r0.1')
  })

  test('a button is found by its words and classes', () => {
    const r = matchCapture(el({ tag: 'button', classes: ['rounded-md', 'bg-accent', 'px-4', 'py-2', 'text-white'], text: 'Start a notebook', ancestry: ['div', 'main', 'section'] }), files)
    expect(r.best?.nodeId).toBe('r0.1.2')
  })

  test('a nav link is found by its href and words', () => {
    const r = matchCapture(el({ tag: 'a', classes: ['text-sm'], text: 'Collection', attrs: { href: '/collection' }, ancestry: ['div', 'main', 'header', 'nav'] }), files)
    expect(r.best?.nodeId).toBe('r0.0.1.0')
  })

  test('an element nothing in the project explains matches nothing', () => {
    expect(matchCapture(el({ tag: 'iframe', classes: ['third-party-widget'], text: '' }), files)).toEqual({ best: null, candidates: [] })
  })

  test("the page's answer is bounded and checked before use", () => {
    expect(parseCapture('{"status":"waiting"}')).toEqual({ status: 'waiting' })
    expect(parseCapture('not json')).toEqual({ status: 'none' })
    expect(parseCapture({ status: 'picked', element: { tag: '<script>' } })).toEqual({ status: 'none' })
    const picked = parseCapture({ status: 'picked', element: { tag: 'H1', classes: ['ok', 'has space', 'x"y'], text: '  Hi\n there ', attrs: { href: '/a', onclick: 'evil()' }, ancestry: ['main', 'bad tag'] } })
    expect(picked).toEqual({ status: 'picked', element: { tag: 'h1', classes: ['ok'], text: 'Hi there', attrs: { href: '/a' }, ancestry: ['main'] } })
  })
})

describe('dev server', () => {
  test('reads the local address from what Vite or Next print, colours and all', () => {
    expect(findLocalUrl('\u001b[32m  ➜  Local:   \u001b[1mhttp://localhost:5173/\u001b[22m')).toBe('http://localhost:5173/')
    expect(findLocalUrl('- Local:        http://127.0.0.1:3000')).toBe('http://127.0.0.1:3000')
    expect(findLocalUrl('compiling…')).toBeNull()
  })

  test('says why it cannot start: no dev script, or packages not installed', async () => {
    const servers = new DevServers()
    const root = mkdtempSync(path.join(tmpdir(), 'wb-dev-'))
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { build: 'x' } }))
    await expect(servers.start(root, 'bun')).rejects.toThrow('no "dev" script')
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { dev: 'x' } }))
    await expect(servers.start(root, 'bun')).rejects.toThrow("aren't installed")
  })

  test('starts a dev server, finds its address, and stops it', async () => {
    const servers = new DevServers()
    const root = mkdtempSync(path.join(tmpdir(), 'wb-dev-'))
    mkdirSync(path.join(root, 'node_modules'))
    writeFileSync(path.join(root, 'serve.js'), "const s = require('http').createServer((q, r) => r.end('ok')).listen(0, '127.0.0.1', () => console.log('  Local: http://127.0.0.1:' + s.address().port + '/'))")
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { dev: `${process.execPath} serve.js` } }))
    const server = await servers.start(root, 'bun')
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/)
    expect(await (await fetch(server.url)).text()).toBe('ok')
    expect(servers.get(root)?.url).toBe(server.url)
    expect(servers.stop(root)).toBe(true)
    expect(servers.get(root)).toBeNull()
  })
})
