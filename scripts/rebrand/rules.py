"""
Every change that turns Craft Agents into Smith, with the reason for it.

This file is the ledger: if a name changed, there's a rule here, and if a "Craft" was left alone
on purpose, it's in KEEP or EXCLUDE below. docs/rebrand.md has the process around it.

Decisions behind the rules:
- Name: Smith. Bundle ID com.thoughtgrain.smith, data folder ~/.smith, link scheme smith://.
- Internal code names (@craft-agent/* packages, CraftAgent classes, crafty/ folders, CRAFT_*
  environment variables) stay, so upstream updates don't conflict on thousands of imports.
- Crafty, the select-anything helper, becomes Quick Ask.
- Craft's own servers are turned off: updates, page sharing, session sharing.
- Craft Docs, the notes product, is still a source Smith can connect to, so "Craft" stays where
  it means that product.
"""

from rebrand import Asset, Edit, Move, Remove, Replace

# Never touched by any rule: legal text, history, and these notes
EXCLUDE = [
    'TRADEMARK.md', 'NOTICE', 'LICENSE', 'LICENSE.*', 'PORTED.md',
    '**/release-notes/**', 'docs/smith-rename-audit.md', 'docs/rebrand.md',
    'scripts/rebrand/**', 'bun.lock', '**/*.pdf',
    # My README for Smith is written by hand; upstream's lives on in PORTED.md's link
    'README.md',
]

# Lines with these are about Craft Docs (the product) or upstream, and stay as they are
KEEP = [
    r'Craft (MCP|[Dd]ocs|document|space|iOS|Connect|Technologies|Admin|App\b|token|session has)',
    r'[Tt]rademark', r'Craft Docs Ltd',
    r'\{source:Craft\}', r'Log In with Craft', r'craft-agents-oss', r'craft\.do',
    r'Craft - Slack', r'based on Craft', r'Craft Agents v\d', r'upstream',
    r'mcp\.craft', r'craftdocs',
    # Signing in to a Craft account (the Craft Docs source), and its example prompt
    r'"onboarding\.reauth\.(loginWithCraft|expired)"', r'"editPopover\.example\.addSource"',
]

# Folders --leftovers skips: comments in Crafty's native code and the playground's demo data
LEFTOVER_SKIP = ['**/*.md', 'apps/electron/src/renderer/playground/**']

# Bare "Craft" is rewritten only where it isn't about Craft Docs
BARE_CRAFT = (
    r'(?<!with )(?<!source:)(?<![-/\w.])Craft\b'
    r'(?!\s(?:MCP|[Dd]ocs|document|space|iOS|Connect|Technologies|Admin|App\b|token|session has))'
    r'(?![-\w])'
)

SMITH_LOGO = """export const CRAFT_LOGO = [
  ' ████████ ███    ███ ████ ██████████ ███   ███',
  '████      ████  ████ ████    ████    ███   ███',
  ' ███████  ██████████ ████    ████    █████████',
  '      ███ ███ ██ ███ ████    ████    ███   ███',
  '████████  ███    ███ ████    ████    ███   ███',
] as const;"""

CRAFT_LOGO = """export const CRAFT_LOGO = [
  '  ████████ █████████    ██████   ██████████ ██████████',
  '██████████ ██████████ ██████████ █████████  ██████████',
  '██████     ██████████ ██████████ ████████   ██████████',
  '██████████ ████████   ██████████ ███████      ██████  ',
  '  ████████ ████  ████ ████  ████ █████        ██████  ',
] as const;"""

REPO_URL = 'https://github.com/thoughtgrain/smith'

