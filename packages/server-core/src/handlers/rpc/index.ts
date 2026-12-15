import type { RpcServer } from '@smith/server-core/transport'
import type { HandlerDeps } from '../handler-deps'

import { registerAuthHandlers } from './auth'
import { registerAutomationsHandlers } from './automations'
import { registerDecisionsHandlers } from './decisions'
import { registerFilesHandlers } from './files'
import { registerLabelsHandlers } from './labels'
import { registerLlmConnectionsHandlers } from './llm-connections'
import { registerOAuthHandlers } from './oauth'
import { registerResourcesHandlers } from './resources'
import { registerOnboardingHandlers } from './onboarding'
import { cleanupSessionFileWatchForClient, registerSessionsHandlers } from './sessions'
export { registerSessionsHandlers, cleanupSessionFileWatchForClient } from './sessions'
import { cleanupPrWatchForClient, registerPrWatchHandlers } from './pr-watch'
import { registerCodingReposHandlers } from './coding-repos'
import { registerServerHandlers } from './server'
import type { ServerHandlerContext } from '../../bootstrap/headless-start'
export type { ServerHandlerContext } from '../../bootstrap/headless-start'
export { getHealthCheck } from './server'
import { registerSettingsHandlers } from './settings'
import { registerProjectsHandlers } from './projects'
import { registerPagesHandlers } from './pages'
import { registerWritingHandlers } from './writing'
import { registerFeedHandlers } from './feed'
import { registerWorkbenchHandlers } from './workbench'
import { registerDrawAskHandler, registerDrawHandlers } from './draw'
import { registerShoppingHandlers } from './shopping'
import { featureServer } from './feature-gate'
import { registerSkillsHandlers } from './skills'
import { registerSourcesHandlers } from './sources'
import { registerStatusesHandlers } from './statuses'
import { registerIconsHandlers } from './icons'
import { registerModulesHandlers } from './modules'
import { registerHomeHandlers } from './home'
import { registerLearningHandlers } from './learning'
import { registerTodosHandlers } from './todos'
import { registerFitnessHandlers } from './fitness'
import { registerPrivacyHandlers } from './privacy'
import { registerSystemCoreHandlers } from './system'
import { registerTasksHandlers } from './tasks'
import { registerTransferHandlers } from './transfer'
import { registerWorkspaceCoreHandlers } from './workspace'
import { registerMessagingHandlers } from './messaging'

export function registerCoreRpcHandlers(
  server: RpcServer,
  deps: HandlerDeps,
  serverCtx?: ServerHandlerContext,
): void {
  registerAuthHandlers(server, deps)
  registerAutomationsHandlers(server, deps)
  registerDecisionsHandlers(server, deps)
  registerFilesHandlers(server, deps)
  registerLabelsHandlers(server, deps)
  registerLlmConnectionsHandlers(server, deps)
  registerOAuthHandlers(server, deps)
  registerOnboardingHandlers(server, deps)
  registerResourcesHandlers(server, deps)
  registerSessionsHandlers(server, deps)
  if (serverCtx) registerServerHandlers(server, deps, serverCtx)
  registerSettingsHandlers(server, deps)
  registerProjectsHandlers(server, deps)
  registerPagesHandlers(server, deps)
  // Smith's feature modules: each refuses its channels while it's off (Settings → Features)
  registerWritingHandlers(featureServer(server, 'writing'), deps)
  registerFeedHandlers(featureServer(server, 'feed'), deps)
  registerWorkbenchHandlers(featureServer(server, 'workbench'), deps)
  registerDrawHandlers(featureServer(server, 'draw'), deps)
  registerDrawAskHandler(featureServer(server, 'draw'), deps)
  registerShoppingHandlers(featureServer(server, 'shopping'), deps)
  registerPrWatchHandlers(server, deps)
  registerCodingReposHandlers(server, deps)
  registerSkillsHandlers(server, deps)
  registerSourcesHandlers(server, deps)
  registerStatusesHandlers(server, deps)
  registerIconsHandlers(server, deps)
  registerModulesHandlers(server, deps)
  registerHomeHandlers(server, deps)
  registerLearningHandlers(server, deps)
  registerTodosHandlers(server, deps)
  registerFitnessHandlers(server, deps)
  registerPrivacyHandlers(server, deps)
  registerSystemCoreHandlers(server, deps)
  registerTasksHandlers(server, deps)
  registerTransferHandlers(server)
  registerWorkspaceCoreHandlers(server, deps)
  registerMessagingHandlers(server, deps)
}

/** Per-client server state to drop when a client disconnects (session file watches, PR watches). */
export function cleanupRpcClientResources(clientId: string): void {
  cleanupSessionFileWatchForClient(clientId)
  cleanupPrWatchForClient(clientId)
}
