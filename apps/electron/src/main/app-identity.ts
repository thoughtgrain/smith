/**
 * App name and icon (Settings → Appearance), main-process side.
 *
 * Three layers, from instant to next launch:
 *   1. Live, in this process: UI text (i18n post-processor in every window), window titles,
 *      the app menu, dialogs and the Dock icon.
 *   2. The installed bundle (macOS): Info.plist name and the .icns, written by
 *      resources/app-icons/apply-app-identity.sh, which also re-signs ad-hoc. The menu bar,
 *      Cmd-Tab, Finder and Notifications read these, so they follow after a relaunch.
 *   3. After a reinstall: mac-setup runs the same script, and this module re-checks the bundle
 *      at every launch, so a fresh build picks the choice back up.
 *
 * The built name stays in charge of everything that identifies the app to the system:
 * `app.setName` (userData path), the bundle ID, ~/.smith and the executable name.
 */

import { app, BrowserWindow, dialog, ipcMain, nativeImage } from 'electron'
import { execFile } from 'child_process'
import { existsSync, mkdirSync, statSync, writeFileSync } from 'fs'
import { dirname, join, resolve } from 'path'
import { getAppIdentity, setAppIdentity } from '@craft-agent/shared/config'
import { CONFIG_DIR } from '@craft-agent/shared/config/paths'
import {
  BUILT_APP_NAME,
  BUNDLED_APP_ICONS,
  DEFAULT_APP_ICON,
  isAppIconChoice,
  type AppIconChoice,
  type AppIdentity,
} from '@craft-agent/shared/config/app-identity'
import { setDisplayAppName } from '@craft-agent/shared/i18n'
import { getBundledAssetsDir } from '@craft-agent/shared/utils'
import {
  APP_IDENTITY_CHANNELS,
  CUSTOM_ICON_MIN_SIZE,
  type AppIconOption,
  type AppIdentityState,
  type AppIdentityUpdate,
  type BundleIdentityState,
  type ChooseIconResult,
} from '../shared/app-identity'
import { mainLog } from './logger'
import { replaceBadgeIcon } from './notifications'

export interface AppIdentityDeps {
  appWindows: () => BrowserWindow[]
  /** Re-run the window-title policy (window-manager). */
  refreshWindowTitles: () => void
  /** Rebuild the native menu so its labels pick up the name. */
  rebuildMenu: () => Promise<void>
}

const CUSTOM_ICON_PATH = join(CONFIG_DIR, 'branding', 'custom-icon.png')
const CUSTOM_ICON_MAX_SIZE = 1024
const SCRIPT_TIMEOUT_MS = 120_000

let bundleState: BundleIdentityState = 'current'
let bundleError: string | undefined
/** The choice the bundle held when this process launched, once known. */
let launchedWith: string | null = null
/** Bundle writes run one at a time, newest choice last. */
let bundleQueue: Promise<void> = Promise.resolve()
const previewCache = new Map<string, string>()

function identityKey(identity: AppIdentity): string {
  return `${identity.appName}\u0000${identity.appIcon}`
}

function iconsDir(): string | undefined {
  return getBundledAssetsDir('app-icons')
}

/** The PNG for a choice, or undefined when it isn't on disk (a custom icon that was removed). */
export function appIconPngPath(choice: AppIconChoice): string | undefined {
  if (choice === 'custom') return existsSync(CUSTOM_ICON_PATH) ? CUSTOM_ICON_PATH : undefined
  const dir = iconsDir()
  const path = dir ? join(dir, `${choice}.png`) : undefined
  return path && existsSync(path) ? path : undefined
}

/** Call once at startup, before the first menu or window, so UI text uses the chosen name from the first paint. */
export function initAppIdentityName(): void {
  setDisplayAppName(getAppIdentity().appName)
}

/**
 * The Dock icon for the chosen icon, or undefined for the built one. Needs the bundled
 * assets root (setBundledAssetsRoot), so call it after that, not at module load.
 */
export function chosenDockIconPath(): string | undefined {
  const { appIcon } = getAppIdentity()
  return appIcon === DEFAULT_APP_ICON ? undefined : appIconPngPath(appIcon)
}

