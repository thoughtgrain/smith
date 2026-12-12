---
name: "Design: spacing"
description: "Check and fix spacing and rhythm: one scale, proximity, consistent sections, tokens over magic numbers."
icon: "glyph:columns"
---

# Design: spacing

Space only. One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- One spacing scale (a 4 or 8 base with half steps).
- Related things sit closer than unrelated ones.
- Section rhythm is consistent; outer margins generous, inner groups tight.
- Tokens, never magic numbers.
- Full-height layouts use dvh, not vh; fixed bars respect safe-area insets; z-index comes from one small scale.

## Report

Fit the project's own system: read its tokens, theme and two nearby screens first, and use a token before inventing a value. No generic AI looks (purple gradients, floating white cards, default Inter or Arial, emoji as decoration). Never trade contrast, focus visibility, target size or non-color meaning for looks. Report the 1 to 5 changes that matter most: what, where, why, then the change (a diff or exact values).

## Reference

Refactoring UI, the layout and spacing chapter.
