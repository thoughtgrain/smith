import path from 'node:path'
import type { LauncherHost } from './providers'

/** The terminal "Open in" uses: Rex when it's installed, else Ghostty, else Terminal */
export async function preferredTerminal(host: LauncherHost): Promise<string> {
  for (const app of ['Rex', 'Ghostty']) {
    for (const dir of ['/Applications', path.join(host.home, 'Applications')]) {
      if (await host.exists(path.join(dir, `${app}.app`))) return app
    }
  }
  return 'Terminal'
}
