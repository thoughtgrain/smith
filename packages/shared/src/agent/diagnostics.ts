/**
 * Error diagnostics - runs quick checks to identify the specific cause
 * of a generic "process exited" error from the SDK.
 *
 * Provider-aware: routes checks based on providerType so non-Anthropic
 * sessions don't run Anthropic-specific credential/endpoint checks.
 */

import { getLastApiError } from '../interceptor-common.ts';
import { type AuthType, getDefaultLlmConnection, getLlmConnection } from '../config/storage.ts';
import { getCredentialManager } from '../credentials/index.ts';
import type { LlmProviderType } from '../config/llm-connections.ts';

export type DiagnosticCode =
  | 'billing_error'         // HTTP 402 from API
  | 'token_expired'
  | 'invalid_credentials'
  | 'rate_limited'          // HTTP 429 from API
  | 'mcp_unreachable'
  | 'service_unavailable'
  | 'unknown_error';

export interface DiagnosticResult {
  code: DiagnosticCode;
  title: string;
  message: string;
  /** Diagnostic check results for debugging */
  details: string[];
}

interface DiagnosticConfig {
  authType?: AuthType;
  workspaceId?: string;
  rawError: string;
  /** Provider type for routing provider-specific checks */
  providerType?: LlmProviderType;
  /** Base URL override (uses this instead of process.env.ANTHROPIC_BASE_URL) */
  baseUrl?: string;
}

interface CheckResult {
  ok: boolean;
  detail: string;
  failCode?: DiagnosticCode;
  failTitle?: string;
  failMessage?: string;
}

/** Run a check with a timeout, returns default result if times out */
async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, defaultValue: T): Promise<T> {
  const timeoutPromise = new Promise<T>((resolve) => setTimeout(() => resolve(defaultValue), timeoutMs));
  return Promise.race([promise, timeoutPromise]);
}

/**
 * Check if a recent API error was captured during the failed request.
 * This is the most accurate source of truth for API failures since it
 * captures the actual HTTP status code before the SDK wraps it.
 *
 * Provider-agnostic: HTTP status codes are universal.
 */
async function checkCapturedApiError(providerLabel: string): Promise<CheckResult> {
  const apiError = getLastApiError();

  if (!apiError) {
    return { ok: true, detail: '✓ API error: None captured' };
  }

  // HTTP 402 - Payment Required
  if (apiError.status === 402) {
    return {
      ok: false,
      detail: `✗ API error: 402 ${apiError.message}`,
      failCode: 'billing_error',
      failTitle: 'Payment Required',
      failMessage: apiError.message || `Your ${providerLabel} account has a billing issue.`,
    };
  }

  // HTTP 401 - Unauthorized / Invalid Credentials
  if (apiError.status === 401) {
    return {
      ok: false,
      detail: `✗ API error: 401 ${apiError.message}`,
      failCode: 'invalid_credentials',
      failTitle: 'Invalid Credentials',
      failMessage: apiError.message || 'Your API credentials are invalid or expired.',
    };
  }

  // HTTP 429 - Rate Limited
  if (apiError.status === 429) {
    return {
      ok: false,
      detail: `✗ API error: 429 ${apiError.message}`,
      failCode: 'rate_limited',
      failTitle: 'Rate Limited',
      failMessage: 'Too many requests. Please wait a moment before trying again.',
    };
  }

  // HTTP 5xx - Service Error
  if (apiError.status >= 500) {
    return {
      ok: false,
      detail: `✗ API error: ${apiError.status} ${apiError.message}`,
      failCode: 'service_unavailable',
      failTitle: `${providerLabel} Service Error`,
      failMessage: `The ${providerLabel} API returned an error (${apiError.status}). This is usually temporary.`,
    };
  }

  // Other 4xx errors - report but don't fail (might be expected)
  // Include the message so users can see what actually went wrong
  return { ok: true, detail: `✓ API error: ${apiError.status} - ${apiError.message}` };
}

/**
 * Derive a user-facing label from the configured API base URL.
 * Used in diagnostics messages so errors reference the correct provider.
 */
function getProviderLabel(baseUrl: string): string {
  if (baseUrl.includes('openrouter')) return 'OpenRouter';
  if (baseUrl.includes('anthropic')) return 'Anthropic';
  return 'API endpoint';
}

/**
 * Derive a user-facing label from the provider type.
 * Falls back to URL-based detection for base URL overrides.
 */
