/**
 * The launcher's providers (docs/lookout/plan.md, phase 1), ported from Lookout's Swift ones.
 * Each turns a query into results, and each result's actions are closures kept here in the main
 * process: Quick Ask's panel only ever sends back an item id and an action id.
 *
 * Everything that touches the system goes through `LauncherHost`, so tests can stand it in.
 * Commands run with execFile and fixed arguments, never a shell, and anything from the query
 * reaches AppleScript only as an `argv` item, never as script text.
 */

import path from 'node:path'
import {
  evaluate, formatNumber, matchScore, plainNumber,
  type LauncherAction, type LauncherItem, type LauncherKind, type LauncherRunResult,
} from '@craft-agent/shared/launcher'

export interface LauncherHost {
  home: string
  platform: NodeJS.Platform
  /** Runs a program with arguments (no shell); resolves stdout, rejects on failure or abort */
  exec(file: string, args: string[], opts?: { signal?: AbortSignal; timeoutMs?: number }): Promise<string>
  listDir(dir: string): Promise<string[]>
  isDir(p: string): Promise<boolean>
  exists(p: string): Promise<boolean>
  openPath(p: string): Promise<void>
  openUrl(url: string): Promise<void>
  reveal(p: string): void
  copy(text: string): void
  /** An app or file's icon as a data: URL, or null */
  iconFor?(p: string): Promise<string | null>
}

/** A result with the closures that run its actions */
export interface LiveItem {
  item: LauncherItem
  run: Record<string, () => Promise<LauncherRunResult>>
}

export interface Provider {
  kind: LauncherKind
  results(query: string, signal: AbortSignal): Promise<LiveItem[]>
}

const close = (): LauncherRunResult => ({ outcome: 'close' })

function live(item: Omit<LauncherItem, 'actions'>, actions: [LauncherAction, () => Promise<LauncherRunResult>][]): LiveItem {
  return { item: { ...item, actions: actions.map(([a]) => a) }, run: Object.fromEntries(actions.map(([a, fn]) => [a.id, fn])) }
}

// ─── Calculator ──────────────────────────────────────────────────────────────

export function calculatorProvider(host: LauncherHost): Provider {
  return {
    kind: 'calculator',
    async results(query) {
      const answer = evaluate(query)
      if (!answer) return []
      const shown = formatNumber(answer.value) + (answer.unit ? ` ${answer.unit}` : '')
      const copied = plainNumber(answer.value)
      const line = `${answer.expression} = ${shown}`
      return [live(
        { id: 'calc', kind: 'calculator', title: shown, subtitle: answer.expression, icon: 'calculator', score: 1000, spokenKind: 'Calculator result' },
        [
          [{ id: 'copy', title: `Copy ${copied}`, glyph: 'copy', keys: ['Return'] }, async () => { host.copy(copied); return close() }],
          [{ id: 'copy-line', title: 'Copy the whole line', glyph: 'copy', keys: ['⌥', 'Return'] }, async () => { host.copy(line); return close() }],
          [{ id: 'keep', title: 'Keep calculating', glyph: 'calculator' }, async () => ({ outcome: 'setQuery', query: copied })],
        ],
      )]
    },
  }
}

// ─── Applications ────────────────────────────────────────────────────────────

/** Where apps live; each root's Utilities folder too */
export function appRoots(home: string): string[] {
  return ['/Applications', '/System/Applications', path.join(home, 'Applications')]
}

export function applicationsProvider(host: LauncherHost, cacheMs = 60_000): Provider {
  let cache: { at: number; apps: string[] } | null = null
  const list = async (): Promise<string[]> => {
    if (cache && Date.now() - cache.at < cacheMs) return cache.apps
    const apps: string[] = []
    for (const root of appRoots(host.home)) {
      for (const dir of [root, path.join(root, 'Utilities')]) {
        const names = await host.listDir(dir).catch(() => [])
        for (const n of names) if (n.endsWith('.app')) apps.push(path.join(dir, n))
      }
    }
    cache = { at: Date.now(), apps }
    return apps
  }
  return {
    kind: 'applications',
    async results(query) {
      if (!query.trim()) return []
      const out: LiveItem[] = []
      for (const app of await list()) {
        const name = path.basename(app, '.app')
        const score = matchScore(query, name)
        if (score === null || score < 30) continue
        out.push(live(
          { id: `app:${app}`, kind: 'applications', title: name, subtitle: path.dirname(app), icon: (await host.iconFor?.(app)) ?? 'app', score, spokenKind: 'Application' },
          [
            [{ id: 'open', title: 'Open', glyph: 'app', keys: ['Return'] }, async () => { await host.openPath(app); return close() }],
            [{ id: 'reveal', title: 'Show in Finder', glyph: 'folder', keys: ['⌘', 'Return'] }, async () => { host.reveal(app); return close() }],
          ],
        ))
      }
      return out
    },
  }
}

