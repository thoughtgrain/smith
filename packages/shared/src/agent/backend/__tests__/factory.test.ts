/**
 * Tests for Agent Factory
 *
 * Verifies:
 * - Provider detection from auth type
 * - Backend creation for different providers
 * - LLM connection type mapping
 * - Available providers list
 */
import { describe, it, expect, beforeEach } from 'bun:test';
import { join } from 'node:path';
import {
  detectProvider,
  SMITH_NO_CLAUDE,
  createBackend,
  createAgent,
  fetchBackendModels,
  getAvailableProviders,
  initializeBackendHostRuntime,
  isProviderAvailable,
  connectionTypeToProvider,
  connectionAuthTypeToBackendAuthType,
  providerTypeToAgentProvider,
  resolveModelForProvider,
  resolveSetupTestConnectionHint,
  createBackendFromConnection,
  testBackendConnection,
  validateStoredBackendConnection,
} from '../factory.ts';
import type { BackendConfig } from '../types.ts';
import type { Workspace, LlmConnection } from '../../../config/storage.ts';
import type { SessionConfig as Session } from '../../../sessions/storage.ts';
import { PiAgent } from '../../pi-agent.ts';
import { isValidProviderAuthCombination } from '../../../config/llm-connections.ts';

// Test helpers
function createTestWorkspace(): Workspace {
  return {
    id: 'test-workspace',
    name: 'Test Workspace',
    slug: 'workspace',
    rootPath: '/test/workspace',
    createdAt: Date.now(),
  };
}

function createTestSession(): Session {
  return {
    id: 'test-session',
    name: 'Test Session',
    workspaceRootPath: '/test/workspace',
    createdAt: Date.now(),
    lastUsedAt: Date.now(),
    permissionMode: 'ask',
  };
}

function createTestConfig(overrides: Partial<BackendConfig> = {}): BackendConfig {
  return {
    provider: 'pi',
    workspace: createTestWorkspace(),
    session: createTestSession(),
    isHeadless: true, // Prevent config watchers from starting
    ...overrides,
  };
}

describe('detectProvider', () => {
  it('routes every auth type to Pi (Smith has no Claude backend)', () => {
    expect(detectProvider('api_key')).toBe('pi');
    expect(detectProvider('oauth_token')).toBe('pi');
    expect(detectProvider('')).toBe('pi');
  });
});

describe('createBackend / createAgent', () => {
  describe('Anthropic provider', () => {
    it('refuses it: Smith does not connect to Claude', () => {
      const config = createTestConfig({ provider: 'anthropic' });
      expect(() => createBackend(config)).toThrow(SMITH_NO_CLAUDE);
    });
  });

  describe('Pi provider', () => {
    it('should create PiAgent for pi provider', () => {
      const config = createTestConfig({ provider: 'pi' });
      const agent = createBackend(config);

      expect(agent).toBeInstanceOf(PiAgent);
    });
  });

  describe('Unknown provider', () => {
    it('should throw for unknown provider', () => {
      const config = createTestConfig({ provider: 'unknown' as any });

      expect(() => createBackend(config)).toThrow('Unknown provider: unknown');
    });
  });

  describe('createAgent alias', () => {
    it('should be an alias for createBackend', () => {
      expect(createAgent).toBe(createBackend);
    });
  });
});

describe('getAvailableProviders', () => {
  it('should return only pi', () => {
    expect(getAvailableProviders()).toEqual(['pi']);
  });
});

describe('isProviderAvailable', () => {
  it('should return false for anthropic', () => {
    expect(isProviderAvailable('anthropic')).toBe(false);
  });

  it('should return true for pi', () => {
    expect(isProviderAvailable('pi')).toBe(true);
  });

  it('should return false for unknown provider', () => {
    expect(isProviderAvailable('unknown' as any)).toBe(false);
  });
});

describe('connectionTypeToProvider', () => {
  it('should map anthropic type to anthropic provider', () => {
    expect(connectionTypeToProvider('anthropic')).toBe('anthropic');
  });

  it('should map openai type to pi provider (legacy routing)', () => {
    expect(connectionTypeToProvider('openai')).toBe('pi');
  });

  it('should map openai-compat type to pi provider (legacy routing)', () => {
    expect(connectionTypeToProvider('openai-compat')).toBe('pi');
  });

  it('should default to pi for unknown types', () => {
    expect(connectionTypeToProvider('unknown' as any)).toBe('pi');
  });
});

describe('connectionAuthTypeToBackendAuthType (legacy)', () => {
  it('should map api_key to api_key', () => {
    expect(connectionAuthTypeToBackendAuthType('api_key')).toBe('api_key');
  });

  it('should pass through oauth', () => {
    expect(connectionAuthTypeToBackendAuthType('oauth')).toBe('oauth');
  });

  it('should map none to undefined', () => {
    expect(connectionAuthTypeToBackendAuthType('none')).toBeUndefined();
  });
});

describe('providerTypeToAgentProvider', () => {
  describe('Anthropic SDK providers', () => {
    it('should map anthropic to anthropic', () => {
      expect(providerTypeToAgentProvider('anthropic')).toBe('anthropic');
    });
  });

  describe('Pi SDK providers', () => {
    it('should map pi to pi', () => {
      expect(providerTypeToAgentProvider('pi')).toBe('pi');
    });

    it('should map pi_compat to pi', () => {
      expect(providerTypeToAgentProvider('pi_compat')).toBe('pi');
    });
  });
});

