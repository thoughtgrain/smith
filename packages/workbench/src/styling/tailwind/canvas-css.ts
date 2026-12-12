/**
 * Compiles the CSS a canvas frame needs: the project's own Tailwind v4 entry stylesheet (with its
 * `@theme`, `@layer` and plain CSS), built for exactly the classes on the canvas.
 *
 * Tailwind's stylesheets come from the project's own `node_modules/tailwindcss`, so the canvas
 * uses the same version of the framework's CSS the project ships. Only stylesheet imports are
 * followed, and only inside the project; plugins (`@plugin`) aren't loaded on the canvas yet, so a
 * class that needs one renders unstyled and the result says which plugins were skipped.
 */

import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { compile } from 'tailwindcss'

export interface CanvasCss {
  css: string
  /** Why the CSS is missing or partial, in words */
  notes: string[]
  /** The project's dependencies aren't installed; styled with Smith's copy of Tailwind */
  needsInstall?: boolean
}

function inside(root: string, file: string): boolean {
  const rel = path.relative(root, file)
  return !rel.startsWith('..') && !path.isAbsolute(rel)
}

function tailwindDir(root: string): string | null {
  let dir = path.resolve(root)
  for (let i = 0; i < 6; i++) {
    const candidate = path.join(dir, 'node_modules', 'tailwindcss')
    if (existsSync(path.join(candidate, 'index.css'))) return candidate
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return null
}

/**
 * Smith's own copy of Tailwind (the one this package depends on), for a project whose
 * dependencies aren't installed yet, such as a new one: its page gets styled before the download.
 */
function bundledTailwindDir(): string | null {
  try {
    const dir = path.dirname(createRequire(import.meta.url).resolve('tailwindcss/package.json'))
    return existsSync(path.join(dir, 'index.css')) ? dir : null
  } catch {
    return null
  }
}

export async function compileCanvasCss(root: string, entry: string | undefined, classes: Iterable<string>): Promise<CanvasCss> {
  const notes: string[] = []
  if (!entry) return { css: '', notes: ['No Tailwind v4 stylesheet found, so the canvas shows the markup without the project\'s styles.'] }
  const projectRoot = path.resolve(root)
  const entryAbs = path.resolve(projectRoot, entry)
  if (!inside(projectRoot, entryAbs)) throw new Error(`${entry} is outside the project`)
  let tw = tailwindDir(projectRoot)
  const usingBundled = !tw
  if (!tw) {
    tw = bundledTailwindDir()
    if (!tw) return { css: '', notes: ['Tailwind isn\'t installed in this project yet (run its package manager\'s install), so the canvas has no styles.'] }
    notes.push('This project\'s dependencies aren\'t installed yet, so the canvas styles it with Smith\'s copy of Tailwind until they are.')
  }

  const skippedPlugins: string[] = []
  const compiler = await compile(readFileSync(entryAbs, 'utf8'), {
    base: path.dirname(entryAbs),
    loadStylesheet: async (id: string, base: string) => {
      let file: string
      if (id === 'tailwindcss') file = path.join(tw, 'index.css')
      else if (id.startsWith('tailwindcss/')) file = path.join(tw, id.slice('tailwindcss/'.length).replace(/(\.css)?$/, '.css'))
      else file = path.resolve(base, id)
      const allowed = inside(tw, file) || inside(projectRoot, file)
      if (!allowed || !existsSync(file)) {
        notes.push(`Skipped @import "${id}", which isn't a stylesheet in the project.`)
        return { path: file, base: path.dirname(file), content: '' }
      }
      return { path: file, base: path.dirname(file), content: readFileSync(file, 'utf8') }
    },
    loadModule: async (id: string, base: string) => {
      skippedPlugins.push(id)
      return { path: id, base, module: () => {} }
    },
  })
  if (skippedPlugins.length) notes.push(`Tailwind plugins aren't loaded on the canvas yet: ${skippedPlugins.join(', ')}.`)
  return { css: compiler.build([...classes]), notes, ...(usingBundled ? { needsInstall: true } : {}) }
}
