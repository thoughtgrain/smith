# Plan: Lookout glyphs everywhere in Smith

Every icon in the app becomes a glyph from `Icons/lookout_icons.py`, drawn the same way as in Lookout and the Writing view. Nothing is swapped in code until you've reviewed the new glyphs.

## What's there now

- **Lucide**, the `lucide-react` package: 214 icons, 922 imports across 262 files. Eight files take the whole set (one is in the playground) (`import * as Icons`), and the app menu names its icons as strings (`icon: 'Undo2'` in `menu-schema.ts`), looked up as `Icons[name]`.
- **Smith's own components:** the app mark, sidebar panels, a compose icon, settings icons (which wrap Lucide), the to-do status set (`TodoStateIcons.tsx`), and three in `packages/ui` (Folder, Home, Inbox).
- **Brand marks:** provider logos (Anthropic, OpenAI, Ollama…), source favicons, the MCP mark and GitHub's.
- **Emoji** that people pick as icons for their own sources and skills. That's user content, not UI.

The full map was `design/icon-map.py`: 225 names in all. It's the single source for these tables and for the code change. It now lives in the glyphs repo (thoughtgrain/glyphs) as `maps/lucide.py`, next to the drawings, and `scripts/sync-glyphs.sh` builds Smith's files from it.

## What stays as it is

- **Brand marks** stay. A provider or service's own logo is how you recognise it, and redrawing it as a glyph would be a fake logo. Two marks need your call:
  - **The Craft Agents mark** (app icon, logo, symbol). Their trademark policy doesn't let a build we share keep it. I'd swap in the `newt` glyph, but that's your choice. (The `newt` glyph has since been retired from the library.)
  - **The MCP mark** stays as MCP's own logo.
- **The spinner** (`Loader2`) becomes Smith's CSS spinner, which isn't a glyph.
- **User-picked emoji** stay.

## Reuse: 72 glyphs we already have

| Glyph | Replaces |
|---|---|
| `arrow-down` | ArrowDown |
| `arrow-up` | ArrowUp |
| `bell` | Bell |
| `bold` | Bold |
| `calendar` | Calendar, CalendarDays |
| `card` | CreditCard |
| `check` | Check, CheckIcon |
| `checklist` | ListChecks, ListTodo |
| `chevron-down` | ChevronDown, ChevronDownIcon |
| `chevron-left` | ChevronLeft, ChevronLeftIcon |
| `chevron-right` | ChevronRight, ChevronRightIcon |
| `chevron-up-down` | ArrowUpDown |
| `chip` | Cpu |
| `close` | X, XIcon |
| `code` | Braces, Code, CodeXml |
| `commit` | GitGraph |
| `compare` | FileDiff |
| `crew` | Users |
| `copy` | Copy |
| `display` | Laptop, Monitor |
| `download` | Download |
| `error` | AlertCircle, CircleAlert |
| `feed` | Cake, Newspaper |
| `file` | File, FileJson, FileText |
| `filter` | ListFilter, TodoState FilterLines |
| `focus` | Focus |
| `folder` | Folder, FolderIcon, FolderOpen, FolderSymlinkIcon, Icon_Folder |
| `globe` | Globe, Globe2 |
| `help` | HelpCircle |
| `history` | History |
| `image` | Image |
| `inbox` | Icon_Inbox, Inbox |
| `info` | Info |
| `italic` | Italic |
| `key-return` | CornerDownLeft |
| `keyboard` | Keyboard |
| `lamp` | Lightbulb |
| `library` | BookOpen |
| `link` | Link, Link2 |
| `list-bullet` | List |
| `lock` | Lock |
| `me` | User, UserCircle |
| `minus` | Minus |
| `moon` | Moon |
| `more` | MoreHorizontal |
| `note` | NotebookPen |
| `pause` | PauseCircle |
| `pen` | PenLine, Pencil, PencilLine |
| `pin` | Pin |
| `play` | Play |
| `plus` | Plus |
| `power` | Power |
| `project` | Briefcase, FolderKanban |
| `search` | FolderSearch, Search, TextSearch |
| `section` | AlignLeft |
| `send` | Send |
| `settings` | Settings, Settings2 |
| `sidebar` | PanelLeft, PanelLeftRounded |
| `spark` | Sparkles |
| `star` | Star |
| `stop` | Square |
| `strikethrough` | Strikethrough |
| `style-check` | SpellCheck |
| `sync` | RefreshCcw, RefreshCw, RotateCw |
| `table` | Sheet, Table2 |
| `tag` | Tag |
| `terminal` | SquareTerminal, Terminal, TerminalSquare |
| `today` | Icon_Home, Sun |
| `trash` | Trash2 |
| `undo` | RotateCcw, Undo2 |
| `warning` | AlertTriangle, MessageSquareWarning, TriangleAlert |
| `window` | AppWindow, PanelsTopLeft |

