import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { QUICK_ASK_DOUBLE_TAP_VALUES, QUICK_ASK_OPEN_WITH_VALUES, setPersistedQuickAskEnabled } from '@smith/shared/config'
import { normalizeThinkingLevel } from '@smith/shared/agent/thinking-levels'
import {
  QUICK_ASK_TRANSFORM_MAX_CHARS,
  type QuickAskDoubleTap,
  type QuickAskFollowStrategy,
  type QuickAskInsertRequest,
  type QuickAskMetric,
  type QuickAskOpenWith,
  type QuickAskPermissionKind,
  type QuickAskPoint,
  type QuickAskSessionModel,
  type QuickAskTargetRef,
  type QuickAskTransformRequest,
} from '../../shared/quick-ask'
import { QuickAskController, type QuickAskDeps } from './controller'
import { parseTransform } from './transform-prompt'
import { createLauncher } from '../launcher'

export { QuickAskController } from './controller'

const FOLLOW_STRATEGIES: QuickAskFollowStrategy[] = ['off', 'poll', 'mousemove']
const PERMISSION_KINDS: QuickAskPermissionKind[] = ['accessibility', 'screen', 'automation']
/** A language, with a script for Chinese ("hu", "zh-Hant"): what the pie's Translate sends. */
const LANGUAGE_CODE = /^[a-z]{2,3}(-[A-Z][a-z]{3})?$/

/** Only well-formed fields go on; createSession resolves them like any new session's options. */
function sessionModel(value: unknown): QuickAskSessionModel {
  if (!value || typeof value !== 'object') return {}
  const fields = value as Record<string, unknown>
  const text = (field: unknown) => (typeof field === 'string' && field.length > 0 && field.length <= 200 ? field : undefined)
  return {
    llmConnection: text(fields.llmConnection),
    model: text(fields.model),
    thinkingLevel: normalizeThinkingLevel(fields.thinkingLevel),
  }
}

/** A session reference, or null for a new session each time. */
function targetRef(value: unknown): QuickAskTargetRef | null {
  if (value === null || value === undefined) return null
  const fields = (typeof value === 'object' ? value : {}) as Record<string, unknown>
  const { workspaceId, sessionId } = fields
  if (typeof workspaceId !== 'string' || !workspaceId || typeof sessionId !== 'string' || !sessionId) throw new Error('Invalid target')
  return { workspaceId, sessionId }
}

function windowPoint(value: unknown): QuickAskPoint {
  const fields = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const { x, y } = fields
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Invalid point')
  return { x, y }
}

function transformRequest(value: unknown): QuickAskTransformRequest {
  const fields = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const transform = parseTransform(fields.transform)
  const { invocationId, text } = fields
  if (!transform || typeof invocationId !== 'string' || typeof text !== 'string' || !text.trim()) throw new Error('Invalid transform request')
  if (text.length > QUICK_ASK_TRANSFORM_MAX_CHARS) throw new Error(`The selection is too long for this (over ${QUICK_ASK_TRANSFORM_MAX_CHARS} characters).`)
  const code = fields.languageCode
  const languageCode = transform.kind === 'translate' && typeof code === 'string' && LANGUAGE_CODE.test(code) ? code : undefined
  return { invocationId, transform, text, model: sessionModel(fields.model), languageCode }
}

/**
 * Create the Quick Ask controller, register its `quickAsk:*` IPC (direct IPC, never on a remote
 * server: Quick Ask is a per-device feature) and start it when the setting is on.
 */
