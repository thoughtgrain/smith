---
name: "Design: spacing"
description: "Check and fix spacing and rhythm: one scale, proximity, consistent sections, tokens over magic numbers, room to hit and to zoom."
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

## Accessibility

- Small targets get spacing so a 24 px circle around each touches no other (2.5.8).
- Works at 320 px wide without sideways scrolling (1.4.10); spacing in rem grows with text.
- Visual order matches source order, so a screen reader hears the groups the eye sees (1.3.2).

## Report

Fit the project's own system: read its tokens, theme and two nearby screens first, and use a token before inventing a value. No generic AI looks (purple gradients, floating white cards, default Inter or Arial, emoji as decoration). Accessibility is part of the design, not a later pass: a change that would fail WCAG 2.2 AA isn't made, however good it looks. Report the 1 to 5 changes that matter most: what, where, why, the WCAG criterion it keeps or fixes when one applies, then the change (a diff or exact values).

## Reference

Refactoring UI, the layout and spacing chapter.