// ============================================================
// Provider-Auth Validation Tests
// ============================================================

describe('isValidProviderAuthCombination', () => {
  describe('Anthropic provider', () => {
    it('should accept api_key auth', () => {
      expect(isValidProviderAuthCombination('anthropic', 'api_key')).toBe(true);
    });

    it('should accept oauth auth', () => {
      expect(isValidProviderAuthCombination('anthropic', 'oauth')).toBe(true);
    });

    it('should reject api_key_with_endpoint auth', () => {
      expect(isValidProviderAuthCombination('anthropic', 'api_key_with_endpoint')).toBe(false);
    });

    it('should reject none auth', () => {
      expect(isValidProviderAuthCombination('anthropic', 'none')).toBe(false);
    });
  });

  describe('Pi provider', () => {
    it('should accept api_key auth', () => {
      expect(isValidProviderAuthCombination('pi', 'api_key')).toBe(true);
    });

    it('should accept oauth auth', () => {
      expect(isValidProviderAuthCombination('pi', 'oauth')).toBe(true);
    });

    it('should accept none auth', () => {
      expect(isValidProviderAuthCombination('pi', 'none')).toBe(true);
    });
  });

  describe('Pi compat provider', () => {
    it('should accept api_key_with_endpoint auth', () => {
      expect(isValidProviderAuthCombination('pi_compat', 'api_key_with_endpoint')).toBe(true);
    });

    it('should accept none auth (for local models like Ollama)', () => {
      expect(isValidProviderAuthCombination('pi_compat', 'none')).toBe(true);
    });
  });

});

describe('phase4 backend abstraction APIs', () => {
  it('initializeBackendHostRuntime bootstraps without throwing in dev runtime', () => {
    expect(() => initializeBackendHostRuntime({
      hostRuntime: {
        appRootPath: process.cwd(),
        isPackaged: false,
      },
    })).not.toThrow();
  });

  it('resolveSetupTestConnectionHint maps provider/baseUrl/piAuthProvider correctly', () => {
    expect(() => resolveSetupTestConnectionHint({
      provider: 'anthropic',
      baseUrl: '',
    })).toThrow(SMITH_NO_CLAUDE);

    expect(resolveSetupTestConnectionHint({
      provider: 'pi',
      piAuthProvider: 'openai-codex',
    })).toEqual({ providerType: 'pi', piAuthProvider: 'openai-codex' });

    expect(resolveSetupTestConnectionHint({
      provider: 'pi',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      customEndpoint: { api: 'openai-completions' },
    })).toEqual({ providerType: 'pi_compat', piAuthProvider: 'openai', customEndpoint: { api: 'openai-completions' } });

    expect(resolveSetupTestConnectionHint({
      provider: 'pi',
      baseUrl: 'https://my-anthropic-proxy.internal/v1',
      customEndpoint: { api: 'anthropic-messages' },
    })).toEqual({ providerType: 'pi_compat', piAuthProvider: 'anthropic', customEndpoint: { api: 'anthropic-messages' } });
  });

  it('fetchBackendModels dispatches for pi provider', async () => {
    const connection: LlmConnection = {
      slug: 'pi-test',
      name: 'Pi Test',
      providerType: 'pi',
      authType: 'none',
      createdAt: Date.now(),
    };

    const result = await fetchBackendModels({
      connection,
      credentials: {},
      hostRuntime: {
        appRootPath: process.cwd(),
        isPackaged: false,
      },
    });

    expect(result.models.length).toBeGreaterThan(0);
  });

  it('validateStoredBackendConnection returns not found for unknown slug', async () => {
    const result = await validateStoredBackendConnection({
      slug: '__missing-connection__',
      hostRuntime: {
        appRootPath: process.cwd(),
        isPackaged: false,
      },
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe('Connection not found');
  });

  it('testBackendConnection keeps required model argument and validates key presence', async () => {
    const result = await testBackendConnection({
      provider: 'anthropic',
      apiKey: '   ',
      model: 'claude-sonnet-4-6',
      hostRuntime: {
        appRootPath: process.cwd(),
        isPackaged: false,
      },
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe('API key is required');
  });
});

describe('resolveModelForProvider', () => {
  it('falls back to the Pi connection default when a normalized stale model is not in the connection list', () => {
    const connection = {
      providerType: 'pi',
      defaultModel: 'pi/claude-opus-4-7',
      models: ['pi/claude-opus-4-7', 'pi/claude-sonnet-4-6'],
    } as unknown as LlmConnection;

    expect(resolveModelForProvider('pi', 'pi/claude-opus-4-6', connection)).toBe('pi/claude-opus-4-7');
  });
});

describe('createBackend hands the whole config to the agent', () => {
  // Regression: upstream's Claude backend rebuilt its config from a hand-copied field list, which
  // dropped every field added to BackendConfig later; Pi must keep getting the whole config.
  const onImageResize = async () => null;
  const fields: Partial<BackendConfig> = {
    agentProfile: 'coding',
    enable1MContext: false,
    autoCompactWindow: 200_000,
    onImageResize,
  };

  for (const provider of ['pi'] as const) {
    it(`${provider}: every field reaches the agent`, () => {
      const agent = createBackend(createTestConfig({ provider, ...fields }));
      expect(agent.getAgentProfile()).toBe('coding');
      const { config } = agent as unknown as { config: BackendConfig };
      for (const [key, value] of Object.entries(fields)) {
        expect(config[key as keyof BackendConfig]).toBe(value);
      }
    });
  }
});
