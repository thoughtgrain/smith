# Smith CLI Guide

`smith-agent` is the preferred interface for managing workspace config domains such as labels, sources, skills, and automations.

## Usage

```bash
smith-agent <entity> <action> [args] [--flags] [--json '<json>'] [--stdin]
```

### Global flags
- `smith-agent --help`
- `smith-agent --version`
- `smith-agent --discover`

### Input modes
- Flat flags for simple values
- `--json` for structured inputs
- `--stdin` for piped JSON object input

---

<!-- cli:label:start -->
## Label

Manage workspace labels stored under `labels/`.

### Commands
- `smith-agent label list`
- `smith-agent label get <id>`
- `smith-agent label create --name "<name>" [--color "<color>"] [--parent-id <id|root>] [--value-type string|number|date]`
- `smith-agent label update <id> [--name "<name>"] [--color "<color>"] [--value-type string|number|date|none] [--clear-value-type]`
- `smith-agent label delete <id>`
- `smith-agent label move <id> --parent <id|root>`
- `smith-agent label reorder [--parent <id|root>] <ordered-id-1> <ordered-id-2> ...`
- `smith-agent label auto-rule-list <id>`
- `smith-agent label auto-rule-add <id> --pattern "<regex>" [--flags "gi"] [--value-template "$1"] [--description "..."]`
- `smith-agent label auto-rule-add <id> --semantic "<yes/no question>" [--threshold 0.9] [--value "..."] [--description "..."]` (semantic rule; needs the decision model enabled in Settings > AI)
- `smith-agent label auto-rule-remove <id> --index <n>`
- `smith-agent label auto-rule-clear <id>`
- `smith-agent label auto-rule-validate <id>`

### Examples

```bash
smith-agent label list
smith-agent label get bug
smith-agent label create --name "Bug" --color "accent"
smith-agent label create --name "Priority" --value-type number
smith-agent label update bug --json '{"name":"Bug Report","color":"destructive"}'
smith-agent label update priority --value-type none
smith-agent label move bug --parent root
smith-agent label reorder --parent root development content bug
smith-agent label auto-rule-add linear-issue --pattern "\\b([A-Z]{2,5}-\\d+)\\b" --value-template "$1"
smith-agent label auto-rule-list linear-issue
smith-agent label auto-rule-validate linear-issue
```

### Notes
- Use `--json` / `--stdin` for nested or bulk updates.
- IDs are stable slugs generated from name on create.
- Use `--value-type none` or `--clear-value-type` to remove a label value type.
<!-- cli:label:end -->

---

<!-- cli:source:start -->
## Source

Manage workspace sources stored under `sources/{slug}/`.

### Commands
- `smith-agent source list`
- `smith-agent source get <slug>`
- `smith-agent source create` (see flags below)
- `smith-agent source update <slug> --json '{...}'`
- `smith-agent source delete <slug>`
- `smith-agent source validate <slug>`
- `smith-agent source test <slug>`
- `smith-agent source init-guide <slug> [--template generic|mcp|api|local]`
- `smith-agent source init-permissions <slug> [--mode read-only]`
- `smith-agent source auth-help <slug>`

### Flags for `source create`

| Flag | Description |
|------|-------------|
| `--name "<name>"` | **(required)** Source display name |
| `--provider "<provider>"` | **(required)** Provider identifier (e.g., `linear`, `github`) |
| `--type mcp\|api\|local` | **(required)** Source type |
| `--enabled true\|false` | Enable/disable source (default: `true`) |
| `--icon "<url-or-emoji>"` | Icon URL (auto-downloaded) or emoji |
| **MCP-specific** | |
| `--url "<url>"` | MCP server URL |
| `--transport http\|stdio` | MCP transport type |
| `--auth-type oauth\|bearer\|none` | MCP authentication type |
| **API-specific** | |
| `--base-url "<url>"` | **(required for api)** API base URL (must have trailing slash) |
| `--auth-type bearer\|header\|query\|basic\|none` | **(required for api)** API auth type |
| **Local-specific** | |
| `--path "<path>"` | **(required for local)** Filesystem path |

