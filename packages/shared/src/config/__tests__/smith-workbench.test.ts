/**
 * Settings → Workbench (config/smith-workbench.ts): both models are local only, Automatic is the
 * first local connection, and a picked one that's gone or remote falls back. Each case runs in a
 * subprocess with its own config folder, because CONFIG_DIR is read when the modules load.
 */
import { describe, expect, it } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { pathToFileURL } from 'url';

const src = (rel: string) => JSON.stringify(pathToFileURL(join(import.meta.dir, '..', '..', rel)).href);

const CONNECTIONS = [
  { slug: 'cloud', name: 'Cloud', providerType: 'pi_compat', authType: 'api_key', baseUrl: 'https://api.example.com/v1' },
  { slug: 'gemma-dev', name: 'Gemma', providerType: 'pi_compat', authType: 'none', baseUrl: 'http://127.0.0.1:8000/v1' },
  { slug: 'qwen-agent', name: 'Qwen', providerType: 'pi_compat', authType: 'none', baseUrl: 'http://localhost:8000/v1' },
];

function run(script: string, workbench?: object): any {
  const dir = mkdtempSync(join(tmpdir(), 'smith-workbench-'));
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ workspaces: [], llmConnections: CONNECTIONS, ...(workbench ? { workbench } : {}) }));
  const result = Bun.spawnSync([process.execPath, '--eval', `
    const wb = await import(${src('config/smith-workbench.ts')});
    ${script}
  `], { env: { ...process.env, CRAFT_CONFIG_DIR: dir }, stdout: 'pipe', stderr: 'pipe' });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  const lines = result.stdout.toString().trim().split('\n');
  return JSON.parse(lines[lines.length - 1]!);
}

describe('Workbench models', () => {
  it('Automatic is the first local connection, never a remote one', () => {
    expect(run('console.log(JSON.stringify(wb.getWorkbenchModels()))')).toEqual({
      edit: { picked: null, effective: 'gemma-dev' },
      agent: { picked: null, effective: 'gemma-dev' },
    });
  });

  it('a pick is kept per role', () => {
    const out = run(`wb.setWorkbenchModel('agent', 'qwen-agent'); console.log(JSON.stringify(wb.getWorkbenchModels()))`);
    expect(out.agent).toEqual({ picked: 'qwen-agent', effective: 'qwen-agent' });
    expect(out.edit).toEqual({ picked: null, effective: 'gemma-dev' });
  });

  it('a remote connection is refused', () => {
    const out = run(`try { wb.setWorkbenchModel('edit', 'cloud'); console.log('null') } catch (e) { console.log(JSON.stringify(e.message)) }`);
    expect(out).toContain('localhost');
  });

  it('a picked connection that is remote or gone falls back to the first local one', () => {
    const out = run('console.log(JSON.stringify(wb.getWorkbenchModels()))', { editConnection: 'cloud', agentConnection: 'deleted' });
    expect(out.edit).toEqual({ picked: 'cloud', effective: 'gemma-dev' });
    expect(out.agent).toEqual({ picked: 'deleted', effective: 'gemma-dev' });
  });

  it('Automatic again clears the pick', () => {
    const out = run(`wb.setWorkbenchModel('edit', 'qwen-agent'); console.log(JSON.stringify(wb.setWorkbenchModel('edit', null)))`);
    expect(out.edit).toEqual({ picked: null, effective: 'gemma-dev' });
  });
});
