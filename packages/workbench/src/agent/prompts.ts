/**
 * What Workbench says to its two models, and how it checks what comes back. Pure.
 *
 * - **The ask:** the first message of a turn's Coding-mode chat. What I typed comes first, then
 *   the scope (the layer, the page or the project) and the rules Workbench works by.
 * - **The edit model:** one inspector class change the code bridge couldn't place (the className is
 *   a runtime expression). The model answers with one search-and-replace, and `applyModelEdit`
 *   refuses anything but that change: the search must match once, the file must still parse, and
 *   the only words added or removed are the classes asked for.
 */

import { parseJsx } from '../adapters/react-jsx/parse'
import { createMerge, type Merge } from '../inspector/controls'
import type { PatchOp } from '../adapters/react-jsx/patch'
import type { IRNode } from '../ir/types'
import type { ScanResult } from '../project/scan'
import type { TailwindTheme } from '../styling/tailwind/theme'
import type { CssToken } from '../styling/css/tokens'
import type { AskScope } from './types'

// ─── the ask ────────────────────────────────────────────────────────────────

/** Theme names listed per namespace, so the model reaches for the project's tokens */
const THEME_NAMES_PER_KEY = 24
const LAYER_SOURCE_MAX = 3000

export interface AskContext {
  scope: AskScope
  scan: Pick<ScanResult, 'name' | 'framework' | 'tooling' | 'styling' | 'libraries' | 'components'>
  /** Tailwind projects: `@theme` names per scale */
  theme?: TailwindTheme
  /** Plain CSS projects: the custom properties to style with */
  cssTokens?: CssToken[]
  /** For a layer: the node, and its file's source */
  layer?: { node: IRNode; source: string }
}

function describeLayer(node: IRNode, source: string): string {
  const text = source.slice(node.sourceRef.start, node.sourceRef.end)
  const shown = text.length > LAYER_SOURCE_MAX ? `${text.slice(0, LAYER_SOURCE_MAX)}\n… (the rest of the element is in the file)` : text
  return `the <${node.tag ?? node.kind}> on line ${node.sourceRef.line}:\n\n\`\`\`tsx\n${shown}\n\`\`\``
}

export function buildAskMessage(text: string, ctx: AskContext): string {
  const { scope, scan } = ctx
  const where = scope.kind === 'project'
    ? 'the whole project'
    : scope.kind === 'page'
      ? `the page in \`${scope.file}\``
      : ctx.layer
        ? `one layer in \`${scope.file}\`, ${describeLayer(ctx.layer.node, ctx.layer.source)}`
        : `one layer in \`${scope.file}\``
  const tailwind = scan.styling === 'tailwind-v4' || scan.styling === 'tailwind-v3'
  const listed = (key: string, names: string[]) => `- ${key}: ${names.slice(0, THEME_NAMES_PER_KEY).join(', ')}${names.length > THEME_NAMES_PER_KEY ? ', …' : ''}`
  const byKind = new Map<string, string[]>()
  for (const t of ctx.cssTokens ?? []) byKind.set(t.kind, [...(byKind.get(t.kind) ?? []), `var(${t.name})`])
  const tokens = tailwind
    ? Object.entries(ctx.theme ?? {}).filter(([, names]) => names.length > 0).map(([key, names]) => listed(key, names))
    : [...byKind].map(([kind, names]) => listed(kind, names))
  const styleRule = tailwind
    ? "- Style with the project's Tailwind classes and its theme tokens."
    : "- Style with plain CSS: a class in the component's CSS module (`Name.module.css`, imported as `styles`), or the project's own stylesheets when the rule already lives there. Use the custom properties above for values, and don't add Tailwind, CSS-in-JS or inline styles."
  const components = [...new Set(scan.components.map(c => `${c.name} (${c.file})`))].slice(0, 30)
  const facts = [
    `- Stack: ${[scan.framework, ...scan.tooling].join(', ')}; styling: ${scan.styling}`,
    scan.libraries.length ? `- Component libraries it depends on: ${scan.libraries.join(', ')}` : null,
    components.length ? `- Its own components: ${components.join(', ')}` : null,
  ].filter(Boolean)
  return [
    text.trim(),
    '',
    '---',
    `Workbench context. This turn is about ${where}.`,
    '',
    `Project: ${scan.name}`,
    ...facts,
    ...(tokens.length ? [tailwind ? '- Theme tokens (use these, not arbitrary values):' : '- Design tokens, as CSS custom properties (use these, not arbitrary values):', ...tokens.map(t => `  ${t}`)] : []),
    '',
    'How to work here:',
    '- Change only what I asked for, and keep it to the scope above unless the change needs more.',
    '- Edit files with search and replace. Never rewrite a whole file.',
    styleRule,
    "- Use the project's own components first, then a library it already depends on. Don't add dependencies, run installs or use git.",
    '- Every control needs an accessible name, works from the keyboard, and never shows meaning by colour alone.',
    "- When you're done, say in a sentence or two what you changed. Workbench checks the files and shows me the diff to keep or skip.",
  ].join('\n')
}

// ─── the edit model ─────────────────────────────────────────────────────────

/** The whole file up to this size; past it, a window around the layer */
const EDIT_FILE_MAX_CHARS = 12_000
const EDIT_WINDOW_LINES = 80
/** A search longer than this isn't a small edit */
const EDIT_SEARCH_MAX_CHARS = 2_000

export type ClassChangeOp = Extract<PatchOp, { op: 'setClasses' }>

