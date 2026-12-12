import { describe, expect, test } from 'bun:test'
import {
  applicationsProvider, calculatorProvider, filesProvider, mdfindQuery, projectsProvider, systemProvider, webAddress, webProvider,
  type LauncherHost,
} from '../providers'
import { LauncherService } from '../service'

interface Calls { exec: [string, string[]][]; opened: string[]; copied: string[]; urls: string[]; revealed: string[] }

function fakeHost(over: Partial<LauncherHost> & { dirs?: Record<string, string[]>; files?: string[]; mdfind?: string } = {}): LauncherHost & { calls: Calls } {
  const calls: Calls = { exec: [], opened: [], copied: [], urls: [], revealed: [] }
  const dirs = over.dirs ?? {}
  const files = new Set(over.files ?? [])
  return {
    home: '/Users/b',
    platform: 'darwin',
    exec: async (file, args) => {
      calls.exec.push([file, args])
      if (file === 'mdfind') return over.mdfind ?? ''
      if (file === 'osascript' && args.join(' ').includes('every process')) return 'Safari, Notes, Ghostty'
      return ''
    },
    listDir: async d => { if (!dirs[d]) throw new Error('ENOENT'); return dirs[d]! },
    isDir: async p => p in dirs,
    exists: async p => files.has(p) || p in dirs,
    openPath: async p => { calls.opened.push(p) },
    openUrl: async u => { calls.urls.push(u) },
    reveal: p => { calls.revealed.push(p) },
    copy: t => { calls.copied.push(t) },
    ...over,
    calls,
  }
}

const signal = new AbortController().signal

