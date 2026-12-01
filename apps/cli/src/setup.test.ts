import { describe, expect, it } from 'bun:test'
import { mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { SetupUsageError, parseSetupArgs } from './setup.ts'

describe('parseSetupArgs', () => {
  it('reads a model server', () => {
    expect(parseSetupArgs(['models', '--slug', 'omlx', '--name', 'oMLX (local)', '--endpoint', 'http://127.0.0.1:8000/v1/', '--models', 'gemma-dev, qwen-agent', '--make-default'])).toEqual({
      kind: 'models',
      slug: 'omlx',
      name: 'oMLX (local)',
      endpoint: 'http://127.0.0.1:8000/v1',
      models: ['gemma-dev', 'qwen-agent'],
      defaultModel: 'gemma-dev',
      makeDefault: true,
      apiKey: 'local',
    })
  })

  it('reads an HTTP source and a local one', () => {
    expect(parseSetupArgs(['source', '--slug', 'hindsight', '--mcp-url=http://127.0.0.1:8888/mcp/me/'])).toMatchObject({
      kind: 'source', slug: 'hindsight', name: 'hindsight', mcpUrl: 'http://127.0.0.1:8888/mcp/me/', replace: false,
    })
    expect(parseSetupArgs(['source', '--slug', 'rea', '--name', 'REA', '--command', 'node', '--arg', 'rea.mjs', '--arg', 'mcp', '--env', 'A=b=c', '--replace'])).toMatchObject({
      kind: 'source', command: 'node', commandArgs: ['rea.mjs', 'mcp'], env: { A: 'b=c' }, replace: true,
    })
  })

  it('reads a guide file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'setup-'))
    writeFileSync(join(dir, 'guide.md'), '# Memory\n')
    expect(parseSetupArgs(['source', '--slug', 'm', '--mcp-url', 'http://x', '--guide', join(dir, 'guide.md')])).toMatchObject({ guide: '# Memory\n' })
  })

  it('says what is wrong', () => {
    const bad: Array<[string[], string]> = [
      [[], 'needs a step'],
      [['nope'], 'Unknown setup step'],
      [['models', '--slug', 'x', '--models', 'a'], '--endpoint'],
      [['models', '--slug', 'x', '--endpoint', 'ftp://x', '--models', 'a'], 'http://'],
      [['models', '--slug', 'X Y', '--endpoint', 'http://x', '--models', 'a'], 'lowercase'],
      [['models', '--slug', 'x', '--endpoint', 'http://x', '--models', 'a', '--default-model', 'b'], "isn't one of"],
      [['source', '--slug', 's'], 'either --mcp-url or --command'],
      [['source', '--slug', 's', '--mcp-url', 'http://x', '--command', 'y'], 'either --mcp-url or --command'],
      [['source', '--slug', 's', '--command', 'y', '--env', 'novalue'], 'KEY=value'],
      [['source', '--slug', 's', '--command'], 'needs a value'],
      [['status', 'extra'], 'Unexpected'],
    ]
    for (const [words, message] of bad) {
      expect(() => parseSetupArgs(words)).toThrow(SetupUsageError)
      expect(() => parseSetupArgs(words)).toThrow(message)
    }
  })
})

// The whole command against a real headless server on a throwaway config folder
describe('smith-cli setup, end to end', () => {
  it('adds a model server and sources, and is safe to run again', async () => {
    const configDir = mkdtempSync(join(tmpdir(), 'smith-setup-'))
    const env = { ...process.env, CRAFT_CONFIG_DIR: configDir, CRAFT_SERVER_URL: '', CRAFT_SERVER_TOKEN: '' }
    const cli = async (...words: string[]) => {
      const proc = Bun.spawn(['bun', 'run', join(import.meta.dir, 'index.ts'), 'setup', ...words], { env, stdout: 'pipe', stderr: 'pipe' })
      const [out, errText, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])
      return { out, err: errText, code }
    }

    const models = await cli('models', '--slug', 'omlx', '--name', 'oMLX (local)', '--endpoint', 'http://127.0.0.1:8000/v1', '--models', 'gemma-dev,qwen-agent', '--make-default')
    expect(models.code).toBe(0)
    expect(models.out).toContain('Added the model connection oMLX (local)')

    const guide = join(configDir, 'hindsight-guide.md')
    writeFileSync(guide, '# Hindsight\n\nRecall before answering.\n')
    const source = await cli('source', '--slug', 'hindsight', '--name', 'Hindsight', '--mcp-url', 'http://127.0.0.1:8888/mcp/me/', '--guide', guide)
    expect(source.code).toBe(0)
    expect(source.out).toContain('Created the workspace My Workspace')
    expect(source.out).toContain('Added the source Hindsight')

    const again = await cli('source', '--slug', 'hindsight', '--name', 'Hindsight', '--mcp-url', 'http://127.0.0.1:8888/mcp/me/')
    expect(again.out).toContain('left as it is')
    const modelsAgain = await cli('models', '--slug', 'omlx', '--endpoint', 'http://127.0.0.1:8000/v1', '--models', 'gemma-dev,qwen-agent,qwen-think')
    expect(modelsAgain.out).toContain('Updated the model connection')

    const config = JSON.parse(readFileSync(join(configDir, 'config.json'), 'utf8'))
    expect(config.defaultLlmConnection).toBe('omlx')
    expect(config.llmConnections).toHaveLength(1)
    expect(config.llmConnections[0]).toMatchObject({ providerType: 'pi_compat', baseUrl: 'http://127.0.0.1:8000/v1', models: ['gemma-dev', 'qwen-agent', 'qwen-think'] })
    const sourceDir = join(configDir, 'workspaces', 'my-workspace', 'sources', 'hindsight')
    expect(JSON.parse(readFileSync(join(sourceDir, 'config.json'), 'utf8')).mcp).toEqual({ transport: 'http', url: 'http://127.0.0.1:8888/mcp/me/', authType: 'none' })
    expect(readFileSync(join(sourceDir, 'guide.md'), 'utf8')).toContain('Recall before answering.')

    const status = await cli('status')
    expect(status.out).toContain('oMLX (local) (omlx), http://127.0.0.1:8000/v1: gemma-dev, qwen-agent, qwen-think')
    expect(status.out).toContain('My Workspace: Hindsight')
  }, 120_000)
})
