/**
 * Draw tool callbacks: the backend of draw_list, draw_get, draw_create, draw_add, draw_update and
 * draw_remove (session-tools-core handlers/draw.ts). SessionManager wires one per session, bound to
 * its workspace.
 *
 * Layers are built from specs by @craft-agent/draw's buildFromSpec and changed with propsFromSpec,
 * then applied with applyDrawingOps (shared/drawings), which reflows auto layout, checks the result
 * with parseDrawing and saves it against the version it read. Every change goes to the host as a
 * DrawingChange, so an open editor applies the same ops as one undo step instead of reloading.
 */

import type { DrawToolCallbacks, DrawToolChange } from '@craft-agent/session-tools-core'
import type { DrawingChange } from '@craft-agent/shared/drawings'

export interface DrawToolCallbacksDeps {
  workspaceRootPath: string
  /** The chat these tools act for; recorded on the drawings it creates */
  sessionId?: string
  /** After a change: the host tells the workspace's windows (draw:changed with the change) */
  onChanged?: (slug: string, change: DrawingChange | null) => void
}

export function buildDrawToolCallbacks(deps: DrawToolCallbacksDeps): DrawToolCallbacks {
  const root = deps.workspaceRootPath
  const draw = () => import('@craft-agent/draw')
  const store = () => import('@craft-agent/shared/drawings')

  async function apply(slug: string, ops: import('@craft-agent/draw').Op[], label: string, ids: string[], notes: string[]): Promise<DrawToolChange> {
    const { applyDrawingOps } = await store()
    const { outline } = await draw()
    if (ops.length === 0) {
      const { loadDrawing } = await store()
      return { slug, ids, notes: [...notes, 'Nothing to change'], outline: outline(loadDrawing(root, slug).drawing, { maxLines: 200 }) }
    }
    const { drawing, change } = applyDrawingOps(root, slug, ops, label)
    deps.onChanged?.(slug, change)
    // What was made, when something was; otherwise the whole drawing, shortened
    const text = ids.length === 1 ? outline(drawing, { root: ids[0], maxLines: 200 }) : outline(drawing, { maxLines: 200 })
    return { slug, ids, notes, outline: text }
  }

  return {
    async list() {
      const { listDrawings } = await store()
      return listDrawings(root)
    },
    async get(slug, rootId, depth) {
      const [{ loadDrawing }, { outline, tokensOutline }] = await Promise.all([store(), draw()])
      const doc = loadDrawing(root, slug).drawing
      const layers = outline(doc, { root: rootId, depth, maxLines: 800 })
      // The whole drawing comes with its variables and styles; one layer doesn't need them
      return rootId || (!doc.variables?.length && !doc.styles?.length) ? layers : `${tokensOutline(doc)}\n\n${layers}`
    },
    async create(name) {
      const { createDrawing, listDrawings } = await store()
      const made = createDrawing(root, name, { sessionId: deps.sessionId })
      deps.onChanged?.(made.slug, null)
      return listDrawings(root).find(d => d.slug === made.slug) ?? { slug: made.slug, name: made.drawing.name, pages: 1, layers: 0, updatedAt: new Date().toISOString() }
    },
    async add(slug, parent, layers, index, label) {
      const [{ loadDrawing }, { buildFromSpec }] = await Promise.all([store(), draw()])
      const doc = loadDrawing(root, slug).drawing
      const built = buildFromSpec(doc, parent ?? doc.pages[0]!.id, layers as import('@craft-agent/draw').NodeSpec[], { index })
      return apply(slug, built.ops, label || 'Add layers', built.ids, built.notes)
    },
    async update(slug, changes, label) {
      const [{ loadDrawing }, { propsFromSpec }] = await Promise.all([store(), draw()])
      const doc = loadDrawing(root, slug).drawing
      const notes: string[] = []
      const ops: import('@craft-agent/draw').Op[] = []
      for (const c of changes) {
        if (!doc.nodes[c.id]) { notes.push(`There's no layer ${c.id}; skipped`); continue }
        const { props, notes: n } = propsFromSpec(doc, c.id, c.set as import('@craft-agent/draw').NodeSpec)
        notes.push(...n)
        if (Object.keys(props).length) ops.push({ type: 'set', id: c.id, props })
      }
      return apply(slug, ops, label || 'Change layers', [], notes)
    },
    async tokens(slug, spec, label) {
      const [{ loadDrawing }, { applyTokensSpec, randomId, tokensOutline }] = await Promise.all([store(), draw()])
      const doc = loadDrawing(root, slug).drawing
      const { ops, notes } = applyTokensSpec(doc, spec as import('@craft-agent/draw').TokensSpec, randomId)
      const change = await apply(slug, ops, label || 'Variables and styles', [], notes)
      // Show the tokens as they are now, then the layers
      const { loadDrawing: reload } = await store()
      return { ...change, outline: `${tokensOutline(reload(root, slug).drawing)}\n\n${change.outline}` }
    },
    async remove(slug, ids, label) {
      const [{ loadDrawing }, { deleteLayers }] = await Promise.all([store(), draw()])
      const doc = loadDrawing(root, slug).drawing
      const known = ids.filter(id => doc.nodes[id])
      const notes = ids.filter(id => !doc.nodes[id]).map(id => `There's no layer ${id}; skipped`)
      return apply(slug, deleteLayers(doc, known), label || 'Remove layers', [], notes)
    },
  }
}
