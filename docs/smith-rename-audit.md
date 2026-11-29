# Renaming Craft to Smith: the audit

Before I change a single name, this is everything in my copy of Craft Agents (and the Lookout repo around it) that says "Craft", sorted by what changing it would do. Counts are from `git grep` on the `craft-agents` branch at `e59b681`.

The short version: there are about 7,400 mentions in 1,280 files, but most of them are internal code names nobody sees. The rename that matters is a few hundred user-facing strings, a handful of identities the Mac and other services know the app by, and a short list of Craft-owned services the app quietly depends on. A few things must not change at all, or saved data stops opening.

## Why this is more than cosmetic

`TRADEMARK.md` says a fork has to do this anyway. "Craft" and "Craft Agents" are Craft Docs Ltd.'s trademarks, and a fork must:

- use a name without "Craft" in it;
- replace the Craft logos and app icon;
- change the bundle identifier (`com.lukilabs.craft-agent`);
- stop pointing at craft.do domains, unless it's connecting to official Craft services.

The code itself is Apache-2.0, so I can keep it; I just can't present it as Craft. `NOTICE` has to stay, and "Smith, based on Craft Agents" is the wording the policy explicitly allows.

## 1. Must not change

These are names baked into data that's already on disk, or into formats someone else reads. Renaming them doesn't rename anything visible; it just breaks things.

| What | Where | Why it stays |
|------|-------|--------------|
| `'craft-agent-v2'` in the credential key | `packages/shared/src/credentials/backends/secure-storage.ts` | It's mixed into the key that encrypts `credentials.enc`. Change it and every saved API key and sign-in becomes unreadable. |
| `CRAFT01` file magic | same file | The header that marks a credentials file. Change it and the file is rejected as corrupt. |
| `craft-pages/v1` | Pages shim and the share Worker | A protocol name between a page and its host. Invisible. |
| `Co-Authored-By` history, `OSS #1062`-style references, release notes | commit history, `CLAUDE.md` notes, `resources/release-notes/` | They describe what happened upstream, where it was called Craft. Rewriting history isn't renaming. |
| `craft-ai-agents/craft-agents-oss` links | `PORTED.md`, notes | That's where the code came from, and the attribution the licence asks for. |
| Craft Docs as a service | the `mcp.craft.do` source preset, `craftdocs-cf-t1.com` OAuth callback, "Craft" as a source name | These connect to Craft Docs, the separate notes product. They're allowed (official Craft services), and calling them Smith would be wrong. |

The everyday English word is also in there ("craft a reply"), so this is never a blind find-and-replace.

## 2. Craft-owned services the app depends on

These matter more than the name. Each one is Craft's server, and my copy still uses it.

| Service | Where | What it does today | Recommendation |
|---------|-------|--------------------|----------------|
| **Auto-update feed** `thecraftagents.com/electron/latest` | `electron-builder.yml`, `auto-update.ts` | Checks Craft's servers for a new version. If an update ever installed, it would replace my build with official Craft Agents. My builds are unsigned, so macOS should refuse it, but I don't want to rely on that. | **Turn it off.** Updates come from my own builds. |
| **OAuth relay** `thecraftagents.com/auth/callback` | `packages/shared/src/auth/`, `CLAUDE.md` | Google, Slack and Microsoft sign-ins for sources bounce through Craft's relay. | **Keep for now, decide later.** It works and the policy allows connecting to Craft's services, but those sign-ins depend on Craft keeping it up, and it shows Craft's branding mid-sign-in. Replacing it means registering my own OAuth apps. |
| **Page sharing** Cloudflare Worker | `pages/publisher.ts`, `CRAFT_FEATURE_PAGES_SHARING` (on by default) | Publishing a Page uploads it to Craft's server. | **Turn it off by default.** Pages I share shouldn't live on someone else's server under their name. |
| **Session sharing viewer** `thecraftagents.com` | `branding.ts` `VIEWER_URL` | Shared sessions open on Craft's site. | **Turn sharing off** until there's a viewer of my own. |
| **Docs links** `thecraftagents.com/docs` (about 15) | UI help links, prompts | Point to Craft's documentation. | **Point to my own docs** (`docs/` in the repo) or remove. |
| **Commit trailer** `Co-Authored-By: Craft Agent <agents-noreply@craft.do>` | `prompts/system.ts` | Commits the agent makes are co-authored by a craft.do address. | **Change** to Smith with my own no-reply address, or drop it. |
| Crash reports (Sentry) | `apps/electron/src/main/index.ts` | Only when `SENTRY_ELECTRON_INGEST_URL` is set at build time, which mine never is. | Nothing to do. |

## 3. What the Mac knows the app by

These are identities, not text. On a Mac that already ran Craft they'd need a migration, but mine was just reset, so nothing is on disk yet and they can simply change.

