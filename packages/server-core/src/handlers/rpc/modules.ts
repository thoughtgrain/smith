import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import { SMITH_MODULE_DEFAULTS, getSmithModules, setSmithModules, type SmithModuleId, type SmithModules, type SmithModulesState } from '@craft-agent/shared/config/smith-modules'
import { resolveBackendRuntimePaths } from '@craft-agent/shared/agent/backend/internal/runtime-resolver'
import { getHostRuntime } from '../../model-fetchers/runtime'
import type { RpcServer } from '@craft-agent/server-core/transport'
import type { HandlerDeps } from '../handler-deps'

/**
 * Smith's optional modules (config/smith-modules.ts): read and switch them. They live in the
 * server's config.json because they gate what the server runs (Claude sign-in today).
 */
export const HANDLED_CHANNELS = [
  RPC_CHANNELS.modules.GET,
  RPC_CHANNELS.modules.SET,
] as const

function claudeBinaryPresent(): boolean | null {
  try {
    return !!resolveBackendRuntimePaths(getHostRuntime()).claudeCliPath
  } catch {
    return null
  }
}

function state(modules: Required<SmithModules>): SmithModulesState {
  return { modules, claudeBinary: claudeBinaryPresent() }
}

export function registerModulesHandlers(server: RpcServer, _deps: HandlerDeps): void {
  server.handle(RPC_CHANNELS.modules.GET, async () => state(getSmithModules()))

  server.handle(RPC_CHANNELS.modules.SET, async (_ctx, patch: SmithModules) => {
    const safe: SmithModules = {}
    if (patch && typeof patch === 'object') {
      for (const id of Object.keys(SMITH_MODULE_DEFAULTS) as SmithModuleId[]) {
        if (typeof patch[id] === 'boolean') safe[id] = patch[id]
      }
    }
    const next = setSmithModules(safe)
    if (!next) throw new Error('Could not save the module settings: config.json could not be loaded')
    return state(next)
  })
}