### Examples

```bash
smith-agent source list
smith-agent source get linear
# MCP source with flat flags
smith-agent source create --name "Linear" --provider "linear" --type mcp --url "https://mcp.linear.app/sse" --auth-type oauth
# MCP source with --json for nested config
smith-agent source create --name "Linear" --provider "linear" --type mcp --json '{"mcp":{"transport":"http","url":"https://mcp.linear.app/sse","authType":"oauth"}}'
# API source
smith-agent source create --name "Exa" --provider "exa" --type api --base-url "https://api.exa.ai/" --auth-type header
# Local source
smith-agent source create --name "Docs Folder" --provider "filesystem" --type local --path "~/Documents"
smith-agent source update linear --json '{"enabled":false}'
smith-agent source validate linear
smith-agent source test linear
smith-agent source init-guide linear --template mcp
smith-agent source init-permissions linear --mode read-only
smith-agent source auth-help linear
```

### Notes
- Use flat flags for simple values or `--json` for type-specific nested config fields (`mcp`, `api`, `local`).
- `init-guide` scaffolds a practical `guide.md` based on source type.
- `init-permissions` scaffolds read-only `permissions.json` patterns for Explore mode.
- `auth-help` returns the recommended in-session auth tool and mode.
- `test` is lightweight CLI validation; for full in-session auth/connection probing use `source_test` MCP tool.
<!-- cli:source:end -->

---

<!-- cli:skill:start -->
## Skill

Manage workspace skills stored under `skills/{slug}/SKILL.md`.

### Commands
- `smith-agent skill list [--workspace-only] [--project-root <path>]`
- `smith-agent skill get <slug> [--project-root <path>]`
- `smith-agent skill where <slug> [--project-root <path>]`
- `smith-agent skill create` (see flags below)
- `smith-agent skill update <slug> --json '{...}' [--project-root <path>]`
- `smith-agent skill delete <slug>`
- `smith-agent skill validate <slug> [--source workspace|project|global] [--project-root <path>]`

### Flags for `skill create`

| Flag | Description |
|------|-------------|
| `--name "<name>"` | **(required)** Skill display name |
| `--description "<desc>"` | **(required)** Brief description (1-2 sentences) |
| `--slug "<slug>"` | Custom slug (auto-generated from name if omitted) |
| `--body "..."` | Skill content/instructions (markdown body) |
| `--icon "<url>"` | Icon URL (auto-downloaded to `icon.*`) |
| `--globs "*.ts,*.tsx"` | Comma-separated glob patterns for auto-suggestion |
| `--always-allow "Bash,Write"` | Comma-separated tool names to always allow |
| `--required-sources "linear,github"` | Comma-separated source slugs to auto-enable |

### Examples

```bash
smith-agent skill list
smith-agent skill list --workspace-only
smith-agent skill where commit-helper
smith-agent skill create --name "Commit Helper" --description "Generate conventional commits" --slug commit-helper
smith-agent skill create --name "Code Review" --description "Review PRs" --globs "*.ts,*.tsx" --always-allow "Bash" --required-sources "github"
smith-agent skill update commit-helper --json '{"requiredSources":["github"],"body":"Use concise, imperative commit messages."}'
smith-agent skill validate commit-helper
smith-agent skill validate commit-helper --source global
smith-agent skill delete commit-helper
```

### Notes
- `create` / `update` write `SKILL.md` frontmatter and content body.
- Use `where` to inspect project/workspace/global resolution precedence.
- `--project-root` scopes resolution to a project directory (defaults to cwd).
<!-- cli:skill:end -->

---

<!-- cli:automation:start -->
## Automation

Manage workspace automations stored in `automations.json`.

