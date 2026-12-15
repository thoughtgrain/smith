# smith: Smith in the terminal

`smith` is a terminal front end for the Smith app on my Mac. It isn't a second agent. Sessions, models (oMLX included), sources, skills, permission modes and approvals are all the app's own, so a session I start in the terminal is in the app's list, and the other way round. What it adds is a good way to work from a project folder without leaving the terminal.

## Using it

```bash
cd ~/Projects/acme
smith                      # a new session in this folder: Coding mode, Ask
smith "why does login flake?"   # the same, with a first message
smith --continue           # the latest session in this folder
smith --resume <id>        # a particular session
smith --mode explore       # or ask (the default) or execute, for a new session
smith --plain              # line by line, for VoiceOver and pipes
smith --theme light        # or dark; otherwise it follows the terminal or macOS
```

Smith has to be open. `smith-mac-setup.sh` writes the `smith` launcher to `~/.local/bin`, and it runs `apps/tui` from my checkout, so it's always the code I'm on.

In a session:

| Key | What it does |
|-----|--------------|
| Enter | Send |
| Esc | Stop the reply, or clear what I've typed |
| Tab | Change mode: Explore (reads only), Ask (asks before changes), Execute (runs without asking) |
| y, a, n | Answer a request: allow once, always allow, deny |
| Ctrl+U | Clear the input |
| Ctrl+C | Quit; the session stays in Smith |

Commands: `/new`, `/sessions`, `/mode`, `/stop`, `/open` (opens the session in the app), `/theme`, `/help`, `/quit`. Typing `/` lists them as I go, and Tab completes one.

## In Rex

When `smith` runs in [Rex](https://www.superlogical.com/rex), it tells Rex what the session is doing, so Rex's tab shows it even while I'm in another tab:
- **Working:** a reply is running.
- **Blocked:**
  - on a permission, with the tool and command;
  - on a plan to review;
  - on a sign-in.
- **Done** or **failed:** the turn ended. Rex keeps these until I've seen them.

It uses Rex's status escape sequence (OSC 7501, `apps/tui/src/rex-status.ts`). It sends only inside Rex, which sets `REX_BLOCK` in its terminals, and only when the state changes. It clears the status on exit.

mac-setup also installs Rex, its terminal type, and its skill (`~/.agents/skills/rex`). Smith reads that skill as a global one, so a chat knows Rex's own commands: sessions, sending input, reading a pane. The Quick Ask launcher opens projects in Rex when it's installed, else Ghostty, else Terminal.

## How it finds Smith

Smith always runs its RPC server. Without server mode it listens on 127.0.0.1 on a random port with a random token, which nothing else could know. So while Smith runs, it writes both to `~/.smith/local-server.json` (`apps/electron/src/main/local-server-discovery.ts`):

- the file is created 0600 and moved into place, so the token is never readable by anyone but me, even briefly;
- the address is always the loopback one, even in server mode, so the terminal never talks to Smith over the network;
- Smith removes it when it quits, and only if the file is still its own.

`smith` reads that file, checks the process in it is still running and that the address is this Mac, and connects. `--url`/`--token` or `$SMITH_SERVER_URL`/`$SMITH_SERVER_TOKEN` point it at a headless server instead.

This means the terminal doesn't need server mode at all, which matters: server mode listens on every network the Mac is on.

## How it's built

`apps/tui`, in TypeScript on Ink (React for the terminal), with the same connection code as `smith-cli`:

- `transcript.ts` turns a session's stored messages and live events into the list of things to show: my messages, replies, tool steps, notices, approvals. It's pure, so both views share it and the tests drive it event by event.
- `connection.ts` finds Smith and holds the session controller: open, create, send, stop, answer, change mode. The views never call Smith directly.
- `ui/` is the full-screen view. Finished items are printed once (Ink's `Static`), so long sessions stay fast and the terminal's own scrollback holds the history. The bottom is the reply being written, any approval waiting on me, the input and a status line.
- `plain.ts` is the plain view.
- `markdown.ts` turns replies into styled blocks for the full view and into words for the plain one.

## Light and dark

`theme.ts` has a palette for each. The terminal paints its own background, so these are foreground colours only, and `theme.test.ts` checks every text colour reaches WCAG AA (4.5:1) against common backgrounds for that mode: black, the macOS Terminal and Ghostty defaults, and a few others. The accent is Smith's own accent text colour, so it reads as the same product; the rest are warm neutrals.

The theme is picked in this order: `--theme`, then `$SMITH_TUI_THEME`, then the terminal's `$COLORFGBG` hint, then macOS's appearance setting. `/theme` switches it while I work.

Status is never colour alone: tool steps say "running", "done" or "failed", notices start with "Error", "Warning" or "Note", diff lines keep their `+` and `-`, and the mode is a word.

Colours are 24-bit. Ghostty and iTerm show them exactly; a terminal with only 256 colours gets the nearest ones.

## The plain view, and why it exists

Full-screen terminal apps redraw as they go, and VoiceOver reads that as noise or not at all. `--plain` prints each thing once, in order, with a word for what it is: "You:", "Smith:", "Step:", "Step failed:", "Request:". A reply is printed as it streams. Code blocks are introduced and closed in words ("Code (ts):" … "End of code."), so I can hear where they start and end. Requests are answered by typing yes, always or no.

It's also what runs when the output isn't a terminal, so `smith --plain "…" > log.txt` works.

## Tests and screenshots

```bash
cd apps/tui
bun test src/                      # transcript, commands, markdown, theme contrast, connection, the full view
COLORTERM=truecolor FORCE_COLOR=3 COLUMNS=100 bun run scripts/frames.tsx dark /tmp/frames.txt
bun run scripts/plain-smoke.ts < /dev/null   # the plain view over the demo session
```

`ui/fixture.ts` is a stand-in for Smith with a demo session (a flaky test, a few tool steps, a reply and an Edit waiting for approval) that the view tests and the screenshot script use.

## Not there yet

- Plans (Smith's Submit Plan step) and sign-in or credential requests show as a note pointing to the app (`/open`); I answer them there for now.
- Attachments and `@` file mentions.
- Picking a model or connection; a new session uses the workspace's default.
