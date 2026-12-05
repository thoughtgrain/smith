import { describe, expect, test } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * featureServer: a feature's channels refuse while it's off and answer again once it's on, without
 * re-registering. Runs in a subprocess with its own config folder (CONFIG_DIR is read at load).
 */
describe('featureServer', () => {
  test('refuses while the feature is off, answers once it is on', () => {
    const dir = mkdtempSync(join(tmpdir(), 'smith-feature-gate-'))
    writeFileSync(join(dir, 'config.json'), JSON.stringify({ workspaces: [], modules: { feed: false } }))
    const gate = JSON.stringify(join(import.meta.dir, 'feature-gate.ts'))
    const modules = JSON.stringify(join(import.meta.dir, '../../../../shared/src/config/smith-modules.ts'))
    const result = Bun.spawnSync([process.execPath, '--eval', `
      const { featureServer } = await import(${gate});
      const m = await import(${modules});
      const handlers = new Map();
      const base = { handle: (c, h) => handlers.set(c, h), push() {}, invokeClient: async () => {}, hasClientCapability: () => false, findClientsWithCapability: () => [] };
      featureServer(base, 'feed').handle('feed:x', async () => 'answer');
      const call = () => handlers.get('feed:x')({}).then(v => v, e => 'refused: ' + e.message);
      const off = await call();
      m.setSmithModules({ feed: true });
      const on = await call();
      console.log(JSON.stringify({ off, on }));
    `], { env: { ...process.env, CRAFT_CONFIG_DIR: dir, SMITH_MODULES: '' }, stdout: 'pipe', stderr: 'pipe' })
    if (result.exitCode !== 0) throw new Error(result.stderr.toString())
    const lines = result.stdout.toString().trim().split('\n')
    expect(JSON.parse(lines[lines.length - 1]!)).toEqual({
      off: 'refused: Feed is turned off. Turn it on in Settings → Features.',
      on: 'answer',
    })
  })
})
