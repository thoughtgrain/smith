/**
 * Workbench over RPC (`workbench:*`, docs/workbench/plan.md). Everything is on this machine:
 * projects are folders I opened, kept in Smith's config folder (`workbench/projects.json`), and the
 * canvas reads and writes their files through the code bridge (`@craft-agent/workbench`).
 *
 * - Every file path is confined to its project's root, and only JSX and TSX files open.
 * - Opening a folder only reads it. Nothing in the folder changes until I edit on the canvas.
 * - Writes check the file's version first, so an edit made in an editor since the canvas read the
 *   file is never overwritten; the canvas gets the new version back instead.
 */

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import { CONFIG_DIR } from '@craft-agent/shared/config'
import {
  ProjectRegistry, findComponent, type ComponentDefinition, createProject, installDependencies, packageManager, NEW_PROJECT_PAGE, type InstallResult, SidecarError, openDocument, projectId, scanProject, stylingFromScan, type WorkbenchOp,
  type CanvasDocument, type PatchOp, type ProjectRecord, type ScanResult,
  type WorkbenchProject, type WorkbenchProjectListing, type WorkbenchWriteResult,
} from '@craft-agent/workbench'
import { TurnStore } from '@craft-agent/workbench/agent'
import { Jj } from '@craft-agent/workbench/history'
import type { RpcServer } from '@craft-agent/server-core/transport'
import type { HandlerDeps } from '../handler-deps'
import { CONFIG_ENV, createWorkbenchAgent, type WorkbenchAgentEnv } from './workbench-agent'
import { createWorkbenchBrowser } from './workbench-browser'

export const HANDLED_CHANNELS = [
  RPC_CHANNELS.workbench.LIST_PROJECTS,
  RPC_CHANNELS.workbench.OPEN_FOLDER,
  RPC_CHANNELS.workbench.GET_PROJECT,
  RPC_CHANNELS.workbench.REMOVE_PROJECT,
  RPC_CHANNELS.workbench.OPEN_FILE,
  RPC_CHANNELS.workbench.WRITE_EDITS,
  RPC_CHANNELS.workbench.GET_MODELS,
  RPC_CHANNELS.workbench.SET_MODEL,
  RPC_CHANNELS.workbench.ASK,
  RPC_CHANNELS.workbench.LIST_TURNS,
  RPC_CHANNELS.workbench.GET_TURN,
  RPC_CHANNELS.workbench.KEEP_TURN,
  RPC_CHANNELS.workbench.SKIP_TURN,
  RPC_CHANNELS.workbench.REVERT_TURN,
  RPC_CHANNELS.workbench.FILE_HISTORY,
  RPC_CHANNELS.workbench.REATTACH,
  RPC_CHANNELS.workbench.INIT_JJ,
  RPC_CHANNELS.workbench.NEW_PROJECT,
  RPC_CHANNELS.workbench.INSTALL_DEPS,
  RPC_CHANNELS.workbench.FIND_COMPONENT,
  RPC_CHANNELS.workbench.BROWSER_OPEN,
  RPC_CHANNELS.workbench.BROWSER_STATUS,
  RPC_CHANNELS.workbench.BROWSER_STOP,
  RPC_CHANNELS.workbench.PICK_START,
  RPC_CHANNELS.workbench.PICK_READ,
  RPC_CHANNELS.workbench.PICK_STOP,
] as const

export type { WorkbenchProject, WorkbenchProjectListing, WorkbenchWriteResult }

/** At most this many ops in one write: the edit queue batches, it never floods */
const MAX_OPS = 200

export function workbenchDir(base = CONFIG_DIR): string {
  return join(base, 'workbench')
}

