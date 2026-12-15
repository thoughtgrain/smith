export type RecentDirScenario = 'none' | 'few' | 'many'

const RECENT_DIR_SCENARIO_DATA: Record<RecentDirScenario, string[]> = {
  none: [],
  few: [
    '/Users/demo/projects/smith-agent',
    '/Users/demo/projects/smith-agent/apps/electron',
    '/Users/demo/projects/smith-agent/packages/shared',
  ],
  many: [
    '/Users/demo/projects/smith-agent',
    '/Users/demo/projects/smith-agent/apps/electron',
    '/Users/demo/projects/smith-agent/apps/viewer',
    '/Users/demo/projects/smith-agent/apps/cli',
    '/Users/demo/projects/smith-agent/packages/shared',
    '/Users/demo/projects/smith-agent/packages/server-core',
    '/Users/demo/projects/smith-agent/packages/pi-agent-server',
    '/Users/demo/projects/smith-agent/packages/ui',
    '/Users/demo/projects/smith-agent/scripts',
  ],
}

/** Return a copy of the fixture list for the selected scenario. */
export function getRecentDirsForScenario(scenario: RecentDirScenario): string[] {
  return [...RECENT_DIR_SCENARIO_DATA[scenario]]
}