function getProviderLabelFromType(providerType?: LlmProviderType, baseUrl?: string): string {
  if (providerType) {
    switch (providerType) {
      case 'anthropic': return 'Anthropic';
      case 'pi':
      case 'pi_compat': return 'Smith Backend';
    }
  }
  // Fallback: derive from base URL or default
  const resolvedUrl = baseUrl || process.env.ANTHROPIC_BASE_URL?.trim() || 'https://api.anthropic.com';
  return getProviderLabel(resolvedUrl);
}

/** Check workspace token expiry - placeholder, always returns valid */
async function checkWorkspaceToken(_workspaceId: string): Promise<CheckResult> {
  // Token expiry checking was removed in a refactoring
  // For now, just assume tokens are valid - the actual API call will fail if expired
  return { ok: true, detail: '✓ Workspace token: Present' };
}

/** Check MCP server connectivity with a quick HEAD request */
async function checkMcpConnectivity(mcpUrl: string): Promise<CheckResult> {
  try {
    // Parse the URL to get just the base server
    const url = new URL(mcpUrl);
    const baseUrl = `${url.protocol}//${url.host}`;

    // Quick HEAD request with short timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3000);

    try {
      const response = await fetch(baseUrl, {
        method: 'HEAD',
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      // Any response (even 4xx) means the server is reachable
      return { ok: true, detail: `✓ MCP server: Reachable (${response.status})` };
    } catch (fetchError) {
      clearTimeout(timeoutId);
      if (fetchError instanceof Error && fetchError.name === 'AbortError') {
        return {
          ok: false,
          detail: '✗ MCP server: Timeout',
          failCode: 'mcp_unreachable',
          failTitle: 'MCP Server Unreachable',
          failMessage: 'Cannot connect to the Craft MCP server (timeout). Check your network connection.',
        };
      }
      const msg = fetchError instanceof Error ? fetchError.message : String(fetchError);
      // Check for common network errors
      if (msg.includes('ECONNREFUSED') || msg.includes('ENOTFOUND') || msg.includes('fetch failed')) {
        return {
          ok: false,
          detail: `✗ MCP server: Unreachable (${msg})`,
          failCode: 'mcp_unreachable',
          failTitle: 'MCP Server Unreachable',
          failMessage: 'Cannot connect to the Craft MCP server. Check your network connection.',
        };
      }
      return { ok: true, detail: `✓ MCP server: Unknown (${msg})` };
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { ok: true, detail: `✓ MCP server: Check failed (${msg})` };
  }
}

/**
 * Run error diagnostics to identify the specific cause of a failure.
 * All checks run in parallel with 5s timeouts.
 *
 * Provider-aware: only runs Anthropic-specific checks (API key validation,
 * endpoint availability) for Anthropic-based providers. Non-Anthropic
 * providers get the captured API error check plus the raw error details.
 */
export async function runErrorDiagnostics(config: DiagnosticConfig): Promise<DiagnosticResult> {
  const { authType, workspaceId, rawError, providerType, baseUrl } = config;
  const providerLabel = getProviderLabelFromType(providerType, baseUrl);
  const details: string[] = [];
  const defaultResult: CheckResult = { ok: true, detail: '? Check: Timeout' };

  // Build list of checks to run based on config
  const checks: Promise<CheckResult>[] = [];

  // 0. FIRST: Check captured API error (most accurate source of truth)
  // This is provider-agnostic — HTTP status codes are universal.
  checks.push(withTimeout(checkCapturedApiError(providerLabel), 1000, defaultResult));

  // Upstream also checked Anthropic API keys and OAuth tokens here; Smith has no Claude connections.

  // Run all checks in parallel
  const results = await Promise.all(checks);

  // Collect details and find first failure
  let firstFailure: CheckResult | null = null;
  for (const result of results) {
    details.push(result.detail);
    if (!result.ok && !firstFailure) {
      firstFailure = result;
    }
  }

  // Add raw error to details
  details.push(`Raw error: ${rawError.slice(0, 200)}${rawError.length > 200 ? '...' : ''}`);

  // Return specific issue if found
  if (firstFailure && firstFailure.failCode && firstFailure.failTitle && firstFailure.failMessage) {
    return {
      code: firstFailure.failCode,
      title: firstFailure.failTitle,
      message: firstFailure.failMessage,
      details,
    };
  }

  // All checks passed but still failed - likely service issue
  return {
    code: 'service_unavailable',
    title: 'Service Unavailable',
    message: `The ${providerLabel} service is experiencing issues. All credentials appear valid. Try again in a moment.`,
    details,
  };
}
