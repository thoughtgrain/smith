/**
 * Smith doesn't connect to Claude. These are the gates past Settings and the CLI: the backend
 * factory, a session's model change, and the Pi subprocess's network interceptor.
 */
import { describe, expect, it } from 'bun:test'
import { claudeConnectionProblem } from '../../config/llm-connections.ts'
import { createBackend, SMITH_NO_CLAUDE } from '../backend/factory.ts'
import type { BackendConfig } from '../backend/types.ts'

const config = (model: string): BackendConfig => ({
  provider: 'pi',
  model,
  workspace: { id: 'ws', name: 'WS', slug: 'ws', rootPath: '/test/workspace', createdAt: 0 },
  session: { id: 'no-claude', name: 'S', workspaceRootPath: '/test/workspace', createdAt: 0, lastUsedAt: 0, permissionMode: 'ask' } as never,
  isHeadless: true,
})

describe('no Claude', () => {
  it('refuses Claude connections, but not servers that only speak the Anthropic format', () => {
    expect(claudeConnectionProblem({ providerType: 'anthropic' as never })).toBeTruthy()
    expect(claudeConnectionProblem({ providerType: 'pi', piAuthProvider: 'anthropic' })).toBeTruthy()
    expect(claudeConnectionProblem({ providerType: 'pi_compat', baseUrl: 'https://api.anthropic.com/v1' })).toBeTruthy()
    expect(claudeConnectionProblem({ providerType: 'pi_compat', piAuthProvider: 'anthropic', baseUrl: 'https://api.minimax.io/anthropic' })).toBeNull()
    expect(claudeConnectionProblem({ providerType: 'pi_compat', baseUrl: 'http://127.0.0.1:8000/v1' })).toBeNull()
  })

  it('creates no session on a Claude model, whichever provider lists it', () => {
    for (const model of ['claude-opus-5-5', 'pi/anthropic/claude-sonnet-5', 'us.anthropic.claude-haiku-4-5']) {
      expect(() => createBackend(config(model))).toThrow(SMITH_NO_CLAUDE)
    }
  })

  it("won't switch a running session to a Claude model", () => {
    const agent = createBackend(config('qwen-agent'))
    expect(() => agent.setModel('claude-opus-5-5')).toThrow('Claude')
    agent.setModel('gemma-dev')
    expect(agent.getModel()).toBe('gemma-dev')
    agent.destroy()
  })

  it('blocks requests to Anthropic hosts and for Claude models on the wire', async () => {
    // Importing the interceptor installs it as the global fetch unless this is set
    process.env.CRAFT_INTERCEPTOR_DISABLE_AUTO_INSTALL = '1'
    const { claudeRequestProblem } = await import('../../unified-network-interceptor.ts')
    expect(claudeRequestProblem('https://api.anthropic.com/v1/messages', undefined)).toContain('api.anthropic.com')
    expect(claudeRequestProblem('https://claude.ai/api', undefined)).toBeTruthy()
    expect(claudeRequestProblem('https://openrouter.ai/api/v1/chat/completions', 'anthropic/claude-opus-5-5')).toContain('claude-opus-5-5')
    expect(claudeRequestProblem('https://api.minimax.io/anthropic/v1/messages', 'MiniMax-M2')).toBeNull()
    expect(claudeRequestProblem('http://127.0.0.1:8000/v1/chat/completions', 'qwen-agent')).toBeNull()
  })
})
