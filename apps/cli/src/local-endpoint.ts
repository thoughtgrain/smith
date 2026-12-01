/**
 * Finding the Smith app on this Mac. While Smith runs it writes its loopback address and token to
 * ~/.smith/local-server.json (0600, local-server-discovery.ts), so local tools connect without
 * server mode and nothing goes over the network. --url/--token or $CRAFT_SERVER_URL/$CRAFT_SERVER_TOKEN
 * override it, for a headless server. Used by `smith` (the terminal app) and `smith-cli setup`.
 */

import { readFileSync } from 'fs'
import { join } from 'path'
import { CONFIG_DIR } from '@craft-agent/shared/config/paths'

export interface Endpoint {
  url: string
  token?: string
  /** Where it came from, for messages */
  source: 'flags' | 'environment' | 'smith'
}

export class NotRunningError extends Error {}

export function findEndpoint(opts: { url?: string; token?: string; configDir?: string; env?: NodeJS.ProcessEnv }): Endpoint {
  const env = opts.env ?? process.env
  if (opts.url) return { url: opts.url, token: opts.token, source: 'flags' }
  if (env.CRAFT_SERVER_URL) return { url: env.CRAFT_SERVER_URL, token: env.CRAFT_SERVER_TOKEN, source: 'environment' }

  const path = join(opts.configDir ?? CONFIG_DIR, 'local-server.json')
  let info: { url?: string; token?: string; pid?: number }
  try {
    info = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    throw new NotRunningError('Smith isn\'t running. Open Smith, then try again.')
  }
  if (!info.url || !info.token) throw new NotRunningError(`${path} is incomplete. Quit and reopen Smith.`)
  if (typeof info.pid === 'number' && !alive(info.pid)) {
    throw new NotRunningError('Smith isn\'t running (it seems to have quit without tidying up). Open Smith, then try again.')
  }
  if (!/^wss?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(info.url)) {
    throw new NotRunningError(`${path} points somewhere other than this Mac (${info.url}); not connecting.`)
  }
  return { url: info.url, token: info.token, source: 'smith' }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    // EPERM means it exists but isn't ours, which still counts as running
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}
