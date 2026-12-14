/**
 * The Claude sign-in module (config/smith-modules.ts): off by default, and while it's off nothing
 * starts Anthropic's Claude Agent SDK. Each case runs in a subprocess with its own config folder
 * and SMITH_MODULES cleared, because the test preload turns the module on for upstream's tests.
 */
import { describe, it, expect } from 'bun:test';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { pathToFileURL } from 'url';

const src = (rel: string) => JSON.stringify(pathToFileURL(join(import.meta.dir, '..', '..', rel)).href);

function run(script: string, env: Record<string, string> = {}): { out: unknown; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), 'smith-modules-'));
  // An installed app has a config.json once a workspace exists; the module is stored in it
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ workspaces: [] }));
  const result = Bun.spawnSync([process.execPath, '--eval', `
    const storage = await import(${src('config/storage.ts')});
    storage.ensureConfigDir();
    ${script}
  `], {
    env: { ...process.env, CRAFT_CONFIG_DIR: dir, SMITH_MODULES: '', ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  const lines = result.stdout.toString().trim().split('\n');
  return { out: JSON.parse(lines[lines.length - 1]!), dir };
}

/** Writing, Workbench and Feed: on unless turned off */
const FEATURES_ON = { writing: true, workbench: true, draw: true, shopping: true, feed: true };

function cleanup(dir: string) {
  rmSync(dir, { recursive: true, force: true });
}

describe('Claude sign-in module', () => {
  it('is off by default, and turning it on persists in config.json', () => {
    const { out, dir } = run(`
      const m = await import(${src('config/smith-modules.ts')});
      const before = m.getSmithModules();
      const after = m.setSmithModules({ claude: true });
      console.log(JSON.stringify({ before, after, again: m.isSmithModuleEnabled('claude') }));
    `);
    try {
      expect(out).toEqual({ before: { ...FEATURES_ON, claude: false }, after: { ...FEATURES_ON, claude: true }, again: true });
      const config = JSON.parse(readFileSync(join(dir, 'config.json'), 'utf-8'));
      expect(config.modules).toEqual({ claude: true });
    } finally {
      cleanup(dir);
    }
  });

  it('SMITH_MODULES turns it on for one process without writing anything', () => {
    const { out, dir } = run(`
      const m = await import(${src('config/smith-modules.ts')});
      console.log(JSON.stringify(m.getSmithModules()));
    `, { SMITH_MODULES: 'claude' });
    try {
      expect(out).toEqual({ ...FEATURES_ON, claude: true });
    } finally {
      cleanup(dir);
    }
  });

  it('while off, refuses Claude connections and never builds SDK options or a ClaudeAgent', () => {
    const { out, dir } = run(`
      const m = await import(${src('config/smith-modules.ts')});
      const options = await import(${src('agent/options.ts')});
      const factory = await import(${src('agent/backend/factory.ts')});
      const attempt = (fn) => { try { fn(); return 'ran'; } catch (e) { return e.message; } };
      console.log(JSON.stringify({
        claudeConn: m.unsupportedConnectionProblem({ providerType: 'anthropic' }),
        piConn: m.unsupportedConnectionProblem({ providerType: 'pi' }),
        options: attempt(() => options.getDefaultOptions()),
        backend: attempt(() => factory.createBackend({ provider: 'anthropic' })),
      }));
    `);
    try {
      const o = out as Record<string, string | null>;
      expect(o.claudeConn).toContain('Claude sign-in is turned off');
      expect(o.piConn).toBeNull();
      expect(o.options).toContain('Claude sign-in is turned off');
      expect(o.backend).toContain('Claude sign-in is turned off');
    } finally {
      cleanup(dir);
    }
  });

  it('when on, the claude process starts with telemetry, error reports and updates off', () => {
    const { out, dir } = run(`
      const options = await import(${src('agent/options.ts')});
      const env = options.buildClaudeSubprocessEnv({ DISABLE_TELEMETRY: '0' });
      console.log(JSON.stringify({
        telemetry: env.DISABLE_TELEMETRY,
        errors: env.DISABLE_ERROR_REPORTING,
        updates: env.DISABLE_AUTOUPDATER,
        nonessential: env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC,
      }));
    `, { SMITH_MODULES: 'claude' });
    try {
      // Forced: an override (or the shell) can't turn them back on
      expect(out).toEqual({ telemetry: '1', errors: '1', updates: '1', nonessential: '1' });
    } finally {
      cleanup(dir);
    }
  });

  it('a stored value in config.json survives other config writes', () => {
    const { out, dir } = run(`
      const m = await import(${src('config/smith-modules.ts')});
      m.setSmithModules({ claude: true });
      const cfg = storage.loadStoredConfig();
      storage.saveConfig(cfg);
      console.log(JSON.stringify(m.getSmithModules()));
    `);
    try {
      expect(out).toEqual({ ...FEATURES_ON, claude: true });
    } finally {
      cleanup(dir);
    }
  });
});

describe('feature modules', () => {
  it('Writing, Workbench and Feed are on by default; one turned off stays off and refuses', () => {
    const { out, dir } = run(`
      const m = await import(${src('config/smith-modules.ts')});
      const before = m.getSmithModules();
      m.setSmithModules({ feed: false });
      let refused = null;
      try { m.assertFeatureEnabled('feed') } catch (e) { refused = e.message }
      let workbench = 'ok';
      try { m.assertFeatureEnabled('workbench') } catch (e) { workbench = e.message }
      console.log(JSON.stringify({ before, after: m.getSmithModules(), refused, workbench }));
    `);
    try {
      expect(out).toEqual({
        before: { ...FEATURES_ON, claude: false },
        after: { ...FEATURES_ON, feed: false, claude: false },
        refused: 'Feed is turned off. Turn it on in Settings → Features.',
        workbench: 'ok',
      });
    } finally {
      cleanup(dir);
    }
  });
});
