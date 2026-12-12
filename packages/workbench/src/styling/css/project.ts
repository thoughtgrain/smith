/**
 * The plain CSS styling adapter: where a layer's styles live in a project that writes its own
 * CSS, and how a change to one gets written.
 *
 * A layer's **own rule** is a rule whose selector is exactly one of its classes (`.card`):
 *   1. a class from an imported CSS module (`styles.card` → `.card` in `Card.module.css`);
 *   2. else a plain class with such a rule in one of the project's global stylesheets, which can
 *      style other elements too, so it's marked `shared` and the inspector says so;
 *   3. else none yet: a write adds one, as a CSS module class next to the component (creating the
 *      module and its import when the file has none), so the change touches this layer alone.
 *
 * Selectors with more in them (`.card a`, `.card:hover`, rules inside `@media`) are never edited
 * by the inspector: they stay as written, and the agent can work on them.
 */

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { IRNode, ModuleClassRef } from '../../ir/types'
import { parseCss, simpleClassRules, type CssSheet } from './parse'
import { effectiveDeclaration } from './edit'
import { mergeTokens, readTokens, type CssToken } from './tokens'

export interface StyleTarget {
  /** Project-relative stylesheet */
  file: string
  className: string
  /** In a CSS module, so it styles only what reads it */
  module: boolean
  /** The rule is already there */
  exists: boolean
  /** A global class: other elements with it change too */
  shared: boolean
  /** 1-based line of the rule, when it exists */
  line?: number
  /** How a new rule gets attached to the layer, when it isn't yet */
  attach?: { binding: string; specifier: string; addImport: boolean }
}

/** Why a layer can't be styled from the inspector; the renderer words it */
export type UnstylableReason = 'component' | 'notElement' | 'computed' | 'outside'

export const UNSTYLABLE_MESSAGES: Record<UnstylableReason, string> = {
  component: 'A component\'s styles live in the component. Edit it itself to change them.',
  notElement: 'Only elements have styles.',
  computed: 'Its class is worked out when the page runs, so I can\'t tell which rule styles it.',
  outside: 'Its CSS module is outside the project.',
}

export interface NodeCssState {
  /** null when the inspector can't style this layer (with `reason`) */
  target: StyleTarget | null
  /** The own rule's declarations, property → value */
  declarations: Record<string, string>
  reason?: UnstylableReason
}

function inside(root: string, abs: string): boolean {
  const rel = path.relative(root, abs)
  return !rel.startsWith('..') && !path.isAbsolute(rel)
}

export class CssProject {
  readonly root: string
  /** Global (non-module) stylesheets, project-relative, in the order the project loads them */
  readonly globalSheets: string[]
  private cache = new Map<string, CssSheet | null>()
  /** Sheets changed by a write being planned, not on disk yet */
  private overlay = new Map<string, string>()

  constructor(root: string, globalSheets: readonly string[]) {
    this.root = path.resolve(root)
    this.globalSheets = [...globalSheets]
  }

  /** A stylesheet inside the project, parsed; null when it isn't there */
  sheet(rel: string): CssSheet | null {
    if (this.cache.has(rel)) return this.cache.get(rel)!
    const abs = path.resolve(this.root, rel)
    let sheet: CssSheet | null = null
    if (this.overlay.has(rel)) {
      sheet = parseCss(this.overlay.get(rel)!)
    } else if (inside(this.root, abs) && existsSync(abs)) {
      try {
        sheet = parseCss(readFileSync(abs, 'utf8'))
      } catch {
        sheet = null
      }
    }
    this.cache.set(rel, sheet)
    return sheet
  }

  /** Forget what was read, after a write */
  invalidate(): void {
    this.cache.clear()
    this.overlay.clear()
  }

  /** Holds a sheet's new text while a write is planned */
  stage(rel: string, text: string): void {
    const abs = path.resolve(this.root, rel)
    if (!inside(this.root, abs) || !rel.endsWith('.css')) throw new Error(`${rel} isn't a stylesheet in the project`)
    this.overlay.set(rel, text)
    this.cache.delete(rel)
  }

  /** Every staged sheet, project-relative path → text */
  staged(): Map<string, string> {
    return new Map(this.overlay)
  }

  /** A module specifier from a JSX file, as a project-relative path, or null outside the project */
  resolveModule(jsxRel: string, specifier: string): string | null {
    if (!specifier.startsWith('.')) return null
    const abs = path.resolve(this.root, path.dirname(jsxRel), specifier)
    return inside(this.root, abs) ? path.relative(this.root, abs) : null
  }

