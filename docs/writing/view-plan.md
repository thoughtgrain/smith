# Plan: the Writing view in Craft Agents

The Writing view becomes one view inside Craft: a **Writing** item in the sidebar, with its sections under it, a middle column for the month or a list, and the writing column on the right. Chats, sources, skills and the rest of Craft stay as they are. The design reference is the the Writing view canvas (Today, Writing, Focus-Dark, Popovers, Launcher, Settings) and the product reference is `docs/writing-focus.md` at the Lookout repo root.

## Decisions I need from you first

1. **The editor.** Craft already has a TipTap Markdown editor (`packages/ui/src/components/markdown/TiptapMarkdownEditor.tsx`), with a floating format bar, a slash menu, code, math, Mermaid and task lists. But it shows formatted text, not the file, and saving re-serialises the Markdown, so `*` can come back as `_` and list markers can change. The Writing view's plan says the file stays on screen byte for byte, with the marks dimmed but visible (the Today board shows `## Writing` that way), and that autosave never writes blind.
   - **My recommendation: CodeMirror 6**, styled as live Markdown. Headings are sized, marks in SF Mono at secondary text, and the file is never rewritten. It's a new dependency (`@codemirror/*`) in Craft, not in the Swift app. I'd reuse the look of Craft's bubble and slash menus, not their code.
   - The alternative is TipTap as it is: faster to start, but the file changes under you, and the boards' marks-visible design goes.
2. **Where drafts live.**
   - **My recommendation: a folder you pick**, defaulting to `~/knowledge/writing`. That's where Lookout's drafts are today, so `kb` keeps finding them.
   - The alternative is a `writing/` folder in each Craft workspace, which is simpler but splits your writing across workspaces.
3. **The app mark.** Craft's trademark policy rules out shipping their logo in a build we share (this is also in the icons plan). I'd use the `newt` glyph. (Since retired: the Writing view uses `pen`.)

## How it fits Craft

| The design | In Craft |
|---|---|
| Sidebar: Today, Drafts, Daily notes, Starred, Pinned, Recent, Folders | One expandable sidebar item, **Writing** (the `pen` glyph; it was `newt` until that glyph was retired), with those as children. This is the same pattern as Projects and Pages in `AppShell.tsx` |
| Middle column: the month on Today, a list everywhere else | A navigator panel, `WritingNavigator`, which keeps its width (unlike Pages, which collapses it) |
| The writing column, daily prompt, format bar, @ menu | The detail page, `WritingPage` |
| Files on disk | A server-side library behind `writing:*` RPC channels, so it also works in Craft's server mode and web UI. Craft's existing `drafts:*` channels are the chat composer's, so the name stays clear of them |
| The model | A `pi_compat` connection (oMLX or Splash on localhost), picked in a new **Writing** settings page; see `local-ai.md` |
| Glass | Our rule: the floating format bar and popovers are glass (`.glass-control`); the writing column and the Margin stay opaque |
| Icons | `<Glyph>` from the icons plan, so its generator (icons plan, code step 1) lands first |
| Colours | Two new tokens in `tokens.css`: mark blue for comments, proposals and the daily prompt, and accept green for Accept only. Each one is checked at 4.5:1 for text in light and dark across every theme preset |

## Progress

- **Step 1, the view:** done 25 Nov (8f1bd84).
- **Step 2, the library:** done 25 Nov (666ac13).
- **Step 3, the writing surface:** done 25 Nov:
  - The column is CodeMirror 6 on the file byte for byte (decision 1).
  - The format bar has paragraph style, bold, italic, strikethrough, code, link and Insert. Comment arrives with the Margin in step 6.
  - Focus mode uses ⇧⌘F, and Star is in the header.
  - Autosave refuses to write over a change on disk and asks which version to keep.
  - You can try it all in the playground's **Writing** category.
  - **Ask for help** heads the @ menu when the Margin is on (26 Nov): it takes the `@` back out and opens a Margin thread on the paragraph I'm in (the one above, from a blank line), reply field focused. It never reaches into the front matter.
  - **Front matter** folds into a chip ("Front matter · id") and opens when I click it, press Up from the line under it, or a selection lands inside (26 Nov). Waiting proposals are saved with the draft and come back on reload.
  - Typewriter scrolling and the per-draft SF Mono option are in a **View** menu in the header (26 Nov). Typewriter scrolling is remembered for the app; SF Mono is saved in the draft's sidecar. Typing, deleting and keyboard moves keep the line in the middle; a click doesn't, so the page never jumps under the pointer.
  - CodeMirror was added to `package.json`, but this container couldn't refresh `bun.lock`: two WhatsApp packages come from GitHub tarballs the proxy blocks. Run `bun install` on the Mac before building.
