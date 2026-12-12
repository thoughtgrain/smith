/**
 * Workbench's two models (docs/workbench/plan.md → The agent, Models), behind `workbench:*`:
 *
 * - **The ask bar.** A turn is a Coding-mode chat in the project folder, on the agent model, in Ask
 *   mode so shell commands still need my OK. Before it starts, the project's source is snapshotted;
 *   when the chat's turn ends, Workbench works out what changed, runs the checks, and the turn
 *   waits for Keep or Skip. Skip puts back only files still as the turn left them. More turns in
 *   the same chat (a follow-up I type there) update the same proposal.
 * - **The edit model.** An inspector change the code bridge can't place (a className built at
 *   runtime) goes to the edit model as one search-and-replace, checked by `applyModelEdit` before
 *   anything is written.
 *
 * Both models are local connections only (Settings → Workbench, config/smith-workbench.ts).
 * Turns and snapshots live in Smith's config folder (`workbench/turns/`), never in the project.
 */

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import {
  getLlmConnections, getWorkbenchModels, getWorkspaces, setWorkbenchModel, workbenchConnection,
  type LlmConnection, type WorkbenchModelRole, type WorkbenchModels,
} from '@craft-agent/shared/config'
import {
  CssProject, SidecarError, isDeclarationOp, locate, openDocument, parseJsx, patchJsx, loadProjectTheme, stylingFromScan, writeEdits as writeDocumentEdits, writeSource,
  type CanvasDocument, type PatchOp, type ProjectRecord, type ScanResult, type StylingContext, type WorkbenchOp, type WorkbenchWriteResult,
} from '@craft-agent/workbench'
import {
  TurnStore, applyModelEdit, buildAskMessage, buildEditPrompt, changesSince, newTurnId, parseEditReply,
  readCurrent, restoreChanges, runChecks, takeSnapshot, SnapshotTooLarge,
  anchorsFor, keepJjTurn, loadKeptFiles, manualAnchor, projectJj, resolveFileAnchors, revertFiles, saveKeptFiles, startJjTurn,
  type CheckResult, type ResolvedAnchor, type AskScope, type ClassChangeOp, type ModelEditOutcome, type WorkbenchAskResult, type WorkbenchTurn,
} from '@craft-agent/workbench/agent'
import { createMerge } from '@craft-agent/workbench/canvas'
import type { HandlerDeps } from '../handler-deps'

/** Under the transport's 30 s request timeout, so the edit queue always hears back */
export const EDIT_MODEL_TIMEOUT_MS = 25_000
const ASK_MAX_CHARS = 4_000

type ProjectLookup = (id: unknown) => Promise<{ record: ProjectRecord; scan: ScanResult }>

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function validScope(scope: unknown): AskScope {
  const s = scope as Partial<AskScope> | null
  if (s?.kind === 'project') return { kind: 'project' }
  if (s?.kind === 'page' && typeof s.file === 'string' && s.file) return { kind: 'page', file: s.file }
  if (s?.kind === 'layer' && typeof s.file === 'string' && s.file && typeof (s as { layerId?: unknown }).layerId === 'string') {
    return { kind: 'layer', file: s.file, layerId: (s as { layerId: string }).layerId }
  }
  throw new Error('An ask is about a layer, a page or the project')
}

export interface WorkbenchAgent {
  models(): WorkbenchModels
  setModel(role: WorkbenchModelRole, slug: string | null): WorkbenchModels
  ask(projectId: string, scope: unknown, text: unknown, workspaceId: string | null): Promise<WorkbenchAskResult>
  list(projectId: string): Promise<WorkbenchTurn[]>
  get(turnId: string): Promise<WorkbenchTurn | null>
  keep(turnId: string): Promise<WorkbenchTurn | null>
  skip(turnId: string): Promise<WorkbenchTurn | null>
  /** Takes a kept turn back out of the project (history) */
  revert(turnId: string): Promise<WorkbenchTurn | null>
  /** The kept turns tied to layers in a file, resolved against it as it is now */
  fileHistory(record: ProjectRecord, file: string): Promise<ResolvedAnchor[]>
  /** Ties one of a turn's anchors to a layer I picked (from the orphaned tray) */
  reattach(turnId: string, index: number, file: string, nodeId: string): Promise<WorkbenchTurn | null>
  /**
   * Writes ops the way the edit queue asks: the code bridge and the styling adapter place what they
   * can in one write, and each class edit they can't (UNRESOLVABLE_CLASSNAME) goes to the edit
   * model on its own.
   */
  writeEdits(record: ProjectRecord, scan: ScanResult, file: string, version: string, ops: WorkbenchOp[]): Promise<WorkbenchWriteResult>
}

