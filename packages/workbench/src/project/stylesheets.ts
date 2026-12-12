/**
 * The global stylesheets a project loads, in the order it loads them, so the canvas cascades its
 * CSS the way the browser will.
 *
 * I follow the app from its entry points (index.html's stylesheet links and module scripts, then
 * `src/main`, `src/index`, Next's `app/layout` and `pages/_app`) through relative imports, and
 * collect each `import "./x.css"` in the order it's met. Stylesheets imported only by files the
 * walk doesn't reach come after, alphabetically; a project that imports none gets every plain
 * stylesheet. CSS modules (`*.module.css`) aren't global, so they never count.
 *
 * Read-only and bounded, like the rest of the scan.
 */

import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

const SOURCE = /\.(m?[jt]sx?|cjs)$/
const ENTRY_CANDIDATES = [
  'src/main.tsx', 'src/main.ts', 'src/main.jsx', 'src/main.js', 'src/index.tsx', 'src/index.ts', 'src/index.jsx', 'src/index.js',
  'app/layout.tsx', 'app/layout.jsx', 'src/app/layout.tsx', 'src/app/layout.jsx', 'pages/_app.tsx', 'pages/_app.jsx', 'src/pages/_app.tsx',
]
const MAX_VISIT = 400
const MAX_READ = 200_000
const RESOLVE_EXT = ['', '.tsx', '.ts', '.jsx', '.js', '.mjs', '/index.tsx', '/index.ts', '/index.jsx', '/index.js']

const isGlobalCss = (f: string) => f.endsWith('.css') && !f.endsWith('.module.css')

function read(root: string, rel: string): string {
  try {
    const abs = path.join(root, rel)
    if (statSync(abs).size > MAX_READ) return ''
    return readFileSync(abs, 'utf8')
  } catch {
    return ''
  }
}

function within(root: string, abs: string): string | null {
  const rel = path.relative(root, abs)
  return rel.startsWith('..') || path.isAbsolute(rel) ? null : rel
}

/** Relative specifiers a source file imports, in order (static, side-effect and dynamic imports) */
export function importSpecifiers(source: string): string[] {
  const out: string[] = []
  const re = /(?:^|[\s;])(?:import\s+(?:[^'"`;]*?\s+from\s+)?|export\s+[^'"`;]*?\s+from\s+|import\s*\(\s*)["']([^"'\n]+)["']/g
  for (const m of source.matchAll(re)) out.push(m[1]!)
  return out
}

function resolveSource(root: string, fromRel: string, spec: string): string | null {
  if (!spec.startsWith('.') && !spec.startsWith('/')) return null
  const base = spec.startsWith('/') ? path.join(root, spec) : path.resolve(root, path.dirname(fromRel), spec)
  for (const ext of RESOLVE_EXT) {
    const rel = within(root, base + ext)
    if (rel && existsSync(path.join(root, rel)) && statSync(path.join(root, rel)).isFile()) return rel
  }
  return null
}

export function findGlobalStylesheets(root: string, files: readonly string[]): string[] {
  const abs = path.resolve(root)
  const ordered: string[] = []
  const add = (rel: string | null) => {
    if (rel && isGlobalCss(rel) && !ordered.includes(rel) && existsSync(path.join(abs, rel))) ordered.push(rel)
  }
  const visited = new Set<string>()
  const visit = (rel: string) => {
    if (visited.has(rel) || visited.size >= MAX_VISIT) return
    visited.add(rel)
    for (const spec of importSpecifiers(read(abs, rel))) {
      if (spec.endsWith('.css')) {
        if (spec.startsWith('.') || spec.startsWith('/')) add(within(abs, spec.startsWith('/') ? path.join(abs, spec) : path.resolve(abs, path.dirname(rel), spec)))
        continue
      }
      const next = resolveSource(abs, rel, spec)
      if (next && SOURCE.test(next)) visit(next)
    }
  }

  const html = read(abs, 'index.html')
  for (const m of html.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi)) {
    const href = /href=["']([^"']+)["']/.exec(m[0])?.[1]
    if (href && !/^[a-z]+:|^\/\//i.test(href)) add(within(abs, path.join(abs, href.replace(/^\//, ''))) ?? null)
  }
  for (const m of html.matchAll(/<script\b[^>]*src=["']([^"']+)["'][^>]*>/gi)) {
    const rel = within(abs, path.join(abs, m[1]!.replace(/^\//, '')))
    if (rel && SOURCE.test(rel)) visit(rel)
  }
  for (const entry of ENTRY_CANDIDATES) if (files.includes(entry)) visit(entry)

  // Stylesheets imported by files the walk didn't reach
  const rest: string[] = []
  for (const f of files) {
    if (!SOURCE.test(f) || visited.has(f)) continue
    for (const spec of importSpecifiers(read(abs, f))) {
      if (spec.endsWith('.css') && spec.startsWith('.')) {
        const rel = within(abs, path.resolve(abs, path.dirname(f), spec))
        if (rel && isGlobalCss(rel) && !ordered.includes(rel) && !rest.includes(rel)) rest.push(rel)
      }
    }
  }
  ordered.push(...rest.sort().filter(f => existsSync(path.join(abs, f))))
  if (ordered.length) return ordered
  return files.filter(isGlobalCss)
}
