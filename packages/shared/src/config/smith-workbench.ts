/**
 * Smith: Workbench's two models (Settings → Workbench, docs/workbench/plan.md → Models).
 *
 * - **Edit model:** writes an inspector edit the code bridge can't place itself (a className or
 *   style written as a runtime expression). One short completion per edit.
 * - **Agent model:** runs the turns the ask bar starts, as a Coding-mode chat in the project folder.
 *
 * Both are local only: a picked connection must be on loopback, and "Automatic" (unset) uses the
 * first local connection. A picked connection that's gone or no longer local falls back the same
 * way, so Workbench never quietly sends a project to a remote model. Stored in config.json
 * (`workbench`). Node-only; the renderer learns the values over `workbench:getModels`.
 */

import { getLlmConnections, loadStoredConfig, saveConfig } from './storage.ts';
import { isLocalConnection, type LlmConnection } from './llm-connections.ts';

export type WorkbenchModelRole = 'edit' | 'agent';

export interface SmithWorkbenchSettings {
  /** Edit model: a connection slug. Unset = Automatic */
  editConnection?: string;
  /** Agent model: a connection slug. Unset = Automatic */
  agentConnection?: string;
}

/** What Settings → Workbench shows for each role */
export interface WorkbenchModelChoice {
  /** The slug picked, or null for Automatic */
  picked: string | null;
  /** The connection that will run, after fallbacks; null when there's no local connection */
  effective: string | null;
}

export type WorkbenchModels = Record<WorkbenchModelRole, WorkbenchModelChoice>;

const KEY: Record<WorkbenchModelRole, keyof SmithWorkbenchSettings> = {
  edit: 'editConnection',
  agent: 'agentConnection',
};

function stored(): SmithWorkbenchSettings {
  try {
    return loadStoredConfig()?.workbench ?? {};
  } catch {
    return {};
  }
}

/** The connection a role runs on: the picked local one, else the first local one, else null */
export function workbenchConnection(role: WorkbenchModelRole, connections: LlmConnection[] = getLlmConnections()): LlmConnection | null {
  const local = connections.filter(c => isLocalConnection(c));
  const picked = stored()[KEY[role]];
  return local.find(c => c.slug === picked) ?? local[0] ?? null;
}

export function getWorkbenchModels(connections: LlmConnection[] = getLlmConnections()): WorkbenchModels {
  const settings = stored();
  const choice = (role: WorkbenchModelRole): WorkbenchModelChoice => ({
    picked: settings[KEY[role]] ?? null,
    effective: workbenchConnection(role, connections)?.slug ?? null,
  });
  return { edit: choice('edit'), agent: choice('agent') };
}

/**
 * Picks a role's connection (null = Automatic). Refuses anything that isn't a local connection,
 * the same rule Settings → Writing applies.
 */
export function setWorkbenchModel(role: WorkbenchModelRole, slug: string | null): WorkbenchModels {
  if (role !== 'edit' && role !== 'agent') throw new Error('A Workbench model is the edit model or the agent model');
  if (slug !== null) {
    const connection = getLlmConnections().find(c => c.slug === slug);
    if (!connection) throw new Error(`No connection named ${slug}`);
    if (!isLocalConnection(connection)) throw new Error("Workbench's models have to run on this machine (a localhost connection)");
  }
  const config = loadStoredConfig();
  if (!config) throw new Error("Smith's settings couldn't be read");
  const next: SmithWorkbenchSettings = { ...(config.workbench ?? {}) };
  if (slug === null) delete next[KEY[role]];
  else next[KEY[role]] = slug;
  config.workbench = next;
  saveConfig(config);
  return getWorkbenchModels();
}
