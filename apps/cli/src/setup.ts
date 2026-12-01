/**
 * `smith-cli setup`: configure Smith from a script, the way mac-setup.sh needs to.
 *
 *   smith-cli setup models --slug omlx --name "oMLX (local)" --endpoint http://127.0.0.1:8000/v1 \
 *       --models gemma-dev,qwen-agent,qwen-think [--default-model gemma-dev] [--make-default]
 *   smith-cli setup source --slug hindsight --name Hindsight --mcp-url http://127.0.0.1:8888/mcp/me/
 *   smith-cli setup source --slug rea --name REA --command node --arg rea.mjs --arg mcp --env KEY=value
 *   smith-cli setup status
 *
 * Where it applies the change, in order:
 *   1. --url/--token or $CRAFT_SERVER_URL: that server.
 *   2. The Smith app, if it's running (~/.smith/local-server.json), so its windows see the change at once.
 *   3. Otherwise a headless Smith server it starts and stops, on the same ~/.smith folder.
 *
 * Each step is safe to run again. A model connection is updated in place. A source that already
 * exists is left alone (its sign-in, permissions and guide are mine to change in the app), unless
 * --replace says to recreate it. Sources live in a workspace: --workspace picks one, otherwise the
 * active one; with none at all, it creates "My Workspace" where the app would.
 */

import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { CONFIG_DIR } from '@craft-agent/shared/config/paths'
import { CliRpcClient } from './client.ts'
import { NotRunningError, findEndpoint } from './local-endpoint.ts'

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

export interface ModelsOptions {
  kind: 'models'
  slug: string
  name: string
  endpoint: string
  models: string[]
  defaultModel: string
  /** Make this the connection new sessions use */
  makeDefault: boolean
  /** Sent as the API key; local servers ignore it, but Smith stores one for this connection type */
  apiKey: string
}

export interface SourceOptions {
  kind: 'source'
  slug: string
  name: string
  tagline?: string
  /** HTTP MCP server */
  mcpUrl?: string
  /** Or a local (stdio) MCP server */
  command?: string
  commandArgs: string[]
  env: Record<string, string>
  /** Markdown for the source's guide.md, which the agent reads before using its tools */
  guide?: string
  replace: boolean
}

export interface StatusOptions {
  kind: 'status'
}

export type SetupOptions = ModelsOptions | SourceOptions | StatusOptions

export class SetupUsageError extends Error {}

const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/

