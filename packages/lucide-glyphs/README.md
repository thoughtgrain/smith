# lucide-react (Smith's glyphs)

This workspace package is named `lucide-react` on purpose. Upstream Craft Agents imports its icons from Lucide; with this package taking that name, every one of those imports draws the Lookout glyph mapped to the same icon name instead, without editing upstream's files. That keeps upstream releases merging cleanly.

The mapping lives in `packages/ui/src/components/icons/lucide-compat.generated.tsx`, generated from `icon-map.py`. When upstream starts using an icon the map doesn't cover, the typecheck fails on the missing export; add it to the map and regenerate.

The real `lucide-react` is never installed: the root `package.json`, `packages/ui` and `apps/viewer` depend on this one (`workspace:*`).
