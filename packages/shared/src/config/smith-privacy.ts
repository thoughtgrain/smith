/**
 * Smith's privacy switches (Settings → Privacy): each thing upstream sends off the machine that
 * isn't a model or source the person set up, one switch each. All off by default.
 *
 * Upstream's code for each stays in place; the switch decides whether it runs, which keeps the
 * fork's edits to one call per spot. Stored in config.json (`privacy`), next to the connections
 * and sources they affect, so the server, the CLI and the Electron main process read the same
 * values. Node-only (reads config.json): browser-safe code learns them over `privacy:get`, and
 * `feature-flags.ts` (which the Pi interceptor also loads) through a resolver the server installs.
 */

import { loadStoredConfig, saveConfig } from './storage.ts';

export interface SmithPrivacy {
  /** Crash reports to Sentry. Only does anything in a build made with SENTRY_ELECTRON_INGEST_URL. Read at launch. */
  crashReports?: boolean;
  /** Source and provider logos from Google's favicon service and Microsoft's CDN (one request per source, naming it). */
  remoteIcons?: boolean;
  /** Desktop sign-ins through upstream's relay (thecraftagents.com/auth/callback) instead of straight to this machine. */
  oauthRelay?: boolean;
  /** The Pi SDK's attribution headers on OpenRouter, NVIDIA and Cloudflare requests (PI_TELEMETRY). */
  piAttribution?: boolean;
  /** The Pi SDK refreshing its model catalogs from pi.dev (PI_OFFLINE off). */
  piModelCatalog?: boolean;
  /** Publishing pages to upstream's Pages Worker (CRAFT_FEATURE_PAGES_SHARING still wins when set). */
  pageSharing?: boolean;
}

export type SmithPrivacyId = keyof SmithPrivacy;

export const SMITH_PRIVACY_DEFAULTS: Required<SmithPrivacy> = {
  crashReports: false,
  remoteIcons: false,
  oauthRelay: false,
  piAttribution: false,
  piModelCatalog: false,
  pageSharing: false,
};

export const SMITH_PRIVACY_IDS = Object.keys(SMITH_PRIVACY_DEFAULTS) as SmithPrivacyId[];

/** What Settings → Privacy shows. */
export interface SmithPrivacyState {
  privacy: Required<SmithPrivacy>;
  /** Whether this build can send crash reports at all (it was built with an ingest URL). null when unknown. */
  crashReportsAvailable: boolean | null;
}

/** Every switch, defaults filled in. Anything unreadable counts as off. */
export function getSmithPrivacy(): Required<SmithPrivacy> {
  let stored: SmithPrivacy = {};
  try {
    stored = loadStoredConfig()?.privacy ?? {};
  } catch {
    stored = {};
  }
  const out = { ...SMITH_PRIVACY_DEFAULTS };
  for (const id of SMITH_PRIVACY_IDS) {
    if (typeof stored[id] === 'boolean') out[id] = stored[id] as boolean;
  }
  return out;
}

/** Whether one thing may leave the machine. */
export function privacyAllows(id: SmithPrivacyId): boolean {
  return getSmithPrivacy()[id];
}

/** Saves a change; returns the new switches, or null when config.json couldn't be loaded. */
export function setSmithPrivacy(patch: SmithPrivacy): Required<SmithPrivacy> | null {
  const config = loadStoredConfig();
  if (!config) return null;
  const next: SmithPrivacy = { ...(config.privacy ?? {}) };
  for (const id of SMITH_PRIVACY_IDS) {
    if (typeof patch[id] === 'boolean') next[id] = patch[id];
  }
  config.privacy = next;
  saveConfig(config);
  return getSmithPrivacy();
}
