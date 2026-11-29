/**
 * Centralized path configuration for Smith.
 *
 * `CONFIG_DIR` is the one place that decides where the app keeps its state
 * (`~/.smith` by default). Every other module joins onto it; never join
 * `homedir()` with `.smith` directly (OSS #1062).
 *
 * Supports multi-instance development via the CRAFT_CONFIG_DIR environment
 * variable. When running from a numbered folder (e.g., craft-tui-agent-1), the
 * detect-instance.sh script sets CRAFT_CONFIG_DIR to ~/.craft-agent-1, allowing
 * multiple instances to run simultaneously with separate configurations.
 *
 * Default (non-numbered folders): ~/.smith/
 * Instance 1 (-1 suffix): ~/.craft-agent-1/
 * Instance 2 (-2 suffix): ~/.craft-agent-2/
 *
 * Two modules re-derive this from the environment on purpose because they must
 * stay import-free: `interceptor-common.ts` (preloaded into the Pi subprocess)
 * and session-tools-core `handlers/config-validate.ts` (no dependency on shared).
 */

import { homedir } from 'os';
import { join } from 'path';

export const DEFAULT_CONFIG_DIR_NAME = '.smith';

/**
 * Resolve the config directory: a non-empty CRAFT_CONFIG_DIR wins, otherwise
 * `<home>/.smith`. Pure; `CONFIG_DIR` is this evaluated once at load.
 */
export function resolveConfigDir(env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string {
  const override = env.CRAFT_CONFIG_DIR?.trim();
  return override ? override : join(home, DEFAULT_CONFIG_DIR_NAME);
}

export const CONFIG_DIR = resolveConfigDir();
