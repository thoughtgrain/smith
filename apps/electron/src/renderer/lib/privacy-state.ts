/**
 * Settings → Privacy as the renderer sees it (packages/shared/src/config/smith-privacy.ts).
 *
 * Plain functions like getProviderIcon need the switches synchronously, so they're cached here:
 * loaded once at startup (renderer main.tsx) and replaced whenever the Privacy page saves.
 * Until the server answers, every switch counts as off.
 */
import type { SmithPrivacy } from '@craft-agent/shared/config/smith-privacy'

type Privacy = Required<SmithPrivacy>

const ALL_OFF: Privacy = {
  crashReports: false,
  remoteIcons: false,
  oauthRelay: false,
  piAttribution: false,
  piModelCatalog: false,
  pageSharing: false,
}

let current: Privacy = ALL_OFF

export function privacyAllowsInRenderer(id: keyof SmithPrivacy): boolean {
  return current[id]
}

export function setRendererPrivacy(next: Privacy): void {
  current = { ...ALL_OFF, ...next }
}

/** Fetches the switches once; safe to call where the API is missing (Web UI before connect). */
export function loadRendererPrivacy(): Promise<void> {
  return Promise.resolve(window.electronAPI?.getSmithPrivacy?.())
    .then((state) => { if (state) setRendererPrivacy(state.privacy) })
    .catch(() => {})
}
