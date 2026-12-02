/**
 * Settings → Privacy (config/smith-privacy.ts): every switch starts off, and each gate follows its
 * switch. Each case runs in a subprocess with its own config folder, because CONFIG_DIR is read
 * when the modules load.
 */
import { describe, it, expect } from 'bun:test';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { pathToFileURL } from 'url';

const src = (rel: string) => JSON.stringify(pathToFileURL(join(import.meta.dir, '..', '..', rel)).href);

/** Runs `script` with every switch in `on` turned on first; returns its last printed JSON line. */
function run(script: string, on: string[] = []): { out: any; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), 'smith-privacy-'));
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ workspaces: [] }));
  const result = Bun.spawnSync([process.execPath, '--eval', `
    (await import(${src('config/storage.ts')})).ensureConfigDir();
    const privacy = await import(${src('config/smith-privacy.ts')});
    privacy.setSmithPrivacy(Object.fromEntries(${JSON.stringify(on)}.map((id) => [id, true])));
    ${script}
  `], {
    env: { ...process.env, CRAFT_CONFIG_DIR: dir, CRAFT_FEATURE_PAGES_SHARING: '' },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  const lines = result.stdout.toString().trim().split('\n');
  return { out: JSON.parse(lines[lines.length - 1]!), dir };
}

function withRun(script: string, on: string[], check: (out: any, dir: string) => void) {
  const { out, dir } = run(script, on);
  try {
    check(out, dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('privacy switches', () => {
  it('all start off, and a change persists in config.json', () => {
    withRun(`
      const before = privacy.getSmithPrivacy();
      const after = privacy.setSmithPrivacy({ remoteIcons: true, nonsense: true });
      console.log(JSON.stringify({ before, after }));
    `, [], (out, dir) => {
      expect(Object.values(out.before).every((v) => v === false)).toBe(true);
      expect(out.after.remoteIcons).toBe(true);
      expect(out.after).not.toHaveProperty('nonsense');
      expect(JSON.parse(readFileSync(join(dir, 'config.json'), 'utf-8')).privacy).toEqual({ remoteIcons: true });
    });
  });

  it('remote icons: no logo URL and no favicon probe while off', () => {
    const script = `
      const logo = await import(${src('utils/logo.ts')});
      let fetched = 0;
      globalThis.fetch = async () => { fetched++; return new Response(null, { status: 200 }); };
      const url = logo.getLogoUrl('https://github.com');
      const hq = await logo.getHighQualityLogoUrl('https://github.com');
      console.log(JSON.stringify({ url, hq, fetched }));
    `;
    withRun(script, [], (out) => {
      expect(out).toEqual({ url: null, hq: null, fetched: 0 });
    });
    withRun(script, ['remoteIcons'], (out) => {
      expect(typeof out.url).toBe('string');
      expect(out.fetched).toBeGreaterThan(0);
    });
  });

  it('Pi attribution and model catalog: the subprocess env follows each switch', () => {
    const script = `
      const pi = await import(${src('agent/pi-agent.ts')});
      const env = pi.buildPiSubprocessEnv({ awsEnv: {} });
      console.log(JSON.stringify({ telemetry: env.PI_TELEMETRY ?? null, offline: env.PI_OFFLINE ?? null }));
    `;
    withRun(script, [], (out) => expect(out).toEqual({ telemetry: '0', offline: '1' }));
    withRun(script, ['piAttribution'], (out) => expect(out).toEqual({ telemetry: null, offline: '1' }));
    withRun(script, ['piModelCatalog'], (out) => expect(out).toEqual({ telemetry: '0', offline: null }));
  });

  it('page sharing: off by default, on once the server installs the switch and it is on', () => {
    const script = `
      const flags = await import(${src('feature-flags.ts')});
      const before = flags.isPagesSharingEnabled();
      flags.setPagesSharingDefault(() => privacy.privacyAllows('pageSharing'));
      console.log(JSON.stringify({ before, after: flags.isPagesSharingEnabled() }));
    `;
    withRun(script, [], (out) => expect(out).toEqual({ before: false, after: false }));
    withRun(script, ['pageSharing'], (out) => expect(out).toEqual({ before: false, after: true }));
  });

  it('sign-in relay: desktop sign-ins go straight to this machine unless the switch is on', () => {
    const script = `
      const { SourceCredentialManager } = await import(${src('sources/credential-manager.ts')});
      const { OAUTH_RELAY_CALLBACK_URL } = await import(${src('auth/oauth-relay.ts')});
      const source = {
        config: { id: 'g', slug: 'g', name: 'G', type: 'api', provider: 'google', enabled: true,
          api: { baseUrl: 'https://gmail.googleapis.com/', authType: 'bearer', googleService: 'gmail',
            googleOAuthClientId: 'id', googleOAuthClientSecret: 'secret' } },
        guide: null, folderPath: '/tmp/g', workspaceRootPath: '/tmp', workspaceId: 'w',
      };
      const result = await new SourceCredentialManager().prepareOAuth(source, { callbackUrl: 'http://localhost:6477/callback' });
      console.log(JSON.stringify({ relayed: result.redirectUri === OAUTH_RELAY_CALLBACK_URL }));
    `;
    withRun(script, [], (out) => expect(out).toEqual({ relayed: false }));
    withRun(script, ['oauthRelay'], (out) => expect(out).toEqual({ relayed: true }));
  });
});
