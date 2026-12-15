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
  RPC_CHANNELS.draw.THUMBNAIL,
  RPC_CHANNELS.draw.ASK,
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

  // Thumbnails are rebuilt only when the drawing file changed (its size and mtime); the library
  // asks for every tile each time it opens, and most drawings haven't moved since last time.
  const thumbnails = new Map<string, { stamp: string; thumb: import('@craft-agent/shared/drawings').DrawingThumbnail }>()
  server.handle(RPC_CHANNELS.draw.THUMBNAIL, async (_ctx, workspaceId: string, slug: string) => {
    const root = rootOf(workspaceId)
    const { drawingThumbnail, drawingFileStamp } = await lib()
    const key = `${root}\0${slug}`
    const stamp = drawingFileStamp(root, slug)
    const hit = thumbnails.get(key)
    if (hit && hit.stamp === stamp) return hit.thumb
    const thumb = drawingThumbnail(root, slug)
    thumbnails.set(key, { stamp, thumb })
    if (thumbnails.size > 500) thumbnails.delete(thumbnails.keys().next().value!)
    return thumb
  })
}

/**
 * The AI panel (`draw:ask`): a request about the open drawing goes to a chat on the workspace's
 * default connection, which changes the drawing through Draw's session tools. Each change reaches
 * the editor as `draw:changed` with its ops; the end of the turn comes back as `draw:askDone`.
 * Asking again with the same session continues that chat.
 */
export function registerDrawAskHandler(server: RpcServer, deps: HandlerDeps): void {
  const log = deps.platform.logger
  const sessions = deps.sessionManager
  /** Chat → the drawing it's about, for the end-of-turn push */
  const asks = new Map<string, { workspaceId: string; slug: string }>()

  sessions?.onTurnComplete?.(sessionId => {
    const ask = asks.get(sessionId)
    if (ask) pushTyped(server, RPC_CHANNELS.draw.ASK_DONE, { to: 'workspace', workspaceId: ask.workspaceId }, { ...ask, sessionId })
  })

  server.handle(RPC_CHANNELS.draw.ASK, async (_ctx, workspaceId: string, slug: string, req: import('@craft-agent/shared/drawings/types').DrawAskRequest) => {
    if (!sessions) throw new Error('Chats aren\'t available here')
    if (!req || typeof req.text !== 'string' || !req.text.trim()) throw new Error('Say what to make or change')
    const workspace = getWorkspaceByNameOrId(workspaceId)
    if (!workspace) throw new Error(`Workspace not found: ${workspaceId}`)
    const [{ loadDrawing, buildDrawAskMessage }, { outline }] = await Promise.all([import('@craft-agent/shared/drawings'), import('@craft-agent/draw')])
    const { drawing } = loadDrawing(workspace.rootPath, slug)
    const selection = Array.isArray(req.selection) ? req.selection.filter((id: string) => typeof id === 'string' && drawing.nodes[id]).slice(0, 50) : []
    const shown = selection.length
      ? selection.map((id: string) => outline(drawing, { root: id, maxLines: 120 })).join('\n')
      : outline(drawing, { root: drawing.pages.some(p => p.id === req.pageId) ? req.pageId : drawing.pages[0]!.id, depth: 3, maxLines: 150 })
    const body = buildDrawAskMessage(slug, drawing.name, { ...req, selection, text: req.text.slice(0, 8000) }, shown)
    let sessionId = typeof req.sessionId === 'string' && sessions.getSessionSnapshot?.(req.sessionId) ? req.sessionId : null
    if (!sessionId) {
      const session = await sessions.createSession(workspace.id, { name: `Draw: ${req.text.trim().split('\n')[0]!.slice(0, 60)}` })
      sessionId = session.id
    }
    asks.set(sessionId, { workspaceId: workspace.id, slug })
    void sessions.sendMessage(sessionId, body).catch(err => log.warn?.(`[draw] ask in ${sessionId} didn't start:`, err))
    return { sessionId }
  })
}
