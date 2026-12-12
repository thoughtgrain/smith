# Plan: Lookout's ideas, in Smith

Lookout is my native menu bar app (about 46,000 lines of Swift): a launcher, an OpenCode crew with questions and reports, Today and project pages, Scout's Topics, a Reader, an Editor, `kb` knowledge, a memory and GPU view, and Crate's hookup. Smith already took over the Reader (Feed), the Editor (Writing) and the glyphs. This plan moves the rest in, so there's one app, and Lookout gets archived.

## Decisions (12 Dec)

- **The crew runs as Smith sessions.** No OpenCode. The manager and its specialists become Smith sessions on the task board, which already has subtasks, verdicts, permission prompts and background agents. The agent files (`manager.md` and the specialists) carry over as Smith agent profiles and skills.
- **Quick Ask becomes the launcher.** Its panel gains Lookout's launcher: apps, files, projects, the calculator and conversions, system commands, web addresses, knowledge and crew questions. It stays one panel with one shortcut: type a question and it asks as it does now, type a name or a sum and it finds or answers.
- **The GPU helper stays, and Smith drives it.** Setting the GPU memory ceiling needs root, so the tiny helper (`/usr/local/libexec/lookout/lookout-gpu-limit` and its one sudoers rule) stays, renamed for Smith. Smith shows memory pressure, the models oMLX has loaded and the ceiling, and sets the ceiling through the helper.
- **Lookout gets archived, not deleted.** Once every phase below lands, the repo is archived on GitHub with a README that points here.

## Progress

- **Phase 1, the launcher (12 Dec): built, not yet run on the Mac.**
  - **Core:** the pure launcher core is in `packages/shared/src/launcher/`, with Lookout's own Swift test cases for the calculator, units and matcher ported, and they pass.
  - **Providers:** apps, files (mdfind), projects (folders in `~/projects` with `.git` or `.context`), system commands, `quit <app>` and web addresses. They're in `apps/electron/src/main/launcher/`, behind Quick Ask's window-only channels (`crafty:launcherSearch`, `crafty:launcherRun`). Results carry ids only, and actions run in the main process.
  - **Quick Ask:** the panel searches as I type, before the first question. Return runs the top hit only for a calculator answer, or for a strong match while nothing is selected underneath. Otherwise Return asks as before, and `?` in front always asks. Empty Trash waits for a second Return.
  - **Playground:** Quick Ask → Launcher results shows the list.
  - **Left out on purpose:**
    - Knowledge results: asking already reaches `kb` and Smith's sources.
    - Crew questions: they'll show where Smith already shows prompts.
    - Settings for the group order and file folders: the defaults are Lookout's.
    - Switch To: opening a running app already brings it forward.

    Any of these can come back if I miss it.

## What moves where

| Lookout | In Smith | Phase |
|---|---|---|
| Launcher: apps, files, projects, calculator, units, system commands, web | Quick Ask's launcher mode | 1 |
| Launcher ranking: fuzzy match, learned picks, the project I'm in | the same rules, in the launcher core | 1 |
| Launcher: `?` on-device answer, `>` task for the crew | Quick Ask's ask, and the crew (phase 3) | 1, 3 |
| Memory, oMLX models, GPU ceiling | Settings → Models, a memory line in the sidebar | 2 |
| Crew: tasks, runs, questions, reports, Use the Defaults | task board + sessions; questions in Quick Ask and notifications | 3 |
| Today, project pages, time, Context tab | a Today view and project pages over Smith projects | 4 |
| Topics (Scout), proposals, Run Now | Feed's Topics section, now able to change topics | 5 |
| Knowledge (`kb`), prompt actions | a knowledge source and skills; prompt actions as Quick Ask actions | 5 |
| Crate's plans and samples in the launcher | launcher provider and a question kind | 6 |
| Spotlight actions, Shortcuts intents, menu bar panel | a menu bar item (Electron Tray); App Intents need native code, so they're dropped unless I miss them | 6 |
| Reader, Editor | already in Smith (Feed, Writing) | done |

## Phase 1: the launcher in Quick Ask

**The core** (`packages/shared/src/launcher/`, pure, renderer-safe, tested):
- `calculator.ts`: Lookout's hand-written parser, ported as it is. It only knows numbers, `+ − × ÷ ^ %`, parentheses, a few functions and constants, so nothing typed can do anything but arithmetic. `200 + 10%` is 220 and `15% of 80` is 12.
- `units.ts`: `5 ft to cm`, `72f in c`, `256 kb in bytes`. Data sizes follow Finder (kB is 1,000 bytes, KiB is 1,024). No currency, because rates need the network.
- `match.ts`: the fuzzy match (start of name, word starts such as `vs` for VoiceStudio, a run of letters in order) and the length penalty.
- `picks.ts`: learned picks with a 30-day half-life, capped at about +15, so a project I stopped using drops back on its own.
- `rank.ts`: merges each provider's results, with the kinds in my order breaking ties.

**Providers** (Electron main, `apps/electron/src/main/launcher/`):
- Applications from `/Applications`, `/System/Applications`, `~/Applications` and their Utilities folders.
- Files through Spotlight's index (`mdfind -onlyin`), after three letters, each keystroke cancelling the last query, in the folders I pick (home by default, skipping `~/Library` and the Trash).
- Projects: Workbench's recent projects and Smith's own projects.
- System: Lock Screen, Sleep Display, Dark Mode on or off, Empty Trash (asks first), `quit <app>`.
- Web: something that looks like an address opens in the browser, plus Follow in Feed.

**In the panel:** while I type, results list under the field, grouped by kind, with the top hit selected. Return runs the top hit's first action. A question (or `?`) still goes to the model as it does today. The list is a real listbox: arrow keys move, the selection is announced, and every action has a name.

## Phase 2: memory and models

Smith reads memory pressure (`vm_stat`, `memory_pressure`), the models oMLX has loaded (`/v1/models` and oMLX's admin status) and the GPU ceiling (`sysctl iogpu.wired_limit_mb`). The helper is renamed `smith-gpu-limit`, and `mac-setup.sh` installs it with the same one-rule sudoers entry. Settings → Models gets the presets Headroom had (Balanced, Max, macOS default), saved and set again at launch, since macOS forgets the ceiling on restart.

## Phase 3: the crew

The manager becomes a Smith agent profile that plans and hands steps to specialist sessions through the task board. Questions it asks mid-run, permission prompts and report questions all show in the same places: the task board, Quick Ask (questions at the top of the launcher) and a notification with the answers as buttons. **Use the Defaults** answers ordinary questions with their recommended option after a 10-second Undo, and never answers permissions or approvals. Reports stay in the repo as Markdown, with answers written back as `Answer N:` lines.

## Phase 4: Today and project pages

A Today view: what changed since I last looked, written by Apple's model from a numbered list of facts (or one plain line when nothing changed), what's waiting on me, and the crew's day. Project pages over Smith projects: tasks by milestone from `tasks.md`, the `.context/` files in reading order, runs and time.

## Phase 5: Topics and knowledge

Feed's Topics stop being read-only: proposals, Run Now, Pause, and asking for changes go through Scout as a Smith session. `kb` becomes a source with search, show and add, and my prompt actions become Quick Ask actions.

## Phase 6: the rest

Crate's plans become questions, and its samples a launcher provider. A menu bar item shows the question count and Scout's unread items. Then Lookout is archived.

## Accessibility

Everything Lookout did for VoiceOver carries over: the launcher is a listbox with announced selection and named actions, one-key shortcuts can be turned off (WCAG 2.1.4), questions never preselect an option that moves or deletes something, and Use the Defaults can be undone before anything is sent.