## New: 97 glyphs, drawn and waiting for review

These go into the library first, drawn on the same 24-unit grid with the same stroke rules (1 px up to 16 pt, 1.25 at 20, 1.5 from 24), then go on a new **Smith** board on the Icons canvas for you to review. "Uses" is how many files import the Lucide icons each one replaces; a dash means it's only named by string (the app menu) or comes from one of Smith's own components.

### Status and state

| Glyph | Replaces | Uses |
|---|---|---|
| `circle` | Circle, CircleIcon | 14 |
| `circle-dashed` | CircleDashed, TodoState CircleDashed | 1 |
| `circle-dot` | CircleDot | 2 |
| `circle-progress` | TodoState CircleProgress | — |
| `circle-review` | TodoState CircleEye | — |
| `check-circle` | CheckCircle, CheckCircle2, CircleCheck | 20 |
| `check-circle-filled` | TodoState CircleCheckFilled | — |
| `x-circle` | CircleX, XCircle | 13 |
| `x-circle-filled` | TodoState CircleXFilled | — |
| `minus-circle` | MinusCircle | 1 |
| `circle-slash` | Ban, CircleSlash | 4 |
| `scheduled` | TodoState CalendarClock | — |
| `check-double` | CheckCheck | 1 |

### Chat and agents

| Glyph | Replaces | Uses |
|---|---|---|
| `chat` | MessageCircleMore, MessageSquare, MessageSquareMore, MessageSquareText, MessagesSquare | 22 |
| `compose` | MessageSquarePlus, SquarePen, SquarePenRounded | 4 |
| `agent` | Bot | 4 |
| `think` | Brain | 1 |
| `tool` | Wrench | 4 |
| `automation` | Workflow, Zap | 12 |
| `webhook` | Webhook | 3 |
| `source` | DatabaseZap | 7 |
| `plug` | Plug | 4 |
| `hand` | Hand | 2 |
| `broadcast` | Radio | 1 |
| `activity` | Activity | 1 |
| `slash-command` | SquareSlash | 1 |
| `indent-reply` | CornerDownRight | 2 |
| `reply` | Reply | 2 |

### Files, folders and mail

| Glyph | Replaces | Uses |
|---|---|---|
| `file-add` | FilePlus, FilePlus2 | 2 |
| `file-code` | FileCode | 4 |
| `file-edit` | FilePen, FilePenLine | 4 |
| `folder-add` | FolderPlus | 3 |
| `repo` | FolderGit2 | 1 |
| `archive` | Archive | 8 |
| `unarchive` | ArchiveRestore | 3 |
| `drive` | HardDrive | 2 |
| `camera` | Camera | 4 |
| `mail` | Mail, MailPlus | 3 |
| `mail-open` | MailOpen | 5 |
| `attach` | Paperclip | 2 |

### Editing and text

| Glyph | Replaces | Uses |
|---|---|---|
| `cut` | Scissors | — |
| `paste` | ClipboardPaste | — |
| `redo` | Redo2 | — |
| `math` | Sigma | 1 |
| `text` | Type | 1 |
| `select-text` | TextSelect | — |
| `emoji` | Smile | 1 |
| `hash` | Hash | 6 |

### Navigation and layout

