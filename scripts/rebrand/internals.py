"""
The second rename: Craft's internal names become Smith's.

The first pass (rules.py) renamed everything a person sees and left the internal code names alone,
so upstream Craft Agents releases would keep merging. Smith no longer takes upstream releases, so
this pass renames the rest: package scope, environment variables, Quick Ask's old "Crafty" names,
Craft-named classes and helpers, the page protocol id and the saved-data markers. Smith is
installed clean, so nothing here keeps the old names working.

What stays, and why (PROTECT below):
- Craft Docs, the notes product: Smith still connects to a Craft space as a source.
- Links to upstream (craft-agents-oss) and the OAuth relay host (thecraftagents.com, an outside
  service the Web UI still signs in through).
- Made-up test values that only happen to contain "craft" (craft-kb, craft-msg-1, fakeCraft).
- "crafted" as an English word (product data).
LICENSE, NOTICE, TRADEMARK.md, PORTED.md, release notes and the rebrand notes are never touched.

Usage:  python3 scripts/rebrand/internals.py            # dry run: counts per rule, moves
        python3 scripts/rebrand/internals.py --apply    # rewrite files and git mv paths
"""

from __future__ import annotations

import re
import subprocess
import sys
from collections import Counter
from fnmatch import fnmatch
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

EXCLUDE = [
    'LICENSE', 'LICENSE.*', 'NOTICE', 'TRADEMARK.md', 'PORTED.md',
    '**/release-notes/**', 'apps/electron/resources/smith-notes/**',
    'packages/shared/src/release-notes/smith.ts',
    'docs/smith-rename-audit.md', 'docs/rebrand.md', 'scripts/rebrand/**',
    # Written by hand; tells where Smith came from
    'README.md',
    # History of the first rename and the icon decision, which name Craft on purpose
    'docs/writing/icons-plan.md', 'docs/writing/view-plan.md',
    '*.png', '*.jpg', '*.jpeg', '*.gif', '*.webp', '*.icns', '*.ico', '*.pdf', '*.woff', '*.woff2',
    '*.ttf', '*.otf', '*.zip', '*.node', '*.wasm', '*.mp3', '*.mp4', '*.dmg',
]

# Masked before any rule runs and restored after, so no rule can reach them
PROTECT = [
    r'thecraftagents\.com', r'craft-ai-agents', r'craft-agents-oss', r'craftdocs[\w.-]*',
    r'mcp\.craft\.do', r'craft\.do\b', r'Craft (?:MCP|[Dd]ocs|document|space|iOS|Connect|Technologies|Admin|App\b|token|session has)',
    r'\{source:Craft\}', r'Log In with Craft', r'loginWithCraft', r'Craft Docs Ltd', r'based on Craft',
    r'Craft Agents v\d[\w.]*', r'craft-kb', r'craft-msg-\d+', r'fakeCraft', r'[Cc]rafted\b',
    r'"craft-private"', r"'craft-private'", r'craft_read', r'craft_write',
    # Craft Docs source slugs and tool names in tests and examples
    r'craft-mcp', r'craft-my-space', r'craft-public', r'craft-growth', r'mcp__(?:sources__)?craft__\w+',
    r'''(?<=['"])craft(?=['"])''', r'\{ craft: ', r'Craft - Slack', r"Craft's window", r'Craft metadata',
]