| What | Today | Notes |
|------|-------|-------|
| Bundle ID | `com.lukilabs.craft-agent` | Required by the policy. Decides Keychain access, Accessibility and Screen Recording permissions, notifications and Login Items. Needs a reverse-domain name I own, like `com.thoughtgrain.smith`. |
| App name | `Craft Agents` (`productName`, `app.setName`, menu label, window title) | Also sets `~/Library/Application Support/<name>`, the menu bar name and the Dock name. |
| App icon and logos | `resources/icon.*`, `Assets.car`, `craft-logos/`, DMG backgrounds, the ASCII logo in `branding.ts` | Required by the policy. Needs a Smith icon; I can draw it in the Lookout glyph style. |
| Data folder | `~/.craft-agent` (`DEFAULT_CONFIG_DIR_NAME`, 111 files mention it) | Holds workspaces, sessions, settings, the credential file and `local-server.json`. One constant decides it; the mentions are mostly docs and prompts that tell the agent where things are. |
| Deep links | `craftagents://` (10 route kinds) | Used by notifications, the terminal's `/open`, Pages and sign-in returns. Registered with macOS through the bundle. |
| Environment variables | 129 named `CRAFT_*` | Mostly build and debug switches. The ones people type are `CRAFT_SERVER_URL`, `CRAFT_SERVER_TOKEN` and `CRAFT_CONFIG_DIR`. |
| Renderer events and storage keys | `craft:focus-input`, `craft-theme`, `craft-light` and so on | Internal. Renaming them would reset saved theme choices, which is fine on a fresh Mac. |
| Agent docs | `resources/docs/*.md` (312 mentions), copied to `~/.craft-agent/docs/` | The agent reads these to learn the app. They need to say Smith, or the agent will call itself Craft. |

## 4. What I'd see

| Where | How much | Notes |
|-------|----------|-------|
| System prompt | 24 lines in `prompts/system.ts` ("You are … Craft Agent") | The model introduces itself from this, so it's the most visible part of the rename. |
| UI translations | 42 strings in `en.json`, the same in each of the 7 locales | The `CLAUDE.md` rule "keep brand names in English: Craft, Craft Agents" becomes "Smith". |
| Hard-coded UI text | about 195 lines in the renderer and UI package | Labels, empty states, onboarding, settings descriptions. Some may belong in translations anyway. |
| **Crafty**, the select-anything helper | 356 mentions: Settings, the native addon (`crafty-native/`), session labels, metrics | Has "Craft" in its name, so it needs one of its own. |
| `craft-cli` and my `craft` terminal command | 82 and the new `apps/tui` | Become `smith-cli` and `smith`. |
| My additions | Nod bridge (`craft_start_task` and the other tool names), `docs/terminal.md`, `docs/cli.md`, the README (85) | All mine, so they just change. |

## 5. Code names nobody sees

| What | How much |
|------|----------|
| Package names `@craft-agent/shared`, `/ui`, `/core`, `/server-core` and the rest | Thousands of imports across every package |
| Classes and functions: `CraftAgent`, `CraftMcpClient`, `createCraftSettingsManager`, `getCraftAssistantPrompt`, `fakeCraft` | Hundreds |
| Folder names: `apps/electron/src/main/crafty`, `crafty-native` | A dozen |

**My recommendation: leave these as they are.** I pick up upstream changes by copying in a newer Craft Agents tree and replaying my commits on top (`PORTED.md`). If every import and class is renamed, every upstream update turns into thousands of conflicts. Kept as they are, an update conflicts only where I changed behaviour or visible text, which is the same as today. A note in `CLAUDE.md` would say plainly that internal names stay `craft` on purpose.

## 6. Outside the Craft folder

| Where | What |
|-------|------|
| Lookout repo layout | The folder is `craft-agents/`, the branch is `craft-agents`, in `thoughtgrain/lookout`. Renaming the folder is easy; renaming the branch means pushing a new one, and my standing rule is to push to `craft-agents`. |
| `mac-setup.sh` | The Craft section, `CRAFT_REPO`/`CRAFT_BRANCH`, notes about Settings, and `notes/craft` in `~/knowledge`. |
| `craft-mac-setup.sh` | App name, install path, the `craft` launcher. |
| Icons | `Icons/make_canvas.py` and the canvas have a "Craft" board; `make_react.py` and `make_glyph_compat.py` write into the Craft UI package. |
| `scout/tests` | Two mentions in fixtures. |

## The plan I'd follow

1. **Turn off the Craft-owned services** first (updates, page and session sharing), in their own commit, so it's easy to see and undo.
2. **Identity:** bundle ID, app name, icon, data folder, deep-link scheme, user-facing environment variables (accepting the old `CRAFT_SERVER_*` names too for a while).
3. **Words:** system prompt, translations in all 7 locales, hard-coded UI text, agent docs, README, `craft-cli` and `craft` to `smith-cli` and `smith`, Crafty's new name, the commit trailer.
4. **Outside:** `mac-setup.sh`, `craft-mac-setup.sh`, the Icons boards, my docs.
5. **Check:** build the app, then search for any visible "Craft" left over (UI, menus, About box, notifications, prompts). Run all the tests, and check that a credential saved before the change still opens after it.
6. Leave sections 1 and 5 alone, and say so in `CLAUDE.md` and `PORTED.md`.

## Decisions I need

- **Bundle ID.** For example `com.thoughtgrain.smith`.
- **App name.** "Smith" on its own, or something longer like "Smith Agents".
- **Data folder and link scheme.** For example `~/.smith` and `smith://`.
- **Crafty's new name.**
- **Internal code names.** Keep them, as recommended, or rename everything despite the upstream cost.
- **Repo folder and branch.** Keep `craft-agents/` and the `craft-agents` branch, or rename them.
- **OAuth relay.** Keep using Craft's for now, or plan my own OAuth apps.
