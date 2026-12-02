/**
 * Smith's `lucide-react`. Upstream imports its icons from Lucide; this workspace package takes
 * that name, so every import resolves here and draws the Lookout glyph mapped to the icon
 * (packages/ui/src/components/icons/lucide-compat.generated.tsx, generated from icon-map.py).
 * Nothing else changes: no aliases, no edited imports. An icon upstream adds that the map
 * doesn't cover fails the typecheck, and goes into icon-map.py. See docs/writing/icons-plan.md.
 */
export * from '../ui/src/components/icons/lucide-compat.generated.tsx'
