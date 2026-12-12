/**
 * Reads a project folder before anything changes: what it's built with, how it's styled, which
 * component library it already uses, which of its components fill which interactive pattern, and
 * whether jj is set up. This is what the "what I found" screen shows (docs/workbench/plan.md,
 * step 2, and the build plan's Interactive components section).
 *
 * Read-only and bounded, so a huge repo can't stall it.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { findGlobalStylesheets } from './stylesheets'

export type Framework = 'react' | 'vue' | 'svelte' | 'html' | 'unknown'
export type Styling = 'tailwind-v4' | 'tailwind-v3' | 'css' | 'unknown'
export type Pattern =
  | 'dialog' | 'menu' | 'combobox' | 'tabs' | 'popover' | 'tooltip' | 'disclosure' | 'listbox' | 'switch' | 'radio-group' | 'slider'

export const PATTERNS: readonly Pattern[] = [
  'dialog', 'menu', 'combobox', 'tabs', 'popover', 'tooltip', 'disclosure', 'listbox', 'switch', 'radio-group', 'slider',
]

/** Component libraries Workbench maps to when a project already depends on one. It never adds one. */
export const KNOWN_LIBRARIES: Record<string, string> = {
  '@radix-ui/': 'Radix',
  'radix-ui': 'Radix',
  '@base-ui-components/react': 'Base UI',
  '@base-ui/react': 'Base UI',
  'react-aria-components': 'React Aria',
  'react-aria': 'React Aria',
  '@headlessui/react': 'Headless UI',
  '@headlessui/vue': 'Headless UI',
  'reka-ui': 'Reka UI',
  'radix-vue': 'Reka UI',
  'bits-ui': 'Bits UI',
  '@melt-ui/svelte': 'Melt UI',
  '@ark-ui/react': 'Ark UI',
}

export interface ComponentCandidate {
  pattern: Pattern
  /** Project-relative file */
  file: string
  /** The exported name, e.g. `Dialog` */
  name: string
  /** What it's built on, when it imports a known library */
  library?: string
  /** Why it matched, in words */
  because: string
}

export interface ScanResult {
  root: string
  name: string
  framework: Framework
  /** Next, Vite, Astro… when a meta-framework or bundler is obvious */
  tooling: string[]
  styling: Styling
  /** Stylesheets with an `@import "tailwindcss"` (v4 entry points) */
  tailwindEntries: string[]
  /** Global (non-module) stylesheets the project loads, in load order (stylesheets.ts) */
  stylesheets: string[]
  /** Libraries from KNOWN_LIBRARIES the project depends on */
  libraries: string[]
  /** Files the canvas can open (JSX and TSX outside tests) */
  canvasFiles: string[]
  /** Candidates per pattern; more than one for a pattern means Workbench asks */
  components: ComponentCandidate[]
  git: boolean
  jj: boolean
  /** Things worth saying on the "what I found" screen */
  notes: string[]
}

const SKIP_DIRS = new Set(['node_modules', '.git', '.jj', 'dist', 'build', '.next', 'out', 'coverage', '.turbo', '.vercel', '.svelte-kit'])
const MAX_FILES = 3000
const MAX_DEPTH = 8
const MAX_READ = 200_000

interface PackageJson {
  name?: string
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T
  } catch {
    return null
  }
}

function listFiles(root: string): string[] {
  const out: string[] = []
  const visit = (dir: string, depth: number) => {
    if (depth > MAX_DEPTH || out.length >= MAX_FILES) return
    let names: string[]
    try {
      names = readdirSync(dir)
    } catch {
      return
    }
    for (const name of names) {
      if (out.length >= MAX_FILES) return
      if (SKIP_DIRS.has(name) || (name.startsWith('.') && name !== '.workbench')) continue
      const abs = path.join(dir, name)
      let st
      try {
        st = statSync(abs)
      } catch {
        continue
      }
      if (st.isDirectory()) visit(abs, depth + 1)
      else out.push(path.relative(root, abs))
    }
  }
  visit(root, 0)
  return out.sort()
}

function read(root: string, rel: string): string {
  try {
    const abs = path.join(root, rel)
    if (statSync(abs).size > MAX_READ) return ''
    return readFileSync(abs, 'utf8')
  } catch {
    return ''
  }
}

