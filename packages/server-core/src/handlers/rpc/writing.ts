/**
 * The writing library over RPC (`writing:*`). The library is one folder on this machine
 * (Settings, default ~/knowledge/writing), so these channels are local-only and take no
 * workspace. All file work is in @craft-agent/shared/writing; this file only resolves the root,
 * watches it, and turns path errors into readable ones.
 *
 * The watcher starts on the first request, follows a root change, and pushes `writing:changed`
 * to every client (debounced), so the navigator updates when a draft changes in another editor,
 * through Git or sync, or from another window.
 */

import { watch, type FSWatcher } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import { getWritingLibraryPath, setWritingLibraryPath, getWritingConnection, setWritingConnection, getLlmConnections, getWorkspaces, isLocalConnection, getMiniModel } from '@craft-agent/shared/config'
import { ON_DEVICE_WRITING_MODEL, type DailyPromptResult, type WritingConnectionSetting } from '@craft-agent/shared/writing/types'
import type { LlmConnection } from '@craft-agent/shared/config'
import type { OnDeviceModel, OnDeviceShape } from '../../runtime/platform'
import type { QuickActionRequest, QuickActionResult } from '@craft-agent/shared/writing/quick-actions'
import { buildBackendHostRuntimeContext } from '../utils'
import { pushTyped, type RpcServer } from '@craft-agent/server-core/transport'
import type { HandlerDeps } from '../handler-deps'

export const HANDLED_CHANNELS = [
  RPC_CHANNELS.writing.GET_LIBRARY,
  RPC_CHANNELS.writing.READ,
  RPC_CHANNELS.writing.WRITE,
  RPC_CHANNELS.writing.CREATE,
  RPC_CHANNELS.writing.CREATE_FOLDER,
  RPC_CHANNELS.writing.MOVE,
  RPC_CHANNELS.writing.SET_FLAGS,
  RPC_CHANNELS.writing.TRASH,
  RPC_CHANNELS.writing.GET_ROOT,
  RPC_CHANNELS.writing.SET_ROOT,
  RPC_CHANNELS.writing.GET_CONNECTION,
  RPC_CHANNELS.writing.SET_CONNECTION,
  RPC_CHANNELS.writing.GET_DAILY_PROMPT,
  RPC_CHANNELS.writing.SET_DAILY_PROMPT,
  RPC_CHANNELS.writing.QUICK_ACTION,
  RPC_CHANNELS.writing.GET_SIDECAR,
  RPC_CHANNELS.writing.SAVE_SIDECAR,
  RPC_CHANNELS.writing.MARGIN_TURN,
  RPC_CHANNELS.writing.GET_STYLE,
  RPC_CHANNELS.writing.SET_STYLE,
] as const

const CHANGE_DEBOUNCE_MS = 250

