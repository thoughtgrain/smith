---
name: "Design polish"
description: "Final pass before shipping a UI: alignment, spacing, radii, icon sizing and every interactive state. Use for \"polish this\" or before a release."
icon: "glyph:spark"
---

# Design polish

The last pass before it ships. One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Everything sits on one grid; nudge icons and round shapes optically.
- Spacing comes from the scale only; radii and borders are consistent.
- Hover, focus-visible, active, disabled and loading all exist and look related.
- Icons are sized and stroked to match the text next to them.
- Long names, zero items and a thousand items all still look right.

## Report

Fit the project's own system: read its tokens, theme and two nearby screens first, and use a token before inventing a value. No generic AI looks (purple gradients, floating white cards, default Inter or Arial, emoji as decoration). Never trade contrast, focus visibility, target size or non-color meaning for looks. Report the 1 to 5 changes that matter most: what, where, why, then the change (a diff or exact values).

## Reference

Vercel's Web Interface Guidelines; Impeccable's polish command (impeccable.style).
