import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import {
  getSmithPrivacy,
  privacyAllows,
  setSmithPrivacy,
  SMITH_PRIVACY_IDS,
  type SmithPrivacy,
  type SmithPrivacyState,
} from '@craft-agent/shared/config/smith-privacy'
import { setPagesSharingDefault } from '@craft-agent/shared/feature-flags'
import type { RpcServer } from '@craft-agent/server-core/transport'
import type { HandlerDeps } from '../handler-deps'

/**
 * Settings → Privacy (config/smith-privacy.ts): read and switch what may leave the machine.
 * They live in the server's config.json because the server does the sending.
 */
export const HANDLED_CHANNELS = [
  RPC_CHANNELS.privacy.GET,
  RPC_CHANNELS.privacy.SET,
] as const

function state(privacy: Required<SmithPrivacy>): SmithPrivacyState {
  // Baked into the main bundle at build time (scripts/electron-build-main.ts); Smith's builds have none
  return { privacy, crashReportsAvailable: !!process.env.SENTRY_ELECTRON_INGEST_URL }
}

export function registerPrivacyHandlers(server: RpcServer, _deps: HandlerDeps): void {
  // feature-flags.ts stays fs-free (the Pi interceptor loads it), so the server hands it the switch
  setPagesSharingDefault(() => privacyAllows('pageSharing'))

  server.handle(RPC_CHANNELS.privacy.GET, async () => state(getSmithPrivacy()))

  server.handle(RPC_CHANNELS.privacy.SET, async (_ctx, patch: SmithPrivacy) => {
    const safe: SmithPrivacy = {}
    if (patch && typeof patch === 'object') {
      for (const id of SMITH_PRIVACY_IDS) {
        if (typeof patch[id] === 'boolean') safe[id] = patch[id]
      }
    }
    const next = setSmithPrivacy(safe)
    if (!next) throw new Error('Could not save the privacy settings: config.json could not be loaded')
    return state(next)
  })
}
