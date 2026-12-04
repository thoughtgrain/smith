/**
 * The checks a turn's changes go through before I keep or skip them (docs/workbench/plan.md →
 * The agent, "the verify loop"):
 *
 * - **parse:** every changed script or JSX file still parses.
 * - **names:** controls the turn added have an accessible name: a button or link with only an icon
 *   in it, an image without `alt`, a form field without a label, a dialog without a title. Only
 *   problems the turn introduced count; ones the file already had aren't blamed on it.
 * - **types:** the project's own `tsc --noEmit`, when it has a tsconfig and TypeScript installed,
 *   reporting errors in the files the turn changed.
 *
 * The axe audit, the keyboard scripts per pattern and the route screenshot need a running page;
 * they come with the browser round trip (step 7).
 */

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { parse as babelParse } from '@babel/parser'
import { parseJsx } from '../adapters/react-jsx/parse'
import type { IRNode, PropValue } from '../ir/types'
import type { CheckProblem, CheckResult, TurnChange } from './types'

const JSX_FILE = /\.(jsx|tsx)$/
const SCRIPT_FILE = /\.(m?[jt]s|c[jt]s)$/

// ─── parse ──────────────────────────────────────────────────────────────────

function parseProblem(file: string, source: string): CheckProblem | null {
  try {
    if (JSX_FILE.test(file)) parseJsx(source, file)
    else babelParse(source, { sourceType: 'unambiguous', plugins: file.endsWith('.js') || file.endsWith('.mjs') || file.endsWith('.cjs') ? ['jsx'] : ['typescript'] })
    return null
  } catch (err) {
    const e = err as Error & { loc?: { line: number }; details?: { loc?: { line: number } } }
    const line = e.loc?.line ?? e.details?.loc?.line
    return { file, ...(line ? { line } : {}), message: e.message.replace(/^Could not parse [^:]+: /, '') }
  }
}

export function checkParse(after: Record<string, string>, changes: readonly TurnChange[]): CheckResult {
  const files = changes.filter(c => c.kind !== 'deleted' && (JSX_FILE.test(c.file) || SCRIPT_FILE.test(c.file)))
  if (files.length === 0) return { id: 'parse', status: 'skipped', note: 'No script or JSX files changed', problems: [] }
  const problems = files.map(c => parseProblem(c.file, after[c.file] ?? '')).filter((p): p is CheckProblem => p !== null)
  return { id: 'parse', status: problems.length ? 'fail' : 'pass', problems }
}

// ─── names ──────────────────────────────────────────────────────────────────

const FIELD_TAGS = new Set(['input', 'select', 'textarea'])
const UNLABELLED_INPUT_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image'])
/** Components that draw a picture, never words */
const PICTURE_COMPONENT = /(^|\.)(Icon|Glyph|Svg|Logo)|Icon$|Glyph$/

function str(value: PropValue | undefined): string | undefined {
  return value?.kind === 'string' ? value.value : undefined
}

function hasProp(node: IRNode, ...names: string[]): boolean {
  return names.some(n => n in node.props)
}

function hasSpread(node: IRNode): boolean {
  return Object.keys(node.props).some(k => k.startsWith('...'))
}

/** Could this subtree put words on screen? Text and expressions can; icons and pictures can't */
function mayHaveText(node: IRNode): boolean {
  return node.children.some(child => {
    if (child.kind === 'text') return Boolean(child.text?.trim())
    if (child.kind === 'expression') return true
    if (child.kind === 'component') return !PICTURE_COMPONENT.test(child.tag ?? '') || mayHaveText(child)
    if (child.tag === 'svg') return false
    if (child.tag === 'img') return Boolean(str(child.props.alt))
    return mayHaveText(child)
  })
}

function named(node: IRNode): boolean {
  return hasSpread(node) || hasProp(node, 'aria-label', 'aria-labelledby', 'title')
}

interface NameIssue {
  line: number
  message: string
  /** What identifies the issue across edits: the message and the element's opening source */
  key: string
}