# (name, pattern, replacement, reason). Applied in order to every line of every included file.
TEXT_RULES: list[tuple[str, str, str, str]] = [
    ('scope', r'@craft-agent/', '@smith/', 'Package scope'),
    ('root-name', r'"name": "craft-agent"', '"name": "smith"', 'Root workspace name'),
    ('eslint-plugin', r'(?<![@\w./-])craft-agent/(?=[a-z])', 'smith/', "Smith's eslint plugin prefix (rule ids)"),
    ('eslint-plugin-key', r"""(['"])craft-agent\1""", r'\1smith\1', "Smith's eslint plugin key"),
    ('eslint-styles', r'craft-styles', 'smith-styles', "Smith's style eslint plugin"),
    ('cred-key', r'craft-agent-v2', 'smith-v2', 'Credential store key (clean install)'),
    ('file-header', r'CRAFT01', 'SMITH01', 'Encrypted file header (clean install)'),
    ('pages-protocol', r'craft-pages/v', 'smith-pages/v', 'Page bridge protocol id'),
    ('dev-dirs', r'\.craft-agent-', '.smith-', 'Multi-instance dev data folders'),
    ('tmp-dirs', r'craft-agent-test', 'smith-test', 'Test temp folders'),
    ('cli-flag-env', r'CRAFT_AGENTS_CLI', 'SMITH_CLI', 'The smith CLI feature flag'),
    ('quick-ask-env', r'CRAFTY', 'QUICK_ASK', 'Quick Ask constants'),
    ('env', r'(?<![A-Za-z0-9])CRAFT_', 'SMITH_', 'Environment variables and constants'),
    ('env-inner', r'_CRAFT_', '_SMITH_', 'Environment variables naming Craft inside'),
    # Quick Ask (was Crafty)
    ('qa-native', r'crafty-native', 'quick-ask-native', 'Quick Ask native helpers folder'),
    ('qa-kebab', r'crafty-(?=[a-z])', 'quick-ask-', 'Quick Ask file names and ids'),
    ('qa-folder', r'(?<=/)crafty(?=[/\'".])', 'quick-ask', 'Quick Ask folders and modules'),
    ('qa-i18n', r'\.crafty(?=[.\'"])', '.quickAsk', 'Quick Ask i18n keys'),
    ('qa-type', r'Crafty', 'QuickAsk', 'Quick Ask identifiers'),
    ('qa-camel', r'(?<![A-Za-z])crafty(?=[A-Z0-9])', 'quickAsk', 'Quick Ask camelCase identifiers'),
    # Craft in code names
    ('cli', r'CraftAgentsCli', 'SmithCli', 'The smith CLI'),
    ('agents', r'CraftAgents', 'Smith', 'Craft Agents in identifiers'),
    ('agent', r'CraftAgent', 'SmithAgent', 'CraftAgent classes'),
    ('agent-camel', r'(?<![A-Za-z])craftAgent', 'smithAgent', 'craftAgent identifiers'),
    ('to-craft', r'\btoCraft\b', 'toSmith', 'Quick Ask hand-off to the main window'),
    ('open-craft', r'open-craft', 'open-smith', 'Quick Ask action id'),
    ('pascal', r'(?<![A-Za-z])Craft(?=[A-Z])(?!Docs)', 'Smith', 'Craft-prefixed identifiers'),
    ('pascal-inner', r'(?<=[a-z])Craft(?=[A-Z])(?!Docs)', 'Smith', 'Identifiers with Craft inside'),
    ('camel', r'(?<![A-Za-z])craft(?=[A-Z])', 'smith', 'craft-prefixed identifiers'),
    ('kebab-files', r'craft-(?=metadata-schema|cli-flag|agent-bash-patterns|agent-sync)', 'smith-', 'Renamed files'),
    ('cli-flag-file', r'craft-cli-flag', 'smith-cli-flag', 'Renamed test file'),
    # The long tail: Quick Ask's IPC and bridge, DOM events, cookies, flags, temp prefixes
    ('qa-snake', r'crafty_', 'quick_ask_', 'Quick Ask snake_case ids'),
    ('qa-bare', r'(?<![A-Za-z0-9_-])crafty(?![A-Za-z0-9_])', 'quickAsk', 'Quick Ask bridge, channels and log tags'),
    ('suffix', r'(?<=[a-z])Craft\b', 'Smith', 'openInCraft, openCraft and the like'),
    ('dom-events', r'''(?<=['"`])craft:(?=[a-z][a-z-]*['"`])''', 'smith:', 'Custom DOM event names'),
    ('dunder', r'__craft_', '__smith_', 'Injected element ids and markers'),
    ('cli-flags', r'--craft-', '--smith-', 'Window command-line flags'),
    ('cookie', r'craft_session', 'smith_session', 'Web UI session cookie'),
    ('data-attr', r'data-craft-', 'data-smith-', 'Data attributes'),
    ('dev-scheme', r'craftagents(?=\d)', 'smith', 'Dev deep-link schemes'),
    ('kebab', r'(?<![\w.@-])craft-(?=agent|server|theme|dark|light|links|tui|branch-point|substring|pi-session|decide|ls-|clipboard|verdict|permissions|test|workspace|dev|session|launcher)',
     'smith-', 'Binary names, theme ids, temp prefixes and markers'),
    ('kebab-more', r'(?<![\w.@-])craft-(?=platform|paths|sources|kanban|show-background|claude-artifact|validate)',
     'smith-', 'Local eslint plugins, stored keys and temp prefixes'),
    ('open-in', r'open-in-craft', 'open-in-smith', 'Quick Ask action id'),
    ('browser-markers', r'(?<=/\* )craft:(?=[a-z])', 'smith:', "Markers in the browser tool's injected scripts"),
    ('browser-marker-rx', r'/craft:\(', '/smith:(', 'The regex that reads those markers'),
    ('browser-marker-doc', r'`craft:` marker', '`smith:` marker', 'Its comment'),
    ('worktree-branch', r'(?<=[`\'"])craft/(?=\$\{|<session)', 'smith/', 'Git branch prefix for coding sessions'),
    ('glass-class', r'"craft\.window-glass"', '"smith.window-glass"', 'Native window class id'),
    ('cli-run', r'`craft run', '`smith-cli run', 'The CLI command in comments'),
    ('cli-dir', r"'share', 'craft'", "'share', 'smith'", "The CLI's install folder"),
    ('cli-bin', r"(?<=Directory, )'craft'", "'smith'", "The CLI's binary name"),
    ('service-user', r'echo craft\)', 'echo smith)', 'Default service user for the server install'),
]

