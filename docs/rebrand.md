# How Craft Agents becomes Smith

Smith is my fork of [Craft Agents](https://github.com/craft-ai-agents/craft-agents-oss). Craft's trademark policy (`TRADEMARK.md`) says a fork has to drop the Craft name, logos and bundle ID, so I renamed it. I did the rename with a script rather than by hand, because I'll keep taking upstream releases and I don't want to redo hundreds of edits every time.

`docs/smith-rename-audit.md` is the audit I did first. It lists every "Craft" in the tree and sorts them by what renaming each one would do. This page covers how the rename works and how to keep it working.

## December 2026: Smith on its own

I stopped taking upstream releases. Smith had drifted far enough (Writing, Draw, Feed, Workbench, Shopping, the local-first defaults) that each merge cost more than it brought, so I made the internal names Smith's as well. That's the second pass, `scripts/rebrand/internals.py`:

- **Packages:** `@craft-agent/*` became `@smith/*`, and the workspace root is `smith`.
- **Environment variables:** every `CRAFT_*` is `SMITH_*` (`SMITH_CONFIG_DIR`, `SMITH_DEBUG`, the automation variables scripts and prompts see, page refresh scripts' `SMITH_WORKSPACE_PATH` and friends). Nothing reads the old names.
- **Quick Ask's old name:** "Crafty" is gone from the code too: `quick-ask/` folders, `QuickAsk*` types, `quickAsk:*` IPC channels, `settings.app.quickAsk.*` keys and the `quick-ask-native` helpers.
- **Craft in code names:** `SmithAgent`, `SmithMcpClient`, `SmithSymbol`, `createSmithSettingsManager` and so on, plus the eslint plugins, DOM event names (`smith:focus-input`), the browser tool's script markers and the coding-session branch prefix (`smith/<session id>`).
- **Saved-data markers:** the credential key (`smith-v2`), the encrypted file header (`SMITH01`), the page bridge protocol (`smith-pages/v1`) and Pi's branch-point entry. These were the reason the first pass left them alone: changing them stops saved sign-ins and old pages from opening. I did it anyway, because I'm installing clean, and I didn't keep the old names readable.

`internals.py` works like `rules.py`: a list of rules, each with its reason, a dry run by default (counts per rule, the paths it'll move, and every "craft" still left so I can see nothing slipped through) and `--apply`. What it leaves alone is masked before any rule runs, so no rule can reach it: Craft Docs (the source slug `craft`, `mcp.craft.do`, its tool names and sign-in screen), links to upstream, the OAuth relay host `thecraftagents.com` (an outside service the Web UI still signs in through), made-up test values that happen to say "craft", and English ("crafted leather", "craft" in the design critique).

Everything below is how the first pass worked. The upstream-merge steps are history now; I've left them because they explain why the code looked the way it did.

## The pieces

| File | What it is |
|------|------------|
| `scripts/rebrand/rules.py` | **The ledger.** Every change as a rule with a one-line reason, plus `KEEP` and `EXCLUDE` for the "Craft" that stays on purpose. If a name changed, it's in here. |
| `scripts/rebrand/rebrand.py` | The engine that runs the rules. It's a dry run unless I pass `--apply`. |
| `scripts/rebrand/make_assets.py` | Draws the anvil mark, the app icon, the installer background and the two logo components into `scripts/rebrand/assets/`. |
| `scripts/rebrand/assets/` | What `make_assets.py` writes. The rules copy these over Craft's artwork. |

There are five kinds of rule:

- **Replace:** a regular expression, run across every tracked text file in scope. Use it for names that show up everywhere: `Craft Agents` → `Smith`, `~/.craft-agent` → `~/.smith`, `craftagents://` → `smith://`.
- **Edit:** one exact piece of text in one file, which has to appear exactly once. Use it for behaviour changes, like turning off the update check. A wrong match here would be a bug, not a typo.
- **Move:** a `git mv`, like `resources/bin/craft-agent` → `smith-agent`.
- **Asset:** replaces a file with one from `assets/`.
- **Remove:** deletes Craft artwork that has no Smith replacement (the Liquid Glass icon source, `craft-logos/`).

## What it changes, and what it leaves

**Changed:**

- **Craft's servers are off.** The update feed points nowhere and `checkForUpdates` returns right away. Version manifests aren't fetched. Page sharing is off unless `CRAFT_FEATURE_PAGES_SHARING=1` is set. Sharing a session says it's turned off. Help links go to this repo.
- **Identity.** Bundle ID `com.thoughtgrain.smith`, app name Smith, data folder `~/.smith`, link scheme `smith://`, build names `Smith-arm64.dmg`. The author and copyright lines are mine, with "based on Craft Agents".
- **Commands.** The agent's helper command is `smith-agent` (it was `craft-agent`), and the command-line client is `smith-cli`. The permission patterns that let `smith-agent` read without asking are renamed along with it.
- **Words.** The system prompt, all 7 locales, the agent's docs in `resources/docs`, and the UI text and comments. Crafty is now **Quick Ask**. The commit trailer is `Smith <smith@noreply.invalid>`; `.invalid` is reserved, so it can never turn out to be someone's real address.
- **Artwork.** The app icon, the menu and splash mark, the wordmark, the `smith-agent` step icon and the installer background.

**Left alone on purpose:**

- **Anything that would break saved data or a protocol:**
  - `'craft-agent-v2'` in the credential key, and the `CRAFT01` file header. Change either and saved sign-ins stop opening.
  - `craft-pages/v1`.
- **Internal code names:** the `@craft-agent/*` packages, `CraftAgent` classes, the `crafty/` folders, and the `CRAFT_*` environment variables. Nobody sees these, and renaming them would turn every upstream update into thousands of conflicts. That's why the logo components keep their upstream names (`CraftAgentsSymbol`) even though they now draw an anvil.
- **Craft Docs, the product.** Smith can still connect to a Craft space as a source, so "Craft MCP", `{source:Craft}`, "Connect to my Craft space" and the "Log In with Craft" screen keep the name. `KEEP` in `rules.py` lists these patterns, and any line that matches one is skipped by the word rules.
- **History and legal text:** `LICENSE`, `NOTICE`, `TRADEMARK.md`, `PORTED.md`, release notes, and links to `craft-agents-oss`.
- **The OAuth relay** at `thecraftagents.com/auth/callback`. Smith's desktop sign-ins skip it and redirect straight to `localhost` (`credential-manager.ts`); it's still used by the Web UI, by Slack (which only accepts HTTPS redirects) and by an MCP source that sets `oauthRelay: true`.
- **Links to upstream's docs** in the agent's source-setup guides. They describe the same features, and Smith doesn't have its own copy yet.

## Renaming it again without a rebuild

The script makes the *built* name Smith. On top of that, Settings → Appearance → **App name and icon** lets me call it something else and pick one of five icons (or my own image), without a rebuild. I kept the build-time rename instead of replacing it with this, because the trademark rule is about what ships, and because the bundle ID, `~/.smith` and `app.setName` (which picks the userData folder) have to stay put or saved data goes missing.

How the chosen name gets everywhere:

| Where | How | When |
|-------|-----|------|
| UI text, all 7 locales | An i18next post-processor (`setupI18n.ts`) swaps the whole word "Smith" in every translated string. The locale files keep saying Smith, so upstream merges and translations don't change. | Right away, in every window |
| Window titles, the app menu, dialogs | `getDisplayAppName()` in the main process | Right away |
| The agent's system prompt | `brandText()` on the app's own prompt text only; my preferences and project files stay as I wrote them | Next session |
| Dock icon | `app.dock.setIcon`, with the unread badge redrawn on top | Right away |
| Menu bar, Cmd-Tab, Finder, Notifications | These read the installed bundle, so `resources/app-icons/apply-app-identity.sh` writes `CFBundleName`/`CFBundleDisplayName` into Info.plist, rebuilds the `.icns`, re-signs ad-hoc (an edited Info.plist breaks the code seal, and Apple silicon won't open an app with a broken seal) and tells Launch Services | After a relaunch; Settings shows a Relaunch button |
| After a rebuild | `smith-mac-setup.sh` runs the same script after installing, and the app checks the bundle at every launch | Install time |

The script leaves a Developer ID–signed copy alone, because re-signing it ad-hoc would break notarization. Running from a checkout, there's no bundle to write, so only the first four rows apply. The pure rules (name cleanup, whole-word replacement, icon ids) live in `packages/shared/src/config/app-identity.ts`; the icons come from `icon.svg` through `apps/electron/scripts/generate-app-icons.sh`.

## Running it

```bash
python3 scripts/rebrand/rebrand.py              # what would change
python3 scripts/rebrand/rebrand.py --apply      # change it
python3 scripts/rebrand/rebrand.py --leftovers  # visible "Craft" that no rule covers
python3 scripts/rebrand/make_assets.py          # only after editing the drawings
```

It's idempotent. On a tree that's already rebranded, every rule reports `done` and nothing changes, so running it twice is safe.

Each rule ends up in one of four states:

| Status | Meaning |
|--------|---------|
| `would change` / `changed` | The rule found its text and did (or would do) its job. |
| `done` | Already applied. |
| `STALE` | On a fresh upstream tree, the rule found nothing to change. Upstream moved or reworded that spot, so the rule needs a look before I trust the result. The script exits with 1. |

## Taking a new upstream release (history)

I don't do this any more (see the top). This is how I took 0.16.2. Instead of replaying my 99 commits, I let git do a three-way merge with both sides already rebranded, so the merge only sees what upstream changed:

1. In a scratch worktree, check out the release Smith is on (the first commit, plus `PORTED.md`), copy in today's `scripts/rebrand/`, run `rebrand.py --apply` and commit. That's the merge base, rebranded with today's rules.
2. Replace the worktree's files with the new release (`git archive <tag>` from a clone of upstream), keeping `scripts/rebrand/` and `PORTED.md`. Commit that raw copy first: the rules that `git rm` a file need it tracked. Then run `rebrand.py` (the dry run for `STALE` rules, `--leftovers` for new "Craft" text) and `--apply`.
3. Make one commit of the result on top of the rebranded base (`git commit-tree <tree> -p <base>`), and cherry-pick it onto `main` with `--no-commit`. The conflicts are only where we both changed something.
4. Resolve, run `bun install --lockfile-only`, `bun run typecheck:all` and `bun test`. A test that fails because something was renamed on one side only needs a rule (that's how `quick-ask-label` came about); new upstream code can keep its `lucide-react` imports (that name is Smith's glyph package, `packages/lucide-glyphs`). If upstream bumps Lucide's version in a manifest, keep `workspace:*`; if it uses an icon the map doesn't cover, the typecheck fails on the missing export, and it goes into `maps/lucide.py` in the glyphs repo (thoughtgrain/glyphs), then `scripts/sync-glyphs.sh` regenerates the components.
5. Commit as "Take Craft Agents <version>", and update `NOTICE`, `PORTED.md` and the README's version.

Claude used to need the most care here, back when I'd deleted upstream's Claude backend: every release came back as "deleted by us" conflicts. Since phase 3 of the lighter fork, that code ships as upstream has it, behind the **Claude sign-in** module (`packages/shared/src/config/smith-modules.ts`), so upstream's Claude changes merge like anything else. What's left to check after a merge is that the gates still hold: `getDefaultOptions` and `createBackend` call `assertClaudeModuleEnabled`, `fetchBackendModels` and `validateStoredBackendConnection` check the module for an `anthropic` connection, the three connection handlers call `unsupportedConnectionProblem`, `buildClaudeSubprocessEnv` forces the four telemetry switches, and onboarding's provider list hides the sign-in while it's off. `config/__tests__/smith-modules.test.ts` fails if a new upstream path skips them. If upstream adds a new way to start the SDK, it needs the same one-line check. The builds stage the binary only with `--with-claude`, so a new staging step upstream adds needs that condition too.

Privacy works the same way since phase 4: each thing upstream sends off the Mac runs upstream's own code behind a switch in Settings → Privacy (`packages/shared/src/config/smith-privacy.ts`), off by default. After a merge I search the new tree for outbound calls upstream added (`grep -rnE "https?://" --include=*.ts` on the changed files, plus `fetch(` and telemetry SDKs) and give each new one a switch, rather than editing it out. `smith-privacy.test.ts` checks the existing gates still hold. The `pages-sharing-off` rule now ends in `return pagesSharingDefault();`, which the server points at the Page sharing switch.

## Mistakes the first run caught

I'm writing these down because they're the kind of thing a new rule can get wrong again:

- **Quotes.** My first possessive rule turned `'Craft Agents'` (a closing quote) into `'Smith's`, which broke the syntax in six files. It now only fires before a space and a lowercase word, as in "Craft Agents' windows". A typecheck catches this immediately, which is why step 4 runs one.
- **Words glued to other text.** `\bCraft\b` doesn't match inside German compounds (`Craft-Menü`) or Hungarian case endings (`Craftyt`), so those have their own small rules. CJK text needs a look too: in Python, a Japanese character counts as a word character, so `Craftを` has no word boundary.
- **Edit text that a later rule rewrites.** The Edits run first, and the Replaces run over their output. An Edit's new text that still says "Craft Agents" gets rewritten afterwards, so it's never found on the next run and the Edit reports `STALE`. New text in an Edit shouldn't contain anything a Replace would change.