// ─── Files ───────────────────────────────────────────────────────────────────

/** A Spotlight name query for the text, with its wildcard and quote characters escaped */
export function mdfindQuery(text: string): string {
  const escaped = text.replace(/[\\'"*]/g, c => `\\${c}`)
  return `kMDItemDisplayName == "*${escaped}*"cd`
}

export interface FileOptions {
  /** Folders to search (home by default) */
  roots?: string[]
  /** Paths to leave out (~/Library and the Trash by default) */
  skip?: string[]
  limit?: number
}

export function filesProvider(host: LauncherHost, opts: FileOptions = {}): Provider {
  return {
    kind: 'files',
    async results(query, signal) {
      const q = query.trim()
      if (q.length < 3 || host.platform !== 'darwin') return []
      const roots = opts.roots ?? [host.home]
      const skip = opts.skip ?? [path.join(host.home, 'Library'), path.join(host.home, '.Trash')]
      const args = [...roots.flatMap(r => ['-onlyin', r]), mdfindQuery(q)]
      let stdout: string
      try {
        stdout = await host.exec('mdfind', args, { signal, timeoutMs: 1500 })
      } catch {
        return []
      }
      const paths = stdout.split('\n').filter(p => p && !skip.some(s => p === s || p.startsWith(`${s}/`)) && !p.split('/').some(seg => seg.startsWith('.')))
      const out: LiveItem[] = []
      for (const p of paths.slice(0, 200)) {
        const name = path.basename(p)
        const score = matchScore(q, name)
        if (score === null) continue
        out.push(live(
          { id: `file:${p}`, kind: 'files', title: name, subtitle: p.replace(host.home, '~'), icon: p.endsWith('/') || !path.extname(p) ? 'folder' : 'file', score: score - 5, spokenKind: 'File' },
          [
            [{ id: 'open', title: 'Open', glyph: 'file', keys: ['Return'] }, async () => { await host.openPath(p); return close() }],
            [{ id: 'reveal', title: 'Show in Finder', glyph: 'folder', keys: ['⌘', 'Return'] }, async () => { host.reveal(p); return close() }],
            [{ id: 'copy-path', title: 'Copy path', glyph: 'copy' }, async () => { host.copy(p); return close() }],
          ],
        ))
      }
      return out.sort((a, b) => b.item.score - a.item.score).slice(0, opts.limit ?? 20)
    },
  }
}

// ─── Projects ────────────────────────────────────────────────────────────────

/** Project folders: the folders in ~/projects (and ~/Projects) that hold a .git or a .context */
export async function findProjects(host: LauncherHost): Promise<string[]> {
  const out = new Set<string>()
  for (const base of ['projects', 'Projects'].map(n => path.join(host.home, n))) {
    for (const name of await host.listDir(base).catch(() => [])) {
      if (name.startsWith('.')) continue
      const dir = path.join(base, name)
      if (!(await host.isDir(dir))) continue
      if ((await host.exists(path.join(dir, '.git'))) || (await host.exists(path.join(dir, '.context')))) out.add(dir)
    }
  }
  return [...out]
}

export function projectsProvider(host: LauncherHost, terminal: () => Promise<string> = async () => 'Terminal'): Provider {
  return {
    kind: 'projects',
    async results(query) {
      if (!query.trim()) return []
      const terminalApp = await terminal()
      const out: LiveItem[] = []
      for (const dir of await findProjects(host)) {
        const name = path.basename(dir)
        const score = matchScore(query, name)
        if (score === null || score < 30) continue
        out.push(live(
          { id: `project:${dir}`, kind: 'projects', title: name, subtitle: dir.replace(host.home, '~'), icon: 'project', score: score + 2, spokenKind: 'Project' },
          [
            [{ id: 'reveal', title: 'Open in Finder', glyph: 'folder', keys: ['Return'] }, async () => { await host.openPath(dir); return close() }],
            [{ id: 'terminal', title: `Open in ${terminalApp}`, glyph: 'terminal', keys: ['⌘', 'Return'] }, async () => { await host.exec('open', ['-a', terminalApp, dir]); return close() }],
            [{ id: 'copy-path', title: 'Copy path', glyph: 'copy' }, async () => { host.copy(dir); return close() }],
          ],
        ))
      }
      return out
    },
  }
}

// ─── System ──────────────────────────────────────────────────────────────────

/** AppleScript that reads its one argument from argv, so the argument is never script text */
const QUIT_APP = 'on run argv\ntell application (item 1 of argv) to quit\nend run'
const RUNNING_APPS = 'tell application "System Events" to get name of every process whose background only is false'

interface Command {
  id: string
  title: string
  glyph: string
  /** Extra words it answers to */
  aliases?: string[]
  confirm?: string
  run(host: LauncherHost): Promise<LauncherRunResult>
}

const osa = (host: LauncherHost, ...lines: string[]) => host.exec('osascript', lines.flatMap(l => ['-e', l]))

export const SYSTEM_COMMANDS: Command[] = [
  {
    id: 'lock', title: 'Lock Screen', glyph: 'lock', aliases: ['lock'],
    run: async host => { await osa(host, 'tell application "System Events" to keystroke "q" using {control down, command down}'); return close() },
  },
  {
    id: 'sleep-display', title: 'Sleep Display', glyph: 'display', aliases: ['sleep', 'screen off'],
    run: async host => { await host.exec('pmset', ['displaysleepnow']); return close() },
  },
  {
    id: 'dark-mode', title: 'Turn Dark Mode On or Off', glyph: 'moon', aliases: ['dark mode', 'light mode', 'appearance'],
    run: async host => { await osa(host, 'tell application "System Events" to tell appearance preferences to set dark mode to not dark mode'); return close() },
  },
  {
    id: 'empty-trash', title: 'Empty Trash', glyph: 'trash', aliases: ['trash'], confirm: 'Empty the Trash? This can\'t be undone.',
    run: async host => { await osa(host, 'tell application "Finder" to empty trash'); return { outcome: 'message', text: 'Trash emptied.' } },
  },
]

/** `quit <app>`: the running apps whose name matches, so only real apps are ever named */
async function quitResults(host: LauncherHost, query: string): Promise<LiveItem[]> {
  const m = /^quit\s+(.+)$/i.exec(query.trim())
  if (!m) return []
  let names: string[]
  try {
    names = (await osa(host, RUNNING_APPS)).split(',').map(n => n.trim()).filter(Boolean)
  } catch {
    return []
  }
  return names.flatMap(name => {
    const score = matchScore(m[1]!, name)
    if (score === null || score < 40) return []
    return [live(
      { id: `quit:${name}`, kind: 'system', title: `Quit ${name}`, icon: 'power', score: score + 5, spokenKind: 'Command' },
      [[{ id: 'run', title: `Quit ${name}`, glyph: 'power', keys: ['Return'] }, async () => { await host.exec('osascript', ['-e', QUIT_APP, name]); return close() }]],
    )]
  })
}

export function systemProvider(host: LauncherHost): Provider {
  return {
    kind: 'system',
    async results(query) {
      if (host.platform !== 'darwin' || !query.trim()) return []
      const out = SYSTEM_COMMANDS.flatMap(cmd => {
        const score = Math.max(...[cmd.title, ...(cmd.aliases ?? [])].map(t => matchScore(query, t) ?? -1))
        if (score < 40) return []
        return [live(
          { id: `system:${cmd.id}`, kind: 'system', title: cmd.title, icon: cmd.glyph, score, spokenKind: 'Command' },
          [[{ id: 'run', title: cmd.title, glyph: cmd.glyph, keys: ['Return'], ...(cmd.confirm ? { confirm: cmd.confirm } : {}) }, () => cmd.run(host)]],
        )]
      })
      return [...out, ...(await quitResults(host, query))]
    },
  }
}

// ─── Web ─────────────────────────────────────────────────────────────────────

/** Something that reads as a web address: `halfwayaudio.com`, `https://x.dev/a`, no spaces */
export function webAddress(text: string): string | null {
  const t = text.trim()
  if (!t || /\s/.test(t) || t.length > 2000) return null
  if (/^https?:\/\//i.test(t)) {
    try {
      const url = new URL(t)
      return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
    } catch {
      return null
    }
  }
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(t)) return null
  try {
    return new URL(`https://${t}`).toString()
  } catch {
    return null
  }
}

export function webProvider(host: LauncherHost): Provider {
  return {
    kind: 'web',
    async results(query) {
      const url = webAddress(query)
      if (!url) return []
      return [live(
        { id: `web:${url}`, kind: 'web', title: `Open ${query.trim()}`, subtitle: 'In your browser', icon: 'globe', score: 85, spokenKind: 'Web address' },
        [
          [{ id: 'open', title: 'Open in browser', glyph: 'globe', keys: ['Return'] }, async () => { await host.openUrl(url); return close() }],
          [{ id: 'copy', title: 'Copy address', glyph: 'copy' }, async () => { host.copy(url); return close() }],
        ],
      )]
    },
  }
}
