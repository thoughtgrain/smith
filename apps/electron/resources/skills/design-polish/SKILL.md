---
name: "Design polish"
description: "Final pass before shipping a UI: alignment, spacing, radii, icon sizing, every interactive state, and the access details that go missing last."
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

## Accessibility

- The focus ring is designed, not the browser default left to chance: 2 px or more, 3:1 against its surroundings (2.4.7, 2.4.13).
- Every target is at least 24 by 24 px (2.5.8); icon-only controls have a name.
- Selected, error and disabled states differ by more than color (1.4.1).

## Report

Fit the project's own system: read its tokens, theme and two nearby screens first, and use a token before inventing a value. No generic AI looks (purple gradients, floating white cards, default Inter or Arial, emoji as decoration). Accessibility is part of the design, not a later pass: a change that would fail WCAG 2.2 AA isn't made, however good it looks. Report the 1 to 5 changes that matter most: what, where, why, the WCAG criterion it keeps or fixes when one applies, then the change (a diff or exact values).

## Reference

Vercel's Web Interface Guidelines; Impeccable's polish command (impeccable.style).