export function initQuickAsk(deps: QuickAskDeps): QuickAskController {
  const quickAsk = new QuickAskController(deps)

  // Settings (any window)
  ipcMain.handle('quickAsk:getStatus', () => quickAsk.status())
  ipcMain.handle('quickAsk:setEnabled', (_event, enabled: unknown) => {
    setPersistedQuickAskEnabled(enabled === true)
    quickAsk.syncWithSetting()
    quickAsk.broadcastTarget()
    return quickAsk.status()
  })
  ipcMain.handle('quickAsk:openPermissionSettings', (_event, kind: unknown) => {
    if (!PERMISSION_KINDS.includes(kind as QuickAskPermissionKind)) throw new Error('Unknown permission')
    return quickAsk.openPermissionSettings(kind as QuickAskPermissionKind)
  })
  ipcMain.handle('quickAsk:requestAccessibility', () => quickAsk.requestAccessibility())
  ipcMain.handle('quickAsk:setFollow', (_event, strategy: unknown) => {
    if (!FOLLOW_STRATEGIES.includes(strategy as QuickAskFollowStrategy)) throw new Error('Unknown follow strategy')
    return quickAsk.setFollow(strategy as QuickAskFollowStrategy)
  })
  ipcMain.handle('quickAsk:setDoubleTap', (_event, value: unknown) => {
    if (!QUICK_ASK_DOUBLE_TAP_VALUES.includes(value as QuickAskDoubleTap)) throw new Error('Unknown double-tap key')
    return quickAsk.setDoubleTap(value as QuickAskDoubleTap)
  })
  ipcMain.handle('quickAsk:setOpenWith', (_event, value: unknown) => {
    if (!QUICK_ASK_OPEN_WITH_VALUES.includes(value as QuickAskOpenWith)) throw new Error('Unknown surface')
    return quickAsk.setOpenWith(value as QuickAskOpenWith)
  })
  // A session's menu in Smith, or the panel's target menu
  ipcMain.handle('quickAsk:setTarget', (event, target: unknown) =>
    quickAsk.setTarget(targetRef(target), quickAsk.isQuickAskWebContents(event.sender.id) ? 'panel' : 'session-menu'))

  // The Quick Ask window only
  const fromQuickAsk = <A extends unknown[], R>(channel: string, handler: (...args: A) => R) => {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]) => {
      if (!quickAsk.isQuickAskWebContents(event.sender.id)) throw new Error(`${channel} is only for the Quick Ask window`)
      return handler(...(args as A))
    })
  }
  fromQuickAsk('quickAsk:nextEvent', () => quickAsk.nextEvent())
  fromQuickAsk('quickAsk:cursor', () => quickAsk.cursor())
  fromQuickAsk('quickAsk:setInteractive', (interactive: unknown) => quickAsk.setInteractive(interactive === true))
  fromQuickAsk('quickAsk:focusPanel', (invocationId: unknown) => quickAsk.focusPanel(String(invocationId)))
  fromQuickAsk('quickAsk:hide', (reason: unknown) => quickAsk.closePanel(String(reason ?? 'window')))
  fromQuickAsk('quickAsk:resignKey', (invocationId: unknown) => quickAsk.resignKey(String(invocationId)))
  fromQuickAsk('quickAsk:createSession', (invocationId: unknown, model: unknown) => quickAsk.createSession(String(invocationId), sessionModel(model)))
  fromQuickAsk('quickAsk:listSessions', (invocationId: unknown) => quickAsk.listSessions(String(invocationId)))
  fromQuickAsk('quickAsk:insert', (request: unknown) => {
    const r = request as Partial<QuickAskInsertRequest> | null
    if (!r || typeof r.text !== 'string' || !r.text || typeof r.invocationId !== 'string') throw new Error('Invalid insert request')
    const mode = r.mode === 'type' || r.mode === 'paste' ? r.mode : 'auto'
    return quickAsk.insert({ invocationId: r.invocationId, text: r.text, mode, confirm: r.confirm === true })
  })
  fromQuickAsk('quickAsk:captureRegion', (invocationId: unknown) => quickAsk.captureRegion(String(invocationId)))
  fromQuickAsk('quickAsk:useRecentScreenshot', (invocationId: unknown) => quickAsk.useRecentScreenshot(String(invocationId)))
  fromQuickAsk('quickAsk:openInSmith', (workspaceId: unknown, sessionId: unknown) => quickAsk.openInSmith(String(workspaceId), String(sessionId)))
  fromQuickAsk('quickAsk:openSmith', (invocationId: unknown) => quickAsk.openSmith(String(invocationId)))
  fromQuickAsk('quickAsk:warp', (invocationId: unknown, point: unknown) => quickAsk.warp(String(invocationId), windowPoint(point)))
  fromQuickAsk('quickAsk:transform', (request: unknown) => quickAsk.transform(transformRequest(request)))
  // The launcher (docs/lookout/plan.md, phase 1): results carry ids only; actions run here
  const launcher = createLauncher()
  fromQuickAsk('quickAsk:launcherSearch', (query: unknown) => launcher.search(typeof query === 'string' ? query : ''))
  fromQuickAsk('quickAsk:launcherRun', (itemId: unknown, actionId: unknown) => launcher.run(String(itemId), String(actionId)))
  fromQuickAsk('quickAsk:metric', (metric: unknown) => {
    if (metric && typeof metric === 'object' && typeof (metric as QuickAskMetric).kind === 'string') quickAsk.rendererMetric(metric as QuickAskMetric)
  })

  quickAsk.syncWithSetting()
  return quickAsk
}