/** The installed .app around this process, when there is one. */
function installedBundlePath(): string | undefined {
  if (process.platform !== 'darwin' || !app.isPackaged) return undefined
  // <bundle>.app/Contents/MacOS/<executable>
  const bundle = resolve(dirname(app.getPath('exe')), '..', '..')
  return bundle.endsWith('.app') ? bundle : undefined
}

function previewFor(choice: AppIconChoice): string | undefined {
  const path = appIconPngPath(choice)
  if (!path) return undefined
  // The custom icon can change under the same path, so its cache key carries the file's size+time.
  const key = choice === 'custom' ? `${path}:${safeStamp(path)}` : path
  const cached = previewCache.get(key)
  if (cached) return cached
  const image = nativeImage.createFromPath(path)
  if (image.isEmpty()) return undefined
  const url = image.resize({ width: 128, height: 128, quality: 'best' }).toDataURL()
  previewCache.set(key, url)
  return url
}

function safeStamp(path: string): string {
  try {
    const { size, mtimeMs } = statSync(path)
    return `${size}:${mtimeMs}`
  } catch {
    return '0'
  }
}

function buildState(identity: AppIdentity = getAppIdentity()): AppIdentityState {
  const choices: AppIconChoice[] = [...BUNDLED_APP_ICONS]
  if (existsSync(CUSTOM_ICON_PATH)) choices.push('custom')
  const icons: AppIconOption[] = []
  for (const id of choices) {
    const previewUrl = previewFor(id)
    if (previewUrl) icons.push({ id, previewUrl })
  }
  return {
    appName: identity.appName,
    builtName: BUILT_APP_NAME,
    appIcon: identity.appIcon,
    icons,
    bundleState,
    ...(bundleError ? { bundleError } : {}),
  }
}

function broadcast(deps: AppIdentityDeps): void {
  const state = buildState()
  for (const window of deps.appWindows()) {
    if (!window.isDestroyed()) window.webContents.send(APP_IDENTITY_CHANNELS.changed, state)
  }
}

/** Layer 1: everything this process can change without a relaunch. */
async function applyLive(identity: AppIdentity, deps: AppIdentityDeps): Promise<void> {
  setDisplayAppName(identity.appName)
  deps.refreshWindowTitles()
  try {
    await deps.rebuildMenu()
  } catch (error) {
    mainLog.warn('[app-identity] menu rebuild failed', error)
  }
  if (process.platform === 'darwin' && app.dock) {
    const png = appIconPngPath(identity.appIcon) ?? appIconPngPath(DEFAULT_APP_ICON)
    // replaceBadgeIcon sets the Dock icon and redraws any badge on top of it.
    if (png) replaceBadgeIcon(png)
  }
}

interface ScriptOutcome {
  state: BundleIdentityState
  changed: boolean
  error?: string
}

function runApplyScript(bundle: string, identity: AppIdentity): Promise<ScriptOutcome> {
  const dir = iconsDir()
  const script = dir ? join(dir, 'apply-app-identity.sh') : undefined
  if (!script || !existsSync(script)) {
    return Promise.resolve({ state: 'failed', changed: false, error: 'apply-app-identity.sh is missing from the app' })
  }
  const args = [script, '--bundle', bundle, '--name', identity.appName]
  if (identity.appIcon === DEFAULT_APP_ICON) {
    args.push('--built-icon')
  } else {
    const png = appIconPngPath(identity.appIcon)
    if (png) args.push('--icon', png)
    else args.push('--built-icon')
  }
  return new Promise((done) => {
    execFile('/bin/bash', args, { timeout: SCRIPT_TIMEOUT_MS }, (error, stdout, stderr) => {
      const message = String(stderr || '').trim() || undefined
      if (!error) {
        done({ state: 'current', changed: String(stdout).trim() === 'changed' })
        return
      }
      const code = typeof (error as { code?: unknown }).code === 'number' ? (error as { code: number }).code : -1
      if (code === 3) done({ state: 'signed', changed: false })
      else if (code === 4) done({ state: 'read-only', changed: false })
      else done({ state: 'failed', changed: false, error: message ?? error.message })
    })
  })
}

/**
 * Layer 2: bring the installed bundle in line with the current choice. Queued, so rapid
 * changes write in order and the last choice wins. Never throws.
 */
