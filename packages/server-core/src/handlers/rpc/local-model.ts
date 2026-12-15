/**
 * The local model the Writing view and Feed ask, always on this machine (Settings → Writing):
 * - the picked one: Apple's on-device model, or a local (loopback) connection;
 * - Automatic: the on-device model when it's ready, else the first local connection.
 * A picked model that isn't usable falls back the same way, so a request never stalls.
 *
 * Moved out of writing.ts so Feed's ratings run on exactly the same model as the Writing view's
 * quick actions, with the same budgets and timeouts.
 */

import { getLlmConnections, getMiniModel, getWorkspaces, getWritingConnection, isLocalConnection, type LlmConnection } from '@smith/shared/config'
import { ON_DEVICE_WRITING_MODEL } from '@smith/shared/writing/types'
import type { OnDeviceModel, OnDeviceShape } from '../../runtime/platform'
import { buildBackendHostRuntimeContext } from '../utils'
import type { HandlerDeps } from '../handler-deps'

/** Settings → Writing's value for Apple's on-device model */
export const ON_DEVICE_SLUG = ON_DEVICE_WRITING_MODEL
/** The on-device model's budgets: its context is 4,096 tokens, prompt and answer together */
export const ON_DEVICE_MAX_TOKENS = 700
/** A small local model can be slow on first load; past this the request gives up */
export const PROMPT_TIMEOUT_MS = 90_000

export type Engine = { kind: 'onDevice'; model: OnDeviceModel } | { kind: 'connection'; connection: LlmConnection }

export interface LocalModel {
  engine(): Engine | null
  engineSlug(engine: Engine | null): string | null
  /** The on-device model has a 4,096-token context, so prompts to it get smaller budgets */
  smallContext(): boolean
  /**
   * One completion. `shape` only matters on the on-device model, which fills a fixed structure
   * through guided generation; a local connection gets the prompt as text. `opts.preferModel`
   * names a model of the connection to use instead of its mini model (the daily question uses
   * `think`); it's ignored when the connection doesn't list it.
   */
  ask(prompt: string, purpose: string, shape?: OnDeviceShape, opts?: { preferModel?: string; timeoutMs?: number }): Promise<{ text: string | null; model: string } | null>
}

/** The connection's model named `wanted` (by id or name, any case), if it lists one. */
export function preferredModel(connection: LlmConnection, wanted: string | undefined): string | undefined {
  if (!wanted) return undefined
  const w = wanted.toLowerCase()
  for (const m of connection.models ?? []) {
    const id = typeof m === 'string' ? m : m.id
    const name = typeof m === 'string' ? m : m.name
    if (id.toLowerCase() === w || name?.toLowerCase() === w) return id
  }
  return connection.defaultModel?.toLowerCase() === w ? connection.defaultModel : undefined
}

export function createLocalModel(deps: HandlerDeps): LocalModel {
  function engine(): Engine | null {
    const local = getLlmConnections().filter(c => isLocalConnection(c))
    const picked = getWritingConnection()
    const onDevice = deps.platform.onDeviceModel
    const onDeviceReady = onDevice?.availability() === 'available'
    const pickedConnection = local.find(c => c.slug === picked)
    if (pickedConnection) return { kind: 'connection', connection: pickedConnection }
    if (onDevice && onDeviceReady) return { kind: 'onDevice', model: onDevice }
    return local[0] ? { kind: 'connection', connection: local[0] } : null
  }

  async function ask(prompt: string, purpose: string, shape: OnDeviceShape = 'text', opts?: { preferModel?: string; timeoutMs?: number }): Promise<{ text: string | null; model: string } | null> {
    const timeoutMs = opts?.timeoutMs ?? PROMPT_TIMEOUT_MS
    const current = engine()
    if (!current) return null
    if (current.kind === 'onDevice') {
      // On a timeout the request is cancelled on the model too, so it's free for the next one
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(new Error('The on-device model took too long to answer')), timeoutMs)
      try {
        const text = await current.model.respond(prompt, { maxTokens: ON_DEVICE_MAX_TOKENS, shape, signal: controller.signal })
        return { text, model: current.model.name }
      } finally {
        clearTimeout(timer)
      }
    }
    const connection = current.connection
    const workspace = getWorkspaces()[0]
    if (!workspace) return null
    const model = preferredModel(connection, opts?.preferModel) ?? getMiniModel(connection) ?? connection.defaultModel
    const { createBackendFromConnection } = await import('@smith/shared/agent/backend')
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
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('The writing model took too long to answer')), timeoutMs)),
      ])
      return { text: reply, model: model ?? connection.name }
    } finally {
      agent.destroy()
    }
  }

  return {
    engine,
    engineSlug: e => (e?.kind === 'onDevice' ? ON_DEVICE_SLUG : e?.connection.slug ?? null),
    smallContext: () => engine()?.kind === 'onDevice',
    ask,
  }
}
