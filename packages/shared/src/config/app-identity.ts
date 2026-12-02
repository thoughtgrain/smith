/**
 * App identity: the name and icon the person picked in Settings → Appearance.
 *
 * The build still says "Smith" (bundle name, userData path, ~/.smith, bundle ID).
 * The chosen name replaces it at display time: in translated UI text (an i18next
 * post-processor), window titles, dialogs and the agent's system prompt. On macOS
 * the main process can also write it into the installed bundle's Info.plist so the
 * menu bar, Cmd-Tab and Notifications follow after a relaunch.
 *
 * Pure and renderer-safe: no fs, no Electron. Persistence lives in
 * `config/preferences.ts` (`appIdentity`), the side effects in the Electron main
 * process (`apps/electron/src/main/app-identity.ts`).
 */

/** The name the app is built with. Never changes at runtime. */
export const BUILT_APP_NAME = 'Smith';

/** Longest name accepted. The macOS menu bar truncates long names anyway. */
export const APP_NAME_MAX_LENGTH = 40;

/** Bundled icon choices, generated from resources/icon.svg (scripts/generate-app-icons.sh). */
export const BUNDLED_APP_ICONS = ['forge', 'ember', 'tide', 'moss', 'paper'] as const;
export type BundledAppIcon = (typeof BUNDLED_APP_ICONS)[number];

/** 'custom' is a PNG the person chose, copied to ~/.smith/branding/custom-icon.png. */
export type AppIconChoice = BundledAppIcon | 'custom';

export const DEFAULT_APP_ICON: BundledAppIcon = 'forge';

/** What preferences.json stores. Both fields optional: unset means the built defaults. */
export interface StoredAppIdentity {
  appName?: string;
  appIcon?: AppIconChoice;
}

/** What the UI and main process work with: always complete. */
export interface AppIdentity {
  /** The name shown in place of "Smith". */
  appName: string;
  appIcon: AppIconChoice;
  /** True when the name differs from the built one. */
  renamed: boolean;
}

export function isAppIconChoice(value: unknown): value is AppIconChoice {
  return value === 'custom' || (BUNDLED_APP_ICONS as readonly unknown[]).includes(value);
}

/**
 * Clean a name typed by the person. Returns the built name for anything empty.
 *
 * Dropped: control characters (they'd break the plist and window titles), `/` and `:`
 * (macOS treats both as path separators in bundle names), and runs of whitespace.
 */
export function normalizeAppName(raw: unknown): string {
  if (typeof raw !== 'string') return BUILT_APP_NAME;
  const cleaned = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
    .replace(/[/:]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return BUILT_APP_NAME;
  // Cut by code points so an emoji or accented letter is never split in half.
  return Array.from(cleaned).slice(0, APP_NAME_MAX_LENGTH).join('').trim();
}

/** Fill in defaults and validate what came off disk. */
export function resolveAppIdentity(stored: StoredAppIdentity | undefined | null): AppIdentity {
  const appName = normalizeAppName(stored?.appName);
  const appIcon = isAppIconChoice(stored?.appIcon) ? stored.appIcon : DEFAULT_APP_ICON;
  return { appName, appIcon, renamed: appName !== BUILT_APP_NAME };
}

const BUILT_NAME_PATTERN = new RegExp(`\\b${BUILT_APP_NAME}\\b`, 'g');

/**
 * Swap the built name for the chosen one in a piece of text.
 *
 * Whole words only, so "Smithson" or "blacksmith" stay put. A function replacer keeps
 * `$&`-style sequences in the chosen name literal.
 */
export function brandText(text: string, appName: string): string {
  if (!text || appName === BUILT_APP_NAME) return text;
  return text.replace(BUILT_NAME_PATTERN, () => appName);
}
