/**
 * Home's settings (Settings › Home) in config.json under `home`, so the server that reads the
 * picture folder and the renderer agree. Node-only; the shapes and rules are in home/types.ts.
 */

import { loadStoredConfig, saveConfig } from './storage.ts';
import {
  normalizeHomeSettings,
  type HomeBackgroundSettings,
  type HomeSettings,
  type StoredHomeSettings,
} from '../home/types.ts';

function stored(): StoredHomeSettings {
  try {
    return loadStoredConfig()?.home ?? {};
  } catch {
    return {};
  }
}

export function getHomeSettings(): HomeSettings {
  return normalizeHomeSettings(stored());
}

export interface HomeSettingsPatch {
  openOnLaunch?: boolean;
  dailyQuestion?: boolean;
  accentFromPicture?: boolean;
  background?: Partial<HomeBackgroundSettings>;
}

/** Saves a change; returns the new settings, or null when config.json couldn't be loaded. */
export function setHomeSettings(patch: HomeSettingsPatch): HomeSettings | null {
  const config = loadStoredConfig();
  if (!config) return null;
  const prev = config.home ?? {};
  const next: StoredHomeSettings = {
    ...prev,
    ...(typeof patch.openOnLaunch === 'boolean' ? { openOnLaunch: patch.openOnLaunch } : {}),
    ...(typeof patch.dailyQuestion === 'boolean' ? { dailyQuestion: patch.dailyQuestion } : {}),
    ...(typeof patch.accentFromPicture === 'boolean' ? { accentFromPicture: patch.accentFromPicture } : {}),
    background: { ...(prev.background ?? {}), ...(patch.background ?? {}) },
  };
  // A new source or folder starts fresh, so the next Home shows a picture from it.
  if (patch.background?.source !== undefined || patch.background?.folder !== undefined) delete next.current;
  config.home = { ...next, ...normalizedStored(next) };
  saveConfig(config);
  return normalizeHomeSettings(config.home);
}

function normalizedStored(s: StoredHomeSettings): StoredHomeSettings {
  const n = normalizeHomeSettings(s);
  return { openOnLaunch: n.openOnLaunch, dailyQuestion: n.dailyQuestion, accentFromPicture: n.accentFromPicture, background: n.background };
}

/** Remembers the picture showing now (the server calls this after picking one). */
export function setHomeCurrentPicture(current: { key: string; pickedOn: string } | null): void {
  const config = loadStoredConfig();
  if (!config) return;
  const home: StoredHomeSettings = { ...(config.home ?? {}) };
  if (current) home.current = current;
  else delete home.current;
  config.home = home;
  saveConfig(config);
}

export function getHomeCurrentPicture(): { key: string; pickedOn: string } | null {
  const c = stored().current;
  return c && typeof c.key === 'string' && typeof c.pickedOn === 'string' ? c : null;
}
