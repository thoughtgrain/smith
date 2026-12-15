import { readdir, readFile, stat } from 'fs/promises'
import { join } from 'path'
import { RPC_CHANNELS } from '@smith/shared/protocol'
import { getHomeCurrentPicture, getHomeSettings, setHomeCurrentPicture, setHomeSettings, type HomeSettingsPatch } from '@smith/shared/config/smith-home'
import {
  UNSPLASH_PHOTOS,
  isHomeImageName,
  pickHomePicture,
  type HomeBackground,
  type HomeBackgroundSettings,
  type HomeFolderSummary,
} from '@smith/shared/home/types'
import { decodeHeicToJpeg, isHeicExtension } from '@smith/server-core/services'
import { validateFilePath } from '@smith/server-core/handlers'
import type { RpcServer } from '@smith/server-core/transport'
import type { HandlerDeps } from '../handler-deps'

/**
 * Home, the welcome screen (home/types.ts): its settings, and the background picture.
 *
 * A folder's pictures never leave this machine: the server picks one, scales it to screen size and
 * hands it to the window as a data URL. Unsplash only gets a photo id here; the window loads it.
 */
export const HANDLED_CHANNELS = [
  RPC_CHANNELS.home.GET,
  RPC_CHANNELS.home.SET,
  RPC_CHANNELS.home.BACKGROUND,
  RPC_CHANNELS.home.FOLDER,
] as const

/** Largest picture file read (bigger ones are skipped rather than loaded whole). */
const MAX_PICTURE_BYTES = 60 * 1024 * 1024
/** Long edge of the picture sent to the window. */
const SCREEN_EDGE = 2560
const PREVIEW_EDGE = 240
const PREVIEW_COUNT = 6

function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

type FolderListing = { ok: true; folder: string; names: string[] } | { ok: false; problem: 'missing' | 'unreadable' }

/** The folder's pictures by name, sorted. The folder has to be inside the home folder. */
async function listPictures(folder: string): Promise<FolderListing> {
  let safe: string
  try {
    safe = await validateFilePath(folder)
  } catch {
    return { ok: false, problem: 'unreadable' }
  }
  try {
    const entries = await readdir(safe, { withFileTypes: true })
    const names = entries.filter((e) => e.isFile() && isHomeImageName(e.name)).map((e) => e.name).sort()
    return { ok: true, folder: safe, names }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code
    return { ok: false, problem: code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'unreadable' }
  }
}

async function scaledPicture(deps: HandlerDeps, path: string, edge: number, quality: number): Promise<string | null> {
  const info = await stat(path)
  if (!info.isFile() || info.size > MAX_PICTURE_BYTES) return null
  let input: Buffer = await readFile(path)
  if (isHeicExtension(path)) input = await decodeHeicToJpeg(input)
  const out = await deps.platform.imageProcessor.process(input, {
    resize: { width: edge, height: edge },
    fit: 'inside',
    format: 'jpeg',
    quality,
  })
  return `data:image/jpeg;base64,${out.toString('base64')}`
}

function sanitizePatch(patch: unknown): HomeSettingsPatch {
  const out: HomeSettingsPatch = {}
  if (!patch || typeof patch !== 'object') return out
  const p = patch as { openOnLaunch?: unknown; dailyQuestion?: unknown; accentFromPicture?: unknown; background?: Record<string, unknown> }
  if (typeof p.openOnLaunch === 'boolean') out.openOnLaunch = p.openOnLaunch
  if (typeof p.dailyQuestion === 'boolean') out.dailyQuestion = p.dailyQuestion
  if (typeof p.accentFromPicture === 'boolean') out.accentFromPicture = p.accentFromPicture
  const bg = p.background
  if (bg && typeof bg === 'object') {
    const b: Partial<HomeBackgroundSettings> = {}
    if (bg.source === 'folder' || bg.source === 'unsplash' || bg.source === 'none') b.source = bg.source
    if (bg.change === 'open' || bg.change === 'daily' || bg.change === 'manual') b.change = bg.change
    if (typeof bg.dim === 'number' && Number.isFinite(bg.dim)) b.dim = bg.dim
    if (bg.folder === null || (typeof bg.folder === 'string' && bg.folder.length <= 4096)) b.folder = bg.folder as string | null
    out.background = b
  }
  return out
}