describe('providers', () => {
  test('the calculator answers and copies a plain number', async () => {
    const host = fakeHost()
    const [r] = await calculatorProvider(host).results('1,200 * 1.1', signal)
    expect(r!.item.title).toBe('1,320')
    await r!.run.copy!()
    expect(host.calls.copied).toEqual(['1320'])
  })

  test('applications come from the app folders and their Utilities', async () => {
    const host = fakeHost({ dirs: { '/Applications': ['Notes Exporter.app', 'Safari.app', 'readme.txt'], '/System/Applications': ['Notes.app'], '/System/Applications/Utilities': ['Terminal.app'] } })
    const items = await applicationsProvider(host).results('note', signal)
    expect(items.map(i => i.item.title).sort()).toEqual(['Notes', 'Notes Exporter'])
    const notes = items.find(i => i.item.title === 'Notes')!
    await notes.run.open!()
    expect(host.calls.opened).toEqual(['/System/Applications/Notes.app'])
    expect((await applicationsProvider(host).results('term', signal))[0]!.item.title).toBe('Terminal')
  })

  test('files: three letters first, Spotlight query escaped, ~/Library and dot folders left out', async () => {
    const host = fakeHost({ mdfind: '/Users/b/Documents/Felucca brief.pdf\n/Users/b/Library/Felucca.plist\n/Users/b/.cache/felucca\n' })
    expect(await filesProvider(host).results('fe', signal)).toEqual([])
    const items = await filesProvider(host).results('felucca', signal)
    expect(items.map(i => i.item.subtitle)).toEqual(['~/Documents/Felucca brief.pdf'])
    expect(host.calls.exec[0]).toEqual(['mdfind', ['-onlyin', '/Users/b', 'kMDItemDisplayName == "*felucca*"cd']])
    expect(mdfindQuery('a"b*c\\')).toBe('kMDItemDisplayName == "*a\\"b\\*c\\\\*"cd')
  })

  test('projects are folders in ~/projects with .git or .context', async () => {
    const host = fakeHost({ dirs: { '/Users/b/projects': ['felucca', 'scratch', '.hidden'], '/Users/b/projects/felucca': [], '/Users/b/projects/scratch': [] }, files: ['/Users/b/projects/felucca/.git'] })
    const items = await projectsProvider(host).results('fel', signal)
    expect(items.map(i => i.item.title)).toEqual(['felucca'])
    expect(await projectsProvider(host).results('scr', signal)).toEqual([])
  })

  test('Open in uses Rex when it is installed, then Ghostty, then Terminal', async () => {
    const { preferredTerminal } = await import('../terminal')
    expect(await preferredTerminal(fakeHost({ files: ['/Applications/Rex.app', '/Applications/Ghostty.app'] }))).toBe('Rex')
    expect(await preferredTerminal(fakeHost({ files: ['/Users/b/Applications/Ghostty.app'] }))).toBe('Ghostty')
    expect(await preferredTerminal(fakeHost())).toBe('Terminal')
    const host = fakeHost({ dirs: { '/Users/b/projects': ['felucca'], '/Users/b/projects/felucca': [] }, files: ['/Users/b/projects/felucca/.git'] })
    const [r] = await projectsProvider(host, async () => 'Rex').results('fel', signal)
    expect(r!.item.actions[1]!.title).toBe('Open in Rex')
    await r!.run.terminal!()
    expect(host.calls.exec.at(-1)).toEqual(['open', ['-a', 'Rex', '/Users/b/projects/felucca']])
  })

  test('system commands match by name or alias; Empty Trash asks first', async () => {
    const host = fakeHost()
    const items = await systemProvider(host).results('trash', signal)
    expect(items[0]!.item.title).toBe('Empty Trash')
    expect(items[0]!.item.actions[0]!.confirm).toContain('can\'t be undone')
    expect((await systemProvider(host).results('dark', signal))[0]!.item.title).toBe('Turn Dark Mode On or Off')
  })

  test('quit names only running apps, passed as an argument, never script text', async () => {
    const host = fakeHost()
    const items = await systemProvider(host).results('quit saf', signal)
    const quit = items.find(i => i.item.title === 'Quit Safari')!
    await quit.run.run!()
    const last = host.calls.exec.at(-1)!
    expect(last[0]).toBe('osascript')
    expect(last[1].at(-1)).toBe('Safari')
    expect(last[1][1]).not.toContain('Safari')
    expect((await systemProvider(host).results('quit "; do shell script "x', signal)).filter(i => i.item.id.startsWith('quit:'))).toEqual([])
  })

  test('web addresses: bare domains and http(s) only', async () => {
    expect(webAddress('halfwayaudio.com')).toBe('https://halfwayaudio.com/')
    expect(webAddress('https://x.dev/a?b=1')).toBe('https://x.dev/a?b=1')
    for (const no of ['javascript:alert(1)', 'file:///etc/passwd', 'two words.com', 'notes', '2.4.1']) expect(webAddress(no)).toBeNull()
    const host = fakeHost()
    const [r] = await webProvider(host).results('halfwayaudio.com', signal)
    await r!.run.open!()
    expect(host.calls.urls).toEqual(['https://halfwayaudio.com/'])
  })
})

describe('service', () => {
  test('ranks, puts the top hit first, runs by ids, and learns the pick', async () => {
    const host = fakeHost({ dirs: { '/Applications': ['Notes.app', 'Notion.app'] } })
    const service = new LauncherService({ providers: [applicationsProvider(host), calculatorProvider(host)], picksFile: null })
    const first = await service.search('no')
    expect(first.items.map(i => i.title)).toEqual(['Notes', 'Notion'])
    expect(await service.run('app:/Applications/Notion.app', 'open')).toEqual({ outcome: 'close' })
    for (let i = 0; i < 5; i++) await service.run('app:/Applications/Notion.app', 'open')
    expect((await service.search('no')).items[0]!.title).toBe('Notion')
  })

  test('a result from an older search, or an unknown action, is refused', async () => {
    const host = fakeHost({ dirs: { '/Applications': ['Notes.app'] } })
    const service = new LauncherService({ providers: [applicationsProvider(host)], picksFile: null })
    await service.search('notes')
    expect((await service.run('app:/Applications/Notes.app', 'rm')).outcome).toBe('message')
    await service.search('zzz')
    expect((await service.run('app:/Applications/Notes.app', 'open')).outcome).toBe('message')
    expect(host.calls.opened).toEqual([])
  })
})
