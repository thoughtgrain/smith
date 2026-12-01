# How local AI works in Smith

I traced this through the code before planning the Writing view's AI, because the plan depends on it.

## Two kinds of connection

Every model Smith talks to is an **LLM connection** (`packages/shared/src/config/llm-connections.ts`). Its `providerType` picks the engine:

| providerType | Engine | What it's for |
|---|---|---|
| `pi` | Pi SDK (`@earendil-works/pi-ai`) | 20+ hosted providers: OpenAI, ChatGPT accounts, Copilot, Gemini, OpenRouter… |
| `pi_compat` | Pi SDK, pointed at a URL I give it | **Local models**, and any self-hosted or compatible endpoint |

So local AI is `pi_compat`: a base URL plus a `customEndpoint` that says which wire format the server speaks, either `openai-completions` or `anthropic-messages`.

Upstream had a third, `anthropic`, which ran Claude through Anthropic's Claude Agent SDK. Smith doesn't connect to Claude, so that backend is gone, and `claudeConnectionProblem()` refuses any connection that would reach Anthropic: the `anthropic` provider, Pi's own Anthropic route, or a base URL on an Anthropic host. The `anthropic-messages` wire format stays for third-party servers that speak it.

## What happens when I add a local model

- Onboarding has a **Local model** step (`LocalModelStep.tsx`), pre-filled for Ollama: `http://localhost:11434` and `qwen3-coder`. It saves a `pi_compat` connection with `api: 'openai-completions'` and no key. Auth `none` is allowed only for loopback URLs.
- `isLocalConnection()` treats `localhost`, `127.0.0.1` and `::1` as local, and the model picker labels those connections as local.
- Anything else that serves the OpenAI chat-completions API on localhost works the same way: oMLX, Splash, LM Studio, llama.cpp's server, vLLM. I'd point it at the server's own port; Ollama's is the only default the UI knows.
- Two settings on the endpoint matter for small local models:
  - `supportsImages`: Smith never guesses it. It's off unless I set it, so screenshots aren't sent to a text-only model.
  - `maxTokens`: the output cap, 8192 by default. Pi also uses it to bound compaction summaries, so long sessions with a small cap can fail to compact.

## Where the model runs inside Smith

- **Chats (sessions)** run in `packages/pi-agent-server`, a child process that wraps Pi's coding-agent SDK. It's a full agent loop with tools: read, write, edit, bash, grep, find and ls, plus Smith's session tools and any MCP sources I've connected. That means a local model has to **handle tool calls** through the OpenAI-compatible API, and needs a big enough context. Qwen3 models do both. A model without tool calling can chat but can't act.
- **Utility calls** (session titles, summaries and the like) go through `queryMiniModel()`. When the session's connection is a custom endpoint, these prefer that endpoint too, so a local-only setup doesn't quietly reach for a cloud model.
- **Each session picks its own connection.** I can keep chats on one model and point a writing session at another.
- In **server mode** (Smith's remote server), the model calls happen wherever the server runs, so "local" means local to that machine.

## What's not there

- **Apple Foundation Models.** Smith has no path to them. They're a Swift-only framework with no HTTP server. The Writing plan wanted them for quick actions, so that would take a native bridge like the Liquid Glass addon (Swift or Objective-C → N-API). That's step 8 in the view plan, and it's written: `src/main/on-device-model.ts` loads the addon and server-core picks it when no local model is chosen. It still has to be built and tried on the Mac with Xcode 26, since a Linux container can't compile Swift against Apple's SDK.
- **Model management.** Smith doesn't download, start or stop models. The local server (oMLX, Splash, Ollama) owns that.

## What this means for the Writing view

The Writing view's AI can be built on what's here without new model plumbing:

- **Writing model:** a `pi_compat` connection to oMLX or Splash on localhost, chosen in a Writing settings page.
- **The Margin and quick actions:** hidden Smith sessions on that connection, given only the Writing view's own tools (read the document, read the selection, search the library, propose a tracked change). That's the same pattern `tasks:generate` uses to run a turn and wait for the reply.
- Nothing the model writes reaches the file until I accept it, as the Writing plan says.
