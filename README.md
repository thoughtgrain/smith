# Smith

Smith is my desktop app for working with agents: chats with local and hosted models, connected to my sources, skills and folders, with a writing space and a reader built in. It's a fork of [Craft Agents](https://github.com/craft-ai-agents/craft-agents-oss) (v0.16.0, updated to v0.16.2), reshaped around how I work on a Mac.

The agent core is still Craft Agents': sessions, sources (MCP servers, APIs, local folders), skills, permission modes, automations and the headless server. On top of that, I've added the pieces below. Where upstream does something I don't want by default (talk to Craft's servers, run Anthropic's `claude` program, phone home), I keep its code as it comes and put a switch in front of it, set to off, rather than cutting it out. [How the fork stays light](#how-the-fork-stays-light) explains why.

## What's different from Craft Agents

### New

- **Writing.** A Writing view in the sidebar (`docs/writing/view-plan.md`): a month calendar for Today, drafts as plain Markdown files in a folder I pick, and a writing column that edits the file itself, so what's on disk is exactly what I typed. It also has:
  - a daily prompt;
  - an `@` menu that inserts dates, links other drafts and asks for help on a paragraph;
  - quick actions (shorten, simplify, fix grammar, change tone, suggest a title) that come back as proposals I accept or discard, never as silent edits;
  - the Margin, a bounded helper that reads the draft and leaves notes beside it;
  - authorship marks, so I can see what I wrote and what a model suggested;
  - front matter folded into a chip, typewriter scrolling and SF Mono per draft.
