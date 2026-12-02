/**
 * Smith's optional modules: parts of the app that can be switched off as a whole.
 *
 * The first is **Claude sign-in**: upstream's Claude backend (ClaudeAgent on Anthropic's Claude
 * Agent SDK and its native `claude` binary). The code ships unchanged so upstream merges stay
 * simple; this switch decides whether it may run. Off by default, because the binary talks to
 * Anthropic beyond the model requests themselves (telemetry, error reports, update checks).
 * When it's on, `buildClaudeSubprocessEnv` (agent/options.ts) turns those off too.
 *
 * Claude through an API key doesn't need this module: that runs on the Smith backend (Pi's
 * Anthropic provider), like every other API key connection.
 *
 * Stored in config.json (`modules`), next to the connections they gate, so the server and the
 * CLI read the same value. `SMITH_MODULES` (comma-separated, e.g. `claude`) turns modules on
 * for one process: the test preload uses it so upstream's Claude tests keep running.
 */

import { loadStoredConfig, saveConfig } from './storage.ts';

export interface SmithModules {
  /** Claude sign-in: upstream's Claude Agent SDK backend. */
  claude?: boolean;
}

export type SmithModuleId = keyof SmithModules;

/** What Settings shows: each module's state, and whether this build can run Claude sign-in. */
export interface SmithModulesState {
  modules: Required<SmithModules>;
  /**
   * Whether this build carries the `claude` program Claude sign-in runs (builds leave it out
   * unless asked: --with-claude). null when it couldn't be checked.
   */
  claudeBinary: boolean | null;
}

export const SMITH_MODULE_DEFAULTS: Required<SmithModules> = {
  claude: false,
};

function envModules(): Set<string> {
  return new Set(
    (process.env.SMITH_MODULES ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean),
  );
}

/** Every module's state, defaults filled in. */
export function getSmithModules(): Required<SmithModules> {
  const stored = loadStoredConfig()?.modules ?? {};
  const fromEnv = envModules();
  const out = { ...SMITH_MODULE_DEFAULTS };
  for (const id of Object.keys(out) as SmithModuleId[]) {
    if (typeof stored[id] === 'boolean') out[id] = stored[id] as boolean;
    if (fromEnv.has(id)) out[id] = true;
  }
  return out;
}

export function isSmithModuleEnabled(id: SmithModuleId): boolean {
  return getSmithModules()[id];
}

/** Saves a change; returns the new state, or null when config.json couldn't be loaded. */
export function setSmithModules(patch: SmithModules): Required<SmithModules> | null {
  const config = loadStoredConfig();
  if (!config) return null;
  const next: SmithModules = { ...(config.modules ?? {}) };
  for (const id of Object.keys(SMITH_MODULE_DEFAULTS) as SmithModuleId[]) {
    if (typeof patch[id] === 'boolean') next[id] = patch[id];
  }
  config.modules = next;
  saveConfig(config);
  return getSmithModules();
}

/** Shown wherever Claude sign-in is needed while the module is off. */
export const CLAUDE_MODULE_OFF =
  'Claude sign-in is turned off. Turn it on in Settings → AI → Claude sign-in, or add Claude with an API key (the Anthropic preset), which runs on the Smith backend.';

/** Whether a connection needs a module that's off: a message to show, or null when it can run. */
export function unsupportedConnectionProblem(conn: { providerType?: string }): string | null {
  if (conn.providerType === 'anthropic' && !isSmithModuleEnabled('claude')) return CLAUDE_MODULE_OFF;
  return null;
}

/** Throws the readable message when Claude sign-in is off. Called before anything starts the SDK. */
export function assertClaudeModuleEnabled(): void {
  if (!isSmithModuleEnabled('claude')) throw new Error(CLAUDE_MODULE_OFF);
}