### Commands
- `smith-agent automation list`
- `smith-agent automation get <id>`
- `smith-agent automation create` (see flags below)
- `smith-agent automation update <id>` (same flags as create, all optional)
- `smith-agent automation delete <id>`
- `smith-agent automation enable <id>`
- `smith-agent automation disable <id>`
- `smith-agent automation duplicate <id>`
- `smith-agent automation history [<id>] [--limit <n>]`
- `smith-agent automation last-executed <id>`
- `smith-agent automation test <id> [--match "..."]`
- `smith-agent automation lint`
- `smith-agent automation validate`

### Flags for `automation create` / `update`

| Flag | Description |
|------|-------------|
| `--event <EventName>` | **(required for create)** Event trigger (e.g., `SchedulerTick`, `LabelAdd`, `SessionStatusChange`; see automations.md for the full list) |
| `--name "<name>"` | Display name for the automation |
| `--matcher "<regex>"` | Regex pattern for event matching |
| `--cron "<expression>"` | Cron expression (for `SchedulerTick` events) |
| `--timezone "<tz>"` | IANA timezone (e.g., `Europe/Budapest`) |
| `--permission-mode safe\|ask\|allow-all` | Permission level for created sessions |
| `--enabled true\|false` | Enable/disable the automation |
| `--labels "label1,label2"` | Comma-separated labels for created sessions |
| `--prompt "..."` | Prompt text (creates a prompt action automatically) |
| `--llm-connection "<slug>"` | LLM connection slug for the created session |
| `--model "<model-id>"` | Model ID for the created session |

Fields without a flag of their own — `conditions`, `semanticCondition` (decision-model yes/no gate) and `telegramTopic` — go in `--json`; the whole config is validated before it is written.

### Examples

```bash
smith-agent automation list
smith-agent automation validate
# Simple prompt automation with flat flags
smith-agent automation create --event LabelAdd --matcher "^urgent$" --prompt "Review this urgent session and summarise the issue"
# Scheduled automation with flat flags
smith-agent automation create --event SchedulerTick --cron "0 9 * * 1-5" --timezone "Europe/Budapest" --prompt "Give me a morning briefing" --labels "Scheduled" --permission-mode safe
# Complex automation with --json
smith-agent automation create --event SchedulerTick --json '{"cron":"0 9 * * 1-5","actions":[{"type":"prompt","prompt":"Daily summary"}]}'
smith-agent automation update abc123 --name "Morning Report" --prompt "Updated prompt"
smith-agent automation update abc123 --enabled false
smith-agent automation enable abc123
smith-agent automation duplicate abc123
smith-agent automation history abc123 --limit 10
smith-agent automation last-executed abc123
smith-agent automation test abc123 --match "urgent"
smith-agent automation lint
smith-agent automation delete abc123
```

### Notes
- Use flat flags for simple automations or `--json` for complex matchers with multiple `actions`.
- `--prompt` is a shortcut that auto-wraps the text as a prompt action. Use `--json` with `actions` for multi-action automations.
- `lint` provides quick matcher/action hygiene checks (regex validity, missing actions, oversized prompt mention sets).
- `history` and `last-executed` read from `automations-history.jsonl` when present.
- `validate` runs full schema and semantic checks.
<!-- cli:automation:end -->

---

<!-- cli:permission:start -->
## Permission

Manage Explore mode permissions stored in `permissions.json` (workspace-level and per-source).

### Commands
- `smith-agent permission list`
- `smith-agent permission get [--source <slug>]`
- `smith-agent permission set [--source <slug>] --json '{...}'`
- `smith-agent permission add-mcp-pattern "<pattern>" [--comment "..."] [--source <slug>]`
- `smith-agent permission add-api-endpoint --method GET|POST|... --path "<regex>" [--comment "..."] [--source <slug>]`
- `smith-agent permission add-bash-pattern "<pattern>" [--comment "..."] [--source <slug>]`
- `smith-agent permission add-write-path "<glob>" [--source <slug>]`
- `smith-agent permission remove <index> --type mcp|api|bash|write-path|blocked [--source <slug>]`
- `smith-agent permission validate [--source <slug>]`
- `smith-agent permission reset [--source <slug>]`