  tokens(): CssToken[] {
    return mergeTokens(this.globalSheets.map(f => {
      const s = this.sheet(f)
      return s ? readTokens(s, f) : []
    }))
  }

  /** Where `node`'s styles live (or will), and what its own rule says now */
  stateOf(node: IRNode, jsxRel: string, cssModules: Record<string, string> = {}, source = ''): NodeCssState {
    if (node.kind === 'component') {
      return { target: null, declarations: {}, reason: 'component' }
    }
    if (node.kind !== 'element') return { target: null, declarations: {}, reason: 'notElement' }
    if (node.classSource === 'expression') {
      return { target: null, declarations: {}, reason: 'computed' }
    }

    let pending: StyleTarget | null = null
    for (const ref of node.moduleClasses ?? []) {
      const spec = cssModules[ref.binding]
      const file = spec ? this.resolveModule(jsxRel, spec) : null
      if (!file) continue
      const target = this.ruleTarget(file, ref.name, true)
      if (target.exists) return this.withDeclarations(target)
      pending ??= target
    }
    for (const cls of node.classes) {
      for (const file of this.globalSheets) {
        const target = this.ruleTarget(file, cls, false)
        if (target.exists) return this.withDeclarations(target)
      }
    }
    if (pending) return { target: pending, declarations: {} }

    // Nothing styles it yet: a new module class next to the component
    const existing = Object.entries(cssModules).find(([, spec]) => this.resolveModule(jsxRel, spec))
    const binding = existing?.[0] ?? freeBinding(source)
    const specifier = existing?.[1] ?? `./${path.basename(jsxRel).replace(/\.[jt]sx$/, '')}.module.css`
    const file = this.resolveModule(jsxRel, specifier)
    if (!file) return { target: null, declarations: {}, reason: 'outside' }
    const taken = new Set([...(this.sheet(file) ? simpleClassRules(this.sheet(file)!).keys() : []), ...usedModuleNames(source, binding)])
    return {
      target: {
        file, className: suggestClassName(node, taken), module: true, exists: false, shared: false,
        attach: { binding, specifier, addImport: !existing },
      },
      declarations: {},
    }
  }

  private ruleTarget(file: string, className: string, module: boolean): StyleTarget {
    const sheet = this.sheet(file)
    const rule = sheet ? simpleClassRules(sheet).get(className) : undefined
    return {
      file, className, module, exists: !!rule, shared: !module,
      ...(rule && sheet ? { line: sheet.text.slice(0, rule.preludeStart).split('\n').length } : {}),
    }
  }

  private withDeclarations(target: StyleTarget): NodeCssState {
    const sheet = this.sheet(target.file)!
    const rule = simpleClassRules(sheet).get(target.className)!
    const declarations: Record<string, string> = {}
    for (const d of rule.declarations) {
      const eff = effectiveDeclaration(rule, d.property)
      if (eff) declarations[d.property] = eff.value
    }
    return { target, declarations }
  }
}

/** A name for a new CSS module import that the file doesn't already use */
export function freeBinding(source: string): string {
  for (const name of ['styles', 'css', 'classes', 'moduleStyles']) {
    if (!new RegExp(`\\b${name}\\b`).test(source)) return name
  }
  return `styles${source.length}`
}

/** Class names a file already reads from a module binding (`styles.card`, `styles["card"]`) */
export function usedModuleNames(source: string, binding: string): string[] {
  const out: string[] = []
  const re = new RegExp(`\\b${binding}(?:\\.([A-Za-z_][\\w]*)|\\[["']([^"']+)["']\\])`, 'g')
  for (const m of source.matchAll(re)) out.push((m[1] ?? m[2])!)
  return out
}

const TAG_NAMES: Record<string, string> = {
  h1: 'title', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading',
  p: 'text', a: 'link', img: 'image', ul: 'list', ol: 'list', li: 'item', button: 'button',
  section: 'section', header: 'header', footer: 'footer', nav: 'nav', main: 'main', article: 'article',
  aside: 'aside', form: 'form', input: 'input', label: 'label', span: 'label', div: 'box',
}

/** A readable class name for a new rule: `root` for a frame's top element, else from its tag */
export function suggestClassName(node: IRNode, taken: ReadonlySet<string>): string {
  const fromTag = TAG_NAMES[node.tag ?? ''] ?? ((node.tag ?? '').replace(/[^A-Za-z0-9]/g, '') || 'box')
  const base = !node.id.includes('.') ? 'root' : fromTag
  if (!taken.has(base)) return base
  for (let i = 2; ; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`
}

export type { ModuleClassRef }
