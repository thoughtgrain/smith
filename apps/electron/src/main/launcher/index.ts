/**
 * Quick Ask's launcher (docs/lookout/plan.md, phase 1): the Electron side of LauncherHost, and the
 * service with every provider. Registered on the Quick Ask window's channels in main/crafty.
 */

import { execFile } from 'node:child_process'
import { access, readdir, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { app, clipboard, shell } from 'electron'
import { CONFIG_DIR } from '@craft-agent/shared/config/paths'
import {
  applicationsProvider, calculatorProvider, filesProvider, projectsProvider, systemProvider, webProvider,
  type LauncherHost,
} from './providers'
import { LauncherService } from './service'
import { preferredTerminal } from './terminal'

const iconCache = new Map<string, string | null>()

export function electronLauncherHost(): LauncherHost {
  return {
    home: os.homedir(),
    platform: process.platform,
    exec: (file, args, opts = {}) => new Promise((resolve, reject) => {
      execFile(file, args, { signal: opts.signal, timeout: opts.timeoutMs ?? 5000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
        if (err) reject(err)
        else resolve(String(stdout))
      })
    }),
    listDir: dir => readdir(dir),
    isDir: async p => (await stat(p).catch(() => null))?.isDirectory() ?? false,
    exists: async p => access(p).then(() => true, () => false),
    openPath: async p => {
      const error = await shell.openPath(p)
      if (error) throw new Error(error)
    },
    openUrl: url => shell.openExternal(url),
    reveal: p => shell.showItemInFolder(p),
    copy: text => clipboard.writeText(text),
    iconFor: async p => {
      if (iconCache.has(p)) return iconCache.get(p)!
      const icon = await app.getFileIcon(p, { size: 'normal' }).then(i => i.toDataURL(), () => null)
      iconCache.set(p, icon)
      return icon
    },
  }
}

export function createLauncher(host: LauncherHost = electronLauncherHost()): LauncherService {
  return new LauncherService({
    providers: [
      calculatorProvider(host),
      applicationsProvider(host),
      projectsProvider(host, () => preferredTerminal(host)),
      filesProvider(host),
      systemProvider(host),
      webProvider(host),
    ],
    picksFile: path.join(CONFIG_DIR, 'launcher', 'picks.json'),
  })
}