/** Name and role hints per pattern. A name match or an ARIA role is enough to suggest it. */
const HINTS: Record<Pattern, { names: RegExp; roles: RegExp }> = {
  dialog: { names: /^(Dialog|Modal|Sheet|Drawer|AlertDialog)$/, roles: /role=["'](alert)?dialog["']|<dialog[\s>]/ },
  menu: { names: /^(DropdownMenu|Dropdown|Menu|ContextMenu|ActionMenu)$/, roles: /role=["']menu["']/ },
  combobox: { names: /^(Combobox|ComboBox|Autocomplete|Command)$/, roles: /role=["']combobox["']/ },
  tabs: { names: /^(Tabs|TabList|TabGroup)$/, roles: /role=["']tablist["']/ },
  popover: { names: /^(Popover|HoverCard)$/, roles: /\bpopover=|popoverTarget/ },
  tooltip: { names: /^(Tooltip|ActionTooltip)$/, roles: /role=["']tooltip["']/ },
  disclosure: { names: /^(Collapsible|Disclosure|Accordion|Expander)$/, roles: /<details[\s>]|aria-expanded/ },
  listbox: { names: /^(Select|Listbox|ListBox)$/, roles: /role=["']listbox["']|<select[\s>]/ },
  switch: { names: /^(Switch|Toggle)$/, roles: /role=["']switch["']/ },
  'radio-group': { names: /^(RadioGroup|SegmentedControl)$/, roles: /role=["']radiogroup["']/ },
  slider: { names: /^(Slider|Range)$/, roles: /role=["']slider["']|type=["']range["']/ },
}

/** Exported component names in a file: `export function Dialog`, `export const Dialog =`, `export { Dialog }` */
export function exportedNames(source: string): string[] {
  const names = new Set<string>()
  for (const m of source.matchAll(/export\s+(?:default\s+)?(?:function|const|let|class)\s+([A-Z][A-Za-z0-9]*)/g)) names.add(m[1]!)
  for (const m of source.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of m[1]!.split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop()?.trim()
      if (name && /^[A-Z]/.test(name)) names.add(name)
    }
  }
  return [...names]
}

export function libraryOf(source: string): string | undefined {
  for (const m of source.matchAll(/from\s+["']([^"']+)["']/g)) {
    const spec = m[1]!
    for (const [prefix, label] of Object.entries(KNOWN_LIBRARIES)) {
      if (spec === prefix || spec.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`)) return label
    }
  }
  return undefined
}

/**
 * Matches one component file to patterns. A file's own name counts too (`dialog.tsx` exporting
 * `DialogContent` still maps to dialog), so shadcn-style files are found.
 */
export function matchComponents(file: string, source: string): ComponentCandidate[] {
  const out: ComponentCandidate[] = []
  const names = exportedNames(source)
  const library = libraryOf(source)
  const base = path.basename(file).replace(/\.[^.]+$/, '')
  const baseName = base.replace(/(^|[-_])([a-z])/g, (_m, _s, c: string) => c.toUpperCase())
  for (const pattern of PATTERNS) {
    const hint = HINTS[pattern]
    const byName = names.find(n => hint.names.test(n)) ?? (hint.names.test(baseName) ? names[0] ?? baseName : undefined)
    if (byName) {
      out.push({ pattern, file, name: byName, ...(library ? { library } : {}), because: library ? `exports ${byName}, built on ${library}` : `exports ${byName}` })
      continue
    }
    if (names.length && hint.roles.test(source)) {
      out.push({ pattern, file, name: names[0]!, ...(library ? { library } : {}), because: 'its markup has the matching role' })
    }
  }
  return out
}

export function scanProject(root: string): ScanResult {
  const abs = path.resolve(root)
  if (!existsSync(abs) || !statSync(abs).isDirectory()) throw new Error(`${root} isn't a folder`)
  const pkg = readJson<PackageJson>(path.join(abs, 'package.json'))
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies }
  const has = (name: string) => name in deps
  const files = listFiles(abs)
  const notes: string[] = []

  const framework: Framework = has('react') ? 'react' : has('vue') ? 'vue' : has('svelte') ? 'svelte'
    : files.some(f => f.endsWith('.html')) ? 'html' : 'unknown'
  const tooling = [
    has('next') && 'Next.js', has('vite') && 'Vite', has('astro') && 'Astro', has('@remix-run/react') && 'Remix',
    has('@sveltejs/kit') && 'SvelteKit', has('nuxt') && 'Nuxt',
  ].filter((t): t is string => Boolean(t))

  const cssFiles = files.filter(f => f.endsWith('.css'))
  const tailwindEntries = cssFiles.filter(f => /@import\s+["']tailwindcss["']/.test(read(abs, f)))
  const hasV3Config = files.some(f => /^tailwind\.config\.(js|cjs|mjs|ts)$/.test(f))
  const styling: Styling = tailwindEntries.length ? 'tailwind-v4' : hasV3Config || has('tailwindcss') ? 'tailwind-v3' : cssFiles.length ? 'css' : 'unknown'
  const stylesheets = findGlobalStylesheets(abs, files)
  if (styling === 'tailwind-v3') notes.push('This project uses Tailwind v3. The canvas compiles v4 CSS, so some classes may look different until it moves to v4.')

  const libraries = [...new Set(Object.keys(deps).flatMap(d => {
    for (const [prefix, label] of Object.entries(KNOWN_LIBRARIES)) {
      if (d === prefix || (prefix.endsWith('/') && d.startsWith(prefix))) return [label]
    }
    return []
  }))]

  const canvasFiles = files.filter(f => /\.(jsx|tsx)$/.test(f) && !/(^|\/)(__tests__|test|tests|__mocks__)\//.test(f) && !/\.(test|spec|stories)\.[jt]sx$/.test(f))
  const components = canvasFiles
    .filter(f => /(^|\/)components?\//.test(f) || /(^|\/)ui\//.test(f))
    .flatMap(f => matchComponents(f, read(abs, f)))

  for (const pattern of PATTERNS) {
    const found = components.filter(c => c.pattern === pattern)
    if (found.length > 1) notes.push(`${found.length} components could be the ${pattern}; I'll ask which one before using it.`)
  }
  const git = existsSync(path.join(abs, '.git'))
  const jj = existsSync(path.join(abs, '.jj'))
  if (!jj) notes.push(git ? 'jj isn\'t set up yet. I\'ll ask before adding it next to Git.' : 'This folder isn\'t a repository yet.')
  if (framework !== 'react' && framework !== 'unknown') notes.push(`The canvas edits React files in this first version; ${framework} comes after.`)

  return {
    root: abs, name: pkg?.name ?? path.basename(abs), framework, tooling, styling, tailwindEntries, stylesheets, libraries,
    canvasFiles, components, git, jj, notes,
  }
}