| Glyph | Replaces | Uses |
|---|---|---|
| `arrow-left` | ArrowLeft | 5 |
| `chevron-up` | ChevronUp | 3 |
| `open-external` | ArrowUpRight, ExternalLink | 22 |
| `expand` | Maximize2 | 10 |
| `collapse` | Minimize2, Shrink | 3 |
| `zoom-in` | ZoomIn | — |
| `zoom-out` | ZoomOut | — |
| `sidebar-right` | PanelRight, PanelRightOpen, PanelRightRounded | 1 |
| `columns` | Columns2 | 2 |
| `grid` | LayoutGrid | 2 |
| `layers` | Layers | 4 |
| `group` | Group | 1 |
| `pointer` | MousePointer2, MousePointerClick | 3 |
| `target` | Crosshair | 1 |
| `grip` | Grip, GripVertical | 3 |
| `grip-horizontal` | GripHorizontal | 3 |

### States and toggles

| Glyph | Replaces | Uses |
|---|---|---|
| `eye` | Eye | 6 |
| `eye-off` | EyeOff | 6 |
| `unlock` | LockOpen | 1 |
| `pin-off` | PinOff | 1 |
| `flag` | Flag | 10 |
| `flag-off` | FlagOff | 3 |
| `unlink` | Link2Off | 3 |
| `toggle` | ToggleRight | 1 |
| `power-off` | PowerOff | 3 |
| `sign-out` | LogOut | — |
| `share` | Share | 1 |
| `upload` | ArrowUpFromLine, Upload | 3 |

### Cloud, people and system

| Glyph | Replaces | Uses |
|---|---|---|
| `cloud` | Cloud | 5 |
| `cloud-off` | CloudOff | 4 |
| `cloud-upload` | CloudUpload | 3 |
| `cloud-check` | CloudCheck | 1 |
| `cloud-alert` | CloudAlert | 1 |
| `server` | Server | 1 |
| `workspace` | Building2 | 1 |
| `clock` | Clock, Clock3 | 8 |
| `key` | Key, KeyRound | 8 |
| `shield` | Shield | 1 |
| `shield-check` | ShieldCheck | 4 |
| `shield-alert` | ShieldAlert | 6 |
| `palette` | Palette | 1 |
| `language` | Languages | 3 |
| `lab` | FlaskConical | 1 |
| `bug` | Bug | — |

### Git

| Glyph | Replaces | Uses |
|---|---|---|
| `git-branch` | GitBranch, GitBranchPlus | 2 |
| `git-merge` | GitMerge | 2 |
| `pull-request` | GitPullRequest | 2 |
| `pull-request-closed` | GitPullRequestClosed | 1 |
| `pull-request-draft` | GitPullRequestDraft | 1 |

### Ones worth a second look

- **Families drawn from one base**, so they read as a set: the status circles (13), cloud (5), pull request (3), shield (3), mail (2), eye (2), flag (2).
- **Merged on purpose:** Lucide's five message-bubble icons become one `chat`. That's distinct from the Writing view's `comment`, so a chat never looks like a comment on a draft. `Zap` and `Workflow` both mean automations and become one `automation`.
- **Craft-specific meanings:** `source` (Smith's data sources, a database with a bolt in Lucide), `slash-command`, `think` (the model's thinking level, a brain in Lucide), `agent` (a robot in Lucide).
- **Remapped to existing glyphs:** What's New uses `feed` instead of a cake, `Briefcase` uses `project`, `Users` uses `crew` and the light-mode `Sun` uses `today` (it's already a sun).

## How the code change works (after your review)

The smallest change that's still clean:

1. **A generator,** `Icons/make_react.py`, writes `packages/ui/src/components/icons/glyphs.generated.ts` from the library, the same way `make_assets.py` writes the Swift assets. It's never edited by hand.
2. **A `<Glyph name="check" />` component** in `packages/ui`:
   - **Size and stroke:** it reads its size from `size` or from the Tailwind size class (`size-4` is 16 pt) and picks the stroke the library rule gives for that size. It ignores Lucide's `strokeWidth`, so every icon follows one rule.
   - **Accessibility:** it's `aria-hidden` unless it gets a label, and `currentColor` like Lucide.
