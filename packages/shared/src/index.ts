/**
 * @smith/shared
 *
 * Shared business logic for Smith.
 * Used by the Electron app.
 *
 * Import specific modules via subpath exports:
 *   import { SmithAgent } from '@smith/shared/agent';
 *   import { loadStoredConfig } from '@smith/shared/config';
 *   import { getCredentialManager } from '@smith/shared/credentials';
 *   import { SmithMcpClient } from '@smith/shared/mcp';
 *   import { debug } from '@smith/shared/utils';
 *   import { loadSource, createSource, getSourceCredentialManager } from '@smith/shared/sources';
 *   import { createWorkspace, loadWorkspace } from '@smith/shared/workspaces';
 *
 * Available modules:
 *   - agent: SmithAgent SDK wrapper, plan tools
 *   - auth: OAuth, token management, auth state
 *   - clients: Smith API client
 *   - config: Storage, models, preferences
 *   - credentials: Encrypted credential storage
 *   - mcp: MCP client, connection validation
 *   - prompts: System prompt generation
 *   - sources: Workspace-scoped source management (MCP, API, local)
 *   - utils: Debug logging, file handling, summarization
 *   - validation: URL validation
 *   - version: Version and installation management
 *   - workspaces: Workspace management (top-level organizational unit)
 */

// Export branding (standalone, no dependencies)
export * from './branding.ts';