### Scope

Without `--source`: operates on workspace-level `permissions.json` (global rules).
With `--source <slug>`: operates on that source's `permissions.json` (auto-scoped).

### Examples

```bash
# List all permissions files (workspace + sources)
smith-agent permission list
# Get workspace permissions
smith-agent permission get
# Get source-specific permissions
smith-agent permission get --source linear
# Add read-only MCP patterns for a source
smith-agent permission add-mcp-pattern "list" --comment "List operations" --source linear
smith-agent permission add-mcp-pattern "get" --comment "Get operations" --source linear
smith-agent permission add-mcp-pattern "search" --comment "Search operations" --source linear
# Add API endpoint rules
smith-agent permission add-api-endpoint --method GET --path ".*" --comment "All GET requests" --source stripe
# Add bash patterns
smith-agent permission add-bash-pattern "^ls\\s" --comment "Allow ls"
# Add write path globs
smith-agent permission add-write-path "/tmp/**"
# Remove a rule by index and type
smith-agent permission remove 1 --type mcp --source linear
# Replace entire config
smith-agent permission set --source github --json '{"allowedMcpPatterns":[{"pattern":"list","comment":"List ops"}]}'
# Validate all permissions
smith-agent permission validate
# Validate source-specific
smith-agent permission validate --source linear
# Delete permissions file (revert to defaults)
smith-agent permission reset --source linear
```

### Notes
- Source-level MCP patterns are auto-scoped at runtime (e.g., `list` becomes `mcp__<slug>__.*list`).
- `remove` uses 0-based index within the specified rule type array. Use `get` to see indices.
- `validate` runs schema + regex validation. Without `--source`, validates workspace + all sources.
- `reset` deletes the permissions file, reverting to defaults.
<!-- cli:permission:end -->

---

<!-- cli:theme:start -->
## Theme

Manage app-level and workspace-level theme settings.

### Commands
- `smith-agent theme get`
- `smith-agent theme validate [--preset <id>]`
- `smith-agent theme list-presets`
- `smith-agent theme get-preset <id>`
- `smith-agent theme set-color-theme <id>`
- `smith-agent theme set-workspace-color-theme <id|default>`
- `smith-agent theme set-override --json '{...}'`
- `smith-agent theme reset-override`

### Examples

```bash
# Inspect current theme state
smith-agent theme get

# Validate app override file
smith-agent theme validate

# Validate one preset file
smith-agent theme validate --preset nord

# List available presets
smith-agent theme list-presets

# Inspect a specific preset
smith-agent theme get-preset dracula

# Set app default preset
smith-agent theme set-color-theme nord

# Set workspace override
smith-agent theme set-workspace-color-theme dracula

# Clear workspace override (inherit app default)
smith-agent theme set-workspace-color-theme default

# Replace app-level theme.json override
smith-agent theme set-override --json '{"accent":"oklch(0.62 0.21 293)","dark":{"accent":"oklch(0.68 0.21 293)"}}'

# Remove app-level override file
smith-agent theme reset-override
```

### Notes
- `set-color-theme` and `set-workspace-color-theme` require an existing preset ID (`default` is always valid).
- `set-override` validates `theme.json` shape before writing.
- Workspace override is stored in `workspace/config.json` under `defaults.colorTheme`.
- App override is stored in `~/.smith/theme.json`.
<!-- cli:theme:end -->

---

## Output contract

All commands return a single JSON envelope on stdout.

### Success
```json
{ "ok": true, "data": {}, "warnings": [] }
```

### Error
```json
{
  "ok": false,
  "error": {
    "code": "USAGE_ERROR",
    "message": "...",
    "suggestion": "..."
  },
  "warnings": []
}
```

Exit codes:
- `0` success
- `1` execution/internal failure
- `2` usage/validation/input failure