/** Parses the words after `setup`. Throws SetupUsageError with a readable reason. */
export function parseSetupArgs(words: string[]): SetupOptions {
  const [sub, ...rest] = words
  const flags = new Map<string, string[]>()
  const bare: string[] = []
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i]!
    if (!word.startsWith('--')) { bare.push(word); continue }
    const [key, inline] = word.slice(2).split(/=(.*)/s, 2) as [string, string | undefined]
    const booleans = new Set(['make-default', 'replace'])
    let value: string
    if (booleans.has(key)) value = inline ?? 'true'
    else if (inline !== undefined) value = inline
    else {
      const next = rest[i + 1]
      if (next === undefined) throw new SetupUsageError(`--${key} needs a value`)
      value = next
      i++
    }
    flags.set(key, [...(flags.get(key) ?? []), value])
  }
  const one = (key: string) => flags.get(key)?.at(-1)
  const need = (key: string) => {
    const v = one(key)
    if (!v) throw new SetupUsageError(`setup ${sub} needs --${key}`)
    return v
  }
  const slug = (value: string) => {
    if (!SLUG.test(value)) throw new SetupUsageError(`--slug must be lowercase letters, digits and dashes (got "${value}")`)
    return value
  }
  if (bare.length) throw new SetupUsageError(`Unexpected: ${bare.join(' ')}`)

  switch (sub) {
    case 'models': {
      const endpoint = need('endpoint')
      if (!/^https?:\/\//.test(endpoint)) throw new SetupUsageError('--endpoint must start with http:// or https://')
      const models = need('models').split(',').map(m => m.trim()).filter(Boolean)
      if (!models.length) throw new SetupUsageError('--models needs at least one model name')
      const defaultModel = one('default-model') ?? models[0]!
      if (!models.includes(defaultModel)) throw new SetupUsageError(`--default-model ${defaultModel} isn't one of --models`)
      return {
        kind: 'models',
        slug: slug(need('slug')),
        name: one('name') ?? need('slug'),
        endpoint: endpoint.replace(/\/+$/, ''),
        models,
        defaultModel,
        makeDefault: one('make-default') === 'true',
        apiKey: one('api-key') ?? 'local',
      }
    }
    case 'source': {
      const mcpUrl = one('mcp-url')
      const command = one('command')
      if (!!mcpUrl === !!command) throw new SetupUsageError('setup source needs either --mcp-url or --command')
      if (mcpUrl && !/^https?:\/\//.test(mcpUrl)) throw new SetupUsageError('--mcp-url must start with http:// or https://')
      const env: Record<string, string> = {}
      for (const pair of flags.get('env') ?? []) {
        const at = pair.indexOf('=')
        if (at < 1) throw new SetupUsageError(`--env takes KEY=value (got "${pair}")`)
        env[pair.slice(0, at)] = pair.slice(at + 1)
      }
      const guidePath = one('guide')
      let guide: string | undefined
      if (guidePath) {
        if (!existsSync(guidePath)) throw new SetupUsageError(`--guide ${guidePath} doesn't exist`)
        guide = readFileSync(guidePath, 'utf8')
      }
      return {
        kind: 'source',
        slug: slug(need('slug')),
        name: one('name') ?? need('slug'),
        tagline: one('tagline'),
        mcpUrl,
        command,
        commandArgs: flags.get('arg') ?? [],
        env,
        guide,
        replace: one('replace') === 'true',
      }
    }
    case 'status':
      return { kind: 'status' }
    default:
      throw new SetupUsageError(sub ? `Unknown setup step: ${sub}` : 'setup needs a step: models, source or status')
  }
}

// ---------------------------------------------------------------------------
// Connecting
// ---------------------------------------------------------------------------

interface Target {
  client: CliRpcClient
  /** How it reached Smith, for the summary */
  where: string
  close: () => Promise<void>
}

async function openTarget(opts: { url?: string; token?: string; timeout: number; serverEntry?: string }): Promise<Target> {
  try {
    const endpoint = findEndpoint({ url: opts.url, token: opts.token })
    const client = new CliRpcClient(endpoint.url, { token: endpoint.token, requestTimeout: opts.timeout, connectTimeout: opts.timeout })
    await client.connect()
    return {
      client,
      where: endpoint.source === 'smith' ? 'the running Smith app' : endpoint.url,
      close: async () => client.destroy(),
    }
  } catch (e) {
    if (!(e instanceof NotRunningError)) throw e
  }
  // Smith isn't open: a headless server on the same folder does the same work
  const { spawnServer } = await import('./server-spawner.ts')
  const server = await spawnServer({ serverEntry: opts.serverEntry, quiet: true, startupTimeout: Math.max(opts.timeout, 30_000) })
  const client = new CliRpcClient(server.url, { token: server.token, requestTimeout: opts.timeout, connectTimeout: opts.timeout })
  await client.connect()
  return {
    client,
    where: `a headless Smith server on ${CONFIG_DIR}`,
    close: async () => { client.destroy(); await server.stop() },
  }
}

interface WorkspaceInfo { id: string; name: string; slug?: string; rootPath: string }

/** The workspace sources go into: the named one, the active one, or a new "My Workspace". */
async function pickWorkspace(client: CliRpcClient, wanted: string | undefined, log: (line: string) => void): Promise<WorkspaceInfo> {
  const all = (await client.invoke('workspaces:get')) as WorkspaceInfo[]
  if (wanted) {
    const found = all.find(w => w.id === wanted || w.slug === wanted || w.name === wanted)
    if (!found) throw new Error(`No workspace called ${wanted}. Workspaces: ${all.map(w => w.name).join(', ') || 'none'}`)
    return found
  }
  if (all.length) {
    const active = readActiveWorkspaceId()
    return all.find(w => w.id === active) ?? all[0]!
  }
  const created = (await client.invoke('workspaces:create', join(CONFIG_DIR, 'workspaces', 'my-workspace'), 'My Workspace')) as WorkspaceInfo
  log(`Created the workspace My Workspace (${created.rootPath})`)
  return created
}

function readActiveWorkspaceId(): string | undefined {
  try {
    return (JSON.parse(readFileSync(join(CONFIG_DIR, 'config.json'), 'utf8')) as { activeWorkspaceId?: string }).activeWorkspaceId
  } catch {
    return undefined
  }
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

async function applyModels(client: CliRpcClient, o: ModelsOptions, log: (line: string) => void): Promise<void> {
  const existing = (await client.invoke('LLM_Connection:list')) as Array<{ slug: string }>
  const isNew = !existing.some(c => c.slug === o.slug)
  if (isNew) {
    const saved = (await client.invoke('LLM_Connection:save', {
      slug: o.slug,
      name: o.name,
      providerType: 'pi_compat',
      authType: 'api_key_with_endpoint',
      createdAt: Date.now(),
    })) as { success: boolean; error?: string }
    if (!saved?.success) throw new Error(`Couldn't create the connection ${o.slug}: ${saved?.error ?? 'unknown error'}`)
  }
  // The same call Settings → AI makes, so the connection is set up exactly as if I'd added it there
  const setup = (await client.invoke('settings:setupLlmConnection', {
    slug: o.slug,
    credential: o.apiKey,
    baseUrl: o.endpoint,
    customEndpoint: { api: 'openai-completions' },
    models: o.models,
    defaultModel: o.defaultModel,
  })) as { success: boolean; error?: string }
  if (!setup?.success) throw new Error(`Couldn't set up the connection ${o.slug}: ${setup?.error ?? 'unknown error'}`)
  if (o.makeDefault || existing.length === 0) {
    await client.invoke('LLM_Connection:setDefault', o.slug)
  }
  log(`${isNew ? 'Added' : 'Updated'} the model connection ${o.name} (${o.endpoint}): ${o.models.join(', ')}; default model ${o.defaultModel}${o.makeDefault || existing.length === 0 ? '; used for new sessions' : ''}`)
}

async function applySource(client: CliRpcClient, o: SourceOptions, workspace: WorkspaceInfo, log: (line: string) => void): Promise<void> {
  const sources = (await client.invoke('sources:get', workspace.id)) as Array<{ config?: { slug: string }; slug?: string }>
  const exists = sources.some(s => (s.config?.slug ?? s.slug) === o.slug)
  if (exists && !o.replace) {
    log(`The source ${o.name} is already in ${workspace.name}; left as it is (--replace recreates it)`)
    return
  }
  if (exists) await client.invoke('sources:delete', workspace.id, o.slug)
  const mcp = o.mcpUrl
    ? { transport: 'http', url: o.mcpUrl, authType: 'none' }
    : { transport: 'stdio', command: o.command, args: o.commandArgs, ...(Object.keys(o.env).length ? { env: o.env } : {}) }
  const created = (await client.invoke('sources:create', workspace.id, {
    name: o.name,
    provider: o.slug,
    type: 'mcp',
    mcp,
    ...(o.tagline ? { tagline: o.tagline } : {}),
  })) as { slug: string }
  if (o.guide) {
    // The app writes a placeholder guide; the agent reads this before it uses the source's tools
    writeFileSync(join(workspace.rootPath, 'sources', created.slug, 'guide.md'), o.guide)
  }
  log(`${exists ? 'Replaced' : 'Added'} the source ${o.name} in ${workspace.name}${o.mcpUrl ? ` (${o.mcpUrl})` : ` (runs ${o.command})`}`)
  if (created.slug !== o.slug) log(`Note: Smith named it ${created.slug}, not ${o.slug}`)
}

async function showStatus(client: CliRpcClient, log: (line: string) => void): Promise<void> {
  const connections = (await client.invoke('LLM_Connection:list')) as Array<{ slug: string; name: string; baseUrl?: string; models?: Array<string | { id: string }> }>
  const workspaces = (await client.invoke('workspaces:get')) as WorkspaceInfo[]
  log(`Model connections: ${connections.length ? '' : 'none'}`)
  for (const c of connections) {
    const models = (c.models ?? []).map(m => (typeof m === 'string' ? m : m.id)).join(', ')
    log(`  ${c.name} (${c.slug})${c.baseUrl ? `, ${c.baseUrl}` : ''}${models ? `: ${models}` : ''}`)
  }
  log(`Workspaces: ${workspaces.length ? '' : 'none'}`)
  for (const w of workspaces) {
    const sources = (await client.invoke('sources:get', w.id)) as Array<{ config?: { slug: string; name: string; enabled?: boolean } }>
    const names = sources.map(s => s.config ? `${s.config.name}${s.config.enabled === false ? ' (off)' : ''}` : '?')
    log(`  ${w.name}: ${names.length ? names.join(', ') : 'no sources'}`)
  }
}

// ---------------------------------------------------------------------------
// Entry
// ---------------------------------------------------------------------------

export async function runSetup(
  words: string[],
  opts: { url?: string; token?: string; workspace?: string; timeout: number; serverEntry?: string },
  log: (line: string) => void = line => process.stdout.write(`${line}\n`),
): Promise<void> {
  const options = parseSetupArgs(words)
  const target = await openTarget(opts)
  try {
    log(`Using ${target.where}`)
    switch (options.kind) {
      case 'models':
        return await applyModels(target.client, options, log)
      case 'source':
        return await applySource(target.client, options, await pickWorkspace(target.client, opts.workspace, log), log)
      case 'status':
        return await showStatus(target.client, log)
    }
  } finally {
    await target.close()
  }
}
