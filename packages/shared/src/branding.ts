/**
 * Centralized branding assets for Smith
 * Used by OAuth callback pages
 */

export const SMITH_LOGO = [
  ' ████████ ███    ███ ████ ██████████ ███   ███',
  '████      ████  ████ ████    ████    ███   ███',
  ' ███████  ██████████ ████    ████    █████████',
  '      ███ ███ ██ ███ ████    ████    ███   ███',
  '████████  ███    ███ ████    ████    ███   ███',
] as const;

/** Logo as a single string for HTML templates */
export const SMITH_LOGO_HTML = SMITH_LOGO.map((line) => line.trimEnd()).join('\n');

/** Session viewer base URL (upstream's; Smith doesn't share sessions, see SESSION_SHARING_ENABLED) */
export const VIEWER_URL = 'https://thecraftagents.com';

/** Smith has no session viewer of its own, so sharing a session is turned off. */
export const SESSION_SHARING_ENABLED = false;

/** Smith has no update feed (auto-update.ts never checks), so the app shows no update controls. */
export const APP_UPDATES_ENABLED = false;
