/**
 * App name and icon (Settings → Appearance): the pure rules in `config/app-identity.ts`,
 * the preferences round trip, the i18n post-processor and the system prompt.
 */
import { describe, it, expect } from 'bun:test';
import { mkdtempSync, rmSync, readFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { pathToFileURL } from 'url';
import {
  BUILT_APP_NAME,
  DEFAULT_APP_ICON,
  brandText,
  normalizeAppName,
  resolveAppIdentity,
} from '../app-identity.ts';

describe('normalizeAppName', () => {
  it('falls back to the built name for empty or non-string input', () => {
    expect(normalizeAppName('')).toBe(BUILT_APP_NAME);
    expect(normalizeAppName('   ')).toBe(BUILT_APP_NAME);
    expect(normalizeAppName(undefined)).toBe(BUILT_APP_NAME);
    expect(normalizeAppName(42)).toBe(BUILT_APP_NAME);
  });

  it('drops control characters and path separators, and folds whitespace', () => {
    expect(normalizeAppName('  For\u0007ge\n Works ')).toBe('Forge Works');
    expect(normalizeAppName('a/b:c')).toBe('abc');
  });

  it('caps the length without splitting a character', () => {
    const long = '🔥'.repeat(50);
    const out = normalizeAppName(long);
    expect(Array.from(out)).toHaveLength(40);
    expect(out).toBe('🔥'.repeat(40));
  });
});

describe('resolveAppIdentity', () => {
  it('fills in defaults and rejects unknown icons', () => {
    expect(resolveAppIdentity(undefined)).toEqual({ appName: BUILT_APP_NAME, appIcon: DEFAULT_APP_ICON, renamed: false });
    expect(resolveAppIdentity({ appName: 'Forge', appIcon: 'nope' as never })).toEqual({ appName: 'Forge', appIcon: DEFAULT_APP_ICON, renamed: true });
    expect(resolveAppIdentity({ appIcon: 'custom' }).appIcon).toBe('custom');
  });
});

describe('brandText', () => {
  it('replaces whole words only', () => {
    expect(brandText('Smith will restart. Blacksmith and Smithson stay.', 'Forge'))
      .toBe('Forge will restart. Blacksmith and Smithson stay.');
  });

  it('keeps replacement patterns in the chosen name literal', () => {
    expect(brandText('Hello Smith', '$& $1 $$')).toBe('Hello $& $1 $$');
  });

  it('leaves text alone under the built name and keeps lowercase paths', () => {
    expect(brandText('Smith at ~/.smith', BUILT_APP_NAME)).toBe('Smith at ~/.smith');
    expect(brandText('Smith at ~/.smith', 'Forge')).toBe('Forge at ~/.smith');
  });
});

/** CONFIG_DIR is read at module load, so each case runs in a subprocess with its own folder. */
function runIn(configDir: string, script: string): string {
  const result = Bun.spawnSync([process.execPath, '--eval', script], {
    env: { ...process.env, CRAFT_CONFIG_DIR: configDir },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}

const PREFS = pathToFileURL(join(import.meta.dir, '..', 'preferences.ts')).href;
const I18N = pathToFileURL(join(import.meta.dir, '..', '..', 'i18n', 'index.ts')).href;
const STORAGE = pathToFileURL(join(import.meta.dir, '..', 'storage.ts')).href;
const SYSTEM = pathToFileURL(join(import.meta.dir, '..', '..', 'prompts', 'system.ts')).href;

describe('stored identity', () => {
  it('round-trips through preferences.json and stores only what differs from the build', () => {
    const dir = mkdtempSync(join(tmpdir(), 'app-identity-'));
    try {
      const out = runIn(dir, `
        const p = await import(${JSON.stringify(PREFS)});
        const a = p.setAppIdentity({ appName: '  Forge  ', appIcon: 'tide' });
        const b = p.getAppIdentity();
        p.setAppIdentity({ appName: 'Smith', appIcon: 'forge' });
        console.log(JSON.stringify({ a, b }));
      `);
      const { a, b } = JSON.parse(out);
      expect(a).toEqual({ appName: 'Forge', appIcon: 'tide', renamed: true });
      expect(b).toEqual(a);
      const stored = JSON.parse(readFileSync(join(dir, 'preferences.json'), 'utf-8'));
      expect(stored.appIdentity).toEqual({ appIcon: 'forge' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('display name in UI text and the system prompt', () => {
  it('the i18n post-processor swaps the name in translated strings', () => {
    const dir = mkdtempSync(join(tmpdir(), 'app-identity-i18n-'));
    try {
      const out = runIn(dir, `
        const { setupI18n, setDisplayAppName, getDisplayAppName } = await import(${JSON.stringify(I18N)});
        const i18n = setupI18n();
        i18n.addResource('en', 'translation', 'test.restart', '{{what}}: Smith will restart');
        const before = i18n.t('test.restart', { what: 'Update' });
        const changed = setDisplayAppName('Forge');
        const again = setDisplayAppName('Forge');
        const after = i18n.t('test.restart', { what: 'Update' });
        console.log(JSON.stringify({ before, changed, again, after, name: getDisplayAppName() }));
      `);
      expect(JSON.parse(out)).toEqual({
        before: 'Update: Smith will restart',
        changed: true,
        again: false,
        after: 'Update: Forge will restart',
        name: 'Forge',
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the system prompt uses the chosen name, and the person\'s own text is left alone', () => {
    const dir = mkdtempSync(join(tmpdir(), 'app-identity-prompt-'));
    try {
      const out = runIn(dir, `
        const p = await import(${JSON.stringify(PREFS)});
        const s = await import(${JSON.stringify(SYSTEM)});
        (await import(${JSON.stringify(STORAGE)})).ensureConfigDir();
        const built = s.getSystemPrompt('\\nNOTE: call me Smith\\n');
        p.setAppIdentity({ appName: 'Forge' });
        const renamed = s.getSystemPrompt('\\nNOTE: call me Smith\\n');
        console.log(JSON.stringify({
          builtSaysSmith: built.includes('You are Smith'),
          renamedSaysForge: renamed.includes('You are Forge'),
          renamedSaysSmith: renamed.includes('You are Smith'),
          keepsPreference: renamed.includes('NOTE: call me Smith'),
        }));
      `);
      expect(JSON.parse(out)).toEqual({
        builtSaysSmith: true,
        renamedSaysForge: true,
        renamedSaysSmith: false,
        keepsPreference: true,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