function excerpt(source: string, line: number): { text: string; firstLine: number } {
  if (source.length <= EDIT_FILE_MAX_CHARS) return { text: source, firstLine: 1 }
  const lines = source.split('\n')
  const from = Math.max(0, line - 1 - EDIT_WINDOW_LINES)
  const to = Math.min(lines.length, line - 1 + EDIT_WINDOW_LINES)
  return { text: lines.slice(from, to).join('\n'), firstLine: from + 1 }
}

export function buildEditPrompt(file: string, source: string, node: IRNode, op: ClassChangeOp, why: string): string {
  const { text, firstLine } = excerpt(source, node.sourceRef.line)
  const numbered = text.split('\n').map((l, i) => `${String(firstLine + i).padStart(5)}  ${l}`).join('\n')
  const remove = op.remove?.length ? op.remove.join(' ') : '(nothing)'
  const add = op.add.length ? op.add.join(' ') : '(nothing)'
  return [
    'You edit one Tailwind class change into a React source file. Answer with JSON only.',
    '',
    `File: ${file}`,
    `Element: <${node.tag}> starting on line ${node.sourceRef.line}`,
    `Remove these classes from it: ${remove}`,
    `Add these classes to it: ${add}`,
    'Also remove any class the added ones replace (another padding when adding padding, another text size when adding one).',
    `Workbench couldn't do this itself because: ${why}`,
    '',
    'The className is built at runtime (a variable, a conditional, a variants call). Find the class',
    'string that gives this element these classes and change it there. Change nothing else.',
    '',
    'Answer with exactly one of these, and nothing around it:',
    '{"search": "<exact text from the file, a few words to a few lines, appearing once>", "replace": "<the same text with the change>"}',
    '{"cannot": "<one sentence on why>"}',
    '',
    'The file (line numbers are not part of it):',
    numbered,
  ].join('\n')
}

export type ModelEditReply = { search: string; replace: string } | { cannot: string }

/** The first JSON object in the reply, with or without a code fence around it */
export function parseEditReply(reply: string | null | undefined): ModelEditReply | null {
  if (!reply) return null
  const start = reply.indexOf('{')
  const end = reply.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const value = JSON.parse(reply.slice(start, end + 1)) as Record<string, unknown>
    if (typeof value.cannot === 'string') return { cannot: value.cannot.slice(0, 300) }
    if (typeof value.search === 'string' && typeof value.replace === 'string') return { search: value.search, replace: value.replace }
  } catch {
    return null
  }
  return null
}

const WORD = /[A-Za-z0-9_:/.\-[\]%#!@]+/g

function words(text: string): Map<string, number> {
  const counts = new Map<string, number>()
  for (const w of text.match(WORD) ?? []) counts.set(w, (counts.get(w) ?? 0) + 1)
  return counts
}

/** Words in a but not b, counted */
function minus(a: Map<string, number>, b: Map<string, number>): string[] {
  const out: string[] = []
  for (const [w, n] of a) for (let i = 0; i < n - (b.get(w) ?? 0); i++) out.push(w)
  return out
}

export type ModelEditCheck = { ok: true; source: string } | { ok: false; message: string }

/**
 * Applies a reply to the source and checks it's the change asked for and nothing else:
 * one match, a file that still parses, and only the requested classes added, removed, or replaced
 * by an added one. "Replaced" is tailwind-merge's rule (`merge`, the project's theme taught), the
 * same one the inspector's preview and the code bridge use: adding `p-6` may drop `p-4`.
 */
export function applyModelEdit(source: string, file: string, op: ClassChangeOp, reply: ModelEditReply, merge: Merge = createMerge()): ModelEditCheck {
  if ('cannot' in reply) return { ok: false, message: reply.cannot || "The edit model couldn't place it" }
  const { search, replace } = reply
  if (!search || search === replace) return { ok: false, message: 'The edit model sent no change' }
  if (search.length > EDIT_SEARCH_MAX_CHARS) return { ok: false, message: 'The edit model tried to change too much at once' }
  const at = source.indexOf(search)
  if (at < 0) return { ok: false, message: "The edit model's text isn't in the file" }
  if (source.indexOf(search, at + 1) >= 0) return { ok: false, message: "The edit model's text appears more than once in the file" }
  const before = words(search)
  const after = words(replace)
  const added = minus(after, before)
  const removed = minus(before, after)
  const allowedAdd = new Set(op.add)
  const allowedRemove = new Set(op.remove ?? [])
  const strayAdd = added.filter(w => !allowedAdd.has(w))
  const replacedByAdded = (w: string) => op.add.some(a => !merge(`${w} ${a}`).split(/\s+/).includes(w))
  const strayRemove = removed.filter(w => !allowedRemove.has(w) && !replacedByAdded(w))
  if (strayAdd.length || strayRemove.length) {
    return { ok: false, message: `The edit model changed more than the classes (${[...strayAdd.map(w => `+${w}`), ...strayRemove.map(w => `-${w}`)].slice(0, 4).join(' ')})` }
  }
  if (op.add.some(c => !added.includes(c) && !before.has(c))) return { ok: false, message: "The edit model's change leaves out a class it was asked to add" }
  const next = source.slice(0, at) + replace + source.slice(at + search.length)
  try {
    parseJsx(next, file)
  } catch {
    return { ok: false, message: "The edit model's change doesn't parse" }
  }
  return { ok: true, source: next }
}
