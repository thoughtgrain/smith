# Glyphs added for Shopping

Like Draw's (`docs/draw/glyphs.md`), I drew this one in Smith first, straight into `packages/ui/src/components/icons/glyphs.generated.ts` and the list in `apps/electron/resources/docs/glyphs.md`, because Shopping's sidebar item and its skills needed it before it could go through `thoughtgrain/glyphs`. To make it permanent I copy the drawing into `lookout_icons.py` there and run `scripts/sync-glyphs.sh`; until then a sync would drop it.

## `bag`

Shopping: a shopping bag, its body on the grid's usual 2.5 corner radius and a handle drawn as one arc.

```svg
<rect x="4.5" y="8" width="15" height="12.5" rx="2.5"></rect><path d="M9 10.5V7a3 3 0 0 1 6 0v3.5"></path>
```