export function registerHomeHandlers(server: RpcServer, deps: HandlerDeps): void {
  server.handle(RPC_CHANNELS.home.GET, async () => getHomeSettings())

  server.handle(RPC_CHANNELS.home.SET, async (_ctx, patch: unknown) => {
    const safe = sanitizePatch(patch)
    if (typeof safe.background?.folder === 'string') {
      // Only a folder inside the home folder (the same rule as every file read here)
      safe.background.folder = await validateFilePath(safe.background.folder)
    }
    const next = setHomeSettings(safe)
    if (!next) throw new Error('Could not save the Home settings: config.json could not be loaded')
    return next
  })

  server.handle(RPC_CHANNELS.home.BACKGROUND, async (_ctx, opts?: { next?: boolean; stay?: boolean }): Promise<HomeBackground> => {
    const { background } = getHomeSettings()
    const next = opts?.next === true
    const stay = !next && opts?.stay === true
    const current = getHomeCurrentPicture()

    if (background.source === 'none') return { source: 'none' }

    if (background.source === 'unsplash') {
      const keys = UNSPLASH_PHOTOS.map((id) => `unsplash:${id}`)
      const key = pickHomePicture(keys, { change: background.change, current, today: today(), next, stay })!
      if (key !== current?.key || (!stay && current.pickedOn !== today())) setHomeCurrentPicture({ key, pickedOn: today() })
      return { source: 'unsplash', photoId: key.slice('unsplash:'.length) }
    }

    if (!background.folder) return { source: 'folder', problem: 'no-folder' }
    const listing = await listPictures(background.folder)
    if (!listing.ok) return { source: 'folder', problem: listing.problem }
    if (listing.names.length === 0) return { source: 'folder', problem: 'empty' }

    // Try up to three pictures: a file that can't be read is skipped, not shown as an error.
    let names = listing.names
    for (let attempt = 0; attempt < 3 && names.length > 0; attempt++) {
      const name = pickHomePicture(names, { change: background.change, current, today: today(), next: next || attempt > 0, stay: stay && attempt === 0 })!
      try {
        const dataUrl = await scaledPicture(deps, join(listing.folder, name), SCREEN_EDGE, 82)
        if (dataUrl) {
          if (name !== current?.key || (!stay && current.pickedOn !== today())) setHomeCurrentPicture({ key: name, pickedOn: today() })
          return { source: 'folder', dataUrl, name, count: listing.names.length }
        }
      } catch (error) {
        deps.platform.logger.warn('home: could not read picture', name, error instanceof Error ? error.message : error)
      }
      names = names.filter((n) => n !== name)
    }
    return { source: 'folder', problem: 'unreadable' }
  })

  server.handle(RPC_CHANNELS.home.FOLDER, async (): Promise<HomeFolderSummary | null> => {
    const { background } = getHomeSettings()
    if (!background.folder) return null
    const listing = await listPictures(background.folder)
    if (!listing.ok) return { folder: background.folder, count: 0, previews: [], problem: listing.problem }
    if (listing.names.length === 0) return { folder: listing.folder, count: 0, previews: [], problem: 'empty' }
    const previews: HomeFolderSummary['previews'] = []
    for (const name of listing.names.slice(0, PREVIEW_COUNT)) {
      try {
        const dataUrl = await scaledPicture(deps, join(listing.folder, name), PREVIEW_EDGE, 70)
        if (dataUrl) previews.push({ name, dataUrl })
      } catch {
        // a picture that can't be read just has no preview
      }
    }
    return { folder: listing.folder, count: listing.names.length, previews }
  })
}
