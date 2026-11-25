import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import { getWorkspaceByNameOrId } from '@craft-agent/shared/config'
import type { IconTarget } from '@craft-agent/shared/icons/set-entity-icon'
import type { RpcServer } from '@craft-agent/server-core/transport'
import type { HandlerDeps } from '../handler-deps'

export const HANDLED_CHANNELS = [
  RPC_CHANNELS.icons.SET,
] as const

const KINDS = new Set(['source', 'skill', 'status'])

export function registerIconsHandlers(server: RpcServer, _deps: HandlerDeps): void {
  // Set (or with null, clear) one entity's icon. The picker only offers glyphs, so anything
  // else is refused in setEntityIcon. The write lands in the workspace folder and the config
  // watcher broadcasts the matching *:changed event, so there's nothing to push from here.
  server.handle(RPC_CHANNELS.icons.SET, async (_ctx, workspaceId: string, target: IconTarget, icon: string | null) => {
    const workspace = getWorkspaceByNameOrId(workspaceId)
    if (!workspace) throw new Error('Workspace not found')
    if (!target || !KINDS.has(target.kind) || typeof target.id !== 'string' || !target.id) {
      throw new Error('Icon target must be { kind: source | skill | status, id }')
    }
    const { setEntityIcon } = await import('@craft-agent/shared/icons/set-entity-icon')
    return setEntityIcon(workspace.rootPath, target, icon ?? null)
  })
}
