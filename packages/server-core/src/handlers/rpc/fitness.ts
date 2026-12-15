import { readdir, readFile, stat } from 'fs/promises'
import { homedir } from 'os'
import { join } from 'path'
import { RPC_CHANNELS } from '@smith/shared/protocol'
import { loadStoredConfig, saveConfig } from '@smith/shared/config'
import { FITNESS_DEFAULT_SUBPATH, mergeFitnessDays, parseFitnessFile, type FitnessData, type FitnessDay } from '@smith/shared/fitness/types'
import { validateFilePath } from '@smith/server-core/handlers'
import type { RpcServer } from '@smith/server-core/transport'
import type { HandlerDeps } from '../handler-deps'

/**
 * Fitness on Home (fitness/types.ts): reads the day files an iPhone Shortcut saves to iCloud
 * Drive. Only a folder inside the home folder, only its .json files, newest first, small files only.
 */
export const HANDLED_CHANNELS = [
  RPC_CHANNELS.fitness.GET,
  RPC_CHANNELS.fitness.SET_FOLDER,
] as const

/** Files read per load (a year of daily files, newest first by name) */
const MAX_FILES = 400
const MAX_FILE_BYTES = 512 * 1024

function storedFolder(): string | null {
  try {
    const f = loadStoredConfig()?.fitness?.folder
    return typeof f === 'string' && f.trim() ? f : null
  } catch {
    return null
  }
}

function defaultFolder(): string {
  return join(homedir(), FITNESS_DEFAULT_SUBPATH)
}

async function readFolder(folder: string): Promise<FitnessData> {
  let safe: string
  try {
    safe = await validateFilePath(folder)
  } catch {
    return { folder, days: [], problem: 'unreadable' }
  }
  let names: string[]
  try {
    names = (await readdir(safe)).filter(n => n.toLowerCase().endsWith('.json') && !n.startsWith('.'))
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code
    return { folder: safe, days: [], problem: code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'unreadable' }
  }
  if (names.length === 0) return { folder: safe, days: [], problem: 'empty' }
  const days: FitnessDay[] = []
  for (const name of names.sort().reverse().slice(0, MAX_FILES).reverse()) {
    try {
      const path = join(safe, name)
      const info = await stat(path)
      if (!info.isFile() || info.size > MAX_FILE_BYTES) continue
      days.push(...parseFitnessFile(await readFile(path, 'utf-8'), name))
    } catch {
      // a file iCloud hasn't downloaded yet, or one that isn't JSON: skipped
    }
  }
  const merged = mergeFitnessDays(days)
  return merged.length ? { folder: safe, days: merged } : { folder: safe, days: [], problem: 'empty' }
}

export function registerFitnessHandlers(server: RpcServer, _deps: HandlerDeps): void {
  server.handle(RPC_CHANNELS.fitness.GET, async (): Promise<FitnessData> => readFolder(storedFolder() ?? defaultFolder()))

  server.handle(RPC_CHANNELS.fitness.SET_FOLDER, async (_ctx, folder: unknown): Promise<FitnessData> => {
    const config = loadStoredConfig()
    if (!config) throw new Error('Could not save the Fitness folder: config.json could not be loaded')
    if (folder === null) {
      delete config.fitness
    } else {
      if (typeof folder !== 'string' || folder.length > 4096) throw new Error('A folder path is needed')
      config.fitness = { folder: await validateFilePath(folder) }
    }
    saveConfig(config)
    return readFolder(storedFolder() ?? defaultFolder())
  })
}