/** Where the agent reads connections and workspaces; tests pass their own */
export interface WorkbenchAgentEnv {
  connection(role: WorkbenchModelRole): LlmConnection | null
  workspaces(): Array<{ id: string }>
  /** The running page's check, when the project is open in the browser (workbench-browser.ts) */
  checkPage?(projectId: string): Promise<CheckResult | null>
}

export const CONFIG_ENV: WorkbenchAgentEnv = {
  connection: role => workbenchConnection(role, getLlmConnections()),
  workspaces: () => getWorkspaces(),
}

export function createWorkbenchAgent(deps: HandlerDeps, store: TurnStore, project: ProjectLookup, env: WorkbenchAgentEnv = CONFIG_ENV): WorkbenchAgent {
  const log = deps.platform.logger
  const sessions = deps.sessionManager
  /** The chat a turn runs in → the turn */
  const bySession = new Map<string, string>()

  // Turns still open from an earlier run of Smith pick up where they were
  void store.all().then(turns => {
    for (const t of turns) if (t.status === 'running' || t.status === 'checking' || t.status === 'ready') bySession.set(t.sessionId, t.id)
  }).catch(() => undefined)

  sessions?.onTurnComplete?.(sessionId => {
    const id = bySession.get(sessionId)
    if (id) void settle(id)
  })

  /** The turn ended: what changed, and the checks on it */
  async function settle(id: string): Promise<void> {
    const started = await store.update(id, t => (t.status === 'running' || t.status === 'ready' ? { ...t, status: 'checking' } : null))
    if (!started || started.status !== 'checking') return
    try {
      const snapshot = await store.snapshot(id)
      const changes = await changesSince(snapshot)
      const after = await readCurrent(snapshot.root)
      const checks = await runChecks(snapshot.root, snapshot.files, after, changes)
      if (changes.length) {
        const page = await env.checkPage?.(started.projectId).catch(() => null)
        if (page) checks.push(page)
      }
      const anchors = anchorsFor(snapshot.files, after, changes)
      await store.update(id, t => ({ ...t, status: 'ready', changes, checks, anchors, message: undefined }))
      log.info(`[workbench] turn ${id}: ${changes.length} files changed`)
    } catch (err) {
      log.warn?.(`[workbench] turn ${id} couldn't be checked:`, err)
      await store.update(id, t => ({ ...t, status: 'failed', message: `Workbench couldn't read what the turn changed: ${message(err)}` }))
    }
  }

  /** A turn left 'running' whose chat isn't working any more (Smith restarted mid-turn) */
  async function current(turn: WorkbenchTurn | null): Promise<WorkbenchTurn | null> {
    if (turn?.status === 'running' && sessions.getSessionSnapshot(turn.sessionId)?.isProcessing === false) {
      await settle(turn.id)
      return store.get(turn.id)
    }
    return turn
  }

  async function ask(projectId: string, scopeIn: unknown, textIn: unknown, workspaceId: string | null): Promise<WorkbenchAskResult> {
    const text = typeof textIn === 'string' ? textIn.trim().slice(0, ASK_MAX_CHARS) : ''
    if (!text) throw new Error('Type what you want changed')
    const scope = validScope(scopeIn)
    const { record, scan } = await project(projectId)
    const connection = env.connection('agent')
    if (!connection) {
      return { ok: false, reason: 'noAgentModel', message: 'Workbench needs a local model for the agent. Add one in Settings → AI, then pick it in Settings → Workbench.' }
    }
    const open = (await store.forProject(record.id)).find(t => t.status === 'running' || t.status === 'checking')
    if (open) return { ok: false, reason: 'busy', message: 'A turn is still running for this project. Wait for it, or stop it in its chat.' }

    // With jj, edits already in the working copy go into their own change first, so the turn's
    // change holds only the turn (history.ts startJjTurn)
    const jj = projectJj(record.root)
    if (jj) {
      try {
        startJjTurn(jj)
      } catch (err) {
        log.warn?.('[workbench] jj could not start a change for the turn:', err)
      }
    }

    let snapshot
    try {
      snapshot = await takeSnapshot(record.root)
    } catch (err) {
      if (err instanceof SnapshotTooLarge) {
        return { ok: false, reason: 'tooLarge', message: `This project is too big to snapshot (${err.message}), so a turn couldn't be skipped. Ask in a chat instead.` }
      }
      throw err
    }

    // The ask's context: for a layer, the element and its file; the theme for every scope
    let layer: { node: import('@craft-agent/workbench').IRNode; source: string } | undefined
    if (scope.kind === 'layer') {
      const rel = path.relative(record.root, path.resolve(record.root, scope.file)).split(path.sep).join('/')
      const source = snapshot.files[rel]
      if (source !== undefined) {
        try {
          layer = { node: locate(parseJsx(source, rel), scope.layerId).ir, source }
        } catch {
          layer = undefined
        }
      }
    }
    const styling = stylingFromScan(scan)
    const body = buildAskMessage(text, styling.kind === 'tailwind'
      ? { scope, scan, theme: loadProjectTheme(record.root).theme, layer }
      : { scope, scan, cssTokens: new CssProject(record.root, styling.sheets).tokens(), layer })

    const workspace = (workspaceId && env.workspaces().find(w => w.id === workspaceId)) || env.workspaces()[0]
    if (!workspace) throw new Error('Workbench needs a workspace to start a chat in')
    const session = await sessions.createSession(workspace.id, {
      name: `Workbench: ${text.split('\n')[0]!.slice(0, 60)}`,
      workingDirectory: record.root,
      llmConnection: connection.slug,
      ...(connection.defaultModel ? { model: connection.defaultModel } : {}),
      codingMode: true,
      permissionMode: 'ask',
    })
    const turn: WorkbenchTurn = {
      id: newTurnId(), projectId: record.id, sessionId: session.id, scope, text, connection: connection.slug,
      createdAt: Date.now(), status: 'running', changes: [], checks: [],
    }
    await store.create(turn, snapshot)
    bySession.set(session.id, turn.id)
    // The turn runs in the background; its end arrives through onTurnComplete
    void sessions.sendMessage(session.id, body).catch(async err => {
      log.warn?.(`[workbench] turn ${turn.id} didn't start:`, err)
      await store.update(turn.id, t => (t.status === 'running' ? { ...t, status: 'failed', message: `The chat didn't start: ${message(err)}` } : null))
    })
    log.info(`[workbench] turn ${turn.id} in chat ${session.id} on ${connection.slug} (${scope.kind})`)
    return { ok: true, turn }
  }

  async function keep(id: string): Promise<WorkbenchTurn | null> {
    const open = await store.get(id)
    if (!open || (open.status !== 'ready' && open.status !== 'failed')) return open
    // The turn's files before and after, so it can be reverted from history without jj
    let jjChange: string | undefined
    try {
      const snapshot = await store.snapshot(id)
      const now = await readCurrent(snapshot.root)
      const before: Record<string, string> = {}
      const after: Record<string, string> = {}
      for (const c of open.changes) {
        if (snapshot.files[c.file] !== undefined) before[c.file] = snapshot.files[c.file]!
        if (now[c.file] !== undefined) after[c.file] = now[c.file]!
      }
      await saveKeptFiles(store.keptPath(id), { before, after })
      const jj = projectJj(snapshot.root)
      if (jj && open.changes.length) jjChange = keepJjTurn(jj, open)
    } catch (err) {
      log.warn?.(`[workbench] turn ${id}: history copy not saved:`, err)
    }
    const turn = await store.update(id, t => ({ ...t, status: 'kept', keptAt: Date.now(), ...(jjChange ? { jjChange } : {}) }))
    bySession.delete(open.sessionId)
    await store.dropSnapshot(id)
    return turn
  }

  async function revert(id: string): Promise<WorkbenchTurn | null> {
    const turn = await store.get(id)
    if (!turn || turn.status !== 'kept') return turn
    const { record } = await project(turn.projectId)
    let reverted: string[] = []
    let conflicts: string[] = []
    const jj = turn.jjChange ? projectJj(record.root) : null
    if (jj && turn.jjChange) {
      // jj rebases what came after; a later change that depended on it gets a recorded conflict
      jj.abandon(turn.jjChange)
      reverted = turn.changes.map(c => c.file)
      conflicts = jj.run(['log', '--no-graph', '-r', 'conflicts() & ::@', '-T', 'change_id ++ "\\n"'], { allowFail: true }).trim()
        ? jj.run(['resolve', '--list'], { allowFail: true }).split('\n').map(l => l.trim().split(/\s+/)[0]!).filter(Boolean)
        : []
    } else {
      const kept = await loadKeptFiles(store.keptPath(id))
      ;({ reverted, conflicts } = await revertFiles(record.root, kept))
    }
    log.info(`[workbench] turn ${id} reverted: ${reverted.length} files, ${conflicts.length} left`)
    return store.update(id, t => ({
      ...t, status: 'reverted', revertedAt: Date.now(), restored: reverted, conflicts,
      ...(conflicts.length ? { message: `Left as they are, because later edits changed the same lines: ${conflicts.join(', ')}` } : { message: undefined }),
    }))
  }

  async function fileHistory(record: ProjectRecord, file: string): Promise<ResolvedAnchor[]> {
    const rel = path.relative(record.root, path.resolve(record.root, file)).split(path.sep).join('/')
    if (rel.startsWith('..')) throw new Error(`${file} is outside the project`)
    const kept = (await store.forProject(record.id)).filter(t => t.status === 'kept')
    let source: string
    try {
      source = await readFile(path.join(record.root, rel), 'utf8')
    } catch {
      return []
    }
    return resolveFileAnchors(kept, rel, source)
  }

  async function reattach(id: string, index: number, file: string, nodeId: string): Promise<WorkbenchTurn | null> {
    const turn = await store.get(id)
    if (!turn) return null
    const { record } = await project(turn.projectId)
    const anchor = turn.anchors?.[index]
    if (!anchor || anchor.file !== file) throw new Error('That history entry has no layer in this file')
    const source = await readFile(path.join(record.root, file), 'utf8')
    const fresh = manualAnchor(source, file, nodeId)
    return store.update(id, t => ({ ...t, anchors: (t.anchors ?? []).map((a, i) => (i === index ? fresh : a)) }))
  }

  async function skip(id: string): Promise<WorkbenchTurn | null> {
    const turn = await store.get(id)
    if (!turn || turn.status !== 'ready') return turn
    const snapshot = await store.snapshot(id)
    // The turn's changes as of its last end; anything changed since (by me, or after it) is left
    const { restored, leftAsIs } = await restoreChanges(snapshot, turn.changes)
    bySession.delete(turn.sessionId)
    await store.dropSnapshot(id)
    return store.update(id, t => ({
      ...t, status: 'skipped', restored, leftAsIs,
      ...(leftAsIs.length ? { message: `Left as they are, because they changed after the turn: ${leftAsIs.join(', ')}` } : {}),
    }))
  }

  // ─── the edit model ───────────────────────────────────────────────────────

  async function askEditModel(prompt: string, workspaceId: string): Promise<{ text: string; model: string } | null> {
    const connection = env.connection('edit')
    if (!connection) return null
    const model = connection.defaultModel
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const text = await Promise.race([
        sessions.runUtilityCompletion(workspaceId, prompt, { llmConnection: connection.slug, ...(model ? { model } : {}) }),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), EDIT_MODEL_TIMEOUT_MS) }),
      ])
      return { text, model: model ?? connection.name }
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  async function editWithModel(record: ProjectRecord, styling: StylingContext, doc: CanvasDocument, op: ClassChangeOp, why: string): Promise<{ outcome: ModelEditOutcome; document: CanvasDocument }> {
    const workspace = env.workspaces()[0]
    if (!env.connection('edit') || !workspace) {
      return { outcome: { ok: false, reason: 'noEditModel', message: 'This className is built at runtime; Workbench needs a local edit model to place it (Settings → Workbench)' }, document: doc }
    }
    const source = await readFile(path.join(record.root, doc.file), 'utf8')
    let node
    try {
      node = locate(parseJsx(source, doc.file), op.id).ir
    } catch {
      return { outcome: { ok: false, reason: 'changed', message: 'The layer moved; reload the file and try again' }, document: doc }
    }
    let answer
    try {
      answer = await askEditModel(buildEditPrompt(doc.file, source, node, op, why), workspace.id)
    } catch (err) {
      const timedOut = message(err) === 'timeout'
      return { outcome: { ok: false, reason: timedOut ? 'timeout' : 'invalid', message: timedOut ? 'The edit model took too long' : message(err) }, document: doc }
    }
    if (!answer) return { outcome: { ok: false, reason: 'noEditModel', message: 'No local edit model' }, document: doc }
    const reply = parseEditReply(answer.text)
    if (!reply) return { outcome: { ok: false, reason: 'invalid', message: "The edit model's answer wasn't a search-and-replace" }, document: doc }
    if ('cannot' in reply) return { outcome: { ok: false, reason: 'declined', message: reply.cannot }, document: doc }
    const checked = applyModelEdit(source, doc.file, op, reply, createMerge(loadProjectTheme(record.root).theme))
    if (!checked.ok) return { outcome: { ok: false, reason: 'invalid', message: checked.message }, document: doc }
    try {
      const written = await writeSource(record.root, doc.file, doc.version, () => checked.source, styling)
      return { outcome: { ok: true, linesChanged: written.linesChanged, model: answer.model }, document: written.document }
    } catch (err) {
      if (err instanceof SidecarError && err.code === 'FILE_CHANGED') {
        return { outcome: { ok: false, reason: 'changed', message: 'The file changed while the edit model worked' }, document: await openDocument(record.root, doc.file, styling) }
      }
      throw err
    }
  }

  async function writeEdits(record: ProjectRecord, scan: ScanResult, file: string, version: string, ops: WorkbenchOp[]): Promise<WorkbenchWriteResult> {
    const styling = stylingFromScan(scan)
    let doc = await openDocument(record.root, file, styling)
    if (doc.version !== version) return { ok: false, reason: 'changed', document: doc }

    // Sort the ops: what the code bridge can place, and what it refuses as a runtime className
    const source = await readFile(path.join(record.root, doc.file), 'utf8')
    const { theme } = loadProjectTheme(record.root)
    const direct: WorkbenchOp[] = []
    const viaModel: { index: number; op: ClassChangeOp; why: string }[] = []
    ops.forEach((op, index) => {
      // Plain CSS declarations are placed by the styling adapter in the write itself
      if (isDeclarationOp(op)) {
        direct.push(op)
        return
      }
      try {
        patchJsx(source, doc.file, [op], { theme })
        direct.push(op)
      } catch (err) {
        if (err instanceof SidecarError && err.code === 'UNRESOLVABLE_CLASSNAME' && op.op === 'setClasses') viaModel.push({ index, op, why: err.message })
        else throw err
      }
    })

    let linesChanged = 0
    if (direct.length) {
      const written = await writeDocumentEdits(record.root, file, version, direct, styling)
      doc = written.document
      linesChanged += written.linesChanged
    }
    const byModel: { index: number; outcome: ModelEditOutcome }[] = []
    for (const item of viaModel) {
      const { outcome, document } = await editWithModel(record, styling, doc, item.op, item.why)
      doc = document
      if (outcome.ok) linesChanged += outcome.linesChanged
      byModel.push({ index: item.index, outcome })
    }
    return { ok: true, document: doc, linesChanged, ...(byModel.length ? { byModel } : {}) }
  }

  return {
    models: () => getWorkbenchModels(),
    setModel: (role, slug) => setWorkbenchModel(role, slug),
    ask,
    list: async projectId => Promise.all((await store.forProject(projectId)).map(t => current(t))).then(ts => ts.filter((t): t is WorkbenchTurn => t !== null)),
    get: async id => current(await store.get(id)),
    keep,
    skip,
    revert,
    fileHistory,
    reattach,
    writeEdits,
  }
}
