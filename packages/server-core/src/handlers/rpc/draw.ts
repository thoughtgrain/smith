/**
 * Draw over RPC (`draw:*`, docs/draw/plan.md). Drawings are folders in the
 * workspace; all file work is in @craft-agent/shared/drawings, so this file
 * resolves the workspace, turns storage errors into readable ones and tells
 * the workspace's windows when the list changed.
 */

import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import { getWorkspaceByNameOrId } from '@craft-agent/shared/config'
import { pushTyped, type RpcServer } from '@craft-agent/server-core/transport'
import type { HandlerDeps } from '../handler-deps'

export const HANDLED_CHANNELS = [
  RPC_CHANNELS.draw.LIST,
  RPC_CHANNELS.draw.CREATE,
  RPC_CHANNELS.draw.GET,
  RPC_CHANNELS.draw.SAVE,
  RPC_CHANNELS.draw.DUPLICATE,
  RPC_CHANNELS.draw.TRASH,
  RPC_CHANNELS.draw.ADD_ASSET,
  RPC_CHANNELS.draw.READ_ASSET,
] as const

export function registerDrawHandlers(server: RpcServer, deps: HandlerDeps): void {
  const log = deps.platform.logger

  function rootOf(workspaceId: string): string {
    const workspace = getWorkspaceByNameOrId(workspaceId)
    if (!workspace) throw new Error(`Workspace not found: ${workspaceId}`)
    return workspace.rootPath
  }

  const lib = () => import('@craft-agent/shared/drawings')

  async function changed(workspaceId: string, root: string, slug?: string): Promise<void> {
    try {
      const { listDrawings } = await lib()
      pushTyped(server, RPC_CHANNELS.draw.CHANGED, { to: 'workspace', workspaceId }, workspaceId, listDrawings(root), slug ?? null)
    } catch (error) {
      log.warn('[draw] could not announce the change:', error)
    }
  }

  server.handle(RPC_CHANNELS.draw.LIST, async (_ctx, workspaceId: string) => {
    const { listDrawings } = await lib()
    return listDrawings(rootOf(workspaceId))
  })

  server.handle(RPC_CHANNELS.draw.CREATE, async (_ctx, workspaceId: string, name: string) => {
    const root = rootOf(workspaceId)
    const { createDrawing } = await lib()
    const created = createDrawing(root, typeof name === 'string' ? name : '')
    void changed(workspaceId, root, created.slug)
    return created
  })

  server.handle(RPC_CHANNELS.draw.GET, async (_ctx, workspaceId: string, slug: string) => {
    const { loadDrawing } = await lib()
    return loadDrawing(rootOf(workspaceId), slug)
  })

  server.handle(RPC_CHANNELS.draw.SAVE, async (_ctx, workspaceId: string, slug: string, drawing: unknown, version: string) => {
    const root = rootOf(workspaceId)
    const { saveDrawing } = await lib()
    const saved = saveDrawing(root, slug, drawing, version)
    void changed(workspaceId, root, slug)
    // The editor already has the document it sent; the new version is all it needs back.
    return { slug: saved.slug, version: saved.version }
  })

  server.handle(RPC_CHANNELS.draw.DUPLICATE, async (_ctx, workspaceId: string, slug: string) => {
    const root = rootOf(workspaceId)
    const { duplicateDrawing } = await lib()
    const copy = duplicateDrawing(root, slug)
    void changed(workspaceId, root, copy.slug)
    return copy
  })

  server.handle(RPC_CHANNELS.draw.TRASH, async (_ctx, workspaceId: string, slug: string) => {
    const root = rootOf(workspaceId)
    const { trashDrawing } = await lib()
    trashDrawing(root, slug)
    void changed(workspaceId, root)
  })

  server.handle(RPC_CHANNELS.draw.ADD_ASSET, async (_ctx, workspaceId: string, slug: string, base64: string) => {
    const { addDrawingAsset } = await lib()
    return addDrawingAsset(rootOf(workspaceId), slug, base64)
  })

  server.handle(RPC_CHANNELS.draw.READ_ASSET, async (_ctx, workspaceId: string, slug: string, asset: string) => {
    const { readDrawingAsset } = await lib()
    return readDrawingAsset(rootOf(workspaceId), slug, asset)
  })
}
