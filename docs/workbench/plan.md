# Plan: Workbench in Smith

Workbench becomes a view inside Smith: a **Workbench** item in the sidebar that opens a design canvas, a layers list and an inspector, working directly on a project's code. A local model writes every change. Chats, Writing, Feed and the rest of Smith stay as they are.

Until now Workbench was planned as its own native Mac app, in Swift with a WKWebView canvas ([build plan](https://claude.ai/artifact/NrThEGHhd3Q3oji4NewADd), [design canvas](https://claude.ai/artifact/VK4SipeBdqwQNm852Mt8Xe)). That app is off. Smith already has most of what the Swift app was going to build by hand (an agent loop, local model connections, a browser driven over CDP, repo worktrees, sandboxed HTML rendering), so Workbench lives here and the plan changes to match.

## Progress

Built on `feature/workbench` (30 Nov), and checked in this container's Chromium. Electron itself hasn't run yet, since there's no Mac here.

- **Step 0, in part.** The sidecar now lives in `packages/workbench`: the IR, the React/JSX adapter, styling edits (Tailwind then; plain CSS since 12 Dec), anchors and layer history. Its 56 original tests pass, the patch gate passes, and the jj history gate passes all 29 checks on jj 0.45.1. The canvas bench (Spike 1) is in the playground as **Workbench → Canvas bench**. In headless Chromium it measured 514 layers, an overlay p95 of 2 ms per event and steady 60 Hz frames with none long. The Mac run at 120 Hz is still the gate. Spikes 2 (tool calls) and 5 (video) haven't been redone.
- **Step 1, the view.** It has its route, navigation state, sidebar item and a full-width page, with route round-trip tests and strings in all seven locales.
- **Step 2, projects.** Home lists recent projects, including a folder that's gone missing. Open a folder only reads it, then shows what it found: stack, styling, component library, the component map, jj, and anything worth knowing. Recent projects live in `~/.smith/workbench/projects.json`. **New project** (5 Dec, `project/new-project.ts`): I pick or make an empty folder and Workbench writes a small React project on Vite there, styled with plain CSS (tokens as custom properties in `src/tokens.css`, a CSS module per component), with no framework questions, then opens its blank page. Installing its packages downloads them, so the canvas offers Install (the project's lockfile decides the package manager, else bun, else npm); the canvas reads the CSS from the files, so it doesn't wait for that (`needsInstall`). It started on Tailwind v4 (5 Dec) and moved to plain CSS on 12 Dec.
- **Step 3, the canvas.** Frames render from the IR in sandboxed iframes with the project's own CSS, built by its styling adapter: for plain CSS, its global stylesheets in load order plus the file's CSS modules; for Tailwind v4, compiled for the classes on the canvas from the project's `node_modules/tailwindcss`. The `workbench-canvas/v1` protocol is checked on both sides. The canvas has a screen-space overlay, pan and zoom, phone, tablet and desktop widths, and the keyboard model above. Component instances render as labelled boxes, and expressions show their source, until Phase 4 renders real components.
- **Step 4, the inspector.** Layout, Text, Fill and Corners controls each show the value they write (a declaration in plain CSS, a class in Tailwind), and a change previews in the frame at once. It joins the edit queue, which batches changes and writes them a moment later through the code bridge's patch. Each item says Queued, Writing, Written (with lines changed) or Not written. A write never lands on a file that changed on disk; the canvas reloads that version instead. For now the queue writes the patch directly. The edit model choosing where an edit belongs (base class or variant, call site or component) comes with step 5.
- **Step 5, the agent (4 Dec).** Settings → Workbench picks two local connections, the edit model and the agent model (`packages/shared/src/config/smith-workbench.ts`, `workbench` in config.json, refusing anything off loopback). The server side is `packages/server-core/src/handlers/rpc/workbench-agent.ts` over `packages/workbench/src/agent/`.
  - **The ask bar** sits under the canvas, scoped to the selected layer, the open page or the project. A turn is a Coding-mode chat in the project folder on the agent model, in Ask mode. Before it starts, the project's source is snapshotted (`agent/snapshot.ts`: source files only, no `node_modules` or build output, refusing past 5,000 files or 32 MB). When the chat's turn ends (`onTurnComplete`), Workbench diffs the project against the snapshot and runs the checks (`agent/checks.ts`): every changed script parses, controls the turn added have an accessible name (icon-only buttons and links, images without `alt`, unnamed dialogs and fields, icon-sized components; problems the file already had aren't blamed on it), and the project's own `tsc --noEmit` reports nothing in the changed files. The turn then waits as a proposal: Keep drops the snapshot, Skip restores only files still as the turn left them. Turns and snapshots live in `~/.smith/workbench/turns/`.
  - **The edit model** writes inspector changes the code bridge refuses (`UNRESOLVABLE_CLASSNAME`: a className built at runtime). It answers with one search-and-replace, and `applyModelEdit` refuses anything else: one match, a file that still parses, and no words added or removed but the classes asked for and the ones tailwind-merge says they replace. The inspector now edits computed classes when an edit model is set, and the queue says which model wrote each one.
  - **Two changes from the plan, on purpose.** Edits the code bridge can place exactly still go straight to the file: a model call would add a second or two to every edit and be less exact. And turns use the existing `coding` profile rather than a new `workbench` one, which would have touched about eight upstream files; the canvas tools (`canvas_read`, `canvas_patch` and the rest) wait for that profile. The verify loop's axe audit, keyboard scripts and screenshot need a running page, so they come with step 7.
- **Step 6, history (5 Dec).** Every ask-bar turn I keep is project history (`packages/workbench/src/agent/history.ts`), listed newest first in a History tab beside Layers, and opens in the proposal panel with its diff and a Revert.
  - **Threads on layers.** When a turn settles, the layers whose opening line it changed are fingerprinted (`layersTouched`) and stored on the turn. Opening a file resolves them against it (`resolveFileAnchors`, `workbench:fileHistory`), so the inspector's History section lists the kept turns that touched the selected layer or one inside it, and follows the layer through edits and moves.
  - **The orphaned tray.** History whose layer is gone, or that fits several layers, is listed under the History tab; Attach ties it to the selected layer by hand (`manualAnchor`, `workbench:reattach`).
  - **Revert one turn.** In a jj project, Ask puts what's already in the working copy into its own change first, and Keep describes the turn's change with a `Workbench-Thread:` trailer and starts a new one; Revert abandons that change, so jj rebases what came after and records a conflict rather than failing. Without jj, Keep stores the changed files before and after (`kept.json.gz`), and Revert puts a file back when it's still as kept, or applies the turn's own lines in reverse (no context lines) when later edits touched other parts; a file where that doesn't apply is left and listed.
  - **jj setup.** What I found offers to add jj next to Git (`workbench:initJj`, colocated) only when I ask. `scripts/smith-mac-setup.sh` checks for jj 0.45+ and warns without it. Tested against jj 0.45.1 (`WORKBENCH_JJ`); the jj test skips where jj isn't installed.
  - **From the plan, changed:** no SQLite cache. Server-core runs in Electron's Node, where `bun:sqlite` isn't available, so the turn records (JSON) are the history, and jj's trailers can rebuild them.
- **Text on the canvas, and instance or component (5 Dec).** A layer that shows only plain text (`editableText`, canvas/tree.ts) is edited in place: double-click it, or Return when it's selected and has no layers inside. A field opens under it, every keystroke previews in the frame, Return writes `setText` through the edit queue and Escape puts the words back. For a component instance, the inspector says changes apply to this instance (its call site); when the project defines the component (`findComponent`, `workbench:findComponent`), Edit it itself opens its file with its root layer selected, so a change reaches every use.
- **Step 7, the browser round trip (5 Dec).** The project header has **Open in browser** and **Pick from page** (`components/workbench/BrowserBar.tsx`, server `handlers/rpc/workbench-browser.ts`, package `src/browser/`). Open starts the project's own `dev` script with its package manager (`DevServers`: one per project, `BROWSER=none`, the local URL read from its output, the process group stopped with Smith) and shows the page in a browser pane bound to `workbench:<projectId>`. Pick installs a small picker in the page (an outline under the pointer; the next click is kept instead of followed, Escape cancels), and the pick is bounded and checked (`parseCapture`) before `matchCapture` scores it against the project's files: tag, how many of the source's static classes the element carries, its own words, identifying attributes and ancestry, with real evidence required and a margin over the runner-up (a close call lists the candidates). The match opens on the canvas, selected; an edit is written as usual and the dev server's hot reload shows it.
  - **The page in the verify loop.** When the project is open in the browser, a settled turn's checks include the page as rendered (`browser/page-check.ts`, run with the pane's evaluate after the hot reload lands): text contrast against the nearest opaque background (4.5:1, 3:1 for large text; text over images or gradients is skipped, not guessed), controls and dialogs with no accessible name, images with no alt, and buttons and links under 24 by 24 px. It's dependency-free, since this workspace can't add axe-core to the lockfile; axe can replace it later.
  - **Proof:** `bun run workbench:round-trip` runs the whole slice without the desktop app: New project, install, the project's real Vite server in a real Chromium page standing in for the pane (navigate, evaluate, focus), a real click on the heading, the match to `src/App.tsx`, a class and text edit, Vite's hot reload changing the heading in place, and the page check flagging paper-coloured text on paper. It passes in the cloud container. On the Mac, the same steps through Smith's browser pane still need a run.
- **Styling adapters (12 Dec).** Workbench no longer assumes Tailwind. Styling is an adapter, like React is (`packages/workbench/src/styling/`), picked per project by `stylingFromScan`: a project is Tailwind only when it says so (an `@import "tailwindcss"` stylesheet, a v3 config or the dependency), and everything else, including a project with no CSS yet, is **plain CSS**, the default.
  - **Where a layer's styles live** (`styling/css/project.ts`). Its own rule is a rule whose selector is exactly one of its classes: a CSS module class first (`styles.card` → `.card` in `Card.module.css`), then a plain class with a rule in one of the project's global stylesheets (marked shared: other elements with that class change too). A layer with no rule gets one: a new class in the component's CSS module, creating the module and its import when the file has none, so the change touches that layer alone. Selectors with more in them (`.card a`, `:hover`, rules in `@media`) are never edited by the inspector; the agent can work on them.
  - **Writes** (`styling/css/write.ts`, `edit.ts`). A change is one `setDeclaration` op: the value of one declaration in that rule, or a new declaration in the rule's own layout and indent, or a removal with its line. Stylesheets are written before the JSX file, so the file never imports one that isn't there. Values can't hold `;`, braces or markup.
  - **Tokens** are the project's custom properties on `:root`, `html`, `:host` or in `@theme`, sorted by the value they hold, then by naming (`--space-*`, `--font-size-*`, `--radius-*`). The inspector offers them first (`var(--space-4)`), and a short stock scale when there are none.
  - **The canvas** loads the global stylesheets the app imports, in load order, found by walking from `index.html` and `src/main` through relative imports (`project/stylesheets.ts`), with local `@import`s inlined and web ones left out. CSS modules are scoped the way a build does it, with a readable scheme (`styles.card` renders as `styles__card`). Classes behind a condition (`featured && styles.featured`) are kept for finding the rule but left off the canvas.
  - **The inspector** shows a Rule section: the selector and file:line it writes to, and whether that rule is shared or still to be created. A plain CSS preview is an inline declaration in the frame (`style` message in `workbench-canvas/v1`), dropped when the write lands.
  - **Pick from page** recognises CSS module classes under the build's renamed names (`_title_1m4kb_6`), and the ask bar tells the agent how the project is styled and which tokens it has.
  - **Proof:** 31 new tests (`test/css.test.ts`), the demo project (`demo/fieldnote`) moved to plain CSS, and `bun run workbench:round-trip` now writes a declaration into the new project's `App.module.css` and sees Vite's hot reload change the heading's colour in place.
- **Decided since:** the sidebar glyph is `layers`.
- **Not built yet:** the `workbench` agent profile and its canvas tools, the verify loop's keyboard scripts and screenshot, a browser docked inside the view, and everything after Phase 1.
- **Checks:** `bun run typecheck:all` passes, and so do Workbench's 158 package tests, 7 handler tests, 5 settings tests and 10 route tests. axe-core finds 0 violations on Home, What I found, the canvas, a single component and the proposal with the ask bar, in light and dark, and every target is at least 24 by 24.

## Decisions already made

- **A view inside Smith, not a separate app.** No Swift shell, no second agent, no second browser.
- **Everything runs on this Mac.** The Workbench view only lists local model connections (loopback, like Settings → Writing), and its settings refuse anything that isn't localhost.
- **Every edit goes through a local model.** Canvas and inspector edits preview instantly, then the model writes them to source. That gives one path for every change, so there's one History and one Undo.
- **New projects open on a blank canvas.** It asks no framework questions.
- **Plain CSS by default; Tailwind only when the project uses it.** New projects are written in plain CSS (custom properties and CSS modules), and the canvas, inspector and writes follow whatever styling a project already has, through a styling adapter. Workbench never adds a styling framework to a project.
- **Interactive components use what the project uses.** First the project's own components, then a library it already depends on, and Workbench's own dependency-free kit only when nothing covers the pattern. It never adds a library.
- **History is jj, colocated with Git.** Each agent turn is a jj change with a `Workbench-Thread:` trailer, and threads anchor to layers by fingerprint. Spike 4 proved this.

## How it fits Smith

| Workbench plan | In Smith |
|---|---|
| The window: layers, canvas, inspector, ask bar | One sidebar item, **Workbench**, that renders full width like Pages (no navigator column). The page lays out layers, canvas and inspector itself |
| Home: recent projects, new project, open a folder | The view's landing page, `workbench` |
| The canvas (WKWebView plus a Core Animation overlay) | Frames render in **opaque sandboxed iframes**, the way `PageFrame` renders Pages. The selection, handles and guides are a React overlay above them |
| AgentKit: loop, tools, transcripts, permissions | A Smith session with a new **`workbench` agent profile**: coding mode's tools plus Workbench's canvas tools |
| InferenceKit and the model router | `pi_compat` connections to oMLX. **Settings → Workbench** picks two of them: the edit model (`gemma-dev`) and the agent model (`qwen-agent`), local only |
| The TypeScript sidecar | A new workspace package, `packages/workbench`, called from server-core behind `workbench:*` RPC channels, so it also works in server mode |
| The dev browser and capture | Smith's browser panes and `BrowserCDP`: DOM snapshot, computed styles, accessibility snapshot, element geometry, screenshots |
| Opening repos | Coding mode's repo discovery and worktrees (`services/coding-repos/`) |
| Background jobs | Smith sessions already run in the background and notify. Image, caption and video jobs get a small single-worker queue in server-core |
| Native pieces | The native addon pattern `on-device-model.swift` uses, only where the web platform can't do the job (see Video) |
| Icons | Lookout glyphs through `<Glyph>`, replacing the Workbench boards' own SVG set. The sidebar item uses `layers` |
| Colours and type | Smith's `packages/ui/src/styles/tokens.css` and its theme presets, replacing Workbench's `th-dark` and `th-light` tokens |
| Glass | Smith's rule: the floating canvas toolbar and its popovers get `.glass-control`. The canvas, layers and inspector stay solid |
| Panels and controls | Smith's own components (shadcn on Radix), the same "use what the project uses" rule Workbench applies to projects |

## Architecture

### The canvas

Each frame is an iframe with `sandbox="allow-scripts"` and no `allow-same-origin`, rendered from `srcdoc`. That's the same trust model `page-bridge.ts` uses for Pages. A frame's HTML is project code, possibly written by a model, so it never gets the renderer's origin.

An opaque iframe can't be read from outside, so a small **canvas runtime** injected into every frame reports back over `postMessage`. It sends each node's id and geometry when layout settles, plus hover, focus and text-edit events. A new protocol, `workbench-canvas/v1`, carries these messages, with a strict schema and size limits like the Pages bridge. The host only trusts a message whose `event.source` is that frame and whose origin is `'null'`.

The overlay is React in the renderer, positioned from the geometry the frames report. It hit-tests against that cached geometry, so hover and drag never wait on a frame, and it tells the frame what changed afterwards. The frames sit inside one transformed container for pan and zoom.

The overlay is real DOM, which makes VoiceOver much simpler than the Swift plan. Layers follow the ARIA tree pattern, with roving focus, and focus follows selection, so moving through the tree selects on the canvas. The canvas itself is one focusable region: Up and Down move between siblings, Return goes into the first child, Escape goes to the parent, and plus, minus and 0 zoom. Tab always leaves the canvas rather than moving between layers, so it can never trap focus (WCAG 2.1.2). Every selection is announced in words through a live region. The frames are hidden from assistive tech, since the tree is the accessible copy of the same layers. Nudging arrives with move and resize.

### The code bridge

`packages/workbench` holds the Workbench repo's `Sidecar/` code:

- `src/ir/`: the design IR (node, layout, style as token references, `a11y`, `pattern`, children).
- `src/adapters/react-jsx/`: `parse`, `print`, `patch`. Plain HTML, Vue and Svelte come after Phase 1.
- `src/styling/`: the styling adapters, chosen per project (`stylingFromScan`).
  - `css/`: plain CSS, the default. A small offset-keeping CSS reader, each layer's own rule, declaration edits, tokens from custom properties, the canvas's stylesheets and CSS module scoping, and the inspector's controls.
  - `tailwind/`: in-place class edits that read the project's `@theme`, the canvas's compiled Tailwind, and its controls.
- `src/anchors/`: layer fingerprints, re-anchoring and line maps.
- `src/components/`: the component map, which scans a project and matches components to patterns.

It runs in-process in server-core. The Swift plan needed a separate binary and JSON-RPC over stdio because Swift couldn't import it; here it's a normal import. The handler `packages/server-core/src/handlers/rpc/workbench.ts` answers `workbench:*`, confined to the open project's root, and writes only when asked.

### The agent

A Workbench turn is a Smith session with `profile: 'workbench'`:

- It keeps coding mode's tool set (`CODING_PROFILE_TOOLS`): read, edit, bash with approval, grep and the project tools.
- It adds Workbench-only tools in `session-tools-core`, registered for this profile alone: `canvas_read`, `canvas_patch` (one strict schema per op type, which Spike 2 showed matters), `create_variation`, `get_tokens`, `capture_to_canvas` and `a11y_audit`.
- Code edits go through the `edit` tool as search and replace, never whole-file rewrites, so a small model can't silently drop code.
- Each turn ends in the verify loop: typecheck, lint, the axe audit, the pattern keyboard checks and a screenshot of the affected route.
- When the turn's edits land, server-core records it as a jj change described with the thread trailer.

Small inspector edits don't need a full session. They take the quicker path Writing's quick actions use (`local-model.ts`): one completion on the edit model that calls `patch` through the sidecar. The edit queue batches what I do while a turn runs into the next turn.

### History

Server-core shells out to `jj` the same way coding mode shells out to `git`. Projects run jj colocated, so `.git` stays a normal repo and Smith's PR tools keep working. Workbench needs jj 0.45 or later on `PATH` (or `WORKBENCH_JJ`). `scripts/smith-mac-setup.sh` will check for it and say how to install it. Threads, turns and anchors live in a SQLite cache under `~/.smith/workbench/`, and all of it can be rebuilt from jj.

### The browser

I start with Smith's existing browser pane windows: open the project's dev server, inspect an element and capture it to the canvas. `BrowserCDP` already gives geometry, computed styles and the accessibility tree, which is what capture needs. A browser docked inside the Workbench view (a `WebContentsView` beside the canvas) comes later, and only if switching windows gets in the way.

### Models

**Settings → Workbench** has two pickers, each listing only local `pi_compat` connections:

| Role | Default in oMLX | Used for |
|---|---|---|
| Edit model | `gemma-dev` (Gemma 4 26B-A4B, kept loaded) | Inspector and canvas edits, prototype wiring |
| Agent model | `qwen-agent` (Qwen3.6 35B-A3B) | Page and project turns, new pages, illustrations as SVG |

With no local connection, the page links to Settings → AI and the view still works as a canvas with AI off. That's the old boundary rule (only the agent talks to models), and Smith keeps it naturally.

### Images, captions and video

- **Generated images:** mflux (FLUX.2 Klein 4B) as a child process, queued one at a time and started only when memory allows, as before.
- **Captions:** Parakeet or Whisper as a child process.
- **Motion and recordings:** the timeline steps the animation clock in an offscreen `BrowserWindow` and captures each frame. Stepping instead of recording means the export matches the preview however slow the Mac is.
- **The video editor** is the part that moves the most. The Swift plan used AVFoundation and an AppKit timeline. In Electron, preview and scrubbing would run on **WebCodecs** with a WebGL or WebGPU compositor in the renderer, and export through a native addon using `AVAssetWriter` for H.264, HEVC and ProRes. That's unproven, so Spike 5 checks it before any editor UI.

## Accessibility

Accessibility applies twice here, the same way it did in the Swift plan:

- **The view itself:**
  - The canvas is a keyboard-complete tree, as described above.
  - Every tool and inspector control is a real control with a name.
  - Selection is shown by outline weight and handles, not colour alone.
  - It follows Reduce Motion, Increase Contrast and Reduce Transparency.
  - New colours (selection, guides, the overlay) are added as theme roles and pass `apps/electron/scripts/contrast/` in every preset.
- **The code it writes:**
  - Token pairs are checked for contrast when they're defined.
  - The inspector has a Semantics section.
  - The axe audit runs in the verify loop.
  - A target size check (24 by 24) and a keyboard script per component pattern run beside it.
  - The adapter refuses to print a dialog without a title or an icon button without a label (`MISSING_ACCESSIBLE_NAME`).

## Steps

Each step builds, passes `bun run typecheck:all` and the tests, gets its screenshots compared with the boards (reskinned to Smith), gets the accessibility checks and is its own commit.

### 0. Phase 0 again, in Smith

The four bets get re-proved here before any product UI:

1. **Canvas (redo).** 500 nodes across sandboxed iframes with the React overlay. Pass when the overlay's hit test plus paint is ≤ 4 ms p95 per event, frame intervals are p95 ≤ 1.5× the display's, and ≤ 5% of frames are dropped, on the Mac at 120 Hz. The bench drives hover, pan and zoom, and drag, like the Swift version did. It lives in the playground so it runs without a project.
2. **Tool calls (rerun).** The Workbench harness against oMLX directly, then again through a real `workbench`-profile session. Gates as before: ≥ 95% schema-valid calls, ≥ 85% correct.
3. **JSX patch (move).** The sidecar's 49 tests and its gate bench move into `packages/workbench` and run under Smith's `bun test`.
4. **Layer history (move).** The jj gate moves the same way: all 29 checks, three runs in a row.
5. **Video (new).** WebCodecs: three 1080p tracks scrub without dropped frames and play back at 60 fps. The export addon writes a 30-second H.264 file that matches the preview frame for frame.

### 1. The view, empty

The route, navigation state, sidebar item and an empty page, wired the way Feed is:

- `apps/electron/src/shared/workbench-route.ts`: `workbench`, `workbench/project/<id>`, `workbench/project/<id>/page/<path>`, plus `…/thread/<id>`
- `apps/electron/src/shared/types.ts`: `WorkbenchNavigationState`, `isWorkbenchNavigation`
- `apps/electron/src/shared/route-parser.ts`, `routes.ts`, with round-trip tests in `__tests__/route-parser-workbench.test.ts`
- `apps/electron/src/renderer/components/app-shell/AppShell.tsx` (the sidebar item, full width like Pages) and `MainContentPanel.tsx`
- `apps/electron/src/renderer/components/workbench/WorkbenchPage.tsx`
- A Workbench entry in the playground, with strings in Smith's i18n files

### 2. Projects

- Home: recent projects, New project, Open a folder.
- Opening a folder reads it first and shows what it found: stack, styling, components, the component map, and whether jj is set up. It asks before adding jj.
- A new project is a hidden working copy under `~/.smith/workbench/drafts/` until the first save.
- Project settings live in `.workbench/project.json` in the repo.

### 3. The canvas

The canvas runtime, the `workbench-canvas/v1` protocol, the overlay, layers, selection, pan and zoom, and the keyboard tree, on frames rendered from the IR.

### 4. The code bridge and the inspector

- `packages/workbench` is wired into `workbench:*`.
- The inspector's Design tab (layout, spacing, type, fill, with the class each control writes shown beside it) and its Code tab.
- The edit queue with instant previews, written to source by the edit model.

### 5. The agent

The `workbench` profile and its tools, the ask bar at selection, page and project scope, the verify loop, and proposals that I keep or skip.

### 6. History

jj changes per turn, threads on layers, the orphaned tray, project history, and reverting one turn.

### 7. The browser round trip

Open the dev server in a browser pane, inspect an element, capture it to the canvas, edit it there, and see it change in the browser. This is the end-to-end slice Phase 1 has to prove.

Later phases follow the build plan's order: pages and prototypes, play mode, the vector editor, generated images, motion, then the video editor once Spike 5 passes.

## What carries over from the Workbench repo

- **Kept as they are:** the sidecar code and tests, the jj layer-history spike, and the tool-call harness.
- **Retired:** the Swift canvas spike and `run-phase0.sh`. Its Bun parts become `bun test` targets here.
- **Design boards:** the 45 boards keep their layouts and flows. Each one gets reskinned to Smith's tokens, glyphs and glass rules as its step comes up, starting with Home, the empty canvas, the window, the inspector and the opened folder.

## Risks

| Risk | Why it bites | What I'll do |
|---|---|---|
| The overlay drifts from the frames | Geometry arrives asynchronously from sandboxed iframes, so a fast drag can run ahead of layout | The overlay moves from cached geometry and the frame catches up. Spike 1 measures the gap |
| Chromium isn't Safari | Frames render in Chromium, so Safari-only bugs won't show on the canvas | Open the current route in Safari for a cross-check, and say so in the docs |
| Memory | oMLX, the renderer, many iframes, a dev server and mflux share unified memory | One heavy job at a time, frames outside the viewport unloaded, memory shown in the view |
| Upstream merges | Workbench touches `AppShell`, `route-parser` and `session-tools-core`, which upstream also changes | Keep those touches small and in the same places Writing and Feed use, and keep the rest in `components/workbench/` and `packages/workbench` |
| Video in a web stack | WebCodecs plus a native export is unproven for a real editor | Spike 5 first. If it fails, video stays motion export only until a native timeline is worth building |
| jj is pre-1.0 | The CLI still changes between releases | Pin a minimum version and rerun the Spike 4 gate on every bump |

## Open questions

- **Smith's own components as the first map.** Smith's UI is shadcn on Radix. Should the Workbench panels themselves be built from Smith's components (my default), or does the canvas chrome get its own look?
- **Docked browser.** Is a browser pane window enough for Phase 1, or do you want the browser docked beside the canvas from the start?
- **Server mode.** Should Workbench work from the web UI against a remote Smith server, or only in the desktop app? Remote means the project and models live on the server's machine.
