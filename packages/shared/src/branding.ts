/**
 * Centralized branding assets for Smith
 * Used by OAuth callback pages
 */

export const CRAFT_LOGO = [
  ' ████████ ███    ███ ████ ██████████ ███   ███',
  '████      ████  ████ ████    ████    ███   ███',
  ' ███████  ██████████ ████    ████    █████████',
  '      ███ ███ ██ ███ ████    ████    ███   ███',
  '████████  ███    ███ ████    ████    ███   ███',
] as const;

/** Logo as a single string for HTML templates */
export const CRAFT_LOGO_HTML = CRAFT_LOGO.map((line) => line.trimEnd()).join('\n');

/** Session viewer base URL (upstream's; Smith doesn't share sessions, see SESSION_SHARING_ENABLED) */
export const VIEWER_URL = 'https://thecraftagents.com';

/** Smith has no session viewer of its own, so sharing a session is turned off. */
export const SESSION_SHARING_ENABLED = false;

/** Smith has no update feed (auto-update.ts never checks), so the app shows no update controls. */
export const APP_UPDATES_ENABLED = false;

/** What's New shows upstream's release notes, which describe Craft Agents rather than Smith, so it's hidden. */
export const WHATS_NEW_ENABLED = false;
