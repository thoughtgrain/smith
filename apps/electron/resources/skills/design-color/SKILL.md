---
name: "Design: color"
description: "Check and fix color: roles over hues, one accent, state colors with meaning, both themes."
icon: "glyph:palette"
---

# Design: color

Color only. One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Colors are roles (surface, text, muted, accent, positive, negative, focus), not hues.
- One accent.
- State colors keep their meaning and always come with an icon or word.
- Both light and dark themes hold; adjust lightness in OKLCH so hues stay put.

## Report

Fit the project's own system: read its tokens, theme and two nearby screens first, and use a token before inventing a value. No generic AI looks (purple gradients, floating white cards, default Inter or Arial, emoji as decoration). Never trade contrast, focus visibility, target size or non-color meaning for looks. Report the 1 to 5 changes that matter most: what, where, why, then the change (a diff or exact values).

## Reference

Refactoring UI, the color chapter.