- **Step 4, Today:** done 25 Nov (c17433f, f177e47, and the @ menu after them):
  - **The month** (`WritingCalendar`): each day's bar is as long as that day's writing against the busiest day in view, in one tone, and each day's button says it in words. It uses the date-grid keyboard (arrows, Home/End, Page Up/Down, Shift for a year), and weeks start where the reader's locale starts them.
  - **Under the month:** the open day and "Also written that day", with what each draft gained. To get those numbers, the log now keeps words per draft per day, and a draft's history moves with it when it's renamed. Today with nothing picked opens today's note.
  - **The daily prompt** (`DailyPromptCard`, `writing/daily-prompt.ts`): one question from the last week of notes, asked only of a **local** connection (the picked `writingConnection`, else the first loopback one). With none, nothing is sent and the card links to Settings → AI. Customize, Another and Hide for today are kept per day in `.writing/prompts.json`.
  - **Mark blue** is a solved theme role (`--mark-raw`, `--mark-text`), checked at 4.5:1 on every surface, fill and its own tint in every preset. Accept green will reuse the success role.
  - **The @ menu** (`at-menu.ts`, CodeMirror's autocomplete): the three days and the newest matching drafts, inserted as plain relative Markdown links. **Ask for help** joins it with the Margin in step 6.
  - **Settings → Writing** (25 Nov): the library folder (Choose…, Use default) and the writing model. Only local connections are listed; Automatic means the first one, and with none the page links to Settings → AI. `writing:getConnection` and `writing:setConnection` refuse anything that isn't localhost.
  - I haven't run a real local model here, since this container has none.
- **Step 7, authorship and style notes:** done 25 Nov.
  - **Authorship** (`authorship.ts`): accepting a proposal marks what it inserted as the writing helper's; anything I type is mine, even inside helper text, which splits around it. **Authorship** in the header shows the helper's text in a lighter weight with a dotted underline, never colour alone, and the status says "All mine" or "12 words from the writing helper".
  - **Style notes:** each draft can carry one (**Style** in the header), and the library has a default in Settings → Writing, seeded from my rules (first person, casual, technical when needed, never "honest"). The draft's note, else the default, goes with every quick action and Margin request.
  - Both live in the draft's sidecar. The first helper text or style note gives the draft its `id`, as comments do.
- **Step 6, the Margin:** done 25 Nov (77b9b19, 2a4be5c and the UI commit after them), as planned below. The front matter block now shows as quiet monospaced metadata, so an `id` line never reads as a heading. The playground's writing column has a stand-in model: a question gets a reply, anything else a proposal.
- **Step 5, quick actions:** done 25 Nov (0a05f36, 3bee4ca and the UI commit after them), as planned below. The playground's writing column fakes the model so the whole flow can be tried there.

## Steps

Each step builds, passes `bun run typecheck:all` and the tests, gets screenshots compared with its board, gets the accessibility checks below, and is its own commit on `craft-agents`.

### 1. The view, empty

The route, the navigation state, the sidebar item and an empty page, wired the same way Pages is.

- `apps/electron/src/shared/types.ts`: `WritingNavigationState`, with `details: { type: 'draft', path } | { type: 'day', date } | null` and `section`, plus `isWritingNavigation`
- `apps/electron/src/shared/route-parser.ts`, `routes.ts`: `writing`, `writing/today`, `writing/drafts/<path>`, `writing/day/<yyyy-mm-dd>`
- `apps/electron/src/shared/__tests__/route-parser-writing.test.ts`: round trips, modelled on `route-parser-pages.test.ts`
- `apps/electron/src/renderer/contexts/NavigationContext.tsx`
- `apps/electron/src/renderer/components/app-shell/AppShell.tsx` (the sidebar item) and `MainContentPanel.tsx` (the page)
- `apps/electron/src/renderer/components/writing/WritingNavigator.tsx`, `WritingPage.tsx`
- English strings in Craft's i18n files

### 2. The library (server)

Plain Markdown files. Nothing about the Writing view goes into them, except an `id` in front matter once a draft has comments or authorship.

- `packages/shared/src/writing/`:
  - `types.ts`
  - `library.ts`: list, read, create, rename, move, trash, folders, word counts, and a per-day log of words written
  - `front-matter.ts`
  - Tests against a temp folder
- **Saves never write blind:** every write carries the hash it was based on. If the file changed on disk in the meantime, the write is refused and the page shows the two versions. Trash means the system Trash, not delete.
- `packages/shared/src/protocol/channels.ts`, `events.ts`, `routing.ts`: `writing:list|read|write|create|rename|move|trash|log` and the `writing:changed` push, fed by a folder watcher
- `packages/server-core/src/handlers/rpc/writing.ts`
- Electron `transport/channel-map.ts`, `ElectronAPI` and the web adapter (the parity test keeps them in step)

### 3. The writing surface

- `components/writing/WritingColumn.tsx`, the editor (decision 1):
  - SF Pro Text 17 px at 1.65, a 64-character measure
  - Marks in SF Mono at secondary text
  - A per-draft SF Mono option
  - Autosave, using step 2's hash check
- **Floating format bar** over a selection: paragraph style, bold, italic, strikethrough, code, link, Insert (the full Markdown set from the board) and Comment. It's glass, with a keyboard path (⌘B and the like, plus a shortcut to focus the bar).
- **Focus mode** (⇧⌘F, as on the boards) and Typewriter scrolling
- **Drafts list** in the navigator: title, excerpt, word count, date

### 4. Today

- **Month calendar** in the navigator. Each day carries a bar as long as that day's writing. The amount is shown by length, never by colour or brightness, and each day has a text label ("Nov 23, 412 words") for VoiceOver.
- **Below the calendar:** the selected day's daily note (`daily/YYYY-MM-DD.md` in the library) and the drafts touched that day
- **Daily prompt card** above the note: Customize, another one, hide for today. It's written by the writing model from the last week of notes, in mark blue, and never goes into the file. It's the on-device model when that's ready (step 8), else the local model.
- **@ menu:** Ask for help, the dates (today, yesterday, tomorrow), and drafts

### 5. Quick actions and tracked changes

- Shorten, simplify, fix grammar, change tone (friendlier, more formal, more direct, more casual), title, summary.
- **Results come back as proposals:** the change shows inline, in a thin mark-blue frame with a tab label, so it never looks like committed text. Accept (green) or Discard, per change.

**Plan, reviewed 25 Nov.** Three things changed from the first version of this step:

1. **One completion, not a hidden session.** A quick action is a single rewrite with no tools, so `writing:quickAction` makes one completion on the writing model, the way the daily prompt does. A hidden Craft session (the `tasks:generate` pattern) adds an agent loop, tools and seconds of start-up for nothing. Sessions come in with the Margin (step 6), where the model needs `readDocument` and the rest. It's the local writing model only (Settings → Writing). Foundation Models replace it for quick actions in step 8.
2. **Proposals live in the editor until the Margin.** A pending quick-action proposal is editor state: a CodeMirror state field whose ranges follow the edits around them. Storing it in a sidecar needs an `id` written into the file's front matter. I'd rather not touch the file for something I can ask for again in a second. The sidecar (`.writing/<id>.json`) arrives with comments in step 6, and proposals move into it then. Until then, closing the draft drops its pending proposals, and the page says so.
3. **The format bar is where they start.** The bar gets a **Rewrite** menu (Shorten, Simplify, Fix grammar, Change tone ▸, Summary). The header gets **Suggest a title**, which works without a selection.

How a proposal looks and works:

- **The text it would replace** stays in place, struck through in tertiary text. The strike carries the meaning, not the colour.
- **The new text** follows it in a mark-blue frame. A tab label above the frame says what it is ("Proposal 1 of 2 · Shorten · qwen3-8b"), with **Accept** (accept green, the one place it's used) and **Discard**.
- **A summary** is an insertion: nothing is struck through.
- **A title** replaces the first `# ` heading, or goes above everything when there isn't one.
- **Keyboard:** ⌘↩ accepts the proposal the cursor is in or next to, and ⌘⌫ discards it. ⌥⌘↓ and ⌥⌘↑ move between proposals. A polite live region reads each proposal out ("Proposal 1 of 2 from Shorten: …. Command-Return accepts, Command-Delete discards.").
- **Accepting** is one undoable edit, and it goes through the normal autosave with its hash check.
- **While a model works,** the header status says so ("Shortening…") and the selection stays where it was. A second action on overlapping text is refused until the first proposal is settled.
- **Safety:** the selection goes to the model fenced as text to rewrite, never as instructions. The reply is cleaned (thinking blocks, quotes, preambles) and capped at 4× the selection. An empty or runaway reply is an error, never a proposal.

Code, in three commits:

- **5a, the engine:** `packages/shared/src/writing/quick-actions.ts` holds the prompts per action, the fencing and the reply clean-up, with tests. `writing:quickAction` shares the local-model path with the daily prompt.
- **5b, the proposals:** `components/writing/proposals.ts` holds the state field, the decorations and widget, accept/discard/next and the keymap, with tests on the pure parts.
- **5c, the UI:** the Rewrite menu, Suggest a title, the status and live region, strings in all 7 locales, and a playground entry with a fixed proposal.

### 6. The Margin

- **Comments on a selection,** anchored by a text range plus a snippet, so they find their place again after edits made elsewhere.
- **A question gets a reply; a request gets a proposal** (step 5's UI).
- **One session per draft, with four tools only:** `readDocument`, `readSelection`, `searchLibrary`, `proposeTrackedChange`. They're registered for writing sessions only (`packages/session-tools-core`), so nothing else can write.
- **The safelight:** amber while the model works, off when it's done, with a text status beside it.

**Plan, reviewed 25 Nov.** Two changes from the first version, one of them yours:

1. **The Writing view's own small loop, not a Craft session** (your call, 25 Nov). Craft's chat sessions always carry their own file-editing and shell tools, in both engines. So the Margin runs its own bounded loop on the local writing model instead:
   - The model sees the document, the comment's passage and the thread.
   - It answers with one JSON action: `searchLibrary` (I run it and hand back the matches, at most twice), `reply`, or `propose`.
   - `readDocument` and `readSelection` are given up front, not called.
   - Nothing in the loop can write: a `propose` becomes a proposal on the card, as in step 5.
2. **The draft gets an `id` the first time it's commented on.** It's the one line the Writing view adds to a file, in front matter, as the plan always said. It's added through the editor, so it's undoable and saved like any other edit, with the hash check.

The parts:

- **6a, the sidecar** (`packages/shared/src/writing/sidecar.ts`): `.writing/drafts/<id>.json` holds the threads, each with an anchor, its messages and its proposals, plus any pending quick-action proposals.
  - **Anchors** are a range plus the passage and a little text either side. On load, an anchor is checked against the file: it's kept, found again nearby, or marked as lost (shown in the Margin as "the passage changed").
  - Saved with a hash check, like drafts. Tests on anchoring.
- **6b, the loop** (`writing/margin.ts` plus `writing:marginTurn`):
  - The prompt fences the document as material.
  - Replies are parsed strictly, at most three model calls per turn. A reply that isn't valid JSON becomes a plain reply, never a proposal.
  - Tests on the parsing.
- **6c, the Margin** (`components/writing/Margin.tsx`): a column on the right that **Margin** in the header shows or hides.
  - **Threads:** numbered pins in the text (a mark-blue underline plus a number, never colour alone), each thread with the quoted passage, the messages and a composer. Comment goes on the format bar.
  - **Requests:** "tighten this" comes back as a proposal on the card, tied to its thread.
  - **The safelight:** an amber dot plus a text status ("Drafting a reply…"). The dot also has a shape, a ring that fills, and Reduce Motion skips the pulse.
  - Strings in all 7 locales, a playground entry, and the keyboard and VoiceOver checks below.

### 7. Authorship and style notes

- **Authorship:** every accepted character is remembered as the model's. With authorship display on, model text shows in a lighter weight with a dotted underline, never colour alone.
- **Style notes:** a per-draft voice note that goes with every request, seeded from my writing rules.

### 8. Foundation Models

A native bridge so quick actions, the daily prompt and the Margin can run on Apple's on-device model. Written; **not yet compiled or run**, because it needs Xcode 26 on the Mac.

- **The addon** (`src/main/native/on-device-model.swift` plus `on-device-model.c`): two calls, `availability()` and `respond(prompt, instructions?, maxTokens?)`. Swift answers on a background task, so the C glue hands the result back through a thread-safe function that settles the promise on the JS thread. One `LanguageModelSession` per request, so each one gets the whole 4,096-token context.
- **Cancel and guided generation:** each request has an id, so when server-core's timeout fires it cancels the request on the model instead of leaving it running. The Margin asks the on-device model through guided generation (`@Generable` answer shapes, one without search for the last call), so the action is always well-formed; local models keep the plain JSON prompt and its strict parser. Both come back as the same JSON, so `parseMarginAction` reads either.
- **The build** (`scripts/build/on-device-model.ts`): clang for the glue, swiftc for the Swift, per architecture, then lipo. FoundationModels is weak-linked against a macOS 12 target, so the addon still loads on older macOS and reports "needs macOS 26". Dev and build only warn when it fails, like the Liquid Glass addon.
- **The engine order** (`rpc/writing.ts` `writingEngine`): the model I picked in Settings → Writing, else the on-device model when it's ready, else the first local model. The on-device model gets smaller budgets (4,000 characters of notes, 5,000 of draft) because its context is a quarter of a local model's.
- **Settings → Writing** lists "Apple on-device model" with its state in words: ready, Apple Intelligence off, downloading, or this Mac can't run it.

**On the Mac:** `scripts/craft-mac-setup.sh` (or `mac-setup.sh --with craft`) checks for Xcode 26, installs bun and the locked dependencies, builds the addon and installs an unsigned app in `~/Applications`; `--no-app` stops after the addon, for `bun run electron:dev`. Then check that Settings → Writing shows the model as ready, run a quick action, the daily prompt and a Margin request on it, and try a draft long enough to hit the context limit (it should come back as "too long for the on-device model", not a crash).

## Accessibility checks at every step

- **Contrast:** text at 4.5:1 and graphics at 3:1, in light and dark, including mark blue and accept green on every theme preset.
- **Never colour alone:**
  - proposals have a frame and a label
  - authorship has weight plus an underline
  - the calendar uses bar length plus a text label
  - the safelight has a text status
- **Keyboard:** everything works without a pointer, the format bar and @ menu are reachable from the keyboard, and focus is never lost when a popover closes.
- **VoiceOver:** labels on every control, headings as headings, and model progress announced.
- **Display settings:** Reduce Motion skips animations; Reduce Transparency and Increase Contrast come from the Liquid Glass work.

## Order across both plans

1. Draw the new glyphs; **you review the Craft board.**
2. Build the glyph generator and `<Glyph>` component, then do the icon swap.
3. Steps 1 to 7 in order, each one reviewed against its board before the next. Step 8 follows on the Mac.

## Reviewing this plan

I went over both plans against the code and the rules before sending them. The changes I made:

- **The editor became a decision.** I'd assumed Craft's TipTap editor would be the writing column, until I found it re-serialises the Markdown. That breaks the plan's byte-for-byte rule.
- **The library moved to the server.** It was going to read files from the Electron main process, but that would break Craft's server mode and web UI, which go through `server-core`.
- **The channels are `writing:*`, not `drafts:*`.** `drafts:*` already exists for the chat composer.
- **The navigator keeps its width.** The Pages view collapses it, and the Writing view needs that column for the month.
- **The Lookout Swift rules don't apply in this folder** (`PORTED.md`), but the design and accessibility rules do, and they're written into each step.
- **Foundation Models aren't available.** `local-ai.md` confirms Craft can't reach them, so the daily prompt and quick actions start on the local model and get a bridge later.
