/**
 * Lets local clients on this Mac (the `craft` terminal app) find the running Craft without
 * server mode. Craft always runs its RPC server; without server mode it binds 127.0.0.1 on a
 * random port with a random token, which no other program could know. This writes both to
 * ~/.craft-agent/local-server.json, readable only by me (0600), and removes it when Craft quits.
 *
 * The address written is always the loopback one, even in server mode, so a local client never
 * talks to Craft over the network.
 */

import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { CONFIG_DIR } from '@craft-agent/shared/config/paths'

export const LOCAL_SERVER_FILE = 'local-server.json'

export interface LocalServerInfo {
  url: string
  token: string
  pid: number
  version: string
  /** ws or wss, matching how the server was started */
  tls: boolean
}

export function localServerPath(configDir = CONFIG_DIR): string {
  return join(configDir, LOCAL_SERVER_FILE)
}

export function writeLocalServerInfo(
  info: { port: number; token: string; version: string; tls: boolean },
  configDir = CONFIG_DIR,
): void {
  const record: LocalServerInfo = {
    url: `${info.tls ? 'wss' : 'ws'}://127.0.0.1:${info.port}`,
    token: info.token,
    pid: process.pid,
    version: info.version,
    tls: info.tls,
  }
  mkdirSync(configDir, { recursive: true })
  const path = localServerPath(configDir)
  const tmp = `${path}.${process.pid}.tmp`
  // Created 0600 and renamed into place, so the token is never readable by anyone else, even briefly
  writeFileSync(tmp, JSON.stringify(record, null, 2) + '\n', { mode: 0o600 })
  chmodSync(tmp, 0o600)
  renameSync(tmp, path)
}

/** Removes the file, but only if it's still ours (a second Craft may have replaced it). */
export function removeLocalServerInfo(configDir = CONFIG_DIR): void {
  const path = localServerPath(configDir)
  try {
    const current = JSON.parse(readFileSync(path, 'utf8')) as Partial<LocalServerInfo>
    if (current.pid !== process.pid) return
  } catch {
    return
  }
  rmSync(path, { force: true })
}
