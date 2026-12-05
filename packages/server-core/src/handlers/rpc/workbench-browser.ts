/**
 * Workbench's browser round trip (docs/workbench/plan.md → The browser, step 7), behind
 * `workbench:browser*`:
 *
 *   open        start the project's dev server (once), and show its page in a browser pane bound
 *               to the project (`workbench:<projectId>`), so reopening reuses the same window
 *   pickStart   install the element picker in that page and bring it forward
 *   pickRead    the pick, once I've clicked something: matched against the project's files
 *   pickStop    stop picking
 *   stop        stop the dev server
 *
 * An edit made after a pick is written to the source like any other, and the dev server's hot
 * reload shows it in the browser: that's the round trip.
 */

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { packageManager, type ProjectRecord, type ScanResult } from '@craft-agent/workbench'
import { DevServers, PAGE_CHECK_SCRIPT, PICKER_SCRIPT, READ_PICK, STOP_PICK, matchCapture, pageCheckResult, parseCapture, parsePageCheck, type CaptureResult } from '@craft-agent/workbench/browser'
import type { CheckResult } from '@craft-agent/workbench/agent'
import type { HandlerDeps } from '../handler-deps'

export interface BrowserOpenResult {
  url: string
  instanceId: string
}

export type PickReadResult =
  | { status: 'none' | 'waiting' | 'cancelled' }
  | ({ status: 'picked'; tag: string; text: string } & CaptureResult)

/** How long a turn's page check waits for the dev server's hot reload */
export const HOT_RELOAD_SETTLE_MS = 1500

type ProjectLookup = (id: unknown) => Promise<{ record: ProjectRecord; scan: ScanResult }>

/** The browser pane bound to a project */
export function browserSessionKey(projectId: string): string {
  return `workbench:${projectId}`
}

export function createWorkbenchBrowser(deps: HandlerDeps, project: ProjectLookup, servers = new DevServers()) {
  const log = deps.platform.logger
  const panes = () => {
    if (!deps.browserPaneManager) throw new Error("The browser isn't available here (Workbench's round trip needs Smith's desktop app)")
    return deps.browserPaneManager
  }
  const onPath = (cmd: string) => spawnSync(cmd, ['--version'], { stdio: 'ignore' }).status === 0

  async function pane(projectId: string): Promise<string> {
    const bpm = panes()
    return bpm.createForSessionAsync(browserSessionKey(projectId), { show: true })
  }

  async function open(projectId: string): Promise<BrowserOpenResult> {
    const { record } = await project(projectId)
    const server = await servers.start(record.root, packageManager(record.root, onPath))
    const id = await pane(record.id)
    await panes().navigate(id, server.url)
    panes().focus(id)
    log.info(`[workbench] ${record.root} running at ${server.url}, shown in browser ${id}`)
    return { url: server.url, instanceId: id }
  }

  async function pickStart(projectId: string): Promise<void> {
    const { record } = await project(projectId)
    if (!servers.get(record.root)) await open(record.id)
    const id = await pane(record.id)
    await panes().evaluate(id, PICKER_SCRIPT)
    panes().focus(id)
  }

  async function pickRead(projectId: string): Promise<PickReadResult> {
    const { record, scan } = await project(projectId)
    const id = await pane(record.id)
    const state = parseCapture(await panes().evaluate(id, READ_PICK))
    if (state.status !== 'picked') return { status: state.status }
    const files = await Promise.all(scan.canvasFiles.map(async file => {
      try {
        return { file, source: await readFile(path.join(record.root, file), 'utf8') }
      } catch {
        return null
      }
    }))
    const match = matchCapture(state.element, files.filter((f): f is { file: string; source: string } => f !== null))
    return { status: 'picked', tag: state.element.tag, text: state.element.text.slice(0, 80), ...match }
  }

  async function pickStop(projectId: string): Promise<void> {
    const { record } = await project(projectId)
    try {
      await panes().evaluate(await pane(record.id), STOP_PICK)
    } catch {
      // The page went away; nothing to stop
    }
  }

  async function status(projectId: string): Promise<{ url: string | null }> {
    const { record } = await project(projectId)
    return { url: servers.get(record.root)?.url ?? null }
  }

  async function stop(projectId: string): Promise<boolean> {
    const { record } = await project(projectId)
    return servers.stop(record.root)
  }

  /**
   * The verify loop's page check: only when the project is already open in the browser (a turn
   * never starts a dev server by itself). Waits for the hot reload to land first.
   */
  async function checkPage(projectId: string): Promise<CheckResult | null> {
    const { record } = await project(projectId)
    if (!deps.browserPaneManager || !servers.get(record.root)) return null
    try {
      const id = await pane(record.id)
      await new Promise(r => setTimeout(r, HOT_RELOAD_SETTLE_MS))
      return pageCheckResult(parsePageCheck(await panes().evaluate(id, PAGE_CHECK_SCRIPT)))
    } catch (err) {
      return pageCheckResult(null, `The page couldn't be checked: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  return { open, pickStart, pickRead, pickStop, status, stop, checkPage }
}
