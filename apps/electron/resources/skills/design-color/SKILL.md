---
name: "Design: color"
description: "Check and fix color: roles over hues, one accent, state colors with meaning, both themes, every pair at its contrast."
icon: "glyph:palette"
---

# Design: color

Color only. One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Colors are roles (surface, text, muted, accent, positive, negative, focus), not hues.
- One accent.
- State colors keep their meaning and always come with an icon or word.
- Both light and dark themes hold; adjust lightness in OKLCH so hues stay put.

## Accessibility

- Each text role meets 4.5:1 (3:1 for large text) on every surface it sits on; borders, icons and focus 3:1 (1.4.3, 1.4.11).
- Red and green never carry a difference alone (1.4.1).
- Windows high contrast and forced-colors keep focus and borders visible (@media (forced-colors: active)).

## Report

Fit the project's own system: read its tokens, theme and two nearby screens first, and use a token before inventing a value. No generic AI looks (purple gradients, floating white cards, default Inter or Arial, emoji as decoration). Accessibility is part of the design, not a later pass: a change that would fail WCAG 2.2 AA isn't made, however good it looks. Report the 1 to 5 changes that matter most: what, where, why, the WCAG criterion it keeps or fixes when one applies, then the change (a diff or exact values).

## Reference

Refactoring UI, the color chapter; WCAG 2.2 Understanding 1.4.11.
