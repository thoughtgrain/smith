# How Craft Agents becomes Smith

Smith is my fork of [Craft Agents](https://github.com/craft-ai-agents/craft-agents-oss). Craft's trademark policy (`TRADEMARK.md`) says a fork has to drop the Craft name, logos and bundle ID, so I renamed it. I did the rename with a script rather than by hand, because I'll keep taking upstream releases and I don't want to redo hundreds of edits every time.

`docs/smith-rename-audit.md` is the audit I did first. It lists every "Craft" in the tree and sorts them by what renaming each one would do. This page covers how the rename works and how to keep it working.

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
- **The OAuth relay** at `thecraftagents.com/auth/callback`. Source sign-ins with OAuth (Google, Microsoft, Slack, generic OAuth, and MCP servers that use it) send the provider's redirect through it, then on to a page on `localhost`, in the desktop app as well as the Web UI. MCP sources can opt out with `oauthRelay: false`. Taking it out everywhere is a code change in `credential-manager.ts` (use the `localhost` address directly), and Google and Microsoft would then need that address registered with my own OAuth apps.
- **Links to upstream's docs** in the agent's source-setup guides. They describe the same features, and Smith doesn't have its own copy yet.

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

## Taking a new upstream release

1. Copy the new upstream tree over this folder as its own commit, the same way `PORTED.md` describes for the first copy.
2. Replay my own commits on top (`git log -- .` lists them; `git format-patch` turns them into patches). The rebrand commit is the exception: don't replay it, regenerate it.
3. Run `rebrand.py`, the dry run first. Fix any `STALE` rule by pointing it at upstream's new text, and add a rule with its reason for anything new in `--leftovers`.
4. Run `rebrand.py --apply`, then `bun run typecheck:all` and `bun test`. If a test fails because a fixture was renamed on one side only, it needs a rule too. That's how `lock-holder-test` and `link-scheme-upper` got into the rules.
5. Commit the rebrand on its own, so the diff is just the rename.

One of my commits needs more care on replay: the one that removes Claude. The upstream copy brings back everything it deleted (the Claude backend under `packages/shared/src/agent/backend/claude/`, `claude-agent.ts`, the Claude sign-in in `auth/`, the SDK in `package.json`), so replaying it deletes them again, and its conflicts are usually upstream editing a file I deleted. I keep my side. Then I search the new tree for anything upstream added since (`grep -rn "claude-agent-sdk\|providerType === 'anthropic'"`): a new Claude feature lands in files I didn't touch and replays cleanly into a build that can't use it. `bun install --lockfile-only` afterwards drops the SDK from `bun.lock` again.

## Mistakes the first run caught

I'm writing these down because they're the kind of thing a new rule can get wrong again:

- **Quotes.** My first possessive rule turned `'Craft Agents'` (a closing quote) into `'Smith's`, which broke the syntax in six files. It now only fires before a space and a lowercase word, as in "Craft Agents' windows". A typecheck catches this immediately, which is why step 4 runs one.
- **Words glued to other text.** `\bCraft\b` doesn't match inside German compounds (`Craft-Menü`) or Hungarian case endings (`Craftyt`), so those have their own small rules. CJK text needs a look too: in Python, a Japanese character counts as a word character, so `Craftを` has no word boundary.
- **Edit text that a later rule rewrites.** The Edits run first, and the Replaces run over their output. An Edit's new text that still says "Craft Agents" gets rewritten afterwards, so it's never found on the next run and the Edit reports `STALE`. New text in an Edit shouldn't contain anything a Replace would change.