3. **A compatibility module,** `@craft-agent/ui/glyphs`, exports every Lucide name in the map as a component that draws its Lookout glyph, plus a `LucideIcon` type. Most of the 262 files then change one line, the import path, so the diff is easy to review and the `Icons[name]` lookups keep working.
4. **Smith's own icon components** are rewritten to draw glyphs. The to-do status set moves onto the status family.
5. **`lucide-react` comes out of the dependencies**, and a lint rule blocks it, so it can't creep back.

   *Changed later (December 2026):* the import-path edits in step 3 touched 268 of upstream's files, and every upstream release conflicted on them. Now a workspace package, `packages/lucide-glyphs`, takes the name `lucide-react` and re-exports the compatibility module, so upstream's files keep their Lucide imports unchanged and still draw the glyphs. The real `lucide-react` stays out of the dependencies: the root `package.json`, `packages/ui` and `apps/viewer` depend on the workspace package (`workspace:*`), and `lucide-alias.test.tsx` fails if a manifest points anywhere else. The lint rule went, since the name is safe now. Smith's own files still import `@craft-agent/ui/glyphs`.
6. **Checks:** typecheck and tests, a screenshot of every screen that has icons, and a contrast check on any glyph used as the only sign of a state (3:1).

Over time, call sites can move from the Lucide names to `<Glyph name>`, but that's cleanup, not part of this change.

## Order

1. ~~Draw the glyphs in the library, in the groups above. Publish the **Smith** board on the Icons canvas.~~ Done 25 Nov: 97 glyphs, numbered C01–C97 on the board. **You review.**
2. Fix what you flag; commit the library to `craft-agents` and to `claude/icon-library` (PR #2).
3. ~~Then the code change (steps 1–6 above), in one commit, on `craft-agents`.~~ Done 25 Nov:
   - **Swap:** every Lucide import (262 files) now comes from `@craft-agent/ui/glyphs`, generated by `design/make_glyph_compat.py` from the map.
   - **Smith's own icons:** the rounded panel and compose icons, the to-do states, `Icon_Folder`/`Home`/`Inbox` and the default status SVGs now draw glyphs.
   - **Lucide** is out of `package.json` and blocked by the lint rule in both lint configs.
   - **Sizing:** glyphs sized only by a parent's CSS scale their stroke, which matches the library rule at 16, 20 and 24.
   - **Map changes:** GitHub's repo rows use `repo`, and the one spinner uses a new `spinner` glyph.
   - **Lockfile:** `bun.lock` still lists Lucide until a `bun install` on a machine that can reach every dependency.
4. ~~**The glyph-only icon picker** (agreed 25 Nov).~~ Done 25 Nov. Sources, skills and statuses take a glyph name instead of an emoji. Emoji and image icons already saved keep working until they're changed, so nothing breaks for an existing workspace.
   - **The value:** `glyph:<name>` is accepted wherever an icon is read: the avatars, the sidebar, the composer's mention badges, config validation and `source_test`.
   - **Saving:** `icons:set` writes it. A source's goes into its `config.json` and a status's into `statuses/config.json`. A skill's goes into the one `icon:` line of `SKILL.md`, so the rest of a hand-written skill stays byte for byte. Only workspace skills can be changed, since project and global ones belong to a repo or to every workspace.
   - **The picker:** `components/ui/glyph-picker.tsx`, a searchable grid. I open it by clicking the icon on a source or skill page, or with **Change Icon...** on a status in the sidebar. Arrows move, Enter picks, Escape closes and focus goes back. VoiceOver hears each glyph's name and the match count, and the current glyph has a frame as well as a fill. The glyph names themselves are English for now.
   - **The agent:** `resources/docs/glyphs.md` lists the 214 pickable names. It's generated with the compat module, and the source, status and skill guides now point at it instead of emoji or downloaded icon sets. `skill_validate` stops asking for an icon file when the front matter names a glyph.
   - **Hand-drawn leftovers:** the inline SVGs the Lucide swap couldn't see are glyphs now too. That covers file, folder and image badges; share; the permission modes; plan accept; the diff toggles and the table sort. The only ones left are the Smith marks, which go with the rebrand, and graphics that aren't icons.

## Everything staying as it is
- `app mark`: CraftAgentsLogo, CraftAgentsSymbol, CraftAppIcon
- `github`: Github
- `mcp`: McpIcon
- `provider logos`: ConnectionIcon
- `spinner`: Loader2