# Path renames: same idea, applied to tracked file paths
PATH_RULES: list[tuple[str, str]] = [
    (r'crafty-native', 'quick-ask-native'),
    (r'crafty-', 'quick-ask-'),
    (r'(?<=/)crafty(?=/|\.)', 'quick-ask'),
    (r'Crafty', 'QuickAsk'),
    (r'(?<![A-Za-z])crafty(?=[A-Z])', 'quickAsk'),
    (r'CraftAgents', 'Smith'),
    (r'CraftApp', 'SmithApp'),
    (r'craft-(?=metadata-schema|cli-flag|agent-bash-patterns|agent-sync)', 'smith-'),
]

LEFTOVER = re.compile(r'[Cc][Rr][Aa][Ff][Tt]')


def tracked() -> list[str]:
    out = subprocess.run(['git', 'ls-files'], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    return [p for p in out.splitlines() if not any(fnmatch(p, g) or fnmatch(Path(p).name, g) for g in EXCLUDE)]


def mask(line: str, protect: re.Pattern[str]) -> tuple[str, list[str]]:
    kept: list[str] = []

    def sub(m: re.Match[str]) -> str:
        kept.append(m.group(0))
        return f'\x00{len(kept) - 1}\x00'

    return protect.sub(sub, line), kept


def unmask(line: str, kept: list[str]) -> str:
    return re.sub(r'\x00(\d+)\x00', lambda m: kept[int(m.group(1))], line)


def main(apply: bool) -> int:
    protect = re.compile('|'.join(f'(?:{p})' for p in PROTECT))
    rules = [(name, re.compile(pat), rep) for name, pat, rep, _ in TEXT_RULES]
    counts: Counter[str] = Counter()
    changed_files = 0
    leftovers: Counter[str] = Counter()
    files = tracked()

    for rel in files:
        path = ROOT / rel
        try:
            text = path.read_text(encoding='utf-8')
        except (UnicodeDecodeError, FileNotFoundError, IsADirectoryError):
            continue
        out_lines = []
        for line in text.split('\n'):
            masked, kept = mask(line, protect)
            for name, rx, rep in rules:
                masked, n = rx.subn(rep, masked)
                if n:
                    counts[name] += n
            for m in LEFTOVER.finditer(re.sub(r'\x00\d+\x00', '', masked)):
                start = max(0, m.start() - 12)
                leftovers[masked[start:m.end() + 18].strip()] += 1
            out_lines.append(unmask(masked, kept))
        new = '\n'.join(out_lines)
        if new != text:
            changed_files += 1
            if apply:
                path.write_text(new, encoding='utf-8')

    moves = []
    for rel in files:
        new = rel
        for pat, rep in PATH_RULES:
            new = re.sub(pat, rep, new)
        if new != rel:
            moves.append((rel, new))

    print(f'{"APPLIED" if apply else "DRY RUN"}: {changed_files} files would change' if not apply else f'APPLIED: {changed_files} files changed')
    for name, _, _, reason in TEXT_RULES:
        print(f'  {counts[name]:>6}  {name:<18} {reason}')
    print(f'\n{len(moves)} paths to move')
    for a, b in moves[:80]:
        print(f'  {a}  ->  {b}')
    if apply:
        for a, b in moves:
            (ROOT / b).parent.mkdir(parents=True, exist_ok=True)
            subprocess.run(['git', 'mv', a, b], cwd=ROOT, check=True)
    print(f'\nLeft after the rules ({sum(leftovers.values())}), most common first:')
    for snippet, n in leftovers.most_common(60):
        print(f'  {n:>4}  {snippet}')
    return 0


if __name__ == '__main__':
    sys.exit(main('--apply' in sys.argv))
