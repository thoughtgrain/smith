# smith-cli — CLI Reference

Terminal client for Smith server. Connects over WebSocket (`ws://` or `wss://`) to a running headless server.

## Prerequisites

- [Bun](https://bun.sh/) runtime installed
- For `run` and `--validate-server`: a model connection. Either the default one Smith already has (`smith-cli setup models` adds one), a local server via `--base-url`, or a hosted provider via `--provider` with a key from `--api-key`, `$LLM_API_KEY` or the provider's own variable (e.g. `$OPENAI_API_KEY`)
- For `setup`: nothing; it uses the running Smith app, or starts a headless server itself
- For all other commands: a running Smith headless server with URL and token

## Installation

```bash
# Clone the repository
git clone https://github.com/thoughtgrain/smith.git
cd smith

# Install dependencies
bun install

# Option A: Run directly
bun run apps/cli/src/index.ts <command>

# Option B: Link globally (adds smith-cli to PATH)
cd apps/cli && bun link
smith-cli <command>
```

On my Mac, `scripts/smith-mac-setup.sh` writes a `smith-cli` launcher to `~/.local/bin` that runs this checkout, so there's nothing to link.

### Quick Start

The fastest way to try it out — no server setup needed:

```bash
# Self-contained run against a local model server (spawns a server automatically)
bun run apps/cli/src/index.ts run --base-url http://127.0.0.1:8000/v1 --model qwen-agent "Hello, world!"
```

## Connection Options

| Flag | Env var | Default | Description |
|------|---------|---------|-------------|
| `--url <ws[s]://...>` | `CRAFT_SERVER_URL` | — | Server WebSocket URL |
| `--token <secret>` | `CRAFT_SERVER_TOKEN` | — | Authentication token |
| `--workspace <id>` | — | auto-detect | Workspace ID |
| `--timeout <ms>` | — | `10000` | Request timeout |
| `--tls-ca <path>` | `CRAFT_TLS_CA` | — | Custom CA cert for self-signed TLS |
| `--json` | — | `false` | Raw JSON output for scripting |
| `--send-timeout <ms>` | — | `300000` | Timeout for `send` command (5 min) |

Flags take precedence over environment variables. If `--workspace` is omitted, the CLI auto-detects the first available workspace.

## Commands

### Info & Health

```bash
smith-cli ping              # Verify connectivity (clientId + latency)
smith-cli health            # Check credential store health
smith-cli versions          # Show server runtime versions
```

### Resource Listing

```bash
smith-cli workspaces        # List all workspaces
smith-cli sessions          # List sessions in workspace
smith-cli connections       # List LLM connections
smith-cli sources           # List configured sources
```

### Session Operations

```bash
smith-cli session create [--name <n>] [--mode <m>]  # Create session
smith-cli session messages <id>                       # Print message history
smith-cli session delete <id>                         # Delete session
smith-cli cancel <id>                                 # Cancel processing
```

### Send Message (Streaming)

```bash
# Send a message and stream the AI response in real time
smith-cli send <session-id> <message>

# Pipe text from stdin
echo "Summarize this file" | smith-cli send <session-id>

# Read from stdin explicitly
cat document.txt | smith-cli send <session-id> --stdin
```

The `send` command subscribes to session events and streams them to stdout:
- `text_delta` — text streamed inline
- `tool_start` — `[tool: name]` marker
- `tool_result` — tool output (truncated to 200 chars)
- `error` — printed to stderr, exit code 1
- `complete` — exit code 0
- `interrupted` — exit code 130

### Power User

```bash
# Raw RPC call — send any channel with JSON args
smith-cli invoke <channel> [json-args...]

# Subscribe to push events (Ctrl+C to stop)
smith-cli listen <channel>
```

Examples:
```bash
smith-cli invoke system:homeDir
smith-cli invoke sessions:get '"workspace-123"'
smith-cli listen session:event
```

### Run (Self-Contained)

```bash
smith-cli run <prompt>
smith-cli run --workspace-dir ./project --source github "List open PRs"
```

The `run` command is fully self-contained — it spawns a headless server, creates a session, sends the prompt, streams the response, and exits. No separate server setup needed. With neither `--provider` nor `--base-url` it uses the default connection. A `--base-url` server on loopback needs no key; a `--provider` key comes from `--api-key`, `$LLM_API_KEY`, or the provider's own variable (e.g. `$OPENAI_API_KEY`).

| Flag | Default | Description |
|------|---------|-------------|
| `--workspace-dir <path>` | — | Register a workspace directory before running |
| `--source <slug>` | — | Enable a source (repeatable) |
| `--output-format <fmt>` | `text` | Output format: `text` or `stream-json` |
| `--mode <mode>` | `allow-all` | Permission mode for the session |
| `--no-cleanup` | `false` | Skip session deletion on exit |
| `--server-entry <path>` | — | Custom server entry point |

**LLM Configuration:**

| Flag | Env Fallback | Default | Description |
|------|-------------|---------|-------------|
| `--provider <name>` | `LLM_PROVIDER` | (the default connection) | Provider: `openai`, `google`, `openrouter`, `groq`, `mistral`, `xai`, etc. Not `anthropic`: Smith doesn't connect to Claude. |
| `--model <id>` | `LLM_MODEL` | (provider default) | Model ID (e.g., `qwen-agent`, `gpt-4o`, `gemini-2.0-flash`); for `--base-url`, the model the server serves |
| `--api-key <key>` | `LLM_API_KEY` | (provider env) | API key — also checks provider-specific vars like `$OPENAI_API_KEY` |
| `--base-url <url>` | `LLM_BASE_URL` | — | An OpenAI-compatible endpoint: a local model server (oMLX, Ollama, LM Studio) or a proxy |

```bash
# Multi-provider examples
smith-cli run --provider openai --model gpt-4o "Summarize this repo"
GOOGLE_API_KEY=... smith-cli run --provider google --model gemini-2.0-flash "Hello"
smith-cli run --base-url http://127.0.0.1:8000/v1 --model qwen-agent "Hello"
```

Prompt can also be piped via stdin:
```bash
echo "Summarize this file" | smith-cli run
cat error.log | smith-cli run "What's causing these errors?"
```

### Validate Server

```bash
# Against a running server
smith-cli --validate-server --url ws://127.0.0.1:9100 --token <token>

# Self-contained (auto-spawns a server)
smith-cli --validate-server
```

When no `--url` is provided, `--validate-server` automatically spawns a local headless server (same as the `run` command), runs the validation, and shuts it down.

Runs a 21-step integration test covering the full server lifecycle including source and skill creation:

1. Connect + handshake
2. `credentials:healthCheck`
3. `system:versions`
4. `system:homeDir`
5. `workspaces:get`
6. `sessions:get`
7. `LLM_Connection:list`
8. `sources:get`
9. `sessions:create` (temporary `__cli-validate-*` session)
10. `sessions:getMessages`
11. Send message + stream (text response)
12. Send message + tool use (Bash tool)
13. `sources:create` (temporary Cat Facts API source)
14. Send + source mention (uses the created source)
15. Send + skill create (writes SKILL.md via Bash)
16. `skills:get` (verify skill appears)
17. Send + skill mention (invokes the created skill)
18. `skills:delete` (cleanup)
19. `sources:delete` (cleanup)
20. `sessions:delete` (cleanup)
21. Disconnect

**Note:** This test mutates workspace state — it creates and deletes a temporary session, source, and skill. All resources are cleaned up on completion. Continues on failure and reports a summary. Use `--json` for machine-readable output.

### Setup

`setup` configures Smith from a script. It's how `mac-setup.sh` points Smith at oMLX and adds MCP servers, the job OpenCode's config file used to do. It needs no URL: it applies the change to the running Smith app (through `~/.smith/local-server.json`), or, when Smith isn't open, starts a headless server on the same `~/.smith` folder, does the work and stops it. `--url`/`--token` point it at another server.

```bash
# A local, OpenAI-compatible model server (oMLX, Splash, LM Studio, llama.cpp)
smith-cli setup models --slug omlx --name "oMLX (local)" \
  --endpoint http://127.0.0.1:8000/v1 --models gemma-dev,qwen-agent,qwen-think \
  --default-model gemma-dev --make-default

# An MCP server over HTTP, with a guide the agent reads before using it
smith-cli setup source --slug hindsight --name Hindsight \
  --mcp-url http://127.0.0.1:8888/mcp/brian/ --tagline "Long-term memory" --guide hindsight.md

# A local MCP server Smith starts itself
smith-cli setup source --slug rea --name REA --command node \
  --arg /path/to/rea.mjs --arg mcp --env REA_MCP_INPUT_SCHEMA_PROFILE=compact

# What's set up
smith-cli setup status
```

| Step | Flags |
|------|-------|
| `models` | `--slug`, `--endpoint`, `--models` (comma-separated) are required. `--name`, `--default-model` (one of `--models`, the first by default), `--make-default` (new sessions use it; the first connection always does), `--api-key` (local servers ignore it; it defaults to `local`). |
| `source` | `--slug`, and either `--mcp-url` or `--command` with any number of `--arg` and `--env KEY=value`. `--name`, `--tagline`, `--guide <file.md>`, `--replace`. `--workspace <name or id>` picks the workspace; otherwise it's the active one, and with none it creates My Workspace. |
| `status` | None. |

Running it again is safe:

- A model connection is updated in place, so a changed model list just replaces the old one.
- A source that already exists is left alone, because its sign-in, permissions and guide may have changed in the app since. `--replace` deletes and recreates it.

Everything goes through the same calls the Settings screens make (`settings:setupLlmConnection`, `sources:create`), so the result is exactly what adding it by hand would give. Errors in the flags exit with 2, failures with 1.

### Nod Bridge

`nod-bridge` lets Nod, n8n's personal agent, hand work to Smith. Nod is good at errands on websites and in apps, and Smith is where I do writing and code, so the bridge gives Nod a way to say "here's what I gathered, now draft the reply" without me copying things between them. It's an MCP server, because Nod can connect to any MCP server I point it at, and in Nod's desktop app an address I type myself, like `127.0.0.1`, is this Mac.

How it fits together:

```
Nod  --MCP over HTTP, bearer token-->  smith-cli nod-bridge (127.0.0.1:8791)  --WebSocket-->  Smith's server mode
```

To set it up:

1. In Smith, turn on server mode (Settings > Server) and copy its address and token.
2. Make a token for the bridge, then start it:

   ```bash
   export CRAFT_SERVER_URL=ws://127.0.0.1:9100 CRAFT_SERVER_TOKEN=<from Smith>
   export NOD_BRIDGE_TOKEN="$(openssl rand -hex 24)"
   smith-cli nod-bridge            # or --port <n>; the default is 8791
   ```

3. In Nod: Apps > Connect MCP, name it Smith, use `http://127.0.0.1:8791/mcp`, choose an access token and paste `$NOD_BRIDGE_TOKEN`. Nod keeps it in its Vault, so the model never sees it.

Nod gets four tools:

| Tool | What it does |
|------|--------------|
| `smith_start_task` | Starts a session named `Nod: <title>`, sends the task and waits up to `wait_seconds` (default 60, at most 300) for the answer |
| `smith_send_message` | Sends a follow-up to one of those sessions, once its last message is done |
| `smith_read_session` | Reads the latest messages of one of those sessions |
| `smith_list_sessions` | Lists the sessions Nod started, and whether each is still working |

The limits, and why:

- **Nod only sees its own sessions.** Everything is scoped to sessions whose names start with `Nod: `. Asking for any other session gets the same "no session that Nod started" answer whether it exists or not, so Nod can't read my other chats or find out they exist.
- **Never Allow All.** A task runs in Ask mode (the default), which stops for my approval in Smith before anything changes, or in Explore (`mode: "safe"`), which only reads. The tool refuses anything else.
- **Local only.** The bridge binds to 127.0.0.1, wants the token on every request (as a bearer token or an `X-API-Key` header, compared in constant time), refuses tokens under 24 characters, and refuses any Host header other than `127.0.0.1` or `localhost` on its port, so a web page can't reach it through DNS rebinding.
- **Token out of the process list.** It reads the token from `$NOD_BRIDGE_TOKEN` and never from a flag.
- **Nod still asks me.** Reading is marked read-only and starting or following up is marked as a write, so Nod's trust check asks before it hands Smith a task unless I asked for that in my own words.

When a task runs longer than `wait_seconds`, the tool returns "still working" and Nod reads the session later. That's also what it says when the session is waiting for my approval in Smith.

The bridge opens its connection to Smith on first use and opens it again if Smith restarted, so it can start before Smith does. If Smith isn't open, the tools say so instead of hanging.

## Scripting Patterns

```bash
# Get workspace IDs
WORKSPACES=$(smith-cli --json workspaces | jq -r '.[].id')

# Count sessions per workspace
for ws in $WORKSPACES; do
  COUNT=$(smith-cli --json --workspace "$ws" sessions | jq length)
  echo "$ws: $COUNT sessions"
done

# Create a session and capture its ID
SESSION_ID=$(smith-cli --json session create --name "CI Run" | jq -r '.id')

# Send a message and wait for completion
smith-cli send "$SESSION_ID" "Run the test suite and report results"

# Clean up
smith-cli session delete "$SESSION_ID"
```

## TLS / wss://

For remote servers with TLS:

```bash
# Trusted certificate (Let's Encrypt, etc.)
smith-cli --url wss://server.example.com:9100 ping

# Self-signed certificate
smith-cli --url wss://server.example.com:9100 --tls-ca /path/to/ca.pem ping
```

The `--tls-ca` flag sets `NODE_EXTRA_CA_CERTS` before connecting. You can also set `CRAFT_TLS_CA` in your environment.

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| `Connection timeout` | Server not running or unreachable | Check server is started, verify URL |
| `AUTH_FAILED` | Wrong token | Check `CRAFT_SERVER_TOKEN` matches server |
| `PROTOCOL_VERSION_UNSUPPORTED` | Version mismatch | Update CLI and server to same version |
| `WebSocket connection error` | Network issue or TLS problem | For self-signed certs, use `--tls-ca` |
| `No workspace available` | Workspace not yet created | Create one via desktop app or API |
