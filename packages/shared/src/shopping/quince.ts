/**
 * The Quince outfit maker, as Shopping's first store with its own tool (docs/shopping/plan.md).
 *
 * The project ships inside Smith (`resources/shopping/quince-outfits`). Set up copies it to a
 * folder on this Mac and makes it a git repository; after that Shopping works on that copy: it
 * reads the catalog and looks, runs the project's own scripts (`npm run …`), and publishes by
 * committing and pushing, since the project's GitHub workflow deploys every push to Pages.
 *
 * Every command is spawned with an argument list, never through a shell, in the project folder.
 * Publishing is two calls on purpose: `quincePublishPreview` shows what would be pushed, and
 * `quincePublish` only runs after the person confirmed it in the view. Nothing here pushes on its
 * own, and the sync only writes with the separate `sync-write` task.
 */

import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { getBundledAssetsDir } from '../utils/paths.ts'
import type { QuincePublishPreview, QuincePublishResult, QuinceRunResult, QuinceStatus, QuinceTask } from './types.ts'

/** Where Shopping remembers the project folder, per workspace */
export const QUINCE_CONFIG_PATH = 'shopping/quince.json'

/** Where Set up puts the project unless the person picks another folder */
export const QUINCE_DEFAULT_FOLDER = join(homedir(), 'Projects', 'quince-outfits')

/** The output kept from a run: the end, where the summary and any error are */
const OUTPUT_TAIL = 16_000

/** What each task runs: the project's own npm scripts (README.md in the project explains each) */
const TASKS: Record<QuinceTask, { args: string[]; timeoutMs: number }> = {
  install: { args: ['install', '--no-fund', '--no-audit'], timeoutMs: 10 * 60_000 },
  test: { args: ['test'], timeoutMs: 5 * 60_000 },
  // The sync reads quince.com slowly on purpose (two requests at a time, a pause between); a dry run writes nothing
  sync: { args: ['run', 'sync'], timeoutMs: 30 * 60_000 },
  'sync-write': { args: ['run', 'sync', '--', '--write'], timeoutMs: 30 * 60_000 },
  check: { args: ['run', 'check'], timeoutMs: 5 * 60_000 },
  build: { args: ['run', 'build'], timeoutMs: 10 * 60_000 },
}

export function bundledQuinceDir(): string | undefined {
  return getBundledAssetsDir(join('shopping', 'quince-outfits'))
}

/** The folder this workspace's Shopping works on, or null before Set up */
export function quinceFolder(root: string): string | null {
  try {
    const raw = JSON.parse(readFileSync(join(root, QUINCE_CONFIG_PATH), 'utf8')) as { folder?: unknown }
    return typeof raw.folder === 'string' && raw.folder ? raw.folder : null
  } catch {
    return null
  }
}

function saveQuinceFolder(root: string, folder: string): void {
  const path = join(root, QUINCE_CONFIG_PATH)
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify({ folder }, null, 2) + '\n')
  renameSync(tmp, path)
}

/** Expands ~ and makes a folder path absolute */
export function expandFolder(folder: string): string {
  const f = folder.trim()
  return resolve(f === '~' ? homedir() : f.startsWith('~/') ? join(homedir(), f.slice(2)) : f)
}

export interface RunOutput {
  exitCode: number
  output: string
}