export function registerWritingHandlers(server: RpcServer, deps: HandlerDeps): void {
  const log = deps.platform.logger
  let watcher: FSWatcher | null = null
  let watchedRoot: string | null = null
  let pending: Set<string> | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  async function lib() {
    return import('@craft-agent/shared/writing')
  }

  async function currentRoot(): Promise<string> {
    const { DEFAULT_WRITING_LIBRARY } = await lib()
    return resolve(getWritingLibraryPath() ?? DEFAULT_WRITING_LIBRARY)
  }

  function flush(): void {
    timer = null
    const paths = pending ? [...pending] : undefined
    pending = null
    pushTyped(server, RPC_CHANNELS.writing.CHANGED, { to: 'all' }, paths && paths.length ? { paths } : {})
  }

  function noteChange(path?: string): void {
    if (path) (pending ??= new Set()).add(path.split('\\').join('/'))
    if (!timer) timer = setTimeout(flush, CHANGE_DEBOUNCE_MS)
  }

  function startWatching(root: string): void {
    if (watchedRoot === root && watcher) return
    watcher?.close()
    watcher = null
    watchedRoot = root
    try {
      // Recursive watching works on macOS and Windows, and on Linux from Node 20; where it
      // doesn't, the navigator still refreshes after this app's own changes and on focus
      watcher = watch(root, { recursive: true, persistent: false }, (_event, file) => noteChange(file ?? undefined))
      watcher.on('error', err => log.warn('[writing] watcher stopped:', err))
    } catch (err) {
      log.warn('[writing] could not watch the library:', err)
    }
  }

  async function withRoot<T>(fn: (root: string) => Promise<T>): Promise<T> {
    const root = await currentRoot()
    const { ensureLibrary } = await lib()
    await ensureLibrary(root)
    startWatching(root)
    return fn(root)
  }

  server.handle(RPC_CHANNELS.writing.GET_ROOT, async () => currentRoot())

  server.handle(RPC_CHANNELS.writing.SET_ROOT, async (_ctx, path: string | null) => {
    if (path !== null && (typeof path !== 'string' || !isAbsolute(path))) {
      throw new Error('The writing library needs a full folder path')
    }
    if (!setWritingLibraryPath(path ?? undefined)) throw new Error('Could not save the writing library folder')
    const root = await currentRoot()
    const { ensureLibrary } = await lib()
    await ensureLibrary(root)
    startWatching(root)
    noteChange()
    return root
  })

  server.handle(RPC_CHANNELS.writing.GET_LIBRARY, async () =>
    withRoot(async root => (await lib()).loadWritingLibrary(root)))

  server.handle(RPC_CHANNELS.writing.READ, async (_ctx, path: string) =>
    withRoot(async root => (await lib()).readWritingFile(root, path)))

  server.handle(RPC_CHANNELS.writing.WRITE, async (_ctx, path: string, content: string, baseHash: string | null) => {
    if (typeof content !== 'string') throw new Error('A draft is text')
    return withRoot(async root => (await lib()).writeWritingFile(root, path, content, baseHash ?? null))
  })

  server.handle(RPC_CHANNELS.writing.CREATE, async (_ctx, title: string, folder?: string) =>
    withRoot(async root => (await lib()).createWritingDraft(root, String(title ?? ''), folder ?? '')))

  server.handle(RPC_CHANNELS.writing.CREATE_FOLDER, async (_ctx, folder: string) =>
    withRoot(async root => (await lib()).createWritingFolder(root, folder)))

  server.handle(RPC_CHANNELS.writing.MOVE, async (_ctx, fromPath: string, toPath: string) =>
    withRoot(async root => (await lib()).moveWritingFile(root, fromPath, toPath)))

  server.handle(RPC_CHANNELS.writing.SET_FLAGS, async (_ctx, path: string, flags: { starred?: boolean; pinned?: boolean }) =>
    withRoot(async root => {
      await (await lib()).setWritingFlags(root, path, {
        ...(typeof flags?.starred === 'boolean' ? { starred: flags.starred } : {}),
        ...(typeof flags?.pinned === 'boolean' ? { pinned: flags.pinned } : {}),
      })
      noteChange(path)
    }))

  server.handle(RPC_CHANNELS.writing.TRASH, async (_ctx, path: string) =>
    withRoot(async root => (await lib()).trashWritingFile(root, path)))

  // ---------------------------------------------------------------------------
  // The daily prompt (writing/daily-prompt.ts). Only a local model ever reads the notes.
  // ---------------------------------------------------------------------------

  const inFlight = new Map<string, Promise<DailyPromptResult>>()

  /**
   * The writing model, always on this machine:
   * - the picked one: Apple's on-device model, or a local (loopback) connection;
   * - Automatic: the on-device model when it's ready, else the first local connection.
   * A picked model that isn't usable falls back the same way, so a request never stalls.
   */
  type Engine = { kind: 'onDevice'; model: OnDeviceModel } | { kind: 'connection'; connection: LlmConnection }
  function writingEngine(): Engine | null {
    const local = getLlmConnections().filter(c => isLocalConnection(c))
    const picked = getWritingConnection()
    const onDevice = deps.platform.onDeviceModel
    const onDeviceReady = onDevice?.availability() === 'available'
    const pickedConnection = local.find(c => c.slug === picked)
    if (pickedConnection) return { kind: 'connection', connection: pickedConnection }
    if (onDevice && onDeviceReady) return { kind: 'onDevice', model: onDevice }
    return local[0] ? { kind: 'connection', connection: local[0] } : null
  }
  const engineSlug = (engine: Engine | null) => (engine?.kind === 'onDevice' ? ON_DEVICE_SLUG : engine?.connection.slug ?? null)
  /** The on-device model has a 4,096-token context, so prompts to it get smaller budgets */
  const smallContext = () => writingEngine()?.kind === 'onDevice'

  /** `shape` only matters on the on-device model, which can fill a Margin action through guided generation */
  async function askLocalModel(prompt: string, purpose: string, shape: OnDeviceShape = 'text'): Promise<{ text: string | null; model: string } | null> {
    const engine = writingEngine()
    if (!engine) return null
    if (engine.kind === 'onDevice') {
      // On a timeout the request is cancelled on the model too, so it's free for the next one
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(new Error('The on-device model took too long to answer')), PROMPT_TIMEOUT_MS)
      try {
        const text = await engine.model.respond(prompt, { maxTokens: ON_DEVICE_MAX_TOKENS, shape, signal: controller.signal })
        return { text, model: engine.model.name }
      } finally {
        clearTimeout(timer)
      }
    }
    const connection = engine.connection
    const workspace = getWorkspaces()[0]
    if (!workspace) return null
    const model = getMiniModel(connection) ?? connection.defaultModel
    const { createBackendFromConnection } = await import('@craft-agent/shared/agent/backend')
    const agent = createBackendFromConnection(connection.slug, {
      workspace,
      model,
      miniModel: model,
      session: { id: `writing-${purpose}`, workspaceRootPath: workspace.rootPath, llmConnection: connection.slug, createdAt: Date.now(), lastUsedAt: Date.now() },
      isHeadless: true,
    }, buildBackendHostRuntimeContext(deps.platform))
    try {
      await agent.postInit()
      const reply = await Promise.race([
        agent.runMiniCompletion(prompt),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('The writing model took too long to answer')), PROMPT_TIMEOUT_MS)),
      ])
      return { text: reply, model: model ?? connection.name }
    } finally {
      agent.destroy()
    }
  }

  async function dailyPrompt(day: string, refresh: boolean): Promise<DailyPromptResult> {
    const root = await currentRoot()
    const w = await lib()
    const state = await w.readPromptState(root)
    const saved = state.days[day]
    if (saved?.hidden && !refresh) return { state: 'hidden', day }
    if (saved?.text && !refresh) return { state: 'ready', day, text: saved.text, model: saved.model ?? '' }
    if (!writingEngine()) return { state: 'noLocalModel', day }
    try {
      const notes = await w.readRecentNotes(root, day)
      const answer = await askLocalModel(w.buildPromptRequest(notes, state.instructions, smallContext() ? ON_DEVICE_NOTES_MAX_CHARS : undefined), `prompt-${day}`)
      if (!answer) return { state: 'noLocalModel', day }
      const text = w.cleanPromptReply(answer.text)
      if (!text) return { state: 'error', day, message: 'The writing model answered, but not with a prompt' }
      const fresh = await w.readPromptState(root)
      fresh.days[day] = { text, at: Date.now(), model: answer.model }
      await w.writePromptState(root, fresh)
      return { state: 'ready', day, text, model: answer.model }
    } catch (err) {
      log?.warn?.('[writing] daily prompt failed:', err)
      return { state: 'error', day, message: err instanceof Error ? err.message : String(err) }
    }
  }

  // The writing model (Settings → Writing). Only a local connection can be picked: the notes and
  // drafts the Writing view sends never leave this machine.
  server.handle(RPC_CHANNELS.writing.GET_CONNECTION, async (): Promise<WritingConnectionSetting> => ({
    picked: getWritingConnection() ?? null,
    effective: engineSlug(writingEngine()),
    onDevice: deps.platform.onDeviceModel?.availability() ?? null,
  }))

  server.handle(RPC_CHANNELS.writing.SET_CONNECTION, async (_ctx, slug: string | null): Promise<WritingConnectionSetting> => {
    if (slug === ON_DEVICE_SLUG) {
      if (!deps.platform.onDeviceModel) throw new Error("Apple's on-device model isn't available here")
    } else if (slug !== null) {
      const connection = getLlmConnections().find(c => c.slug === slug)
      if (!connection) throw new Error(`No connection named ${slug}`)
      if (!isLocalConnection(connection)) throw new Error('The writing model has to run on this machine (a localhost connection)')
    }
    setWritingConnection(slug ?? undefined)
    return { picked: slug, effective: engineSlug(writingEngine()), onDevice: deps.platform.onDeviceModel?.availability() ?? null }
  })

  server.handle(RPC_CHANNELS.writing.GET_DAILY_PROMPT, async (_ctx, day: string, options?: { refresh?: boolean }) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day))) throw new Error('A day is yyyy-mm-dd')
    const refresh = options?.refresh === true
    const key = `${day}:${refresh}`
    const running = inFlight.get(key)
    if (running) return running
    const job = dailyPrompt(day, refresh)
      .then(async result => {
        const { instructions } = await (await lib()).readPromptState(await currentRoot())
        return instructions ? { ...result, instructions } : result
      })
      .finally(() => inFlight.delete(key))
    inFlight.set(key, job)
    return job
  })

  // A quick action on a selection: one completion on the local writing model, cleaned into
  // proposal text. Nothing is written; the editor shows it as a proposal to accept or discard.
  server.handle(RPC_CHANNELS.writing.QUICK_ACTION, async (_ctx, req: QuickActionRequest): Promise<QuickActionResult> => {
    const w = await lib()
    if (!req || !(w.QUICK_ACTIONS as readonly string[]).includes(req.action)) throw new Error('Unknown quick action')
    if (typeof req.text !== 'string' || !req.text.trim()) throw new Error('A quick action needs some text')
    if (req.text.length > (smallContext() ? ON_DEVICE_QUICK_MAX_CHARS : w.QUICK_ACTION_MAX_CHARS)) return { ok: false, reason: 'error', message: 'The selection is too long for a quick action' }
    if (req.action === 'tone' && !(w.QUICK_TONES as readonly string[]).includes(req.tone ?? '')) throw new Error('Unknown tone')
    if (!writingEngine()) return { ok: false, reason: 'noLocalModel' }
    try {
      const answer = await askLocalModel(w.buildQuickActionPrompt(req), `quick-${req.action}-${Date.now()}`)
      if (!answer) return { ok: false, reason: 'noLocalModel' }
      const text = w.cleanQuickActionReply(answer.text, req)
      if (!text) return { ok: false, reason: 'error', message: 'The writing model answered, but not with usable text' }
      return { ok: true, text, model: answer.model }
    } catch (err) {
      log?.warn?.('[writing] quick action failed:', err)
      return { ok: false, reason: 'error', message: err instanceof Error ? err.message : String(err) }
    }
  })

  // A draft's Margin: threads and pending proposals in .writing/drafts/<id>.json (sidecar.ts)
  server.handle(RPC_CHANNELS.writing.GET_SIDECAR, async (_ctx, id: string) =>
    withRoot(async root => (await lib()).readSidecar(root, String(id))))

  server.handle(RPC_CHANNELS.writing.SAVE_SIDECAR, async (_ctx, id: string, sidecar: import('@craft-agent/shared/writing/sidecar-types').MarginSidecar, baseHash: string | null) => {
    if (!sidecar || !Array.isArray(sidecar.threads) || !Array.isArray(sidecar.proposals)) throw new Error('Not a Margin sidecar')
    return withRoot(async root => (await lib()).writeSidecar(root, String(id), sidecar, baseHash ?? null))
  })

  // One Margin turn: the Writing view's own bounded loop on the local writing model (writing/margin.ts).
  // The model can search the library (we run it) and then reply or propose; nothing can write.
  server.handle(RPC_CHANNELS.writing.MARGIN_TURN, async (_ctx, req: import('@craft-agent/shared/writing/margin').MarginTurnRequest): Promise<import('@craft-agent/shared/writing/margin').MarginTurnResult> => {
    const w = await lib()
    if (!req || typeof req.document !== 'string' || !req.passage || !Array.isArray(req.messages) || req.messages.length === 0) {
      throw new Error('A Margin turn needs the document, the passage and the thread')
    }
    if (!writingEngine()) return { ok: false, reason: 'noLocalModel' }
    const root = await currentRoot()
    const searches: Array<{ query: string; matches: Array<{ path: string; title: string; snippet: string }> }> = []
    try {
      for (let call = 1; call <= w.MARGIN_MAX_CALLS; call++) {
        const finalCall = call === w.MARGIN_MAX_CALLS
        const answer = await askLocalModel(
          w.buildMarginPrompt(req, searches, finalCall, smallContext() ? w.MARGIN_DOC_MAX_CHARS_SMALL : undefined),
          `margin-${Date.now()}`,
          finalCall ? 'marginFinal' : 'marginAction',
        )
        if (!answer) return { ok: false, reason: 'noLocalModel' }
        const action = w.parseMarginAction(answer.text, req.passage.text.length)
        if (!action) return { ok: false, reason: 'error', message: 'The writing model answered, but not with something usable' }
        if (action.action === 'search') {
          if (finalCall) return { ok: false, reason: 'error', message: 'The writing model kept searching without answering' }
          searches.push({ query: action.query, matches: await w.searchWritingLibrary(root, action.query, { exclude: req.path }) })
          continue
        }
        if (action.action === 'propose') return { ok: true, action: 'propose', text: action.text, note: action.note, model: answer.model }
        return { ok: true, action: 'reply', text: action.text, model: answer.model }
      }
      return { ok: false, reason: 'error', message: 'No answer' }
    } catch (err) {
      log?.warn?.('[writing] margin turn failed:', err)
      return { ok: false, reason: 'error', message: err instanceof Error ? err.message : String(err) }
    }
  })

  // The library's default style note (Settings → Writing); a draft's own note is in its sidecar
  server.handle(RPC_CHANNELS.writing.GET_STYLE, async () => withRoot(async root => (await lib()).readDefaultStyleNote(root)))
  server.handle(RPC_CHANNELS.writing.SET_STYLE, async (_ctx, note: string) =>
    withRoot(async root => (await lib()).writeDefaultStyleNote(root, typeof note === 'string' ? note : '')))

  // Hide for today, show again, or set what prompts should be about (Customize)
  server.handle(RPC_CHANNELS.writing.SET_DAILY_PROMPT, async (_ctx, day: string, change: { hidden?: boolean; instructions?: string | null }) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day))) throw new Error('A day is yyyy-mm-dd')
    const root = await currentRoot()
    const w = await lib()
    const state = await w.readPromptState(root)
    if (typeof change?.hidden === 'boolean') state.days[day] = { ...state.days[day], hidden: change.hidden }
    if (change && 'instructions' in change) {
      const text = typeof change.instructions === 'string' ? change.instructions.trim().slice(0, 400) : ''
      if (text) state.instructions = text
      else delete state.instructions
    }
    await w.writePromptState(root, state)
  })
}

/** Settings → Writing's value for Apple's on-device model */
const ON_DEVICE_SLUG = ON_DEVICE_WRITING_MODEL
/** The on-device model's budgets: its context is 4,096 tokens, prompt and answer together */
const ON_DEVICE_MAX_TOKENS = 700
const ON_DEVICE_NOTES_MAX_CHARS = 4000
const ON_DEVICE_QUICK_MAX_CHARS = 5000

/** A small local model can be slow on first load; past this the card offers to try again */
const PROMPT_TIMEOUT_MS = 90_000
