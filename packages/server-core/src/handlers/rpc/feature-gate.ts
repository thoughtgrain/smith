import { assertFeatureEnabled, type FeatureModuleId } from '@craft-agent/shared/config/smith-modules'
import type { HandlerFn, RpcServer } from '@craft-agent/server-core/transport'

/**
 * Smith: a feature module's channels (Settings → Features). Registering through this server makes
 * every channel the feature handles refuse with a readable message while the feature is off, so
 * nothing of it runs or fetches. The switch is read on each call, so turning a feature back on
 * needs no restart. Pushes and client calls pass straight through.
 */
export function featureServer(server: RpcServer, id: FeatureModuleId): RpcServer {
  return {
    handle: (channel: string, handler: HandlerFn) =>
      server.handle(channel, async (ctx, ...args) => {
        assertFeatureEnabled(id)
        return handler(ctx, ...args)
      }),
    push: (...args) => server.push(...args),
    invokeClient: (...args) => server.invokeClient(...args),
    updateClientWorkspace: server.updateClientWorkspace ? (...args) => server.updateClientWorkspace!(...args) : undefined,
    hasClientCapability: (...args) => server.hasClientCapability(...args),
    findClientsWithCapability: (...args) => server.findClientsWithCapability(...args),
  }
}
