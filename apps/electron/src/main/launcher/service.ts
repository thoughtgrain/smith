/**
 * The launcher in the main process: asks every provider at once, ranks what comes back, keeps the
 * latest results' action closures, and runs one when Quick Ask's panel sends its ids. A newer
 * search cancels the one before (mdfind included), and a stale run is refused.
 *
 * Learned picks live in `<CONFIG_DIR>/launcher/picks.json`.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { rankResults, recordPick, type LauncherItem, type LauncherRunResult, type LauncherSearch, type PickTable } from '@craft-agent/shared/launcher'
import type { LiveItem, Provider } from './providers'

const MAX_QUERY = 500
const PROVIDER_TIMEOUT_MS = 2000

export interface LauncherServiceOptions {
  providers: Provider[]
  /** Where picks are kept; null keeps them in memory only (tests) */
  picksFile: string | null
}

export class LauncherService {
  private readonly providers: Provider[]
  private readonly picksFile: string | null
  private picks: PickTable = {}
  private picksLoaded = false
  private current: AbortController | null = null
  private live = new Map<string, LiveItem>()

  constructor(opts: LauncherServiceOptions) {
    this.providers = opts.providers
    this.picksFile = opts.picksFile
  }

  private async loadPicks(): Promise<void> {
    if (this.picksLoaded) return
    this.picksLoaded = true
    if (!this.picksFile) return
    try {
      const data = JSON.parse(await readFile(this.picksFile, 'utf8')) as unknown
      if (data && typeof data === 'object') this.picks = data as PickTable
    } catch {
      // No picks yet
    }
  }

  async search(query: string): Promise<LauncherSearch> {
    const q = typeof query === 'string' ? query.slice(0, MAX_QUERY) : ''
    this.current?.abort()
    const controller = new AbortController()
    this.current = controller
    await this.loadPicks()
    const notes: string[] = []
    const answers = await Promise.all(this.providers.map(async p => {
      try {
        return await Promise.race([
          p.results(q, controller.signal),
          new Promise<LiveItem[]>(resolve => setTimeout(() => resolve([]), PROVIDER_TIMEOUT_MS)),
        ])
      } catch {
        notes.push(`${p.kind} couldn't answer`)
        return []
      }
    }))
    if (controller.signal.aborted) return { query: q, items: [] }
    const all = answers.flat()
    this.live = new Map(all.map(l => [l.item.id, l]))
    const ranked = rankResults(all.map(l => l.item), { picks: this.picks })
    const items: LauncherItem[] = ranked.groups.flatMap(g => g.items)
    // The top hit first, then the groups without it
    const ordered = ranked.top ? [ranked.top, ...items.filter(i => i.id !== ranked.top!.id)] : items
    return { query: q, items: ordered, ...(notes.length ? { notes } : {}) }
  }

  async run(itemId: string, actionId: string): Promise<LauncherRunResult> {
    const found = this.live.get(itemId)
    const fn = found?.run[actionId]
    if (!found || !fn) return { outcome: 'message', text: 'That result is gone. Search again.' }
    this.picks = recordPick(this.picks, itemId)
    void this.savePicks()
    try {
      return await fn()
    } catch (err) {
      return { outcome: 'message', text: err instanceof Error ? err.message : String(err) }
    }
  }

  private async savePicks(): Promise<void> {
    if (!this.picksFile) return
    try {
      await mkdir(path.dirname(this.picksFile), { recursive: true })
      await writeFile(this.picksFile, JSON.stringify(this.picks), 'utf8')
    } catch {
      // Picks are a nicety; losing one is fine
    }
  }

  forgetPicks(): void {
    this.picks = {}
    void this.savePicks()
  }
}