/** Runs a program with arguments in a folder (no shell), keeping the end of its output */
export function runIn(cwd: string, command: string, args: string[], timeoutMs = 60_000): Promise<RunOutput> {
  return new Promise(done => {
    let output = ''
    const keep = (chunk: Buffer) => {
      output += chunk.toString('utf8')
      if (output.length > OUTPUT_TAIL * 2) output = output.slice(-OUTPUT_TAIL)
    }
    let child
    try {
      // CI=1 keeps npm and the scripts from waiting on prompts or drawing progress bars
      child = spawn(command, args, { cwd, env: { ...process.env, CI: '1', GIT_TERMINAL_PROMPT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      done({ exitCode: -1, output: String(error) })
      return
    }
    const timer = setTimeout(() => {
      output += `\n[stopped after ${Math.round(timeoutMs / 1000)} s]`
      child.kill('SIGTERM')
      setTimeout(() => child.kill('SIGKILL'), 5_000).unref()
    }, timeoutMs)
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    child.on('error', error => {
      clearTimeout(timer)
      done({ exitCode: -1, output: `${output}\n${error.message}`.slice(-OUTPUT_TAIL) })
    })
    child.on('close', code => {
      clearTimeout(timer)
      done({ exitCode: code ?? -1, output: output.slice(-OUTPUT_TAIL) })
    })
  })
}

const countJson = (dir: string) => {
  try {
    return readdirSync(dir).filter(f => f.endsWith('.json')).length
  } catch {
    return 0
  }
}

export async function quinceStatus(root: string): Promise<QuinceStatus> {
  const folder = quinceFolder(root)
  const exists = !!folder && existsSync(join(folder, 'package.json'))
  const base: QuinceStatus = {
    folder,
    bundled: !!bundledQuinceDir(),
    exists,
    installed: exists && existsSync(join(folder!, 'node_modules', 'astro')),
    git: exists && existsSync(join(folder!, '.git')),
    remote: null,
    branch: null,
    changes: 0,
    ahead: 0,
    products: exists ? countJson(join(folder!, 'src', 'data', 'products')) : 0,
    looks: exists ? countJson(join(folder!, 'src', 'data', 'looks')) : 0,
    syncReport: null,
    gh: false,
  }
  if (exists) {
    try {
      base.syncReport = JSON.parse(readFileSync(join(folder!, 'src', 'data', 'sync-report.json'), 'utf8'))
    } catch {
      // no sync yet
    }
  }
  // `gh auth token` answers from the local sign-in, without a network call
  const gh = await runIn(root, 'gh', ['auth', 'token'], 15_000)
  base.gh = gh.exitCode === 0
  if (!base.git) return base
  const [remote, branch, status] = await Promise.all([
    runIn(folder!, 'git', ['remote', 'get-url', 'origin']),
    runIn(folder!, 'git', ['rev-parse', '--abbrev-ref', 'HEAD']),
    runIn(folder!, 'git', ['status', '--porcelain', '--branch']),
  ])
  base.remote = remote.exitCode === 0 ? remote.output.trim() || null : null
  base.branch = branch.exitCode === 0 ? branch.output.trim() || null : null
  const lines = status.output.split('\n').filter(Boolean)
  base.changes = lines.filter(l => !l.startsWith('##')).length
  const ahead = lines[0]?.match(/ahead (\d+)/)
  base.ahead = ahead ? Number(ahead[1]) : 0
  return base
}

/**
 * Copies the bundled project to `folder` and makes it a git repository with a first commit.
 * Refuses a folder that already has files in it, so it never mixes into or overwrites anything;
 * a folder that already holds the project (from an earlier Set up) is just remembered.
 */
export async function quinceSetup(root: string, folder: string, identity?: { name: string; email: string }): Promise<QuinceStatus> {
  const target = expandFolder(folder)
  if (existsSync(join(target, 'package.json'))) {
    const pkg = JSON.parse(readFileSync(join(target, 'package.json'), 'utf8')) as { name?: string }
    if (pkg.name !== 'quince-outfits') throw new Error(`${target} already has a different project in it`)
    saveQuinceFolder(root, target)
    return quinceStatus(root)
  }
  if (existsSync(target) && readdirSync(target).length > 0) throw new Error(`${target} isn't empty: pick an empty or new folder`)
  const source = bundledQuinceDir()
  if (!source) throw new Error('This build of Smith doesn’t include the outfit maker')
  mkdirSync(target, { recursive: true })
  cpSync(source, target, { recursive: true, filter: src => !/[\\/](node_modules|dist|\.astro)([\\/]|$)/.test(src) })
  const id = identity ? ['-c', `user.name=${identity.name}`, '-c', `user.email=${identity.email}`] : []
  await runIn(target, 'git', ['init', '-b', 'main'])
  await runIn(target, 'git', ['add', '-A'])
  await runIn(target, 'git', [...id, 'commit', '-m', 'Outfit maker, from Smith'])
  saveQuinceFolder(root, target)
  return quinceStatus(root)
}

function requireFolder(root: string): string {
  const folder = quinceFolder(root)
  if (!folder || !existsSync(join(folder, 'package.json'))) throw new Error('Set up the outfit maker first')
  return folder
}

export async function quinceRun(root: string, task: QuinceTask): Promise<QuinceRunResult> {
  const spec = TASKS[task]
  if (!spec) throw new Error(`Unknown task: ${task}`)
  const folder = requireFolder(root)
  const started = Date.now()
  const r = await runIn(folder, 'npm', spec.args, spec.timeoutMs)
  return { task, exitCode: r.exitCode, output: r.output, durationMs: Date.now() - started }
}

/** What a Publish would commit and push */
export async function quincePublishPreview(root: string): Promise<QuincePublishPreview> {
  const folder = requireFolder(root)
  const [remote, branch, status] = await Promise.all([
    runIn(folder, 'git', ['remote', 'get-url', 'origin']),
    runIn(folder, 'git', ['rev-parse', '--abbrev-ref', 'HEAD']),
    runIn(folder, 'git', ['status', '--short']),
  ])
  const r = remote.exitCode === 0 ? remote.output.trim() : null
  const b = branch.exitCode === 0 ? branch.output.trim() : null
  let commits: string[] = []
  if (r && b) {
    const log = await runIn(folder, 'git', ['log', '--format=%s', `origin/${b}..HEAD`])
    commits = log.exitCode === 0 ? log.output.split('\n').filter(Boolean) : []
    if (log.exitCode !== 0) {
      // Never pushed: everything on the branch goes
      const all = await runIn(folder, 'git', ['log', '--format=%s', '-20'])
      commits = all.output.split('\n').filter(Boolean)
    }
  }
  return { remote: r || null, branch: b || null, files: status.output.split('\n').filter(Boolean).slice(0, 200), commits }
}

/**
 * Commits what changed (when anything did) and pushes. Run only after the person confirmed the
 * preview. Without a GitHub repository it stops and says so: `quinceCreateRepo` makes one.
 */
export async function quincePublish(root: string, message: string, identity?: { name: string; email: string }): Promise<QuincePublishResult> {
  const folder = requireFolder(root)
  const id = identity ? ['-c', `user.name=${identity.name}`, '-c', `user.email=${identity.email}`] : []
  const remote = await runIn(folder, 'git', ['remote', 'get-url', 'origin'])
  if (remote.exitCode !== 0) throw new Error('This project has no GitHub repository yet')
  let output = ''
  let committed = false
  const status = await runIn(folder, 'git', ['status', '--porcelain'])
  if (status.output.trim()) {
    await runIn(folder, 'git', ['add', '-A'])
    const c = await runIn(folder, 'git', [...id, 'commit', '-m', message.trim() || 'Update the outfit maker'])
    output += c.output
    committed = c.exitCode === 0
    if (!committed) return { committed, pushed: false, output }
  }
  const push = await runIn(folder, 'git', ['push', '-u', 'origin', 'HEAD'], 5 * 60_000)
  output += push.output
  return { committed, pushed: push.exitCode === 0, output: output.slice(-OUTPUT_TAIL) }
}

/**
 * Makes the GitHub repository with `gh`, pushes to it and turns on Pages from GitHub Actions (the
 * project's deploy workflow). Run only after the person confirmed the name and visibility.
 */
export async function quinceCreateRepo(root: string, name: string, visibility: 'private' | 'public'): Promise<QuincePublishResult> {
  const folder = requireFolder(root)
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(name)) throw new Error('A repository name is letters, digits, dots, hyphens and underscores')
  const create = await runIn(folder, 'gh', ['repo', 'create', name, `--${visibility}`, '--source', '.', '--remote', 'origin', '--push'], 5 * 60_000)
  if (create.exitCode !== 0) return { committed: false, pushed: false, output: create.output }
  const who = await runIn(folder, 'gh', ['api', 'user', '--jq', '.login'])
  const owner = who.output.trim()
  let output = create.output
  if (who.exitCode === 0 && owner) {
    const pages = await runIn(folder, 'gh', ['api', '-X', 'POST', `repos/${owner}/${name}/pages`, '-f', 'build_type=workflow'])
    output += pages.exitCode === 0 ? '\nGitHub Pages turned on (deploys from GitHub Actions).' : `\nCouldn’t turn on GitHub Pages: ${pages.output.trim()}`
  }
  return { committed: false, pushed: true, output: output.slice(-OUTPUT_TAIL) }
}
