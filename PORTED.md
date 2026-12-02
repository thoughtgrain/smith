# Smith, based on Craft Agents

Smith started as a copy of [Craft Agents](https://github.com/craft-ai-agents/craft-agents-oss), an Electron and React agent app from craft.do. I brought it in as a home for my writing view, and it grew from there.

- **Where it came from:** `craft-ai-agents/craft-agents-oss` at `ce04aa3` (v0.16.0, 24 Nov 2026). I copied it in as plain files, not a submodule or subtree, so the first commit is upstream exactly as it was and everything after it is mine.
- **Updates taken:** v0.16.2 (`4ab1ab6`, 26 Nov 2026), in the commit "Take Craft Agents 0.16.2". `docs/rebrand.md` has how.
- **What's changed:** see the README. The rename itself is in `docs/rebrand.md`.
- **License:** Apache 2.0. `LICENSE` and `NOTICE` stay as they are, and changed files keep their headers.
- **Branding:** Craft's `TRADEMARK.md` covers the "Craft" and "Craft Agents" names and logos, so this fork is Smith, with its own icon, bundle ID and data folder. `scripts/rebrand/` makes that change, and `docs/rebrand.md` explains it.

## Where it lives

- `thoughtgrain/smith` holds Smith on its own, with this folder as the repo root.
- In `thoughtgrain/lookout`, the same code is in `smith/` on the `smith` branch (it was `craft-agents/` on `craft-agents`), next to the Icons library it draws its glyphs from.

## Working in it

It's its own Bun workspace with its own `.gitignore`, and none of Lookout's Swift rules apply here.

```bash
bun install
bun run electron:dev
```

## Pulling upstream changes later

Since it's a plain copy, I update it by hand: I copy a newer upstream tree in as its own commit, then put my commits back on top. `git log -- .` lists my commits, and `git format-patch` turns them into patches to replay. That keeps upstream's changes and mine in separate commits.

The rename is the exception. I don't replay it; I rerun `scripts/rebrand/rebrand.py` on the new tree. `docs/rebrand.md` has the steps, including what to do when a rule reports `STALE`.
