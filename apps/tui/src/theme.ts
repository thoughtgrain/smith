/**
 * Light and dark palettes for the terminal.
 *
 * The terminal paints its own background, so these are only foreground colours, each checked to
 * reach WCAG AA (4.5:1) against the backgrounds that mode is used on (see theme.test.ts). The
 * accent is Craft's own (accent-text from the app's tokens), so the terminal reads as the same
 * product; everything else is warm neutrals, and status is never colour alone: every status
 * colour comes with a word.
 */

import { execFileSync } from 'child_process'

export type ThemeName = 'dark' | 'light'

export interface Theme {
  name: ThemeName
  text: string
  /** Secondary text: tool details, timestamps */
  muted: string
  /** Rules and borders only, never text */
  rule: string
  accent: string
  success: string
  warning: string
  danger: string
  info: string
  /** Inline code and code blocks */
  code: string
  diffAdd: string
  diffRemove: string
}

export const THEMES: Record<ThemeName, Theme> = {
  dark: {
    name: 'dark',
    text: '#ebe8e3',
    muted: '#a8a29a',
    rule: '#4a4641',
    accent: '#b29fff',
    success: '#7fd49b',
    warning: '#e8bd6c',
    danger: '#ff9184',
    info: '#8fb8f5',
    code: '#e3c9a0',
    diffAdd: '#7fd49b',
    diffRemove: '#ff9184',
  },
  light: {
    name: 'light',
    text: '#1c1b19',
    muted: '#5e5850',
    rule: '#c9c3ba',
    accent: '#6942c3',
    success: '#1d6b39',
    warning: '#7d5200',
    danger: '#b0271c',
    info: '#1d58ad',
    code: '#7a3e12',
    diffAdd: '#1d6b39',
    diffRemove: '#b0271c',
  },
}

/** Backgrounds each palette must stay readable on: common terminal themes for that mode. */
export const CHECKED_BACKGROUNDS: Record<ThemeName, string[]> = {
  dark: ['#000000', '#1c1c1e', '#1e1e1e', '#282a36', '#2b2b2b'],
  light: ['#ffffff', '#fafaf9', '#f5f5f5', '#eeeeee'],
}

/**
 * The theme to start in: an explicit choice wins (--theme or $CRAFT_TUI_THEME), then the
 * terminal's own hint ($COLORFGBG, set by many terminals), then macOS's appearance setting.
 */
export function detectTheme(explicit?: string, env: NodeJS.ProcessEnv = process.env): ThemeName {
  const pick = (v?: string) => (v === 'dark' || v === 'light' ? v : undefined)
  const chosen = pick(explicit) ?? pick(env.CRAFT_TUI_THEME)
  if (chosen) return chosen

  // COLORFGBG is "fg;bg" with ANSI colour numbers; a background of 7 or 15 is a light terminal
  const bg = env.COLORFGBG?.split(';').pop()
  if (bg !== undefined && /^\d+$/.test(bg)) return bg === '7' || bg === '15' ? 'light' : 'dark'

  if (process.platform === 'darwin') {
    try {
      const style = execFileSync('defaults', ['read', '-g', 'AppleInterfaceStyle'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      return style.trim() === 'Dark' ? 'dark' : 'light'
    } catch {
      // The key is missing when the Mac is in light mode
      return 'light'
    }
  }
  return 'dark'
}

// ---------------------------------------------------------------------------
// Contrast (for tests and for anyone adding a colour)
// ---------------------------------------------------------------------------

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  const channel = (c: number) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
}

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
