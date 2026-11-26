# Craft Agents, inside Lookout

This folder is a copy of [Craft Agents](https://github.com/craft-ai-agents/craft-agents-oss), an Electron and React agent app from craft.do. I'm trying it as a home for my writing view.

- **Where it came from:** `craft-ai-agents/craft-agents-oss` at `ce04aa3` (v0.16.0, 24 Nov 2026). It's copied in as plain files, not a submodule or subtree, so the first commit on the `craft-agents` branch is upstream exactly as it was, and everything after it is mine.
- **What's changed so far:** Liquid Glass on macOS 26 (`docs/liquid-glass.md`).
- **License:** Apache 2.0. `LICENSE` and `NOTICE` stay as they are, and changed files keep their headers.
- **Branding:** their `TRADEMARK.md` covers the "Craft" and "Craft Agents" names and logos. A build that goes to anyone else has to drop them, which suits us, since this will carry a name of its own.

## Working in it

It's its own Bun workspace with its own `.gitignore`, and none of Lookout's Swift rules apply here. Run everything from this folder:

```bash
cd craft-agents
bun install
bun run electron:dev
```

## Pulling upstream changes later

Since it's a plain copy, I update it by hand: copy in a newer upstream tree as its own commit, then put my commits back on top. `git log -- craft-agents` lists my commits, and `git format-patch` turns them into patches to replay. This keeps upstream changes and mine in separate commits.