RULES = [
    # -----------------------------------------------------------------------------------------
    # 1. Craft's servers, turned off
    # -----------------------------------------------------------------------------------------
    Edit('updates-feed', 'apps/electron/electron-builder.yml',
         'publish:\n  provider: generic\n  url: https://thecraftagents.com/electron/latest',
         'publish:\n  provider: generic\n  # Smith has no update server; auto-update.ts never checks (UPDATES_ENABLED)\n'
         '  url: https://updates.invalid/smith',
         "An update from Craft's feed would replace Smith with official Craft Agents."),
    Edit('updates-off', 'apps/electron/src/main/auto-update.ts',
         'export async function checkForUpdates(options: CheckOptions = {}): Promise<UpdateInfo> {\n'
         '  const { autoDownload = true } = options\n',
         '/** Smith builds come from my own checkout; there is no update server to ask. */\n'
         'const UPDATES_ENABLED = false\n\n'
         'export async function checkForUpdates(options: CheckOptions = {}): Promise<UpdateInfo> {\n'
         '  if (!UPDATES_ENABLED) return getUpdateInfo()\n'
         '  const { autoDownload = true } = options\n',
         'Same: never ask an update server.'),
    Edit('updates-comment', 'apps/electron/src/main/auto-update.ts',
         'electron-updater library. Updates are served from https://thecraftagents.com/electron/latest\n'
         ' * using the generic provider (YAML manifests + binaries on R2/S3).',
         'electron-updater library. Turned off in Smith (UPDATES_ENABLED below): upstream served\n'
         ' * updates from its own feed, and Smith has none.',
         "Describe what the module does now."),
    Edit('versions-off', 'packages/shared/src/version/manifest.ts',
         "const VERSIONS_URL = 'https://thecraftagents.com/electron';\n",
         "/** Smith has no release server; upstream's would offer its own builds. */\n"
         "const VERSIONS_URL = '';\n",
         "Version checks and installs fetched Craft's release manifests."),
    Edit('versions-latest-off', 'packages/shared/src/version/manifest.ts',
         'export async function getLatestVersion(): Promise<string | null> {\n    try {',
         'export async function getLatestVersion(): Promise<string | null> {\n    if (!VERSIONS_URL) return null;\n    try {',
         'Same.'),
    Edit('versions-manifest-off', 'packages/shared/src/version/manifest.ts',
         'export async function getManifest(version: string): Promise<VersionManifest | null> {\n    try {',
         'export async function getManifest(version: string): Promise<VersionManifest | null> {\n    if (!VERSIONS_URL) return null;\n    try {',
         'Same.'),
    Edit('pages-sharing-off', 'packages/shared/src/feature-flags.ts',
         "  const override = parseBooleanEnv(getEnv('CRAFT_FEATURE_PAGES_SHARING'));\n"
         "  if (override !== undefined) return override;\n  return true;\n}",
         "  // Smith: off unless Settings → Privacy → Page sharing allows it. Publishing uploads the page\n"
         "  // to upstream's server.\n"
         "  const override = parseBooleanEnv(getEnv('CRAFT_FEATURE_PAGES_SHARING'));\n"
         "  if (override !== undefined) return override;\n  return pagesSharingDefault();\n}\n\n"
         "let pagesSharingDefault: () => boolean = () => false;\n\n"
         "/** Smith: the server installs Settings → Privacy → Page sharing here, so this file stays fs-free. */\n"
         "export function setPagesSharingDefault(resolve: () => boolean): void {\n"
         "  pagesSharingDefault = resolve;\n}",
         "Shared pages shouldn't live on Craft's server under Craft's name."),
    Edit('session-sharing-flag', 'packages/shared/src/branding.ts',
         "/** Session viewer base URL */\nexport const VIEWER_URL = 'https://thecraftagents.com';",
         "/** Session viewer base URL (upstream's; Smith doesn't share sessions, see SESSION_SHARING_ENABLED) */\n"
         "export const VIEWER_URL = 'https://thecraftagents.com';\n\n"
         "/** Smith has no session viewer of its own, so sharing a session is turned off. */\n"
         "export const SESSION_SHARING_ENABLED = false;\n\n"
         "/** Smith has no update feed (auto-update.ts never checks), so the app shows no update controls. */\n"
         "export const APP_UPDATES_ENABLED = false;\n\n"
         "/** What's New shows upstream's release notes, which describe Craft Agents rather than Smith, so it's hidden. */\n"
         "export const WHATS_NEW_ENABLED = false;",
         "Shared sessions opened on Craft's site."),
    Edit('session-sharing-off', 'packages/server-core/src/sessions/SessionManager.ts',
         "  async shareToViewer(sessionId: string): Promise<import('@craft-agent/shared/protocol').ShareResult> {\n"
         "    const managed = this.sessions.get(sessionId)\n",
         "  async shareToViewer(sessionId: string): Promise<import('@craft-agent/shared/protocol').ShareResult> {\n"
         "    const { SESSION_SHARING_ENABLED } = await import('@craft-agent/shared/branding')\n"
         "    if (!SESSION_SHARING_ENABLED) return { success: false, error: 'Sharing sessions is turned off in Smith.' }\n"
         "    const managed = this.sessions.get(sessionId)\n",
         'Same.'),
    Edit('session-sharing-update-off', 'packages/server-core/src/sessions/SessionManager.ts',
         "  async updateShare(sessionId: string): Promise<import('@craft-agent/shared/protocol').ShareResult> {\n"
         "    const managed = this.sessions.get(sessionId)\n",
         "  async updateShare(sessionId: string): Promise<import('@craft-agent/shared/protocol').ShareResult> {\n"
         "    const { SESSION_SHARING_ENABLED } = await import('@craft-agent/shared/branding')\n"
         "    if (!SESSION_SHARING_ENABLED) return { success: false, error: 'Sharing sessions is turned off in Smith.' }\n"
         "    const managed = this.sessions.get(sessionId)\n",
         'Same.'),
    Edit('help-link-menu', 'apps/electron/src/main/menu.ts',
         "click: () => shell.openExternal('https://thecraftagents.com/docs')",
         f"click: () => shell.openExternal('{REPO_URL}#readme')",
         "Help goes to Smith's own docs."),
    Edit('help-link-topbar', 'apps/electron/src/renderer/components/app-shell/TopBar.tsx',
         "window.electronAPI.openUrl('https://thecraftagents.com/docs')",
         f"window.electronAPI.openUrl('{REPO_URL}#readme')",
         'Same.'),
    Edit('help-link-schema', 'apps/electron/src/shared/menu-schema.ts',
         "    url: 'https://thecraftagents.com/docs',\n    icon: 'HelpCircle',",
         f"    url: '{REPO_URL}#readme',\n    icon: 'HelpCircle',",
         'Same.'),
    Replace('commit-trailer', r'Craft Agent <agents-noreply@craft\.do>', 'Smith <smith@noreply.invalid>',
            "Commits the agent makes shouldn't name a craft.do address. .invalid can never be a real domain.",
            include=['packages/shared/src/prompts/**'],
            respect_keep=False),

    # -----------------------------------------------------------------------------------------
    # 2. What the Mac knows the app by
    # -----------------------------------------------------------------------------------------
    Replace('bundle-id', r'com\.lukilabs\.craft-agent', 'com.thoughtgrain.smith',
            "Required by Craft's trademark policy; decides Keychain, permissions and notifications.",
            respect_keep=False),
    Replace('data-folder', r'\.craft-agent(?![-\w])', '.smith',
            'The data folder becomes ~/.smith. Never touches the credential key "craft-agent-v2".',
            respect_keep=False),
    Replace('link-scheme-upper', r'\bCRAFTAGENTS\b', 'SMITH', 'The same, in a test that checks the scheme ignores case.',
            respect_keep=False),
    Edit('lock-holder', 'packages/server-core/src/bootstrap/lock-identity.ts',
         '  return /craft/i.test(liveCommandLine)', '  return /craft|smith/i.test(liveCommandLine)',
         'Old locks are recognised by the app name on their command line, which is now Smith.'),
    Edit('lock-holder-test', 'packages/server-core/src/bootstrap/lock-identity.test.ts',
         "lockWith('craft agents.exe')", "lockWith('smith.exe')",
         'The lowercase exe name the app-name rule leaves alone.'),
    Replace('link-scheme', r'\bcraftagents\b', 'smith',
            'smith:// links, and the Docker user in Dockerfile.server.',
            respect_keep=False),
    Replace('artifact-names', r'Craft-Agents-', 'Smith-', 'Built files are Smith-arm64.dmg and so on.',
            exclude=['apps/electron/src/renderer/playground/**'],
            respect_keep=False),
    Edit('app-name', 'apps/electron/electron-builder.yml', 'productName: Craft Agents', 'productName: Smith',
         'The app, the Dock and ~/Library/Application Support/Smith.'),
    Edit('copyright', 'apps/electron/electron-builder.yml', 'copyright: Copyright © 2026 Craft Docs Ltd.',
         'copyright: Copyright © 2026 Brian Hinton. Based on Craft Agents, copyright © 2026 Craft Docs Ltd.',
         'My copyright for my changes, and the attribution the licence asks for.'),
    Edit('maintainer', 'apps/electron/electron-builder.yml', 'maintainer: "Craft Docs Ltd. <support@craft.do>"',
         'maintainer: "Thoughtgrain"', "Craft's support address isn't Smith's."),
    Edit('package-author', 'apps/electron/package.json',
         '  "author": {\n    "name": "Craft Docs Ltd.",\n    "email": "support@craft.do"\n  },\n'
         '  "homepage": "https://thecraftagents.com",',
         f'  "author": {{\n    "name": "Thoughtgrain"\n  }},\n  "homepage": "{REPO_URL}",',
         'Same.'),
    Edit('server-package-author', 'packages/server/package.json',
         '  "author": {\n    "name": "Craft Docs Ltd.",\n    "email": "support@craft.do"\n  },\n'
         '  "license": "Apache-2.0",\n  "homepage": "https://thecraftagents.com",',
         f'  "author": {{\n    "name": "Thoughtgrain"\n  }},\n  "license": "Apache-2.0",\n  "homepage": "{REPO_URL}",',
         'Same.'),
    Edit('root-description', 'package.json', '"description": "Claude Code-like agent for Craft documents"',
         '"description": "Smith, a desktop app for working with agents, based on Craft Agents"',
         'Describes what this is now.'),
    Edit('app-bundle-path', 'apps/electron/scripts/afterPack.cjs', "'Craft Agents.app'", "'Smith.app'",
         'The bundle is named after productName.'),
    Edit('app-bundle-path-darwin', 'scripts/build/darwin.ts', "'Craft Agents.app'", "'Smith.app'", 'Same.'),
    Edit('ascii-logo', 'packages/shared/src/branding.ts', CRAFT_LOGO, SMITH_LOGO,
         'The block-letter logo on sign-in pages spells CRAFT.'),
    Edit('theme-craft-name', 'apps/electron/resources/themes/craft.json',
         '"name": "Craft",\n  "description": "The Craft Docs palette with Craft blue",',
         '"name": "Cobalt",\n  "description": "Warm paper neutrals with a cobalt accent",',
         "A theme named after Craft's brand."),

    Edit('theme-default-desc', 'apps/electron/resources/themes/default.json',
         '"description": "Cool neutrals from the Craft app with the Craft Agents purple",',
         '"description": "Cool neutrals with a violet accent",',
         "Described in terms of Craft's brand."),

    # -----------------------------------------------------------------------------------------
    # 3. Commands the agent and I type
    # -----------------------------------------------------------------------------------------
    Replace('agent-command', r'(?<![@./\w-])craft-agent(?![-\w/])', 'smith-agent',
            'The command the agent runs for labels, sources and skills (resources/bin/craft-agent).',
            exclude=['apps/electron/eslint.config.mjs',
                     'apps/electron/src/renderer/playground/**', '**/package.json'],
            respect_keep=False),
    Replace('cli-name', r'\bcraft-cli\b', 'smith-cli', 'The command-line client.',
            respect_keep=False),
    Move('agent-command-bin', 'apps/electron/resources/bin/craft-agent', 'apps/electron/resources/bin/smith-agent', 'Same.'),
    Move('agent-command-bin-cmd', 'apps/electron/resources/bin/craft-agent.cmd', 'apps/electron/resources/bin/smith-agent.cmd', 'Same.'),
    Move('cli-doc', 'apps/electron/resources/docs/craft-cli.md', 'apps/electron/resources/docs/smith-cli.md', 'Same.'),

    # -----------------------------------------------------------------------------------------
    # 4. Words, in every locale, the system prompt, the agent's docs and the UI
    # -----------------------------------------------------------------------------------------
    Edit('possessive-comment', 'apps/electron/src/shared/crafty.ts',
         "the terminal's grants, not Craft Agents'.", "the terminal's grants, not Smith's.",
         "A possessive at the end of a sentence, which the possessive rule can't tell from a closing quote."),
    Edit('docs-prompt', 'packages/shared/src/prompts/system.ts',
         "**Product documentation:** The Craft Agents docs live at https://thecraftagents.com/docs — fetch pages with your web tools when you need product or setup guidance.",
         "**Product documentation:** the guides in \\`${DOC_REFS.sources.replace(/\\/[^/]+$/, '')}\\` come first: they're on this machine. Smith is based on Craft Agents, whose docs at https://thecraftagents.com/docs still describe the same features (sources, skills, permissions, automations); fetch those only when the local guides don't cover it, and call the app Smith.",
         "The word rules made this say Smith's docs live on Craft's site; they're upstream's docs. "
         "Smith also points the agent at its local guides first."),
    Edit('pages-sharing-note', 'packages/shared/CLAUDE.md',
         "flag `CRAFT_FEATURE_PAGES_SHARING` default **ON** since 2026-08-27 — Worker deployed live; set `=0` to opt out)",
         "flag `CRAFT_FEATURE_PAGES_SHARING`, default **off** in Smith: upstream's default is on and publishes to its own Worker; set `=1` to opt in)",
         'The developer notes describe the default Smith ships with.'),
    Edit('guide-list-craft', 'apps/electron/resources/docs/sources.md',
         'Teams, SharePoint, Craft, Filesystem,', 'Teams, SharePoint, Craft (Craft Docs), Filesystem,',
         "Here Craft is the Craft Docs source's guide, which the bare-word rule would turn into Smith."),
    Edit('i18n-brand-rule', 'packages/shared/CLAUDE.md',
         '3. **Keep brand names in English**: Craft, Craft Agents, Agents,',
         '3. **Keep brand names in English**: Smith, Quick Ask, Craft (the Craft Docs source), Agents,',
         'Translators keep the new names as they are.'),
    Edit('security-contact', 'SECURITY.md', 'Instead, please send an email to: **security@craft.do**',
         f'Instead, please report it privately through GitHub: {REPO_URL}/security/advisories/new',
         "Reports about Smith shouldn't go to Craft."),
    Edit('conduct-contact', 'CODE_OF_CONDUCT.md',
         'Instances of unacceptable behavior may be reported to: conduct@craft.do',
         f'Instances of unacceptable behavior may be reported through {REPO_URL}/issues',
         'Same.'),
    Replace('phrase-backend', r'Craft Agents Backend', 'Smith Backend', 'The built-in agent backend.',
            exclude=['**/CLAUDE.md', '**/AGENTS.md']),
    Replace('phrase-server', r'Craft Agent Server', 'Smith Server', 'Remote and headless servers.',
            exclude=['**/CLAUDE.md', '**/AGENTS.md']),
    Replace('phrase-plural-verb', r'Craft Agents only control', 'Smith only controls',
            '"Craft Agents" was plural; "Smith" is one app.'),
    Replace('phrase-possessive', r"Craft Agents'(?= [a-z])", "Smith's", '"Craft Agents\' windows" reads "Smith\'s windows".'),
    Replace('phrase-app', r'Craft Agents?', 'Smith', 'The app name in text.',
            exclude=['**/CLAUDE.md', '**/AGENTS.md', 'apps/electron/src/renderer/playground/registry/browser-ui.tsx']),
    Replace('quick-ask', r'\bCrafty\b', 'Quick Ask', "Crafty's new name: it has Craft in it.",
            exclude=['**/CLAUDE.md', '**/AGENTS.md']),
    Replace('quick-ask-label', r"'crafty'", "'quick-ask'",
            "Quick Ask's session label: a new label's id comes from its name, so once the name is "
            "Quick Ask the id is quick-ask. Left as 'crafty', every new Quick Ask session missed the "
            "label and created another one.",
            include=['apps/electron/src/main/crafty/sessions.ts', 'apps/electron/src/main/crafty/__tests__/sessions.test.ts']),
    Replace('menu-de', r'Craft-Menü', 'Smith-Menü', 'The German menu label (a compound the bare rule leaves alone).',
            include=['packages/shared/src/i18n/locales/de.json']),
    Replace('quick-ask-hu', r'Craftyt(ól)?', lambda m: 'Quick Asktól' if m.group(1) else 'Quick Askot',
            'Hungarian adds case endings to the name: Craftyt, Craftytól.',
            include=['packages/shared/src/i18n/locales/hu.json']),
    Replace('user-agents', r'Craft-(Feed|Agent)/', r'Smith-\1/', 'User-Agent headers sent to feeds and icon hosts.',
            respect_keep=False),
    Replace('bare-craft', BARE_CRAFT, 'Smith',
            'Craft on its own, where it means this app: "Open in Craft", "Craft menu", comments.',
            exclude=['**/CLAUDE.md', '**/AGENTS.md', 'SECURITY.md', 'CODE_OF_CONDUCT.md',
                     'apps/electron/src/renderer/crafty/__tests__/session.test.ts']),

    # -----------------------------------------------------------------------------------------
    # 5. Logos and icons: Craft's artwork replaced or removed
    # -----------------------------------------------------------------------------------------
    Asset('icon-png', 'icon.png', 'apps/electron/resources/icon.png', 'The app icon.'),
    Asset('icon-icns', 'icon.icns', 'apps/electron/resources/icon.icns', 'Same, for macOS.'),
    Asset('icon-ico', 'icon.ico', 'apps/electron/resources/icon.ico', 'Same, for Windows.'),
    Asset('icon-svg', 'icon.svg', 'apps/electron/resources/icon.svg', 'Same, as the source.'),
    Asset('source-png', 'icon.png', 'apps/electron/resources/source.png', 'The icon used for the app as a source.'),
    Asset('dmg-bg', 'dmg-background.png', 'apps/electron/resources/dmg-background.png', 'The installer window.'),
    Asset('dmg-bg-2x', 'dmg-background@2x.png', 'apps/electron/resources/dmg-background@2x.png', 'Same.'),
    Asset('dmg-bg-tiff', 'dmg-background.tiff', 'apps/electron/resources/dmg-background.tiff', 'Same.'),
    Asset('tool-icon', 'smith-agent.svg', 'apps/electron/resources/tool-icons/smith-agent.svg',
          'The icon shown next to smith-agent steps.'),
    Remove('tool-icon-old', 'apps/electron/resources/tool-icons/craft-agent.svg', "Craft's version of it."),
    Asset('renderer-logo', 'smith-mark.svg', 'apps/electron/src/renderer/assets/craft_logo_c.svg',
          'CraftAppIcon draws this file.'),
    Asset('symbol-component', 'CraftAgentsSymbol.tsx',
          'apps/electron/src/renderer/components/icons/CraftAgentsSymbol.tsx',
          'The mark in the menu, splash and onboarding. The component keeps its name (internal).'),
    Asset('logo-component', 'CraftAgentsLogo.tsx',
          'apps/electron/src/renderer/components/icons/CraftAgentsLogo.tsx', 'The wordmark. Same.'),
    Edit('icon-name-key', 'apps/electron/electron-builder.yml',
         "  icon: resources/icon.icns\n"
         "  # macOS 26+ Liquid Glass: Tell macOS to look for icon in Assets.car\n"
         "  # The value must match --app-icon used in actool (see afterPack.js)\n"
         "  extendInfo:\n"
         "    CFBundleIconName: AppIcon\n",
         "  icon: resources/icon.icns\n"
         "  # No CFBundleIconName: Assets.car (the Liquid Glass icon) was upstream's artwork and is removed,\n"
         "  # and with the key set but no Assets.car, macOS may show a blank icon. icon.icns is used.\n"
         "  extendInfo:\n",
         "Without it macOS takes the app icon from icon.icns, which make_assets.py draws."),
    Remove('liquid-glass-icon', 'apps/electron/resources/icon.icon',
           "Icon Composer source of Craft's icon. afterPack falls back to icon.icns without it."),
    Remove('liquid-glass-car', 'apps/electron/resources/Assets.car', 'Compiled from icon.icon. Same.'),
    Remove('craft-logos', 'apps/electron/resources/craft-logos', "Craft's logo files."),
]