- **Apple's on-device model.** On macOS 26, quick actions and the Margin can run on the model built into the Mac, through a small native addon (`apps/electron/src/main/native/on-device-model.swift`). Nothing leaves the machine. Requests can be cancelled, and the Margin uses guided generation so its answers come back in a fixed shape. Any local model works too, from Settings → Writing (`docs/writing/local-ai.md`).
- **Feed.** Lookout's Reader as a view (`docs/feed/plan.md`): the feeds I follow and the ones Scout watches, in one list. The on-device model rates each item for signal versus hype as it arrives, and Save to… turns an item into a Writing draft, a note or a session in one step.
- **Workbench (in progress).** A design canvas that works on a project's own code (`docs/workbench/plan.md`). Open a React folder (or start a new one on a blank page), see what it found, put a file on the canvas, select layers by pointer or keyboard, and edit them in the inspector. It works with the project's own styling: plain CSS (custom properties and CSS modules, the default and what new projects use), or Tailwind when the project already has it. Each edit previews at once and becomes a minimal change to the source, one declaration in the layer's own rule for plain CSS; a heading or button's words can be edited right on the canvas. The ask bar under the canvas sends a change to a local agent model as a chat in the project's folder, then shows the diff and the checks it ran so I can keep or skip it. Settings → Workbench picks the local edit and agent models. Kept changes become project history: a History tab lists them, the inspector shows the ones that touched the selected layer, and any one can be reverted on its own (as a jj change when the project uses jj). **Open in browser** runs the project's own dev server in a browser pane, and **Pick from page** selects the layer that drew whatever I click there; edits then show up on the page through its hot reload (`bun run workbench:round-trip` checks the whole loop headless).
- **Draw.** Freeform design from scratch (`docs/draw/plan.md`): frames, rectangles, ellipses, lines, text, images and vector paths on an infinite canvas, with pages, a layers tree, snapping guides, align and distribute, groups, layer order, vector networks (the pen branches and joins, and any closed area fills or empties on its own), auto layout, linear, radial and mesh gradients, and union, subtract, intersect and exclude. Drawings live in the workspace's `drawings/` folder as one JSON file each and save themselves; a save that would overwrite a change made elsewhere is refused instead. Every gesture has a keyboard path, the layers tree is the canvas in words, and what changes is announced. Exports (SVG, PNG at 1× to 3×, HTML and CSS with flexbox for auto layout, copy as SVG, HTML or CSS) carry a frame's label and description, and the inspector lists the page's accessibility problems (missing labels, text contrast) before anything leaves. The core is `packages/draw`, with no DOM: model, edits and undo, geometry, booleans, export and checks.
- **Shopping.** A sidebar view for buying things with an agent's help, without the agent ever buying anything (`docs/shopping/plan.md`). I ask for something and a chat searches stores and builds a picker: a page made for that one decision. Watch prices freezes a picker into a watch that rechecks each product's price daily or weekly, politely (robots.txt first, one request at a time, only the price the page states for programs), and the board shows each product's price now, the change since freezing, and its history. The Quince outfit maker ships inside Smith: Set up copies it to a folder and makes it a git repository, its own scripts run from the view (tests, the catalog sync's dry run, the looks check, a build), and Publish commits and pushes to GitHub Pages after showing what will go.
- **Lookout glyphs everywhere.** All 214 icons are drawn from my Lookout icon library, on a 24-unit grid with separate small drawings for 16 px and under. They replace Lucide throughout. Sources, skills and statuses take a glyph as their icon (`resources/docs/glyphs.md`), and a glyph-only picker lets me choose one. The drawings and the generator live in their own repo, [thoughtgrain/glyphs](https://github.com/thoughtgrain/glyphs), shared with Lookout and Crate; `scripts/sync-glyphs.sh` regenerates Smith's four glyph files from it (`--check` only reports), and the generated files are committed so a build never needs that repo.
- **Liquid Glass on macOS 26** (`docs/liquid-glass.md`). Glass goes only on the navigation layer: the window canvas, menus and popovers, floating controls and the main action. Content stays solid. It follows Reduce Transparency and Increase Contrast.
- **Quick Ask** (Craft's "Crafty"). A panel I open from any app with Control-Option-Space or a double-tap of a modifier key, to ask about what I've selected or run an action on it. It's also the launcher that used to be Lookout's: typing finds apps, files and projects, does sums and unit conversions, and runs a few system commands (`docs/lookout/plan.md`, where the rest of Lookout's move into Smith is planned).
- **`smith` in the terminal** (`docs/terminal.md`). A full-screen terminal front end on the app's own sessions, with a dark and a light theme that both pass WCAG AA contrast. `smith --plain` prints one line after another, for VoiceOver and pipes. It finds the running app through a loopback-only, owner-only discovery file, so it doesn't need server mode.
- **`smith-cli setup`** (`docs/cli.md`). Configures Smith from a script: a local model server, MCP sources with their guides, and a status listing. It works on the running app, or on a headless server it starts when the app isn't open, through the same calls the Settings screens make. It's what replaced OpenCode's config file in my Mac setup.
- **A bridge for Nod** (`docs/cli.md`). `smith-cli nod-bridge` lets Nod, n8n's personal agent, hand tasks to Smith over MCP on 127.0.0.1. It needs a bearer token, it only sees sessions it started, and it only runs in Explore or Ask mode, so anything that changes files waits for my approval.
- **Small design, accessibility, writing and web skills** (`apps/electron/resources/skills/`). 35 bundled skills, one job each, so I call the exact pass I want from a chat: `design-polish` or `design-type`, `a11y-focus` or `a11y-media` (each with its WCAG criteria), `writing-tighten` or `writing-errors`, `web-metadata`. Accessibility is built into all of them: a design, writing or web skill carries its own Accessibility section with the WCAG 2.2 AA criteria its job touches, so a polish or restyle pass can't trade access away for looks. The agent sees the list and picks one when a request fits. They're built into the app as the lowest-priority skill source, so a skill with the same slug in a workspace or project replaces one. The shape of the design passes comes from Impeccable, motion performance and page metadata from ibelick's skills, and the model tells in copy from taste-skill; the folder's README lists them all.
- **Contrast checks.** `apps/electron/scripts/contrast/` audits every text colour in every theme against WCAG 2.2 AA.
- **My own name and icon** (Settings → Appearance). The app can be called anything, with one of five anvil icons or my own image. Text in the app, window titles and the Dock change at once. The menu bar, Cmd-Tab, Finder and Notifications follow after a relaunch: Smith writes the name and icon into the installed `Smith.app` (`apps/electron/resources/app-icons/apply-app-identity.sh`) and re-signs it ad-hoc, since an edited Info.plist breaks the code seal. The bundle ID, the `Smith.app` file name and `~/.smith` stay as built, and `smith-mac-setup.sh` puts my choice back after every rebuild. More in [docs/rebrand.md](docs/rebrand.md#renaming-it-again-without-a-rebuild).
- **Settings → Privacy.** A switch for each thing upstream could send off the Mac, all off by default. The table [below](#privacy-what-leaves-my-mac) lists them.
- **What's New with Smith's notes.** The sidebar's What's New shows Smith's own notes first (`apps/electron/resources/smith-notes/`, one file per day something changed), then Craft Agents' release notes under their own heading. I add a dated file there whenever I change something I'd want to read about later.

### Optional: Claude sign-in

Upstream runs Claude through Anthropic's Claude Agent SDK, which runs a ~210 MB native `claude` program that also reports its own telemetry. Smith keeps that code as it comes from upstream, so taking a new release doesn't mean redoing a removal, but it's a module that stays off unless I turn it on:

- **Claude by API key needs none of it.** Settings → AI → API key → **Anthropic** adds Claude with an Anthropic API key, on the Smith backend (Pi). OpenRouter, Bedrock, GitHub Copilot and Cloudflare's gateway can serve Claude models too, and `smith-cli run --provider anthropic` works with `$ANTHROPIC_API_KEY`.
- **Claude sign-in (Pro or Max) is the module.** Settings → AI → **Claude sign-in** turns it on. Off, nothing starts the SDK: onboarding doesn't offer the sign-in, and a stored sign-in connection says to turn the module on. On, Smith starts the `claude` program with its telemetry, error reports and update checks turned off (`DISABLE_TELEMETRY`, `DISABLE_ERROR_REPORTING`, `DISABLE_AUTOUPDATER`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`). My chats still go to Anthropic, which is the point of signing in.
- **The binary is left out of builds** unless I pass `--with-claude` (`smith-mac-setup.sh --with-claude`, `build-dmg.sh --with-claude`, or `SMITH_WITH_CLAUDE=1`). The SDK's JavaScript core ships either way, because the source tools use its helpers; it does nothing on its own. Settings says when the module is on but the build can't start it.
- **Local first.** Onboarding opens on **Local model**, which has its own keyless setup (`local_model`). `smith-cli run` uses the default connection unless I pass `--base-url` or `--provider`, and the model pickers and task board show the models my connections offer rather than falling back to a built-in Claude list.

Smith doesn't take upstream releases any more (see [docs/rebrand.md](docs/rebrand.md#december-2026-smith-on-its-own)), so these switches are simply how Smith works now, not gates to re-check after a merge.

### Turned off

Craft Agents talks to Craft's servers for a few things. Smith doesn't:

- **Updates.** There's no update feed. The app never checks, so an update can't replace my build with Craft's, and it shows no update controls: no Check for Updates in the app menu, the debug menu or Settings → App (`APP_UPDATES_ENABLED` in `packages/shared/src/branding.ts`).
- **Page sharing and session sharing.** Both uploaded to Craft's servers. Page sharing is off by default (`SMITH_FEATURE_PAGES_SHARING=1` turns it back on), and session sharing says it's off.
- **Help links** go to this repo instead of Craft's site.

Running Smith needs nothing from Craft's servers: models, sessions and local sources (oMLX, Hindsight, REA, folders) never touch them.

### Privacy: what leaves my Mac

Besides the models and sources I set up, here's everything Smith could send off this machine. Most of it is a switch in **Settings → Privacy**, every one off by default; turning one on gives back upstream's behaviour for that item, using upstream's own code:

| What | Upstream | Smith |
|---|---|---|
| Crash reports | Sentry, when its ingest URL is baked in at build time | Switch, off. Even on, it needs a build made with `SENTRY_ELECTRON_INGEST_URL`, and mine pass none. Read at launch |
| Source and provider logos | Google's favicon service and Microsoft's CDN, one request per source, naming the service (also when a source is created) | Switch (Remote icons), off: local icons or the default glyph |
| Source sign-ins (OAuth) | Every desktop sign-in went through Craft's relay at `thecraftagents.com/auth/callback` | Switch (Sign-in relay), off: straight to a callback server on this Mac. The relay is still used for the Web UI or a source that sets `"oauthRelay": true`; Slack needs upstream's Slack relay and app |
| Pi SDK attribution | Tags OpenRouter, NVIDIA and Cloudflare requests as `pi` | Switch, off (`PI_TELEMETRY=0`). Applies to new chats |
| Pi model catalog | Refreshes model catalogs from `pi.dev` | Switch, off (`PI_OFFLINE=1`). Applies to new chats |
| Page sharing | Uploads pages to Craft's Pages Worker | Switch, off. `SMITH_FEATURE_PAGES_SHARING` still overrides it either way |
| Claude Agent SDK (`claude` program) | Runs for Claude sign-ins and reports telemetry, errors and update checks to Anthropic | Settings → AI → Claude sign-in, off. When on, those reports are switched off and only the chats go to Anthropic. Builds leave the program out unless asked |
| Update checks | Craft's update feed | Off: no feed (nothing to switch on) |
| Session sharing | Uploads to Craft's servers | Off: Smith has no session viewer |
| Product docs | The agent reads `thecraftagents.com/docs` for setup guides | It reads the local guides in `~/.smith/docs` first, and the site only when they don't cover something |
| Web search | The agent's `web_search` tool | Unchanged: with a local model, queries go to DuckDuckGo. That's the tool doing its job, so it stays |

The switches live in `~/.smith/config.json` (`privacy`), so the app, the headless server and `smith-cli` all read the same values. The code is `packages/shared/src/config/smith-privacy.ts`.

Google, Microsoft and Slack sources need OAuth client IDs, which Craft's official builds bake in and mine don't (`GOOGLE_OAUTH_CLIENT_ID` and the like, or a client ID in the source's settings). For Google, a client of the **Desktop app** type works with the direct sign-in, since it accepts any `localhost` redirect. The Craft Docs source connects to Craft's MCP server, and only if I add it.

### Renamed

The name, bundle ID (`com.thoughtgrain.smith`), data folder (`~/.smith`), link scheme (`smith://`), icon and text are all Smith's. Since December 2026 the internal names are Smith's too: the `@smith/*` packages, `SMITH_*` environment variables, `SmithAgent` and Quick Ask's own names in the code. I'd kept Craft's internal names while I was still merging upstream releases; once I stopped, there was no reason to keep them. Both renames were scripts, and [How Craft Agents becomes Smith](docs/rebrand.md) covers them.

## Installing on a Mac

I build Smith from source; there's no signed download. It needs Apple silicon, and macOS 26 for the on-device model and Liquid Glass. Everything else runs on macOS 15.

```bash
git clone https://github.com/thoughtgrain/smith.git ~/Projects/smith
cd ~/Projects/smith
bash scripts/smith-mac-setup.sh --dry-run   # what it would do
bash scripts/smith-mac-setup.sh
bash scripts/smith-mac-setup.sh --with-claude   # include Anthropic's claude program, for Claude sign-in
```

The setup script checks the Mac first, then installs bun if it's missing and installs the locked dependencies. Next it builds the on-device model addon; that step needs Xcode 26, and without it the Writing view falls back to a local model. Last, it builds an unsigned `Smith.app` into `/Applications`, moving any older copy to the Trash, and writes two launchers to `~/.local/bin`: `smith` for the terminal app and `smith-cli`. It's safe to run again. mac-setup then runs `smith-cli setup` to point Smith at oMLX and add the MCP servers its other sections install (Hindsight, REA), so the app opens already set up.

Because the build is unsigned, macOS asks the first time I open it. macOS also asks for Accessibility the first time I use Quick Ask.

## Developing

```bash
bun install
bun run electron:dev          # the app, with hot reload
bun run typecheck:all
bun test
```

`bun test` turns the Claude sign-in module on for its own run (`scripts/test-preload.ts`), so upstream's Claude tests keep running; Smith's tests check the off state.

The workspace layout is upstream's:

| Path | What's there |
|------|--------------|
| `apps/electron` | The desktop app: main process, preload and the React renderer |
| `apps/cli` | `smith-cli`, the WebSocket client for a running app or headless server, and the Nod bridge |
| `apps/tui` | `smith`, the terminal front end |
| `packages/shared` | The agent backend, sources, credentials, prompts, Feed, locales |
| `packages/server-core` | Sessions, RPC handlers, the web UI server |
| `packages/ui` | Shared components and the Lookout glyphs |
| `scripts/sync-glyphs.sh` | Rebuilds the glyph files from thoughtgrain/glyphs (looks in `$GLYPHS_DIR`, then `../glyphs`, then a cache clone) |
| `scripts/rebrand` | The Craft-to-Smith rename and its artwork |
| `apps/electron/resources/smith-notes` | Smith's own What's New notes, one Markdown file per day |
| `packages/shared/src/config/smith-*.ts` | Smith's modules and privacy switches |

Upstream's own feature docs (sources, permissions, automations, themes, the headless server and Docker) still apply, apart from the renames: [Craft Agents README at v0.16.0](https://github.com/craft-ai-agents/craft-agents-oss/blob/ce04aa3/README.md).

## How the fork stays light

The first version of Smith deleted what I didn't want: about 18,000 lines of upstream's code, most of it the Claude backend. Every upstream release then came back as conflicts in files I'd deleted. So now the rule is to switch things off instead of cutting them out:

- **Modules** turn a whole feature on or off (`packages/shared/src/config/smith-modules.ts`). Claude sign-in is off by default (Settings → AI). Writing, Workbench, Draw and Feed are on by default and switch in Settings → Features: one that's off leaves the sidebar, its view and its settings page, and the server refuses its channels (`server-core/src/handlers/rpc/feature-gate.ts`), so nothing of it runs or fetches. Its files stay.
- **Privacy switches** sit in front of each outbound call (`packages/shared/src/config/smith-privacy.ts`, all off by default).
- **Flags** hide upstream features that can't work in Smith, like the update controls (`APP_UPDATES_ENABLED` in `packages/shared/src/branding.ts`).
- **Smith's own code lives in its own files** wherever it can, and touches upstream files with one-line calls.

That took the fork from deleting about 18,100 upstream lines to about 1,600, and from changing 234 upstream files to 151.

## Keeping up with Craft Agents

Smith is a plain copy of upstream, not a GitHub fork, so I take each release with a three-way merge where both sides are already rebranded:

1. In a scratch worktree, rebrand the release Smith is on with today's rules, and commit that as the base.
2. Copy in the new release, commit the raw tree, then run `scripts/rebrand/rebrand.py --apply`. A rule reports `STALE` when upstream moved the text it changes; I fix those first.
3. Turn the result into one commit on top of the base and cherry-pick it onto `main`, so git only sees what upstream changed.
4. Resolve conflicts, run `bun install --lockfile-only`, `bun run typecheck:all` and `bun test`, and check that the module and privacy gates still hold (their tests fail if not). Any new outbound call upstream added gets a privacy switch.

[docs/rebrand.md](docs/rebrand.md#taking-a-new-upstream-release) has the details, and `PORTED.md` records which release Smith is on.

## Licence and credits

Smith is Apache-2.0, like Craft Agents. It's based on [Craft Agents](https://github.com/craft-ai-agents/craft-agents-oss) by Craft Docs Ltd., whose `NOTICE` and `LICENSE` are kept as they are. "Craft" and "Craft Agents" are Craft Docs Ltd.'s trademarks (`TRADEMARK.md`), and Smith isn't affiliated with or endorsed by them.

To report a security problem, use a [private advisory](https://github.com/thoughtgrain/smith/security/advisories/new), not a public issue.