function syncBundle(deps: AppIdentityDeps): Promise<void> {
  const run = async () => {
    if (process.platform !== 'darwin') {
      bundleState = 'unsupported'
      return
    }
    const bundle = installedBundlePath()
    if (!bundle) {
      bundleState = 'dev'
      return
    }
    const identity = getAppIdentity()
    const key = identityKey(identity)
    bundleState = 'writing'
    bundleError = undefined
    broadcast(deps)
    const outcome = await runApplyScript(bundle, identity)
    if (outcome.state === 'current') {
      // An unchanged bundle at the first check is what this process launched with.
      if (launchedWith === null && !outcome.changed) launchedWith = key
      bundleState = launchedWith === key ? 'current' : 'relaunch'
    } else {
      bundleState = outcome.state
      bundleError = outcome.error
      if (outcome.state === 'failed') mainLog.warn('[app-identity] bundle update failed', outcome.error)
    }
    if (outcome.changed) mainLog.info('[app-identity] bundle updated', { name: identity.appName, icon: identity.appIcon })
  }
  bundleQueue = bundleQueue.then(run).catch((error) => {
    bundleState = 'failed'
    bundleError = error instanceof Error ? error.message : String(error)
  }).then(() => broadcast(deps))
  return bundleQueue
}

async function applyUpdate(update: AppIdentityUpdate, deps: AppIdentityDeps): Promise<AppIdentityState> {
  const current = getAppIdentity()
  const appIcon = update.appIcon !== undefined && isAppIconChoice(update.appIcon) ? update.appIcon : current.appIcon
  const appName = typeof update.appName === 'string' ? update.appName : current.appName
  const next = setAppIdentity({ appName, appIcon })
  await applyLive(next, deps)
  void syncBundle(deps)
  return buildState(next)
}

function chooseCustomIcon(parent: BrowserWindow | null, deps: AppIdentityDeps): Promise<ChooseIconResult> {
  const options: Electron.OpenDialogOptions = {
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg'] }],
  }
  const picked = parent ? dialog.showOpenDialog(parent, options) : dialog.showOpenDialog(options)
  return picked.then(async ({ canceled, filePaths }): Promise<ChooseIconResult> => {
    if (canceled || !filePaths[0]) return { ok: false, reason: 'cancelled' }
    let image = nativeImage.createFromPath(filePaths[0])
    if (image.isEmpty()) return { ok: false, reason: 'unreadable' }
    const { width, height } = image.getSize()
    const side = Math.min(width, height)
    if (side < CUSTOM_ICON_MIN_SIZE) return { ok: false, reason: 'too-small' }
    // Square from the middle, then no larger than the biggest size macOS icons use.
    if (width !== height) {
      image = image.crop({ x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), width: side, height: side })
    }
    if (side > CUSTOM_ICON_MAX_SIZE) {
      image = image.resize({ width: CUSTOM_ICON_MAX_SIZE, height: CUSTOM_ICON_MAX_SIZE, quality: 'best' })
    }
    mkdirSync(dirname(CUSTOM_ICON_PATH), { recursive: true })
    writeFileSync(CUSTOM_ICON_PATH, image.toPNG())
    const state = await applyUpdate({ appIcon: 'custom' }, deps)
    return { ok: true, state }
  })
}

/** IPC for the Appearance page, plus the launch-time bundle check. Call once, after app ready. */
export function registerAppIdentity(deps: AppIdentityDeps): void {
  ipcMain.handle(APP_IDENTITY_CHANNELS.get, () => buildState())
  ipcMain.handle(APP_IDENTITY_CHANNELS.set, (_event, update: unknown) => {
    const safe: AppIdentityUpdate = {}
    if (update && typeof update === 'object') {
      const { appName, appIcon } = update as Record<string, unknown>
      if (typeof appName === 'string') safe.appName = appName
      if (isAppIconChoice(appIcon)) safe.appIcon = appIcon
    }
    return applyUpdate(safe, deps)
  })
  ipcMain.handle(APP_IDENTITY_CHANNELS.chooseIcon, (event) =>
    chooseCustomIcon(BrowserWindow.fromWebContents(event.sender), deps),
  )
  // Layer 3: a reinstall puts the built name and icon back; this puts the choice back.
  void syncBundle(deps)
}
