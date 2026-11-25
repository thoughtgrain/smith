/**
 * Newt's writing library over RPC (`writing:*`). The library is one folder on this machine
 * (Settings, default ~/knowledge/writing), so these channels are local-only and take no
 * workspace. All file work is in @craft-agent/shared/writing; this file only resolves the root,
 * watches it, and turns path errors into readable ones.
 *
 * The watcher starts on the first request, follows a root change, and pushes `writing:changed`
 * to every client (debounced), so the navigator updates when a draft changes in another editor,
 * through Git or sync, or from another window.
 */

import { watch, type FSWatcher } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import { getWritingLibraryPath, setWritingLibraryPath } from '@craft-agent/shared/config'
import { pushTyped, type RpcServer } from '@craft-agent/server-core/transport'
import type { HandlerDeps } from '../handler-deps'

export const HANDLED_CHANNELS = [
  RPC_CHANNELS.writing.GET_LIBRARY,
  RPC_CHANNELS.writing.READ,
  RPC_CHANNELS.writing.WRITE,
  RPC_CHANNELS.writing.CREATE,
  RPC_CHANNELS.writing.CREATE_FOLDER,
  RPC_CHANNELS.writing.MOVE,
  RPC_CHANNELS.writing.SET_FLAGS,
  RPC_CHANNELS.writing.TRASH,
  RPC_CHANNELS.writing.GET_ROOT,
  RPC_CHANNELS.writing.SET_ROOT,
] as const

const CHANGE_DEBOUNCE_MS = 250

export function registerWritingHandlers(server: RpcServer, deps: HandlerDeps): void {
  const log = deps.platform.logger
  let watcher: FSWatcher | null = null
  let watchedRoot: string | null = null
  let pending: Set<string> | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  async function lib() {
    return import('@craft-agent/shared/writing')
  }

  async function currentRoot(): Promise<string> {
    const { DEFAULT_WRITING_LIBRARY } = await lib()
    return resolve(getWritingLibraryPath() ?? DEFAULT_WRITING_LIBRARY)
  }

  function flush(): void {
    timer = null
    const paths = pending ? [...pending] : undefined
    pending = null
    pushTyped(server, RPC_CHANNELS.writing.CHANGED, { to: 'all' }, paths && paths.length ? { paths } : {})
  }

  function noteChange(path?: string): void {
    if (path) (pending ??= new Set()).add(path.split('\\').join('/'))
    if (!timer) timer = setTimeout(flush, CHANGE_DEBOUNCE_MS)
  }

  function startWatching(root: string): void {
    if (watchedRoot === root && watcher) return
    watcher?.close()
    watcher = null
    watchedRoot = root
    try {
      // Recursive watching works on macOS and Windows, and on Linux from Node 20; where it
      // doesn't, the navigator still refreshes after this app's own changes and on focus
      watcher = watch(root, { recursive: true, persistent: false }, (_event, file) => noteChange(file ?? undefined))
      watcher.on('error', err => log.warn('[writing] watcher stopped:', err))
    } catch (err) {
      log.warn('[writing] could not watch the library:', err)
    }
  }

  async function withRoot<T>(fn: (root: string) => Promise<T>): Promise<T> {
    const root = await currentRoot()
    const { ensureLibrary } = await lib()
    await ensureLibrary(root)
    startWatching(root)
    return fn(root)
  }

  server.handle(RPC_CHANNELS.writing.GET_ROOT, async () => currentRoot())

  server.handle(RPC_CHANNELS.writing.SET_ROOT, async (_ctx, path: string | null) => {
    if (path !== null && (typeof path !== 'string' || !isAbsolute(path))) {
      throw new Error('The writing library needs a full folder path')
    }
    if (!setWritingLibraryPath(path ?? undefined)) throw new Error('Could not save the writing library folder')
    const root = await currentRoot()
    const { ensureLibrary } = await lib()
    await ensureLibrary(root)
    startWatching(root)
    noteChange()
    return root
  })

  server.handle(RPC_CHANNELS.writing.GET_LIBRARY, async () =>
    withRoot(async root => (await lib()).loadWritingLibrary(root)))

  server.handle(RPC_CHANNELS.writing.READ, async (_ctx, path: string) =>
    withRoot(async root => (await lib()).readWritingFile(root, path)))

  server.handle(RPC_CHANNELS.writing.WRITE, async (_ctx, path: string, content: string, baseHash: string | null) => {
    if (typeof content !== 'string') throw new Error('A draft is text')
    return withRoot(async root => (await lib()).writeWritingFile(root, path, content, baseHash ?? null))
  })

  server.handle(RPC_CHANNELS.writing.CREATE, async (_ctx, title: string, folder?: string) =>
    withRoot(async root => (await lib()).createWritingDraft(root, String(title ?? ''), folder ?? '')))

  server.handle(RPC_CHANNELS.writing.CREATE_FOLDER, async (_ctx, folder: string) =>
    withRoot(async root => (await lib()).createWritingFolder(root, folder)))

  server.handle(RPC_CHANNELS.writing.MOVE, async (_ctx, fromPath: string, toPath: string) =>
    withRoot(async root => (await lib()).moveWritingFile(root, fromPath, toPath)))

  server.handle(RPC_CHANNELS.writing.SET_FLAGS, async (_ctx, path: string, flags: { starred?: boolean; pinned?: boolean }) =>
    withRoot(async root => {
      await (await lib()).setWritingFlags(root, path, {
        ...(typeof flags?.starred === 'boolean' ? { starred: flags.starred } : {}),
        ...(typeof flags?.pinned === 'boolean' ? { pinned: flags.pinned } : {}),
      })
      noteChange(path)
    }))

  server.handle(RPC_CHANNELS.writing.TRASH, async (_ctx, path: string) =>
    withRoot(async root => (await lib()).trashWritingFile(root, path)))
}