/** Accessible-name problems in one JSX file, found on the IR */
export function nameIssues(source: string, file: string): NameIssue[] {
  let roots: IRNode[]
  try {
    roots = parseJsx(source, file).roots
  } catch {
    return []
  }
  const issues: NameIssue[] = []
  const add = (node: IRNode, message: string) => {
    const opening = source.slice(node.sourceRef.start, Math.min(node.sourceRef.end, node.sourceRef.start + 120)).replace(/\s+/g, ' ')
    issues.push({ line: node.sourceRef.line, message, key: `${message}\u0000${opening}` })
  }
  const visit = (node: IRNode, inLabel: boolean) => {
    const tag = node.tag ?? ''
    const role = str(node.props.role)
    if (node.kind === 'element') {
      if ((tag === 'button' || (tag === 'a' && 'href' in node.props) || role === 'button') && !named(node) && !mayHaveText(node)) {
        add(node, `A ${tag === 'a' ? 'link' : 'button'} with only an icon in it needs aria-label`)
      }
      if (tag === 'img' && !hasSpread(node) && !('alt' in node.props)) {
        add(node, 'An image needs alt (alt="" when it only decorates)')
      }
      if ((tag === 'dialog' || role === 'dialog' || role === 'alertdialog') && !hasSpread(node) && !hasProp(node, 'aria-label', 'aria-labelledby')) {
        add(node, 'A dialog needs a title: aria-labelledby pointing at its heading, or aria-label')
      }
      if (FIELD_TAGS.has(tag) && !inLabel && !UNLABELLED_INPUT_TYPES.has(str(node.props.type) ?? '') && !named(node) && !('id' in node.props)) {
        add(node, `A ${tag === 'input' ? 'form field' : tag} needs a label: a <label> around it or pointing at its id, or aria-label`)
      }
    }
    if (node.kind === 'component' && str(node.props.size) === 'icon' && !named(node) && !mayHaveText(node)) {
      add(node, `An icon-sized ${tag} needs aria-label, since it shows no words`)
    }
    for (const child of node.children) visit(child, inLabel || tag === 'label')
  }
  for (const root of roots) visit(root, false)
  return issues
}

export function checkNames(before: Record<string, string>, after: Record<string, string>, changes: readonly TurnChange[]): CheckResult {
  const files = changes.filter(c => c.kind !== 'deleted' && JSX_FILE.test(c.file))
  if (files.length === 0) return { id: 'names', status: 'skipped', note: 'No JSX files changed', problems: [] }
  const problems: CheckProblem[] = []
  for (const change of files) {
    // Issues the file already had are not this turn's; count by key so a duplicate added still shows
    const existing = new Map<string, number>()
    for (const issue of before[change.file] !== undefined ? nameIssues(before[change.file]!, change.file) : []) {
      existing.set(issue.key, (existing.get(issue.key) ?? 0) + 1)
    }
    for (const issue of nameIssues(after[change.file] ?? '', change.file)) {
      const left = existing.get(issue.key) ?? 0
      if (left > 0) existing.set(issue.key, left - 1)
      else problems.push({ file: change.file, line: issue.line, message: issue.message })
    }
  }
  return { id: 'names', status: problems.length ? 'fail' : 'pass', problems }
}

// ─── types ──────────────────────────────────────────────────────────────────

export const TSC_TIMEOUT_MS = 180_000
const TSC_LINE = /^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/

/** Pure: tsc's plain output → problems in the files listed */
export function parseTscOutput(output: string, root: string, files: ReadonlySet<string>): CheckProblem[] {
  const problems: CheckProblem[] = []
  for (const line of output.split(/\r?\n/)) {
    const m = TSC_LINE.exec(line.trim())
    if (!m) continue
    const rel = path.relative(root, path.resolve(root, m[1]!)).split(path.sep).join('/')
    if (files.has(rel)) problems.push({ file: rel, line: Number(m[2]), message: `${m[3]}: ${m[4]}` })
  }
  return problems
}

/**
 * Runs the project's own TypeScript. Uses the host's runtime (Electron as Node, or Bun) to run
 * `node_modules/typescript/bin/tsc`, so it needs nothing installed beyond the project.
 */
export async function checkTypes(root: string, changes: readonly TurnChange[]): Promise<CheckResult> {
  const files = new Set(changes.filter(c => c.kind !== 'deleted' && /\.(tsx?|mts|cts)$/.test(c.file)).map(c => c.file))
  if (files.size === 0) return { id: 'types', status: 'skipped', note: 'No TypeScript files changed', problems: [] }
  const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc')
  if (!existsSync(path.join(root, 'tsconfig.json'))) return { id: 'types', status: 'skipped', note: 'The project has no tsconfig.json', problems: [] }
  if (!existsSync(tsc)) return { id: 'types', status: 'skipped', note: "TypeScript isn't installed in the project", problems: [] }
  const output = await new Promise<string | null>(resolve => {
    const child = spawn(process.execPath, [tsc, '--noEmit', '--pretty', 'false', '-p', root], {
      cwd: root,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let text = ''
    child.stdout.on('data', d => { if (text.length < 2_000_000) text += String(d) })
    child.stderr.on('data', d => { if (text.length < 2_000_000) text += String(d) })
    const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(null) }, TSC_TIMEOUT_MS)
    child.on('error', () => { clearTimeout(timer); resolve(null) })
    child.on('close', () => { clearTimeout(timer); resolve(text) })
  })
  if (output === null) return { id: 'types', status: 'skipped', note: `tsc didn't finish within ${TSC_TIMEOUT_MS / 1000} s`, problems: [] }
  const problems = parseTscOutput(output, root, files)
  return { id: 'types', status: problems.length ? 'fail' : 'pass', note: problems.length ? undefined : 'No errors in the files this turn changed', problems }
}

export async function runChecks(root: string, before: Record<string, string>, after: Record<string, string>, changes: readonly TurnChange[]): Promise<CheckResult[]> {
  return [checkParse(after, changes), checkNames(before, after, changes), await checkTypes(root, changes)]
}
