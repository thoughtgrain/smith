# Plan: Lookout's ideas, in Smith

Lookout is my native menu bar app (about 46,000 lines of Swift): a launcher, an OpenCode crew with questions and reports, Today and project pages, Scout's Topics, a Reader, an Editor, `kb` knowledge, a memory and GPU view, and Crate's hookup. Smith already took over the Reader (Feed), the Editor (Writing) and the glyphs. This plan moves the rest in, so there's one app, and Lookout gets archived.

**The rule (12 Dec): where Smith (or oMLX) already covers something, I don't build it.** Lookout's version just goes. What's left is the launcher, which is built, plus a few moves that are configuration rather than code.

## Decisions (12 Dec)

- **No new Smith features beyond the launcher.** The crew, Today, project pages, Topics and knowledge all overlap with what Smith already has. Their jobs move onto it as settings and content.
  - **The crew:** the task board, sessions, permission prompts and background agents.
  - **Today and project pages:** Pages, the session list and projects.
  - **Topics:** Feed.
  - **Knowledge:** sources and skills.
- **The crew runs as Smith tasks.** No OpenCode. The manager and its specialists become instructions on Smith's task board, which already plans subtasks, asks for permission and reports verdicts.
- **The GPU ceiling moves to mac-setup.** oMLX's own dashboard already shows memory, the loaded models and the ceiling. The one thing nothing else does is *set* the ceiling, which takes root. So mac-setup installs a LaunchDaemon that sets my preset at boot, since macOS forgets it on restart. That replaces Lookout's helper and its sudoers rule, with no app involved.
- **Lookout gets archived, not deleted.** It's archived on GitHub with a README that points here.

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

## What's left

| Lookout | Where it goes | Work |
|---|---|---|
| Launcher | Quick Ask (built) | done |
| GPU ceiling preset | a LaunchDaemon from mac-setup | script |
| Memory and the oMLX models | oMLX's own dashboard | none |
| Crew: manager and specialists | Smith task board; the agent files become a skill per role | content |
| Crew questions, permissions, reports | Smith's permission prompts, task verdicts and notifications | none |
| Topics and the Reader | Feed (already) | none |
| `kb` knowledge | a skill that says how to use `kb search`, `kb show` and `kb add` | content |
| Editor | Writing (already) | none |

**Dropped, because Smith or oMLX already covers it, or it isn't needed:**
- Scout's nightly run. It was never run, so there's nothing to move. If I want Scout later, a Smith automation can run anything on a schedule: `SchedulerTick` with a cron line and a time zone, starting a prompt, a script or a webhook.
- Today and its brief
- Project pages and time tracking
- Use the Defaults
- Answering from notifications
- Crate's plans as questions
- Spotlight actions and Shortcuts intents
- The menu bar panel
- Durable Pi's views

Any of these can come back if I find I miss it.

## Order

1. **GPU ceiling, written (12 Dec; not run on the Mac yet).**
   - **How it's set:** `mac-setup.sh` has `GPU_CEILING` (`balanced` by default, so 112 GB for models on my 128 GB Mac; `max`, `default` or a number of MB). It sets the ceiling now, and installs a root LaunchDaemon (`com.local.gpu-ceiling`) that runs `sysctl iogpu.wired_limit_mb=…` once at every startup.
   - **Lookout's helper:** after asking, it removes Lookout's helper and its passwordless sudo rule.
   - **Checking it:** `ai-status` shows the ceiling.
   - **Lil Pewter:** stays on macOS's default.
2. The crew's agent files and `kb` as skills.
3. Run a week without Lookout open. Anything I reach for and can't find goes on this list.
4. Archive Lookout.

## Accessibility

The launcher keeps what Lookout did for VoiceOver:
- It's a listbox with the selection announced, and every action has a name.
- An action that deletes something waits for a second Return.
