/**
 * Shopping over RPC (`shopping:*`, docs/shopping/plan.md), behind the `shopping` feature module.
 *
 * Pickers and watches are pages, so this file mostly resolves the workspace and calls
 * @craft-agent/shared/shopping; page changes reach the view through `pages:changed` like any
 * other page write. Work that can outlast an RPC call (a price check, an outfit maker task, a
 * publish) runs in the background: the call returns at once and the end is pushed, as
 * `pages:changed` for a check and `shopping:job` for the rest.
 */

import { randomUUID } from 'node:crypto'
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import { getWorkspaceByNameOrId } from '@craft-agent/shared/config'
import { pushTyped, type RpcServer } from '@craft-agent/server-core/transport'
import type { QuinceTask, ShoppingJobEvent, WatchSchedule } from '@craft-agent/shared/shopping/types'
import type { HandlerDeps } from '../handler-deps'

export const HANDLED_CHANNELS = [
  RPC_CHANNELS.shopping.LIST,
  RPC_CHANNELS.shopping.FREEZE,
  RPC_CHANNELS.shopping.UNFREEZE,
  RPC_CHANNELS.shopping.RECHECK,
  RPC_CHANNELS.shopping.QUINCE_STATUS,
  RPC_CHANNELS.shopping.QUINCE_SETUP,
  RPC_CHANNELS.shopping.QUINCE_RUN,
  RPC_CHANNELS.shopping.QUINCE_PUBLISH,
  RPC_CHANNELS.shopping.QUINCE_CREATE_REPO,
  RPC_CHANNELS.shopping.QUINCE_PUBLISH_PREVIEW,
] as const

const TASKS: readonly QuinceTask[] = ['install', 'test', 'sync', 'sync-write', 'check', 'build']

export function registerShoppingHandlers(server: RpcServer, deps: HandlerDeps): void {
  const log = deps.platform.logger
  const lib = () => import('@craft-agent/shared/shopping')
  /** Checks and jobs running now, so a second click doesn't start the same work twice */
  const running = new Set<string>()

  function rootOf(workspaceId: string): string {
    const workspace = getWorkspaceByNameOrId(workspaceId)
    if (!workspace) throw new Error(`Workspace not found: ${workspaceId}`)
    return workspace.rootPath
  }

  const schedule = (v: unknown): WatchSchedule => (v === 'weekly' ? 'weekly' : 'daily')

  /** Runs `work` in the background and pushes its end; one at a time per key */
  function job(workspaceId: string, key: string, kind: ShoppingJobEvent['kind'], work: () => Promise<ShoppingJobEvent['result']>): { jobId: string } {
    if (running.has(key)) throw new Error('That’s already running')
    running.add(key)
    const jobId = randomUUID()
    void work()
      .then(result => ({ workspaceId, jobId, kind, ok: true, result }) satisfies ShoppingJobEvent)
      .catch(error => ({ workspaceId, jobId, kind, ok: false, error: error instanceof Error ? error.message : String(error) }) satisfies ShoppingJobEvent)
      .then(event => {
        running.delete(key)
        pushTyped(server, RPC_CHANNELS.shopping.JOB, { to: 'workspace', workspaceId }, event)
      })
    return { jobId }
  }

  server.handle(RPC_CHANNELS.shopping.LIST, async (_ctx, workspaceId: string) => {
    const { listShopping } = await lib()
    return listShopping(rootOf(workspaceId))
  })

  server.handle(RPC_CHANNELS.shopping.FREEZE, async (_ctx, workspaceId: string, slug: string, every: unknown) => {
    const { freezePicker } = await lib()
    return freezePicker(rootOf(workspaceId), slug, schedule(every))
  })

  server.handle(RPC_CHANNELS.shopping.UNFREEZE, async (_ctx, workspaceId: string, slug: string) => {
    const { unfreezeWatch } = await lib()
    return unfreezeWatch(rootOf(workspaceId), slug)
  })

  // The same run the schedule makes, now: the executor records it on page.json, which pushes pages:changed
  server.handle(RPC_CHANNELS.shopping.RECHECK, async (_ctx, workspaceId: string, slug: string) => {
    const root = rootOf(workspaceId)
    const { recheckAction } = await lib()
    const action = recheckAction(root, slug)
    const key = `check:${root}:${slug}`
    if (running.has(key)) return { started: false }
    running.add(key)
    void (async () => {
      try {
        const { buildScriptEnv, executeScriptAction } = await import('@craft-agent/shared/automations')
        const env = buildScriptEnv('SchedulerTick', { workspaceId, timestamp: Date.now() }, { workspaceRootPath: root, page: slug })
        const result = await executeScriptAction(action, { workspaceRootPath: root, env })
        if (!result.success) log.warn(`[shopping] price check for ${slug} failed: ${result.stderr.slice(0, 500)}`)
      } catch (error) {
        log.warn('[shopping] price check failed:', error)
      } finally {
        running.delete(key)
      }
    })()
    return { started: true }
  })

  server.handle(RPC_CHANNELS.shopping.QUINCE_STATUS, async (_ctx, workspaceId: string) => {
    const { quinceStatus, QUINCE_DEFAULT_FOLDER } = await lib()
    return { ...(await quinceStatus(rootOf(workspaceId))), defaultFolder: QUINCE_DEFAULT_FOLDER }
  })

  server.handle(RPC_CHANNELS.shopping.QUINCE_SETUP, async (_ctx, workspaceId: string, folder: string) => {
    if (typeof folder !== 'string' || !folder.trim()) throw new Error('Pick a folder for the outfit maker')
    const { quinceSetup } = await lib()
    return quinceSetup(rootOf(workspaceId), folder)
  })

  server.handle(RPC_CHANNELS.shopping.QUINCE_RUN, async (_ctx, workspaceId: string, task: QuinceTask) => {
    if (!TASKS.includes(task)) throw new Error(`Unknown task: ${String(task)}`)
    const root = rootOf(workspaceId)
    const { quinceRun } = await lib()
    // One task at a time per project: two npm runs in one folder trip over each other
    return job(workspaceId, `quince:${root}`, 'run', () => quinceRun(root, task))
  })

  server.handle(RPC_CHANNELS.shopping.QUINCE_PUBLISH_PREVIEW, async (_ctx, workspaceId: string) => {
    const { quincePublishPreview } = await lib()
    return quincePublishPreview(rootOf(workspaceId))
  })

  // Only after the person confirmed the preview in the view
  server.handle(RPC_CHANNELS.shopping.QUINCE_PUBLISH, async (_ctx, workspaceId: string, message: string) => {
    const root = rootOf(workspaceId)
    const { quincePublish } = await lib()
    return job(workspaceId, `quince:${root}`, 'publish', () => quincePublish(root, typeof message === 'string' ? message : ''))
  })

  // Only after the person confirmed the name and visibility in the view
  server.handle(RPC_CHANNELS.shopping.QUINCE_CREATE_REPO, async (_ctx, workspaceId: string, name: string, visibility: 'private' | 'public') => {
    const root = rootOf(workspaceId)
    const { quinceCreateRepo } = await lib()
    return job(workspaceId, `quince:${root}`, 'create-repo', () => quinceCreateRepo(root, String(name ?? ''), visibility === 'public' ? 'public' : 'private'))
  })
}
