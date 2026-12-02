/**
 * App name and icon (Settings → Appearance): the contract between the main process
 * (`main/app-identity.ts`), the preload (`window.electronAPI.appIdentity`) and the
 * Appearance page. Direct IPC only: a per-device choice that never reaches a server.
 */

import type { AppIconChoice, BundledAppIcon } from '@craft-agent/shared/config/app-identity'

export type { AppIconChoice, BundledAppIcon }

/**
 * Where the installed app stands relative to the choice (macOS only; other platforms
 * report 'unsupported'). The menu bar, Cmd-Tab and Notifications read the bundle, so they
 * follow a change only after the bundle is written and the app relaunches.
 *
 * - 'current'      the bundle matches the choice, nothing to do
 * - 'relaunch'     the bundle was written; a relaunch shows it everywhere
 * - 'writing'      the bundle is being written now
 * - 'dev'          running from a checkout, not an installed app: nothing to write
 * - 'signed'       a Developer ID–signed release: left alone, since re-signing would break it
 * - 'read-only'    the app's folder isn't writable by this account
 * - 'failed'       a step failed; `bundleError` says which
 * - 'unsupported'  not macOS
 */
export type BundleIdentityState =
  | 'current'
  | 'relaunch'
  | 'writing'
  | 'dev'
  | 'signed'
  | 'read-only'
  | 'failed'
  | 'unsupported'

export interface AppIconOption {
  id: AppIconChoice
  /** A data: URL the picker can show without file access. */
  previewUrl: string
}

export interface AppIdentityState {
  /** The name shown in place of the built one. */
  appName: string
  /** The name the app was built with ("Smith"). */
  builtName: string
  appIcon: AppIconChoice
  /** Bundled choices, plus 'custom' when a custom icon has been chosen before. */
  icons: AppIconOption[]
  bundleState: BundleIdentityState
  bundleError?: string
}

export interface AppIdentityUpdate {
  appName?: string
  appIcon?: AppIconChoice
}

/** Result of picking a custom icon: the new state, or why the file was refused. */
export type ChooseIconResult =
  | { ok: true; state: AppIdentityState }
  | { ok: false; reason: 'cancelled' | 'unreadable' | 'too-small' }

export interface AppIdentityApi {
  /**
   * The display name when this window opened, read from a launch argument, so the first
   * paint already uses it (no flash of the built name). Later changes arrive via onChanged.
   */
  initialAppName?: string
  get(): Promise<AppIdentityState>
  set(update: AppIdentityUpdate): Promise<AppIdentityState>
  /** Opens a file dialog for a PNG or JPEG, at least 256 px; it becomes the 'custom' icon. */
  chooseIcon(): Promise<ChooseIconResult>
  /** Fires in every window after a change, including changes made in another window. */
  onChanged(callback: (state: AppIdentityState) => void): () => void
}

export const APP_IDENTITY_CHANNELS = {
  get: 'appIdentity:get',
  set: 'appIdentity:set',
  chooseIcon: 'appIdentity:chooseIcon',
  changed: 'appIdentity:changed',
} as const

/** Launch argument carrying the display name into a new window's preload. */
export const APP_NAME_ARG = '--smith-app-name='

/** Smallest custom icon accepted, in pixels on the short side. */
export const CUSTOM_ICON_MIN_SIZE = 256