export function registerWorkbenchHandlers(
  server: RpcServer,
  deps: HandlerDeps,
  registry = new ProjectRegistry(workbenchDir()),
  turns = new TurnStore(join(workbenchDir(), 'turns')),
  env?: WorkbenchAgentEnv,
): void {
  const log = deps.platform.logger

  async function project(id: unknown): Promise<{ record: ProjectRecord; scan: ScanResult }> {
    if (typeof id !== 'string' || !/^[0-9a-f]{16}$/.test(id)) throw new Error('Unknown project')
    const record = await registry.get(id)
    if (!record) throw new Error('Unknown project')
    if (ProjectRegistry.missing(record)) throw new Error(`The folder ${record.root} isn't there any more`)
    return { record, scan: scanProject(record.root) }
  }

  server.handle(RPC_CHANNELS.workbench.LIST_PROJECTS, async (): Promise<WorkbenchProjectListing[]> =>
    (await registry.list()).map(p => ({ ...p, missing: ProjectRegistry.missing(p) })))

  server.handle(RPC_CHANNELS.workbench.OPEN_FOLDER, async (_ctx, folder: string): Promise<WorkbenchProject> => {
    if (typeof folder !== 'string' || !folder.trim()) throw new Error('Pick a folder to open')
    const scan = scanProject(folder)
    const record = await registry.touch(scan)
    log.info(`[workbench] opened ${scan.root}: ${scan.framework}, ${scan.styling}, ${scan.canvasFiles.length} canvas files`)
    return { record, scan }
  })

  server.handle(RPC_CHANNELS.workbench.NEW_PROJECT, async (_ctx, folder: string): Promise<WorkbenchProject & { page: string }> => {
    if (typeof folder !== 'string' || !folder.trim()) throw new Error('Pick an empty folder for the new project')
    await createProject(folder)
    const scan = scanProject(folder)
    const record = await registry.touch(scan)
    log.info(`[workbench] new project in ${scan.root}`)
    return { record, scan, page: NEW_PROJECT_PAGE }
  })

  server.handle(RPC_CHANNELS.workbench.INSTALL_DEPS, async (_ctx, id: string): Promise<InstallResult> => {
    const { record } = await project(id)
    const tool = packageManager(record.root, cmd => spawnSync(cmd, ['--version'], { stdio: 'ignore' }).status === 0)
    log.info(`[workbench] ${tool} install in ${record.root}`)
    return installDependencies(record.root, tool)
  })

  // ─── The browser round trip (workbench-browser.ts) ────────────────────────

  const browser = createWorkbenchBrowser(deps, project)
  server.handle(RPC_CHANNELS.workbench.BROWSER_OPEN, async (_ctx, id: string) => browser.open(id))
  server.handle(RPC_CHANNELS.workbench.BROWSER_STATUS, async (_ctx, id: string) => browser.status(id))
  server.handle(RPC_CHANNELS.workbench.BROWSER_STOP, async (_ctx, id: string) => browser.stop(id))
  server.handle(RPC_CHANNELS.workbench.PICK_START, async (_ctx, id: string) => browser.pickStart(id))
  server.handle(RPC_CHANNELS.workbench.PICK_READ, async (_ctx, id: string) => browser.pickRead(id))
  server.handle(RPC_CHANNELS.workbench.PICK_STOP, async (_ctx, id: string) => browser.pickStop(id))

  server.handle(RPC_CHANNELS.workbench.FIND_COMPONENT, async (_ctx, id: string, name: string): Promise<ComponentDefinition | null> => {
    if (typeof name !== 'string') return null
    const { record, scan } = await project(id)
    return findComponent(record.root, scan.canvasFiles, name)
  })

  server.handle(RPC_CHANNELS.workbench.GET_PROJECT, async (_ctx, id: string): Promise<WorkbenchProject> => {
    const { record, scan } = await project(id)
    return { record: await registry.touch(scan), scan }
  })

  server.handle(RPC_CHANNELS.workbench.REMOVE_PROJECT, async (_ctx, id: string): Promise<void> => {
    if (typeof id === 'string') await registry.remove(id)
  })

  server.handle(RPC_CHANNELS.workbench.OPEN_FILE, async (_ctx, id: string, file: string): Promise<CanvasDocument> => {
    const { record, scan } = await project(id)
    const doc = await openDocument(record.root, file, stylingFromScan(scan))
    await registry.setLastFile(projectId(record.root), doc.file)
    return doc
  })

  server.handle(RPC_CHANNELS.workbench.WRITE_EDITS, async (_ctx, id: string, file: string, version: string, ops: WorkbenchOp[]): Promise<WorkbenchWriteResult> => {
    const { record, scan } = await project(id)
    if (typeof version !== 'string' || !Array.isArray(ops) || ops.length === 0 || ops.length > MAX_OPS) {
      throw new Error('Nothing to write')
    }
    const styling = stylingFromScan(scan)
    try {
      // The code bridge places what it can; a className built at runtime goes to the edit model
      return await agent.writeEdits(record, scan, file, version, ops)
    } catch (err) {
      if (err instanceof SidecarError && err.code === 'FILE_CHANGED') {
        return { ok: false, reason: 'changed', document: await openDocument(record.root, file, styling) }
      }
      throw err
    }
  })

  // ─── Workbench's models and the ask bar (workbench-agent.ts) ──────────────

  const agent = createWorkbenchAgent(deps, turns, project, {
    ...(env ?? CONFIG_ENV),
    // The verify loop looks at the running page too, when the project is open in the browser
    checkPage: id => browser.checkPage(id),
  })

  server.handle(RPC_CHANNELS.workbench.GET_MODELS, async () => agent.models())

  server.handle(RPC_CHANNELS.workbench.SET_MODEL, async (_ctx, role: 'edit' | 'agent', slug: string | null) =>
    agent.setModel(role, typeof slug === 'string' ? slug : null))

  server.handle(RPC_CHANNELS.workbench.ASK, async (ctx, id: string, scope: unknown, text: unknown) =>
    agent.ask(id, scope, text, ctx.workspaceId))

  server.handle(RPC_CHANNELS.workbench.LIST_TURNS, async (_ctx, id: string) => {
    if (typeof id !== 'string') throw new Error('Unknown project')
    return agent.list(id)
  })

  server.handle(RPC_CHANNELS.workbench.GET_TURN, async (_ctx, turnId: string) => agent.get(String(turnId)))
  server.handle(RPC_CHANNELS.workbench.KEEP_TURN, async (_ctx, turnId: string) => agent.keep(String(turnId)))
  server.handle(RPC_CHANNELS.workbench.SKIP_TURN, async (_ctx, turnId: string) => agent.skip(String(turnId)))
  server.handle(RPC_CHANNELS.workbench.REVERT_TURN, async (_ctx, turnId: string) => agent.revert(String(turnId)))

  server.handle(RPC_CHANNELS.workbench.FILE_HISTORY, async (_ctx, id: string, file: string) => {
    const { record } = await project(id)
    if (typeof file !== 'string' || !file) throw new Error('Pick a file')
    return agent.fileHistory(record, file)
  })

  // jj colocated with Git: .git stays a normal repo, .jj sits beside it (docs/workbench/plan.md → History)
  server.handle(RPC_CHANNELS.workbench.INIT_JJ, async (_ctx, id: string): Promise<{ jj: boolean }> => {
    const { record } = await project(id)
    if (existsSync(join(record.root, '.jj'))) return { jj: true }
    const jj = new Jj(record.root)
    try {
      jj.run(['--version'])
    } catch {
      throw new Error("jj isn't installed. Install it (brew install jj), then try again.")
    }
    jj.initColocated()
    return { jj: true }
  })

  server.handle(RPC_CHANNELS.workbench.REATTACH, async (_ctx, turnId: string, index: number, file: string, nodeId: string) => {
    if (typeof index !== 'number' || typeof file !== 'string' || typeof nodeId !== 'string') throw new Error('Pick a layer to attach it to')
    return agent.reattach(String(turnId), index, file, nodeId)
  })
}
